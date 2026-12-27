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
    assert!(build(&db, &a).unwrap().1.is_none());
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
