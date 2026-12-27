//! Apply the project's tool paths after login files have finished. A user's
//! .zshrc can load nvm and put the default Node ahead of an inherited PATH.
use crate::modules::runtime::{shell_environment, ShellEnvironment};
use portable_pty::CommandBuilder;
use std::{env, path::Path};
use tempfile::TempDir;

pub(super) fn build(
    database: &Path,
    cwd: &Path,
) -> Result<(CommandBuilder, Option<TempDir>), String> {
    let project = shell_environment(database, cwd)?;
    let (mut cmd, startup) = shell(&project).map_err(|e| format!("初始化项目终端失败: {e}"))?;
    if project.has_paths() {
        let prefix = env::join_paths(&project.bins).map_err(|e| e.to_string())?;
        let inherited = env::var_os("PATH").unwrap_or_default();
        let path = env::join_paths(
            project
                .bins
                .into_iter()
                .chain(env::split_paths(&inherited))
                .chain(project.bun_fallback.iter().cloned()),
        )
        .map_err(|e| e.to_string())?;
        cmd.env("PATH", path);
        cmd.env("RUNPROJECT_TOOL_PATH", prefix);
        if let Some(fallback) = project.bun_fallback {
            cmd.env("RUNPROJECT_BUN_FALLBACK", fallback);
        }
        if let Some(bin) = project.nvm_bin {
            cmd.env("NVM_BIN", &bin);
            cmd.env("RUNPROJECT_NODE_BIN", bin);
        }
    }
    for (name, value) in project.vars {
        cmd.env(name, value);
    }
    Ok((cmd, startup))
}

#[cfg(unix)]
const ACTIVATE: &str = r#"
if [ -n "${RUNPROJECT_TOOL_PATH-}" ]; then
    export PATH="$RUNPROJECT_TOOL_PATH:$PATH"
    if [ -n "${RUNPROJECT_NODE_BIN-}" ]; then
        export NVM_BIN="$RUNPROJECT_NODE_BIN"
        export NVM_INC="${NVM_BIN%/bin}/include/node"
    fi
fi
if [ -n "${RUNPROJECT_BUN_FALLBACK-}" ]; then
    export PATH="$PATH:$RUNPROJECT_BUN_FALLBACK"
fi
hash -r
unset RUNPROJECT_TOOL_PATH RUNPROJECT_NODE_BIN RUNPROJECT_BUN_FALLBACK
"#;

#[cfg(unix)]
fn shell(project: &ShellEnvironment) -> std::io::Result<(CommandBuilder, Option<TempDir>)> {
    let default = if cfg!(target_os = "macos") {
        "/bin/zsh"
    } else {
        "/bin/bash"
    };
    let shell = env::var("SHELL").unwrap_or_else(|_| default.into());
    let name = Path::new(&shell)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("");
    let mut cmd = CommandBuilder::new(&shell);
    if !matches!(name, "zsh" | "bash") {
        return Ok((cmd, None));
    }
    if !project.has_paths() {
        cmd.arg("-l");
        return Ok((cmd, None));
    }

    // Only static startup code goes in this session's private directory. Values,
    // including paths with shell metacharacters, are passed as environment data.
    let dir = tempfile::Builder::new()
        .prefix("runproject-shell-")
        .tempdir()?;
    if name == "zsh" {
        if let Some(original) = env::var_os("ZDOTDIR") {
            cmd.env("RUNPROJECT_ORIGINAL_ZDOTDIR", original);
        }
        cmd.env("ZDOTDIR", dir.path());
        cmd.arg("-l");
        for file in [".zshenv", ".zprofile", ".zshrc", ".zlogin"] {
            // Expose the real ZDOTDIR to each user file, including changes made
            // by .zshenv. Restore normal zsh config and history before the prompt.
            let mut body = format!(
                r#"
typeset -g _rp_startup="$ZDOTDIR"
if (( ${{+RUNPROJECT_ORIGINAL_ZDOTDIR}} )); then
    export ZDOTDIR="$RUNPROJECT_ORIGINAL_ZDOTDIR"
else
    unset ZDOTDIR
fi
if [[ -r "${{ZDOTDIR-$HOME}}/{file}" ]]; then
    source "${{ZDOTDIR-$HOME}}/{file}"
fi
"#
            );
            if file == ".zlogin" {
                body.push_str("unset _rp_startup RUNPROJECT_ORIGINAL_ZDOTDIR\n");
                body.push_str(ACTIVATE);
            } else {
                body.push_str(
                    r#"
if (( ${+ZDOTDIR} )); then
    typeset -g RUNPROJECT_ORIGINAL_ZDOTDIR="$ZDOTDIR"
else
    unset RUNPROJECT_ORIGINAL_ZDOTDIR
fi
export ZDOTDIR="$_rp_startup"
"#,
                );
            }
            std::fs::write(dir.path().join(file), body)?;
        }
    } else {
        // Bash ignores --rcfile with -l. Preserve its login profile order.
        let startup = dir.path().join("bashrc");
        let login = r#"
if [ -r /etc/profile ]; then . /etc/profile; fi
for _rp_profile in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do
    if [ -r "$_rp_profile" ]; then . "$_rp_profile"; break; fi
done
unset _rp_profile
"#;
        std::fs::write(&startup, format!("{login}{ACTIVATE}"))?;
        cmd.arg("--rcfile");
        cmd.arg(startup);
        cmd.arg("-i");
    }
    Ok((cmd, Some(dir)))
}

#[cfg(windows)]
fn shell(project: &ShellEnvironment) -> std::io::Result<(CommandBuilder, Option<TempDir>)> {
    let mut cmd = CommandBuilder::new("powershell.exe");
    let mut init = String::from("[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); [Console]::InputEncoding = [System.Text.UTF8Encoding]::new();");
    if project.has_paths() {
        init.push_str(r#"
            if ($env:RUNPROJECT_TOOL_PATH) { $env:Path = $env:RUNPROJECT_TOOL_PATH + ';' + $env:Path }
            if ($env:RUNPROJECT_BUN_FALLBACK) { $env:Path += ';' + $env:RUNPROJECT_BUN_FALLBACK }
            Remove-Item Env:RUNPROJECT_TOOL_PATH,Env:RUNPROJECT_BUN_FALLBACK,Env:RUNPROJECT_NODE_BIN -ErrorAction SilentlyContinue
        "#);
    }
    cmd.args(["-NoLogo", "-NoExit", "-Command", &init]);
    Ok((cmd, None))
}

#[cfg(all(test, unix))]
mod tests;
