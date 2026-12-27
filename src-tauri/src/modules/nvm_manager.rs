use super::runtime::node;
use std::{path::PathBuf, process::Command};

fn manager() -> Option<&'static str> {
    #[cfg(unix)]
    if node::nvm_root().is_some_and(|root| root.join("nvm.sh").is_file()) {
        return Some("nvm");
    }
    #[cfg(windows)]
    if node::nvm_root().is_some_and(|root| root.join("nvm.exe").is_file()) {
        return Some("nvm-windows");
    }
    if fnm_executable().is_some() {
        return Some("fnm");
    }
    None
}

fn fnm_executable() -> Option<PathBuf> {
    #[allow(unused_mut)]
    let mut dirs = node::inherited_dirs();
    #[cfg(unix)]
    dirs.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    dirs.into_iter()
        .map(|p| p.join(format!("fnm{}", std::env::consts::EXE_SUFFIX)))
        .find(|path| path.is_file())
}

// nvm list includes names of versions that are only remote aliases. Enumerate
// the same local installations used for actual launches and short-version pins.
pub fn get_nvm_status() -> Result<serde_json::Value, String> {
    let installed = node::installed_versions();
    let name = installed
        .first()
        .map(|(_, source)| *source)
        .or_else(manager);
    let mut versions = installed.into_iter().map(|(v, _)| v).collect::<Vec<_>>();
    versions.sort_by_cached_key(|v| node::version_parts(v));
    versions.dedup();
    Ok(serde_json::json!({
        "available": name.is_some(),
        "manager": name.unwrap_or("unknown"),
        "installed_versions": versions
    }))
}

// Installation is an explicit UI action. It must not run fnm default or nvm
// use, which would change the environment of unrelated projects on Windows.
pub fn ensure_node_version(version: String) -> Result<String, String> {
    let parts = node::version_parts(&version).ok_or("Node 版本号无效")?;
    if node::installed_versions()
        .iter()
        .any(|(v, _)| node::version_parts(v).is_some_and(|v| v.starts_with(&parts)))
    {
        return Ok(format!("Node {version} 已安装"));
    }
    let number = version.trim_start_matches('v');
    let mut command = match manager() {
        Some("nvm") => {
            let mut cmd = Command::new("/bin/bash");
            cmd.env("NVM_DIR", node::nvm_root().ok_or("找不到 nvm 目录")?)
                .args([
                    "-c",
                    r#"source "$NVM_DIR/nvm.sh" --no-use && nvm install "$1""#,
                    "runproject",
                    number,
                ]);
            cmd
        }
        Some("nvm-windows") => {
            let mut cmd = Command::new(node::nvm_root().ok_or("找不到 nvm 目录")?.join("nvm.exe"));
            cmd.args(["install", number]);
            cmd
        }
        Some("fnm") => {
            let mut cmd = Command::new(fnm_executable().ok_or("未找到 fnm")?);
            cmd.args(["install", number]);
            cmd
        }
        _ => return Err("未检测到可用的 Node 版本管理器 (nvm 或 fnm)".into()),
    };
    let output = command
        .output()
        .map_err(|error| format!("执行命令失败: {error}"))?;
    if !output.status.success() {
        return Err(format!(
            "安装 Node 失败: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    Ok(format!("Node {version} 已安装"))
}

pub fn switch_to_highest_version(versions: Vec<String>) -> Result<String, String> {
    let version = versions
        .into_iter()
        .filter_map(|v| Some((node::version_parts(&v)?, v)))
        .max()
        .ok_or("没有找到可用的 Node 版本")?
        .1;
    ensure_node_version(version)
}

pub(crate) fn lookup_node(version: &str) -> Option<(PathBuf, &'static str)> {
    // Named aliases and custom layouts are resolved by the installed manager.
    // Never call `nvm use` or change fnm's default on behalf of a project.
    #[cfg(unix)]
    if node::version_parts(version).is_none() {
        if let Some(root) = node::nvm_root().filter(|dir| dir.join("nvm.sh").is_file()) {
            let mut command = Command::new("/bin/bash");
            command.env("NVM_DIR", root).args([
                "-c",
                r#"source "$NVM_DIR/nvm.sh" --no-use && nvm which "$1""#,
                "runproject",
                version,
            ]);
            if let Some(path) = query(command) {
                return Some((path, "nvm"));
            }
        }
    }
    if let Some(fnm) = fnm_executable() {
        let mut command = Command::new(fnm);
        command.args(["exec", "--using", version, "node", "-p", "process.execPath"]);
        if let Some(path) = query(command) {
            return Some((path, "fnm"));
        }
    }
    None
}

// A version lookup should return one line immediately. Don't leave the run
// or restart waiting on a manager that's prompting or attempting to download.
fn query(mut command: Command) -> Option<PathBuf> {
    use std::{
        process::Stdio,
        time::{Duration, Instant},
    };
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) => return None,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(10)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let output = child.wait_with_output().ok()?;
    let path = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
    path.is_absolute().then_some(path)
}
