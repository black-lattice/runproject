use super::*;

#[test]
fn project_runtime_respects_pins_and_skips_implicit_node_for_bun() {
    let project = json!({"nodeVersion": "22"});
    for manager in ["npm", "yarn", "pnpm", "bun"] {
        assert_eq!(
            runtime_version(&Value::Null, &project, true, manager),
            Some("mise")
        );
        for (choice, expected) in [("system", None), ("mise", Some("mise")), ("20", Some("20"))] {
            let preference = json!({"nodeVersion": choice});
            assert_eq!(
                runtime_version(&preference, &project, true, manager),
                expected
            );
            assert_eq!(
                runtime_version(&preference, &project, false, manager),
                expected
            );
        }
        let expected = (manager != "bun").then_some("22");
        assert_eq!(
            runtime_version(&Value::Null, &project, false, manager),
            expected
        );
    }
}

#[test]
fn mise_can_supply_bun_and_never_turns_script_names_into_install_commands() {
    let mut installed = Executables::default();
    assert!(script_command("bun", "dev", None, &installed)
        .unwrap_err()
        .contains("Bun"));
    assert!(script_command("pnpm", "dev", Some("mise"), &installed)
        .unwrap_err()
        .contains("mise"));
    installed.mise = Some("/tools with spaces/mise".into());
    for manager in ["npm", "pnpm", "yarn", "bun"] {
        let command = script_command(manager, "install", Some("mise"), &installed).unwrap();
        assert!(command.ends_with(&format!(
            "'/tools with spaces/mise' exec -- {manager} run 'install'"
        )));
        assert!(command.contains("MISE_EXEC_AUTO_INSTALL"));
        assert!(command.contains("MISE_AUTO_INSTALL"));
        assert!(!command.contains("nvm"));
        for bad in ["", "--help", "test\nrun", "test\r", "bad\0script"] {
            assert!(script_command(manager, bad, Some("mise"), &installed).is_err());
        }
    }
}

#[test]
fn missing_javascript_tools_block_mise_fallback_to_system_versions() {
    let missing = json!({
        "node": [{"version":"22.8.1", "requested_version":"22"}],
        "bun": [{"version":"1.2.3"}],
        "ruby":[{"version":"3.3"}],
    });
    let error = check_missing(&missing).unwrap_err();
    assert!(error.contains("node@22"));
    assert!(error.contains("bun@1.2.3"));
    assert!(!error.contains("ruby"));
    assert!(check_missing(&json!({"ruby":[{"version":"3.3"}]})).is_ok());
    assert!(check_missing(&json!({})).is_ok());
}

#[test]
fn managed_scripts_pass_literal_arguments_without_shell_syntax() {
    let tools = Executables {
        bun: Some("/tools with spaces/bin/bun".into()),
        mise: Some("/installed/bin/mise".into()),
    };
    let script = "dev:test 'quotes' $HOME; echo";
    let bun = pty_command("bun", script, None, &tools).unwrap();
    let mise = pty_command("bun", script, Some("mise"), &tools).unwrap();
    let argv = |cmd: &portable_pty::CommandBuilder| {
        cmd.get_argv()
            .iter()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(argv(&bun), ["/tools with spaces/bin/bun", "run", script]);
    assert_eq!(
        argv(&mise),
        ["/installed/bin/mise", "exec", "--", "bun", "run", script]
    );
    for (name, value) in MISE_ENV {
        assert_eq!(mise.get_env(name), Some(std::ffi::OsStr::new(value)));
    }
    assert!(pty_command("npm;test", "dev", None, &tools).is_err());
    assert!(pty_command("bun", "--version", None, &tools).is_err());
}

#[test]
fn engine_ranges_are_not_nvm_switch_arguments_for_cached_workspaces() {
    for value in [">=18", "20.x", "^18.5.0 || >=20", "*"] {
        assert_eq!(
            runtime_version(&Value::Null, &json!({"nodeVersion": value}), false, "npm"),
            None
        );
    }
    for value in ["lts/*", "v20.19.4", "22"] {
        assert_eq!(
            runtime_version(&Value::Null, &json!({"nodeVersion": value}), false, "pnpm"),
            Some(value)
        );
    }
}

#[test]
fn nvm_windows_and_fnm_short_versions_resolve_to_isolated_bins() {
    let fixture = tempfile::tempdir().unwrap();
    let node = |source, number: &str| node::Node {
        source,
        version: Some(number.to_string()),
        bin: fixture.path().join(source).join(number),
    };
    let resolve = |pin| {
        node::matching(
            vec![
                node("fnm", "v20.2.5"),
                node("nvm-windows", "v22.9.1"),
                node("nvm-windows", "v22.10.1"),
                node("fnm", "v20.19.4"),
                node("fnm", "v22.10.1"),
            ],
            pin,
        )
    };
    let original = env::var_os("PATH");
    std::thread::scope(|scope| {
        let one = scope.spawn(|| resolve("22").unwrap());
        let two = scope.spawn(|| resolve("v20.19").unwrap());
        assert_eq!(
            one.join().unwrap().bin,
            fixture.path().join("nvm-windows/v22.10.1")
        );
        assert_eq!(two.join().unwrap().bin, fixture.path().join("fnm/v20.19.4"));
    });
    assert_eq!(
        resolve("22.9.1").unwrap().version.as_deref(),
        Some("v22.9.1")
    );
    assert!(resolve("2").is_none());
    assert!(resolve("22.10.12").is_none());
    assert!(resolve("22.x").is_none());
    assert_eq!(env::var_os("PATH"), original);
}

#[cfg(unix)]
#[test]
fn source_paths_preserve_aliases_and_resolve_the_requested_preferences() {
    use crate::storage;
    use std::{fs, os::unix::fs::symlink};
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().canonicalize().unwrap();
    let project = root.join("real");
    let alias = root.join("alias");
    fs::create_dir(&project).unwrap();
    fs::write(project.join("package.json"), "{}").unwrap();
    symlink(&project, &alias).unwrap();
    let db = root.join("test.db");
    let connection = storage::open_database_path(&db).unwrap();
    storage::write_projects(&connection, &json!({
        "workspaces": [
            {"path":root, "projects":[{"path":project,"name":"real"}, {"path":alias,"name":"alias"}]},
            {"path":alias, "projects":[{"path":alias,"name":"alias"}]}
        ],
        "preferences": {
            format!("real_{}",project.display()):{"nodeVersion":"20"},
            format!("alias_{}",alias.display()):{"nodeVersion":"22"}
        }
    })).unwrap();
    for (source, expected) in [(&alias, "22"), (&project, "20")] {
        let ctx = ProjectRuntime::load(&db, source).unwrap().unwrap();
        assert_eq!(ctx.project["path"], json!(project));
        assert_eq!(ctx.project["sourcePath"], json!(source));
        assert_eq!(ctx.project["sourcePaths"], json!([project, alias]));
        assert_eq!(ctx.version.as_deref(), Some(expected));
    }
}

#[test]
#[cfg(windows)]
fn shell_paths_keep_normal_drives_and_unc_shares_usable_by_cmd() {
    for (canonical, expected) in [
        (r"\\?\C:\Node Files\bin", r"C:\Node Files\bin"),
        (r"\\?\UNC\server\share\bin", r"\\server\share\bin"),
        (r"D:\plain", r"D:\plain"),
    ] {
        assert_eq!(shell_path(Path::new(canonical)), Path::new(expected));
    }
}
