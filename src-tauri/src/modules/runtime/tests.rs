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
