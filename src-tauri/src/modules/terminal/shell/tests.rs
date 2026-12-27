use super::*;
use crate::{
    modules::{
        runtime::ProjectRuntime,
        terminal::session::{TerminalConfig, TerminalSession},
    },
    storage,
};
use serde_json::json;
use std::{fs, io::Read, path::PathBuf, sync::mpsc, time::Duration};

fn workspace(root: &Path, pin: &str) -> (PathBuf, PathBuf, PathBuf) {
    let a = root.join("a");
    let b = root.join("b");
    for cwd in [&a, &b] {
        fs::create_dir_all(cwd).unwrap();
        fs::write(cwd.join("package.json"), r#"{"scripts":{"dev":"node -v"}}"#).unwrap();
        fs::write(cwd.join(".nvmrc"), "22").unwrap();
    }
    let db = root.join("workspace.db");
    let connection = storage::open_database_path(&db).unwrap();
    storage::write_projects(
        &connection,
        &json!({
            "workspaces":[{"path":root,"projects":[
                {"name":"a","path":a,"nodeVersion":"18"},
                {"name":"b","path":b,"nodeVersion":"18"}
            ]}],
            "preferences":{format!("a_{}",a.display()):{"nodeVersion":pin}}
        }),
    )
    .unwrap();
    (db, a, b)
}

#[test]
fn shared_runtime_uses_pins_and_reads_changes_on_each_launch() {
    let tmp = tempfile::tempdir().unwrap();
    let (db, a, b) = workspace(&tmp.path().canonicalize().unwrap(), "system");
    let version = |path: &Path| ProjectRuntime::load(&db, path).unwrap().unwrap().version;
    assert!(version(&a).is_none());
    assert_eq!(version(&b).as_deref(), Some("22"));
    fs::write(b.join(".nvmrc"), "20").unwrap();
    assert_eq!(version(&b).as_deref(), Some("20"));
    let system = shell_environment(&db, &a).unwrap();
    let (cmd, startup) = build(&db, &a).unwrap();
    if !system.bins.is_empty() {
        let paths = env::split_paths(cmd.get_env("PATH").unwrap());
        assert_eq!(paths.into_iter().next(), Some(system.bins[0].clone()));
    }
    drop(startup);
    assert!(build(&db, tmp.path()).unwrap().1.is_none());
    let unregistered = tmp.path().join("other");
    fs::create_dir_all(&unregistered).unwrap();
    fs::write(unregistered.join("package.json"), "{}").unwrap();
    fs::write(unregistered.join(".nvmrc"), "99").unwrap();
    assert!(build(&db, &unregistered).unwrap().1.is_none());
}

struct LiveShell(TerminalSession, mpsc::Receiver<String>);
impl LiveShell {
    fn open(db: &Path, cwd: &Path) -> Self {
        let session = TerminalSession::new(
            TerminalConfig {
                cwd: cwd.to_string_lossy().into(),
                cols: 160,
                rows: 32,
            },
            db,
        )
        .unwrap();
        let mut reader = session.master.lock().unwrap().try_clone_reader().unwrap();
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut bytes = [0u8; 4096];
            while let Ok(n) = reader.read(&mut bytes) {
                if n == 0
                    || tx
                        .send(String::from_utf8_lossy(&bytes[..n]).into_owned())
                        .is_err()
                {
                    break;
                }
            }
        });
        Self(session, rx)
    }
    fn check(&self, version: &str, marker: &str) {
        self.0
            .write(b"printf 'RP-%s-%s-END\\n' \"$(node -v)\" \"${RP_FIXTURE-none}\"\r")
            .unwrap();
        let mut output = String::new();
        let until = std::time::Instant::now() + Duration::from_secs(10);
        while let Ok(chunk) = self
            .1
            .recv_timeout(until.saturating_duration_since(std::time::Instant::now()))
        {
            output.push_str(&chunk);
            let expected = format!("RP-{version}-{marker}-END");
            if output.contains(&expected) {
                println!("{expected}");
                return;
            }
        }
        panic!("did not get expected Node {version} / {marker} in interactive PTY");
    }
}
impl Drop for LiveShell {
    fn drop(&mut self) {
        let _ = self.0.terminate();
    }
}

