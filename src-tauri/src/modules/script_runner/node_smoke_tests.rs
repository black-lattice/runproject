//! Cross-platform PTY regression. Unlike the Unix fixtures, no shell-specific
//! commands or environment changes are needed by the script.
use super::*;
use std::{fs, process::Command, time::Instant};

struct ManagedRunner(ScriptRunner);
impl Drop for ManagedRunner {
    fn drop(&mut self) {
        self.0.shutdown();
    }
}

fn wait_for(runner: &ScriptRunner, id: &str, condition: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(30);
    while !condition() {
        if Instant::now() >= deadline {
            panic!(
                "Timed out waiting for npm: {}",
                runner.logs(id, 4096).unwrap()
            );
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[test]
fn npm_script_uses_project_node_and_restart_reloads_version_and_exit_code() {
    let temp = tempfile::tempdir().unwrap();
    let project = temp.path().join("node project");
    fs::create_dir(&project).unwrap();
    let sibling = temp.path().join("second project");
    fs::create_dir(&sibling).unwrap();
    let db = temp.path().join("state.sqlite");
    storage::write_projects(
        &storage::open_database_path(&db).unwrap(),
        &json!({
            "workspaces": [{"path": temp.path(), "projects": [
                {"name":"node project","path":project},
                {"name":"second project","path":sibling}
            ]}],
            "preferences": {}
        }),
    )
    .unwrap();

    let output = Command::new("node")
        .arg("--version")
        .output()
        .expect("Node.js is required");
    assert!(output.status.success());
    let default_version = String::from_utf8(output.stdout).unwrap().trim().to_owned();
    // CI supplies a real second Node installation, isolated from the default PATH.
    let pinned = std::env::var("RUNPROJECT_CI_PINNED_NODE").ok();
    if let Some(version) = &pinned {
        assert_ne!(version, &default_version);
        let major = version.trim_start_matches('v').split('.').next().unwrap();
        fs::write(project.join(".nvmrc"), major).unwrap();
    }

    fs::write(
        project.join("probe.cjs"),
        r#"
const fs = require("node:fs");
const phase = process.argv[2];
if (process.env.RUNPROJECT_MANAGED_SCRIPT !== "1") process.exit(19);
fs.writeFileSync(phase + ".txt", process.version);
if (phase === "first") setTimeout(() => process.exit(20), 90000);
if (phase === "second") process.exitCode = 7;
"#,
    )
    .unwrap();
    let set_script = |phase: &str| {
        fs::write(
            project.join("package.json"),
            json!({
                "name": "node-probe", "version": "1.0.0",
                "scripts": {"dev": format!("node probe.cjs {phase}")}
            })
            .to_string(),
        )
        .unwrap();
    };
    let sink = || -> EventSink { Arc::new(|_, _| {}) };
    let managed = ManagedRunner(ScriptRunner::default());
    let runner = &managed.0;
    set_script("first");
    let first = runner
        .start(&db, project.to_str().unwrap(), "dev", sink())
        .unwrap();
    let expected = pinned.as_ref().unwrap_or(&default_version);
    wait_for(runner, &first.id, || {
        fs::read_to_string(project.join("first.txt")).as_ref().ok() == Some(expected)
            || !active(&runner.get(&first.id).unwrap().status)
    });
    assert_eq!(
        runner.get(&first.id).unwrap().status,
        "running",
        "{}",
        runner.logs(&first.id, 4096).unwrap()
    );
    assert_eq!(
        &fs::read_to_string(project.join("first.txt")).unwrap(),
        expected
    );

    // A second project in the same desktop process must still see the default Node.
    fs::copy(project.join("probe.cjs"), sibling.join("probe.cjs")).unwrap();
    fs::write(
        sibling.join("package.json"),
        json!({"name":"peer","scripts":{"dev":"node probe.cjs peer"}}).to_string(),
    )
    .unwrap();
    let peer = runner
        .start(&db, sibling.to_str().unwrap(), "dev", sink())
        .unwrap();
    wait_for(runner, &peer.id, || {
        !active(&runner.get(&peer.id).unwrap().status)
    });
    assert_eq!(runner.get(&peer.id).unwrap().status, "succeeded");
    assert_eq!(
        fs::read_to_string(sibling.join("peer.txt")).unwrap(),
        default_version
    );
    assert_eq!(runner.get(&first.id).unwrap().status, "running");

    if let Some(version) = &pinned {
        fs::write(project.join(".nvmrc"), version).unwrap();
    }
    set_script("second");
    let second = runner.restart(&db, &first.id, sink()).unwrap();
    assert_ne!(first.id, second.id);
    assert_eq!(runner.get(&first.id).unwrap().status, "stopped");
    wait_for(runner, &second.id, || {
        !active(&runner.get(&second.id).unwrap().status)
    });
    let failed = runner.get(&second.id).unwrap();
    assert_eq!(failed.status, "failed");
    assert_eq!(
        failed.exit_code,
        Some(7),
        "{}",
        runner.logs(&second.id, 4096).unwrap()
    );
    assert_eq!(
        &fs::read_to_string(project.join("second.txt")).unwrap(),
        expected
    );

    if pinned.is_some() {
        fs::remove_file(project.join(".nvmrc")).unwrap();
    }
    set_script("third");
    let third = runner.restart(&db, &second.id, sink()).unwrap();
    wait_for(runner, &third.id, || {
        !active(&runner.get(&third.id).unwrap().status)
    });
    let finished = runner.get(&third.id).unwrap();
    assert_eq!(finished.status, "succeeded");
    assert_eq!(finished.exit_code, Some(0));
    assert_eq!(
        fs::read_to_string(project.join("third.txt")).unwrap(),
        default_version
    );
    assert!(runner.list(None, true).unwrap().is_empty());
}
