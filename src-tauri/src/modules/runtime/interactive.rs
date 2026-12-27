//! Read project preferences once for each new interactive PTY. Never switch the
//! parent process's Node version or mutate a terminal that is already running.
use super::*;

#[derive(Default)]
pub struct ShellEnvironment {
    pub bins: Vec<PathBuf>,
    pub nvm_bin: Option<PathBuf>,
    pub bun_fallback: Option<PathBuf>,
    pub vars: Vec<(String, String)>,
}

impl ShellEnvironment {
    pub fn has_paths(&self) -> bool {
        !self.bins.is_empty() || self.bun_fallback.is_some()
    }
}

pub fn shell_environment(database: &Path, cwd: &Path) -> Result<ShellEnvironment, String> {
    let mut result = ShellEnvironment::default();
    if !cwd.join("package.json").is_file() {
        return Ok(result);
    }
    let cwd = cwd.canonicalize().map_err(|e| e.to_string())?;
    let Some(ctx) = ProjectRuntime::load(database, &cwd)? else {
        return Ok(result);
    };
    match ctx.version.as_deref() {
        Some("mise") => {
            let mise = ctx
                .tools
                .mise
                .as_deref()
                .ok_or("未找到 mise，请安装 mise 或切换项目环境。")?;
            check_mise(mise, &cwd)?;
            let output = Command::new(mise)
                .current_dir(&cwd)
                .envs(MISE_ENV)
                .args(["env", "--json"])
                .output()
                .map_err(|e| format!("无法加载 mise 项目环境: {e}"))?;
            if !output.status.success() {
                return Err(format!(
                    "无法加载 mise 项目环境: {}",
                    String::from_utf8_lossy(&output.stderr).trim()
                ));
            }
            let vars: std::collections::HashMap<String, String> =
                serde_json::from_slice(&output.stdout)
                    .map_err(|e| format!("无法解析 mise 项目环境: {e}"))?;
            let inherited = env::var_os("PATH").unwrap_or_default();
            for (name, value) in vars {
                if name.eq_ignore_ascii_case("PATH") {
                    // The app may itself have been started under the requested mise version.
                    // Keep its tool path ahead of any later defaults loaded by the login shell.
                    let data = env::var_os("MISE_DATA_DIR").map(PathBuf::from).or_else(|| {
                        env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share/mise"))
                    });
                    result.bins.extend(env::split_paths(&value).filter(|dir| {
                        dir.is_absolute()
                            && (data.as_ref().is_some_and(|d| dir.starts_with(d))
                                || !env::split_paths(&inherited).any(|d| d == *dir))
                    }));
                } else {
                    result.vars.push((name, value));
                }
            }
        }
        Some(version) => {
            #[cfg(unix)]
            {
                result.nvm_bin = launch::nvm_bin(version)?;
            }
            #[cfg(windows)]
            if let Some(root) = env::var_os("NVM_HOME") {
                let number = version.trim_start_matches('v');
                if number.chars().all(|c| c.is_ascii_digit() || c == '.') {
                    let bin = PathBuf::from(root).join(format!("v{number}"));
                    if executable(&bin.join("node.exe")) {
                        result.nvm_bin = Some(bin);
                    }
                }
            }
            let bin = match &result.nvm_bin {
                Some(bin) => bin.clone(),
                None => fnm_bin(version)?,
            };
            result.bins.push(bin);
        }
        None => {}
    }
    if ctx.manager()? == "bun" {
        // A Bun installed via npm can share its directory with another Node.
        // Append it after the normal PATH so the project keeps its Node.
        if let Some(bin) = ctx.tools.bun.as_deref().and_then(Path::parent) {
            if !result
                .bins
                .iter()
                .any(|dir| executable(&dir.join(format!("bun{}", env::consts::EXE_SUFFIX))))
            {
                result.bun_fallback = Some(bin.to_owned());
            }
        }
    }
    Ok(result)
}

fn fnm_bin(version: &str) -> Result<PathBuf, String> {
    let missing = || format!("未找到项目所需的 Node {version}，请先安装或切换项目环境。");
    let output = Command::new("fnm")
        .args(["exec", "--using", version, "node", "-p", "process.execPath"])
        .output()
        .map_err(|_| missing())?;
    let node = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
    if !output.status.success() || !node.is_absolute() || !executable(&node) {
        return Err(missing());
    }
    node.parent().map(Path::to_owned).ok_or_else(missing)
}
