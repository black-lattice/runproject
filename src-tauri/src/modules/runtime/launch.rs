//! Resolve the same executable search order for a project shell and its
//! managed scripts. Apply it to each PTY only, never to the desktop process.
use super::*;
use portable_pty::CommandBuilder;

fn find_in_path(dirs: &[PathBuf], program: &str) -> Option<PathBuf> {
    #[cfg(windows)]
    let suffixes = [".exe", ".cmd", ".bat"];
    #[cfg(unix)]
    let suffixes = [""];
    dirs.iter()
        .filter(|dir| dir.is_absolute())
        .flat_map(|dir| suffixes.map(|suffix| dir.join(format!("{program}{suffix}"))))
        .find(|p| executable(p))
}

pub(super) struct LaunchPaths {
    pub bins: Vec<PathBuf>,
    pub nvm_bin: Option<PathBuf>,
    pub program: Option<PathBuf>,
}

fn search_dirs() -> Vec<PathBuf> {
    let mut dirs = node::inherited_dirs();
    if let Some(home) = env::var_os("PNPM_HOME") {
        dirs.push(home.into());
    }
    #[cfg(unix)]
    {
        if let Some(home) = env::var_os("HOME") {
            for path in ["Library/pnpm", ".local/share/pnpm", ".local/bin"] {
                dirs.push(PathBuf::from(&home).join(path));
            }
        }
        dirs.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    }
    dirs
}

pub(super) fn paths(
    manager: &str,
    version: Option<&str>,
    tools: &Executables,
) -> Result<LaunchPaths, String> {
    let mut bins = Vec::new();
    let mut nvm_bin = None;
    if manager != "bun" || version.is_some() {
        if let Some(node) = node::resolve(version)? {
            if matches!(node.source, "nvm" | "nvm-windows") {
                nvm_bin = Some(node.bin.clone());
            }
            bins.push(node.bin);
        }
    }
    let program = if manager == "bun" {
        // Appending the Bun fallback lets npm-installed Bun coexist with
        // a different project's preferred Node, including in child scripts.
        tools.bun.clone()
    } else {
        let mut dirs = bins.clone();
        dirs.extend(search_dirs());
        // A GUI launch may need a globally installed pnpm/yarn from the
        // default Node installation, even when this project pins another Node.
        let program = find_in_path(&dirs, manager).or_else(|| {
            version?;
            find_in_path(&[node::system()?.bin], manager)
        });
        if let Some(dir) = program.as_deref().and_then(Path::parent) {
            if !bins.iter().any(|p| p == dir) {
                bins.push(dir.to_path_buf());
            }
        }
        program
    };
    Ok(LaunchPaths {
        bins,
        nvm_bin,
        program,
    })
}

pub fn pty_command(
    manager: &str,
    script: &str,
    version: Option<&str>,
    installed: &Executables,
) -> Result<CommandBuilder, String> {
    validate_script(manager, script)?;
    let mut dirs = search_dirs();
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
        cmd.args(["exec", "--", manager, "run", script]);
        for (name, value) in MISE_ENV {
            cmd.env(name, value);
        }
        cmd
    } else {
        let resolved = paths(manager, version, installed)?;
        let executable = resolved
            .program
            .ok_or_else(|| format!("未找到包管理器 {manager}，请先安装或切换项目环境。"))?;
        let mut cmd = manager_command(&shell_path(&executable), script);
        if let Some(bin) = resolved.nvm_bin {
            cmd.env("NVM_BIN", &bin);
            if let Some(root) = bin.parent() {
                cmd.env("NVM_INC", root.join("include/node"));
            }
        }
        dirs.splice(..0, resolved.bins);
        cmd
    };
    cmd.env(
        "PATH",
        env::join_paths(dirs.iter().map(|dir| shell_path(dir))).map_err(|e| e.to_string())?,
    );
    Ok(cmd)
}

fn manager_command(program: &Path, script: &str) -> CommandBuilder {
    #[cfg(windows)]
    if program
        .extension()
        .is_some_and(|ext| ext == "cmd" || ext == "bat")
    {
        // npm's PowerShell shim may be blocked by the user's execution policy.
        // Resolve its .cmd directly, and let this process inherit the selected PATH.
        let mut cmd = CommandBuilder::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-Command",
            &format!(
                "& {} run {}; exit $LASTEXITCODE",
                quote(&program.to_string_lossy()),
                quote(script)
            ),
        ]);
        return cmd;
    }
    let mut cmd = CommandBuilder::new(program);
    cmd.args(["run", script]);
    cmd
}
