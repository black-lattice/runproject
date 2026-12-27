use super::*;

impl Fixture {
    fn prepare(&self) -> Result<(Value, Value, String), String> {
        ScriptRunner::prepare_start(&self.database, self.project.to_str().unwrap(), "dev")?
            .for_kitty()
    }
    fn set_preferences(&self, preferences: Value) {
        let db = storage::open_database_path(&self.database).unwrap();
        let mut data = storage::read_projects(&db).unwrap()["data"].take();
        data["preferences"] = preferences;
        storage::write_projects(&db, &data).unwrap();
    }
}

#[test]
fn launch_rereads_project_tools_and_respects_cleared_legacy_overrides() {
    let fixture = Fixture::new();
    let key = format!("restart-fixture_{}", fixture.project.display());
    let old_key = format!("@test/old_{}", fixture.project.display());
    let file = fixture.project.join("package.json");
    let manifest = r#"{"name":"@test/old","scripts":{"dev":"echo test"}}"#;
    std::fs::write(&file, manifest).unwrap();
    std::fs::write(fixture.root.join("yarn.lock"), "").unwrap();
    assert_eq!(fixture.prepare().unwrap().2, "yarn run 'dev'");
    fixture.set_preferences(json!({&old_key:{"packageManager":"pnpm","nodeVersion":"system"}}));
    assert_eq!(fixture.prepare().unwrap().2, "pnpm run 'dev'");
    fixture.set_preferences(json!({
        &key: {"editor":"code"},
        &old_key: {"packageManager":"pnpm","nodeVersion":"mise"}
    }));
    assert_eq!(fixture.prepare().unwrap().2, "yarn run 'dev'");
    std::fs::write(fixture.project.join("package-lock.json"), "{}").unwrap();
    assert_eq!(fixture.prepare().unwrap().2, "npm run 'dev'");
    fixture.set_preferences(json!({&key: {"packageManager":"invalid"}}));
    assert!(fixture.prepare().is_err());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), manifest);
}

// Run explicitly with isolated mise config/data/state dirs and a local Bun installation.
#[test]
#[ignore = "requires real Bun and an isolated mise environment"]
fn managed_script_uses_bun_with_and_without_mise() {
    let fixture = Fixture::new();
    let key = format!("restart-fixture_{}", fixture.project.display());
    fixture.script("bun run smoke.js");
    std::fs::write(fixture.project.join("smoke.js"),
        "console.log('RP_BUN', Bun.version, process.env.RP_SMOKE || 'direct'); if (!process.env.RP_SMOKE) setInterval(() => {}, 1000)").unwrap();
    fixture.set_preferences(json!({&key: {"packageManager":"bun"}}));
    let direct = fixture.start();
    assert_eq!(direct.project["packageManager"], "bun");
    fixture.wait_log(&direct.id, "direct");
    let config = fixture.root.join("mise.toml");
    std::fs::write(&config, "[tools]\nbun = '0.0.0'\n").unwrap();
    let restart = || {
        fixture
            .runner
            .restart(&fixture.database, &direct.id, Arc::new(|_, _| {}))
    };
    let error = restart().unwrap_err();
    assert!(error.contains("bun@0.0.0"), "{error}");
    assert_eq!(fixture.runner.get(&direct.id).unwrap().status, "running");

    fixture.set_preferences(json!({}));
    std::fs::write(fixture.root.join("bun.lock"), "").unwrap();
    std::fs::write(&config, "[env]\nRP_SMOKE = 'from-mise'\n").unwrap();
    let restarted = restart().unwrap();
    assert_eq!(restarted.project["miseConfig"], "mise.toml");
    assert_eq!(restarted.project["packageManager"], "bun");
    fixture.wait_log(&restarted.id, "from-mise");
    for id in [&direct.id, &restarted.id] {
        println!("{}", fixture.runner.logs(id, 16000).unwrap()["output"]);
    }
    for _ in 0..100 {
        if !active(&fixture.runner.get(&restarted.id).unwrap().status) {
            break;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    assert_eq!(
        fixture.runner.get(&restarted.id).unwrap().exit_code,
        Some(0)
    );
}

#[test]
#[ignore = "requires pnpm and an nvm version specified by RUNPROJECT_TEST_NODE"]
fn pnpm_uses_project_node_once_per_launch_and_restart() {
    let fixture = Fixture::new();
    let version = std::env::var("RUNPROJECT_TEST_NODE").unwrap();
    let key = format!("restart-fixture_{}", fixture.project.display());
    fixture.set_preferences(json!({&key: {"packageManager":"pnpm","nodeVersion":version}}));
    std::fs::write(
        fixture.project.join("test.cjs"),
        r#"
        require("node:fs").appendFileSync("launches", process.version + "\n");
        console.log("NODE_ACTUAL",process.version);
        setInterval(() => {},1000);
    "#,
    )
    .unwrap();
    fixture.script("node test.cjs");
    let (_, _, cmd) =
        ScriptRunner::prepare_start(&fixture.database, fixture.project.to_str().unwrap(), "dev")
            .unwrap()
            .for_terminal()
            .unwrap();
    let argv = cmd.get_argv();
    println!("argv = {argv:?}");
    assert!(Path::new(&argv[0]).ends_with("pnpm"));
    assert_eq!(argv[1..], ["run", "dev"]);
    let start = std::time::Instant::now();
    let first = fixture.start();
    fixture.wait_log(&first.id, "NODE_ACTUAL");
    println!("first output after {:?}", start.elapsed());
    assert_eq!(fixture.start().id, first.id);
    let restart = || {
        fixture
            .runner
            .restart(&fixture.database, &first.id, Arc::new(|_, _| {}))
            .unwrap()
    };
    let second = restart();
    fixture.wait_log(&second.id, "NODE_ACTUAL");
    assert_eq!(restart().id, second.id);
    for id in [&first.id, &second.id] {
        let logs = fixture.runner.logs(id, 16000).unwrap();
        let output = logs["output"].as_str().unwrap();
        println!("{output}");
        assert!(!output.contains("Now using node"));
        assert_eq!(output.matches("NODE_ACTUAL").count(), 1);
    }
    let launches = std::fs::read_to_string(fixture.project.join("launches")).unwrap();
    assert_eq!(launches.lines().collect::<Vec<_>>(), [version.as_str(); 2]);
}
