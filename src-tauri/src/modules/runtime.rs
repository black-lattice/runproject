//! Resolve tools without sourcing a login shell or evaluating project configuration during scans.
use super::project_scanner;
mod launch;
pub(crate) mod node;
mod project;
pub use project::ProjectRuntime;
mod interactive;
pub use interactive::{shell_environment, ShellEnvironment};
pub use launch::pty_command;
use serde_json::{json, Value};
use std::{
    env,
    path::{Path, PathBuf},
    process::Command,
};

// Rust keeps canonical paths as run identities. Windows shells and .cmd
// launchers expect ordinary drive/UNC paths, even for those same directories.
pub(crate) fn shell_path(path: &Path) -> PathBuf {
    #[cfg(windows)]
    if let Some(value) = path.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        if let Some(share) = value.strip_prefix(r"UNC\") {
            return PathBuf::from(format!(r"\\{share}"));
        }
        if matches!(value.as_bytes(), [letter, b':', b'\\', ..] if letter.is_ascii_alphabetic()) {
            return PathBuf::from(value);
        }
    }
    path.to_path_buf()
}

#[derive(Default)]
pub struct Executables {
    pub bun: Option<PathBuf>,
    pub mise: Option<PathBuf>,
}

impl Executables {
    pub fn discover() -> Self {
        let mut dirs: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default()).collect();
        if let Some(root) = env::var_os("BUN_INSTALL") {
            dirs.push(PathBuf::from(root).join("bin"));
        }
        let home =
            env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
        if let Some(home) = &home {
            for dir in [".local/bin", ".bun/bin", ".cargo/bin"] {
                dirs.push(home.join(dir));
            }
        }
        #[cfg(unix)]
        dirs.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
        let find = |name: &str| {
            let file = format!("{name}{}", env::consts::EXE_SUFFIX);
            dirs.iter()
                .filter(|p| p.is_absolute())
                .map(|p| p.join(&file))
                .find(|p| executable(p))
        };
        let bun = find("bun").or_else(|| nvm_bun(home.as_deref()));
        Self {
            bun,
            mise: find("mise"),
        }
    }
}

fn executable(path: &Path) -> bool {
    let Ok(meta) = path.metadata() else {
        return false;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o111 == 0 {
            return false;
        }
    }
    meta.is_file()
}

// Finder launches don't inherit the user's shell PATH. Bun may be an npm global
// attached to the default nvm installation, even if no Node switch is requested.
fn nvm_bun(home: Option<&Path>) -> Option<PathBuf> {
    let root = env::var_os("NVM_DIR")
        .map(PathBuf::from)
        .or_else(|| Some(home?.join(".nvm")))?;
    let default = std::fs::read_to_string(root.join("alias/default")).unwrap_or_default();
    let prefix = default
        .trim()
        .trim_start_matches('v')
        .split('.')
        .collect::<Vec<_>>();
    let mut candidates = Vec::new();
    for dir in std::fs::read_dir(root.join("versions/node"))
        .ok()?
        .flatten()
    {
        let name = dir.file_name();
        let Some(version) = name.to_str().and_then(|s| s.strip_prefix('v')) else {
            continue;
        };
        let path = dir
            .path()
            .join("bin")
            .join(format!("bun{}", env::consts::EXE_SUFFIX));
        if executable(&path) {
            let parts = version.split('.').collect::<Vec<_>>();
            let numbers = parts
                .iter()
                .filter_map(|s| s.parse::<u32>().ok())
                .collect::<Vec<_>>();
            candidates.push((parts.starts_with(&prefix), numbers, path));
        }
    }
    candidates.into_iter().max().map(|(_, _, path)| path)
}

#[tauri::command]
pub async fn get_project_runtime(
    project_path: String,
    workspace_path: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let tools = project_scanner::detect_project_tools(
            Path::new(&project_path),
            workspace_path.as_deref().map(Path::new),
        );
        let installed = Executables::discover();
        json!({
            "packageManager": tools.package_manager,
            "nodeVersion": tools.node_version,
            "defaultNode": node::system().map(|node| node.describe()),
            "nodeInstallations": node::installed().iter().map(|node| node.describe()).collect::<Vec<_>>(),
            "miseConfig": tools.mise_config,
            "miseAvailable": installed.mise.is_some(),
            "bunAvailable": installed.bun.is_some(),
        })
    })
    .await
    .map_err(|e| e.to_string())
}

pub fn runtime_version<'a>(
    preference: &'a Value,
    project: &'a Value,
    auto_mise: bool,
    manager: &str,
) -> Option<&'a str> {
    match preference["nodeVersion"].as_str() {
        Some("system") => None,
        Some("auto" | "") | None => {
            if auto_mise {
                Some("mise")
            } else if manager == "bun" {
                None
            } else {
                project["nodeVersion"]
                    .as_str()
                    .filter(|v| !matches!(*v, "" | "system" | "auto" | "mise"))
                    .filter(|v| !project_scanner::is_node_range(v))
            }
        }
        version => version,
    }
}

