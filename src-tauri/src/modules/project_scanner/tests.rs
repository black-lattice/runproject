use super::*;

#[test]
fn default_import_matches_direct_folders_including_native_projects() {
    let root =
        std::env::temp_dir().join(format!("runproject-folder-scan-{}", uuid::Uuid::new_v4()));
    for path in [
        "MouseGesture",
        "ImageToolDemo/examples/web",
        "FastTab-React",
        "notes",
        "vendor/ignored",
        "node_modules/ignored",
        ".cache/ignored",
    ] {
        fs::create_dir_all(root.join(path)).unwrap();
    }
    fs::write(root.join("MouseGesture/Package.swift"), "// swift package").unwrap();
    fs::write(
        root.join("ImageToolDemo/examples/web/package.json"),
        r#"{"name":"nested-demo"}"#,
    )
    .unwrap();
    fs::write(
        root.join("FastTab-React/package.json"),
        r#"{"name":"fasttab-react","scripts":{"dev":"vite"}}"#,
    )
    .unwrap();
    let projects = scan_workspace(root.to_str().unwrap()).unwrap();
    let names: Vec<_> = projects.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(
        names,
        vec!["FastTab-React", "ImageToolDemo", "MouseGesture", "notes"]
    );
    assert_eq!(projects[0].commands[0].script, "vite");
    assert!(projects[2].commands.is_empty());
    assert!(projects[2].package_manager.is_empty());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn reads_node_metadata_only_for_direct_projects() {
    let root = std::env::temp_dir().join(format!("runproject-node-scan-{}", uuid::Uuid::new_v4()));
    let direct = root.join("service");
    let nested = direct.join("artifacts/releases/2");
    fs::create_dir_all(&nested).unwrap();
    fs::write(root.join("pnpm-lock.yaml"), "").unwrap();
    fs::write(root.join(".nvmrc"), "22\n").unwrap();
    fs::write(direct.join("package.json"), r#"{"name":"service"}"#).unwrap();
    fs::write(nested.join("package.json"), r#"{"name":"release"}"#).unwrap();

    let projects = scan_workspace(root.to_str().unwrap()).unwrap();
    assert_eq!(projects.len(), 1);
    assert_eq!(projects[0].name, "service");
    assert_eq!(projects[0].package_manager, "pnpm");
    assert_eq!(projects[0].node_version.as_deref(), Some("22"));

    let single_project = scan_workspace(direct.to_str().unwrap()).unwrap();
    assert_eq!(single_project.len(), 1);
    assert_eq!(single_project[0].path, direct.to_str().unwrap());

    fs::remove_dir_all(root).unwrap();
}

#[test]
fn bun_locks_and_explicit_package_managers_are_recognized() {
    let root = std::env::temp_dir().join(format!("runproject-bun-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&root).unwrap();
    let manifest = root.join("package.json");
    fs::write(&manifest, "{}").unwrap();
    let scan = || scan_workspace(root.to_str().unwrap()).unwrap().remove(0);
    for lock in ["bun.lock", "bun.lockb"] {
        fs::write(root.join(lock), "").unwrap();
        assert_eq!(scan().package_manager, "bun");
        fs::remove_file(root.join(lock)).unwrap();
    }

    fs::write(root.join("pnpm-lock.yaml"), "").unwrap();
    fs::write(
        &manifest,
        r#"{"packageManager":"bun@1.2.0","scripts":{"dev":"vite"}}"#,
    )
    .unwrap();
    let project = scan();
    assert_eq!(project.package_manager, "bun");
    assert_eq!(project.commands[0].name, "dev");
    fs::write(root.join("bun.lock"), "").unwrap();
    fs::write(&manifest, r#"{"packageManager":"yarn@4.0.0"}"#).unwrap();
    assert_eq!(scan().package_manager, "yarn");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn mise_configs_and_relevant_tool_versions_are_reported_as_optional_metadata() {
    let root = std::env::temp_dir().join(format!("runproject-mise-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(root.join(".config/mise")).unwrap();
    fs::write(root.join("package.json"), "{}").unwrap();
    let scan =
        || serde_json::to_value(scan_workspace(root.to_str().unwrap()).unwrap().remove(0)).unwrap();
    fs::write(
        root.join(".tool-versions"),
        "# bun 1\npnpm 9\npython 3.12\nnode # empty\nnodejs-test 2\n",
    )
    .unwrap();
    let legacy = scan();
    assert!(legacy.get("miseConfig").is_none());
    serde_json::from_value::<Project>(legacy).unwrap();
    for tool in ["node", "nodejs", "bun"] {
        fs::write(
            root.join(".tool-versions"),
            format!("ruby 3\n  {tool}\tlatest # comment\n"),
        )
        .unwrap();
        assert_eq!(scan()["miseConfig"], ".tool-versions");
    }
    for config in [
        ".config/mise/config.toml",
        ".config/mise.toml",
        "mise.toml",
        ".mise.toml",
        "mise.local.toml",
        ".mise.local.toml",
    ] {
        fs::write(root.join(config), "[tools]\nbun = 'latest'\n").unwrap();
        assert_eq!(scan()["miseConfig"], config);
        fs::remove_file(root.join(config)).unwrap();
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn refresh_and_launch_detect_changes_within_the_same_workspace_as_import() {
    let root = std::env::temp_dir().join(format!("runproject-inherit-{}", uuid::Uuid::new_v4()));
    let service = root.join("service");
    fs::create_dir_all(&service).unwrap();
    fs::create_dir_all(root.join("native")).unwrap();
    fs::write(service.join("package.json"), "{}").unwrap();
    fs::write(root.join("bun.lock"), "").unwrap();
    fs::write(root.join("mise.toml"), "[tools]\nbun = '1.2'").unwrap();
    fs::write(root.join(".nvmrc"), "22\n").unwrap();

    let workspace = root.to_str().unwrap();
    let project = service.to_str().unwrap();
    let imported = scan_workspace(workspace).unwrap();
    assert!(imported[0].mise_config.is_none());
    assert!(imported[0].package_manager.is_empty());
    assert_eq!(imported[1].package_manager, "bun");
    assert_eq!(imported[1].mise_config.as_deref(), Some("mise.toml"));

    let refreshed = scan_project(project, Some(workspace)).unwrap();
    assert_eq!(refreshed.package_manager, imported[1].package_manager);
    assert_eq!(refreshed.mise_config, imported[1].mise_config);
    assert_eq!(refreshed.node_version, imported[1].node_version);
    for boundary in [None, Some(project), Some(""), root.join("native").to_str()] {
        let standalone = scan_project(project, boundary).unwrap();
        assert_eq!(standalone.package_manager, "npm");
        assert!(standalone.mise_config.is_none());
        assert!(standalone.node_version.is_none());
    }

    fs::write(service.join("yarn.lock"), "").unwrap();
    fs::write(service.join(".mise.local.toml"), "").unwrap();
    let tools = detect_project_tools(&service, Some(&root));
    assert_eq!(tools.package_manager, "yarn");
    assert_eq!(tools.mise_config.as_deref(), Some(".mise.local.toml"));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn engine_range_does_not_mask_an_inherited_nvmrc() {
    let root = std::env::temp_dir().join(format!("runproject-node-{}", uuid::Uuid::new_v4()));
    let dir = root.join("app");
    fs::create_dir_all(&dir).unwrap();
    fs::write(root.join(".nvmrc"), "22").unwrap();
    let manifest = dir.join("package.json");
    fs::write(&manifest, r#"{"engines":{"node":">=18"}}"#).unwrap();
    assert_eq!(
        detect_node_version_within(&dir, &root).as_deref(),
        Some("22")
    );
    fs::write(&manifest, r#"{"engines":{"node":"20.19.4"}}"#).unwrap();
    assert_eq!(
        detect_node_version_within(&dir, &root).as_deref(),
        Some("20.19.4")
    );
    fs::remove_dir_all(root).unwrap();
}