#[test]
#[ignore = "requires isolated shell profiles, two installed nvm versions and a linked mise Node"]
fn concurrent_project_shells_keep_their_own_versions() {
    let tmp = tempfile::tempdir().unwrap();
    let a_ver = env::var("RUNPROJECT_TEST_NODE").unwrap();
    let b_ver = env::var("RUNPROJECT_TEST_NODE_B").unwrap();
    let (db, a, b) = workspace(&tmp.path().canonicalize().unwrap(), &a_ver);
    fs::write(b.join(".nvmrc"), b_ver.split('.').next().unwrap()).unwrap();
    let first = LiveShell::open(&db, &a);
    first.check(&a_ver, "none");
    let second = LiveShell::open(&db, &b);
    second.check(&b_ver, "none");
    first.check(&a_ver, "none");
    fs::write(
        b.join("mise.toml"),
        format!(
            "[tools]\nnode = '{}'\n[env]\nRP_FIXTURE = 'mise'\n",
            a_ver.trim_start_matches('v')
        ),
    )
    .unwrap();
    let third = LiveShell::open(&db, &b);
    third.check(&a_ver, "mise");
    second.check(&b_ver, "none");
    first.check(&a_ver, "none");
}

// Keep HOME, NVM_DIR, and PATH entirely local to the child test process so
// unrelated tests and any existing desktop session cannot see these settings.
#[test]
fn gui_path_and_login_profiles_choose_one_node_for_both_ptys() {
    use crate::modules::script_runner::ScriptRunner;
    use std::{os::unix::fs::symlink, process::Command, sync::Arc};

    if let Ok(version) = env::var("RUNPROJECT_GUI_NODE_FIXTURE") {
        let child_tmp = tempfile::tempdir().unwrap();
        let root = child_tmp.path().canonicalize().unwrap();
        let (db, system, auto) = workspace(&root, "system");
        fs::remove_file(auto.join(".nvmrc")).unwrap();
        for cwd in [&system, &auto] {
            let shell = LiveShell::open(&db, cwd);
            shell.check(&version, "none");
            let runner = ScriptRunner::default();
            let run = runner
                .start(&db, cwd.to_str().unwrap(), "dev", Arc::new(|_, _| {}))
                .unwrap();
            for _ in 0..200 {
                if runner.get(&run.id).unwrap().ended_at.is_some() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            runner.shutdown();
            let logs = runner.logs(&run.id, 16000).unwrap();
            let output = logs["output"].as_str().unwrap();
            assert!(output.contains(&version), "script output: {output}");
            assert_eq!(runner.get(&run.id).unwrap().exit_code, Some(0));
        }
        return;
    }

    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().canonicalize().unwrap();
    let output = Command::new("node").arg("--version").output().unwrap();
    assert!(output.status.success());
    let version = String::from_utf8(output.stdout).unwrap();
    let version = version.trim();
    let nvm = root.join(".nvm");
    let bin = nvm.join("versions/node").join(version).join("bin");
    fs::create_dir_all(&bin).unwrap();
    fs::create_dir_all(nvm.join("alias")).unwrap();
    fs::write(
        nvm.join("alias/default"),
        version.split('.').next().unwrap(),
    )
    .unwrap();
    for name in ["node", "npm"] {
        let executable = env::split_paths(&env::var_os("PATH").unwrap())
            .map(|dir| dir.join(name))
            .find(|file| file.is_absolute() && file.is_file())
            .unwrap();
        symlink(executable, bin.join(name)).unwrap();
    }
    let other = root.join("other");
    fs::create_dir(&other).unwrap();
    symlink("/usr/bin/false", other.join("node")).unwrap();
    fs::write(
        root.join(".bash_profile"),
        "export PATH=\"$HOME/other:$PATH\"\n",
    )
    .unwrap();
    let test = std::thread::current().name().unwrap().to_owned();
    let status = Command::new(env::current_exe().unwrap())
        .args(["--exact", &test, "--nocapture"])
        .env_clear()
        .env("HOME", &root)
        .env("NVM_DIR", &nvm)
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .env("SHELL", "/bin/bash")
        .env("npm_config_offline", "true")
        .env("RUNPROJECT_GUI_NODE_FIXTURE", version)
        .current_dir(&root)
        .status()
        .unwrap();
    assert!(status.success());
}