const MISE_ENV: [(&str, &str); 4] = [
    ("MISE_AUTO_INSTALL", "false"),
    ("MISE_EXEC_AUTO_INSTALL", "false"),
    ("MISE_DEPS_AUTO", "false"),
    ("MISE_ACTIVATE_AGGRESSIVE", "true"),
];

// Without this check mise can fall back to a different version on PATH when
// auto-install is disabled. Run only on explicit launch, before stopping a restart.
pub fn check_mise(executable: &Path, cwd: &Path) -> Result<(), String> {
    let output = Command::new(executable)
        .current_dir(cwd)
        .envs(MISE_ENV)
        .args(["ls", "--missing", "--json"])
        .output()
        .map_err(|e| format!("无法检查 mise 项目环境: {e}"))?;
    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr);
        if error.contains("mise trust") {
            return Err(
                "mise 尚未信任项目配置。请检查配置内容，确认可信后在项目目录执行 mise trust。"
                    .into(),
            );
        }
        return Err(format!("无法读取 mise 项目配置: {}", error.trim()));
    }
    let missing: Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("无法读取 mise 工具版本: {e}"))?;
    check_missing(&missing)
}

fn check_missing(missing: &Value) -> Result<(), String> {
    let tools = missing.as_object().ok_or("无法识别 mise 工具列表")?;
    let mut required = vec![];
    for (name, entries) in tools {
        if !matches!(
            name.as_str(),
            "bun" | "node" | "nodejs" | "npm" | "pnpm" | "yarn"
        ) {
            continue;
        }
        for entry in entries.as_array().into_iter().flatten() {
            let version = entry["requested_version"]
                .as_str()
                .or(entry["version"].as_str())
                .unwrap_or("latest");
            required.push(format!("{name}@{version}"));
        }
    }
    if !required.is_empty() {
        return Err(format!(
            "mise 缺少 {}，请先在项目目录执行 mise install。",
            required.join("、")
        ));
    }
    Ok(())
}

pub fn quote(value: &str) -> String {
    #[cfg(windows)]
    {
        format!("'{}'", value.replace('\'', "''"))
    }
    #[cfg(not(windows))]
    {
        format!("'{}'", value.replace('\'', "'\\''"))
    }
}

fn validate_script(manager: &str, script: &str) -> Result<(), String> {
    if !matches!(manager, "npm" | "pnpm" | "yarn" | "bun") {
        return Err("不支持的包管理器".into());
    }
    if script.is_empty() || script.starts_with('-') || script.contains(['\0', '\n', '\r']) {
        return Err("脚本名称无效".into());
    }
    Ok(())
}

pub fn script_command(
    manager: &str,
    script: &str,
    version: Option<&str>,
    installed: &Executables,
) -> Result<String, String> {
    validate_script(manager, script)?;
    let mut command = format!("{manager} run {}", quote(script));
    if version == Some("mise") {
        let mise = installed
            .mise
            .as_deref()
            .ok_or("未找到 mise，请安装 mise 或选择其他项目环境。")?;
        let binary = quote(&mise.to_string_lossy());
        #[cfg(windows)]
        let env = MISE_ENV.map(|(k, v)| format!("$env:{k}='{v}';")).join(" ") + " &";
        #[cfg(not(windows))]
        let env = MISE_ENV.map(|(k, v)| format!("{k}={v}")).join(" ");
        command = format!("{env} {binary} exec -- {command}");
    } else if manager == "bun" && installed.bun.is_none() {
        return Err("未找到 Bun，请安装 Bun 或在项目中选择 mise 环境。".into());
    }
    // The project may supply Bun via mise itself. Keep the global Bun as a
    // fallback, including for child scripts that invoke bun again.
    if manager == "bun" {
        if let Some(dir) = installed.bun.as_deref().and_then(Path::parent) {
            let dir = quote(&dir.to_string_lossy());
            #[cfg(windows)]
            {
                command = format!("$env:Path += ';' + {dir}; {command}");
            }
            #[cfg(not(windows))]
            {
                command = format!("PATH=\"$PATH\":{dir} {command}");
            }
        }
    }
    match version {
        Some("mise" | "system" | "" | "auto") | None => Ok(command),
        Some(v) => {
            let selected = node::resolve(Some(v))?.ok_or("项目 Node 版本不可用")?;
            let dir = quote(&selected.bin.to_string_lossy());
            #[cfg(windows)]
            return Ok(format!("$env:Path = {dir} + ';' + $env:Path; {command}"));
            #[cfg(unix)]
            Ok(format!(r#"export PATH={dir}:"$PATH" && {command}"#))
        }
    }
}

#[cfg(test)]
mod tests;
