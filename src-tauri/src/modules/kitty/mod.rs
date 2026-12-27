// Only the two Tauri entry points need to know about Kitty.
mod connection;
mod core;
pub mod executor;
pub mod process;
mod tabs;

// GUI launches on macOS may have no Homebrew or Kitty directory on PATH.
fn command() -> std::process::Command {
    #[cfg(target_os = "macos")]
    {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let binary = std::env::split_paths(&path)
            .filter(|dir| dir.is_absolute())
            .map(|dir| dir.join("kitty"))
            .chain([
                "/Applications/kitty.app/Contents/MacOS/kitty".into(),
                "/opt/homebrew/bin/kitty".into(),
                "/usr/local/bin/kitty".into(),
            ])
            .find(|path| path.is_file());
        if let Some(path) = binary {
            return std::process::Command::new(path);
        }
    }
    std::process::Command::new("kitty")
}
