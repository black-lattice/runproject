//! Managed PTYs can launch a program with argv and an environment directly.
//! Keep shell evaluation for managers that actually need it (e.g. Windows .cmd).
use super::*;
use portable_pty::CommandBuilder;

#[cfg(unix)]
pub(super) fn nvm_bin(version: &str) -> Result<Option<PathBuf>, String> {
    let Some(root) = env::var_os("NVM_DIR")
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|h| PathBuf::from(h).join(".nvm")))
        .filter(|dir| dir.is_absolute() && dir.join("nvm.sh").is_file())
    else {
        return Ok(None);
    };

    // Exact pins need no subprocess. Let nvm itself resolve partial versions and aliases.
    let number = version.trim_start_matches('v');
    if number.split('.').count() == 3
        && number
            .split('.')
            .all(|v| !v.is_empty() && v.bytes().all(|c| c.is_ascii_digit()))
    {
        let dir = root
            .join("versions/node")
            .join(format!("v{number}"))
            .join("bin");
        if executable(&dir.join("node")) {
            return Ok(Some(dir));
        }
    }
    let result = Command::new("/bin/bash")
        .env("NVM_DIR", root)
        .args([
            "-c",
            r#"source "$NVM_DIR/nvm.sh" --no-use && nvm which "$1""#,
            "runproject",
            version,
        ])
        .output()
        .map_err(|e| format!("无法查询 Node 版本: {e}"))?;
    let node = PathBuf::from(String::from_utf8_lossy(&result.stdout).trim());
    if !result.status.success() || !node.is_absolute() || !executable(&node) {
        return Err(format!(
            "nvm 找不到 Node {version}，请先安装或切换运行环境。"
        ));
    }
    Ok(node.parent().map(Path::to_owned))
}

#[cfg(unix)]
fn find_in_path(dirs: &[PathBuf], program: &str) -> Option<PathBuf> {
    // portable-pty resolves relative program names against the project first.
    // Pass an absolute path so a file named npm in the project cannot win.
    dirs.iter()
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(program))
        .find(|p| executable(p))
}

pub fn pty_command(
    manager: &str,
    script: &str,
    version: Option<&str>,
    installed: &Executables,
) -> Result<CommandBuilder, String> {
    validate_script(manager, script)?;
    let mut dirs: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|p| p.is_absolute())
        .collect();
    #[cfg(unix)]
    {
        if let Some(home) = env::var_os("PNPM_HOME") {
            dirs.push(home.into());
        }
        dirs.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    }
    if manager == "bun" {
        if let Some(bin) = installed.bun.as_deref().and_then(Path::parent) {
            dirs.push(bin.to_owned());
        } else if version != Some("mise") {
            return Err("未找到 Bun，请安装 Bun 或在项目中选择 mise 环境。".into());
        }
    }
    let mut cmd = if version == Some("mise") {
        let mut cmd = CommandBuilder::new(
            installed
                .mise
                .as_deref()
                .ok_or("未找到 mise，请安装 mise 或选择其他项目环境。")?,
        );
        cmd.args(["exec", "--", manager]);
        for (name, value) in MISE_ENV {
            cmd.env(name, value);
        }
        cmd
    } else {
        #[cfg(unix)]
        {
            let node_bin = match version {
                None | Some("system" | "" | "auto") => None,
                Some(v) => match nvm_bin(v)? {
                    Some(dir) => {
                        dirs.insert(0, dir.clone());
                        Some(dir)
                    }
                    None => return shell_command(manager, script, version, installed),
                },
            };
            let program = if manager == "bun" {
                installed.bun.clone()
            } else {
                find_in_path(&dirs, manager)
            };
            let Some(program) = program else {
                return shell_command(manager, script, version, installed);
            };
            if manager != "bun" && node_bin.is_none() && find_in_path(&dirs, "node").is_none() {
                return shell_command(manager, script, version, installed);
            }
            let mut cmd = CommandBuilder::new(program);
            if let Some(bin) = node_bin {
                cmd.env("NVM_BIN", &bin);
                if let Some(root) = bin.parent() {
                    cmd.env("NVM_INC", root.join("include/node"));
                }
            }
            cmd
        }
        #[cfg(windows)]
        {
            if manager != "bun" || version.is_some() {
                return shell_command(manager, script, version, installed);
            }
            CommandBuilder::new(installed.bun.as_deref().unwrap())
        }
    };
    cmd.env("PATH", env::join_paths(dirs).map_err(|e| e.to_string())?);
    cmd.args(["run", script]);
    Ok(cmd)
}

fn shell_command(
    manager: &str,
    script: &str,
    version: Option<&str>,
    installed: &Executables,
) -> Result<CommandBuilder, String> {
    let line = script_command(manager, script, version, installed)?;
    #[cfg(windows)]
    {
        let mut cmd = CommandBuilder::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-Command",
            &format!("{line}; exit $LASTEXITCODE"),
        ]);
        Ok(cmd)
    }
    #[cfg(unix)]
    {
        let mut cmd = CommandBuilder::new(if cfg!(target_os = "macos") {
            "/bin/zsh"
        } else {
            "/bin/bash"
        });
        cmd.args(["-lc", &line]);
        Ok(cmd)
    }
}
