use portable_pty::CommandBuilder;
use serde::Deserialize;
use std::{collections::HashSet, process::Command, thread, time::Duration};

pub(super) fn remote(socket: &str, action: &str) -> Command {
    let mut cmd = super::command();
    cmd.args(["@", "--to", socket, action]);
    cmd
}

fn output(cmd: &mut Command) -> Result<Vec<u8>, String> {
    let result = cmd.output().map_err(|e| format!("无法执行 Kitty: {e}"))?;
    if !result.status.success() {
        return Err(format!(
            "Kitty 操作失败: {}",
            String::from_utf8_lossy(&result.stderr).trim()
        ));
    }
    Ok(result.stdout)
}

#[derive(Deserialize)]
struct OsWindow {
    tabs: Vec<Tab>,
}
#[derive(Deserialize)]
struct Tab {
    windows: Vec<Window>,
}
#[derive(Deserialize)]
struct Window {
    id: u64,
}

fn parse_windows(data: &[u8]) -> Result<HashSet<u64>, String> {
    let list: Vec<OsWindow> =
        serde_json::from_slice(data).map_err(|e| format!("无法确认 Kitty 窗口状态: {e}"))?;
    Ok(list
        .into_iter()
        .flat_map(|os| os.tabs)
        .flat_map(|tab| tab.windows)
        .map(|w| w.id)
        .collect())
}
pub(super) fn windows(socket: &str) -> Result<HashSet<u64>, String> {
    parse_windows(&output(&mut remote(socket, "ls"))?)
}

pub(super) fn launch(
    socket: &str,
    cwd: &str,
    title: &str,
    program: &CommandBuilder,
) -> Result<u64, String> {
    let mut cmd = remote(socket, "launch");
    cmd.args(["--type=tab", "--tab-title", title, "--cwd", cwd, "--hold"]);
    for (k, v) in program.iter_extra_env_as_str() {
        cmd.arg("--env").arg(format!("{k}={v}"));
    }
    cmd.arg("--").args(program.get_argv());
    String::from_utf8_lossy(&output(&mut cmd)?)
        .trim()
        .parse::<u64>()
        .ok()
        .filter(|id| *id > 0)
        .ok_or_else(|| "Kitty 未返回有效的窗口 ID".to_string())
}

pub(super) fn close(socket: &str, id: u64) -> Result<(), String> {
    close_with(
        id,
        |args| output(remote(socket, "close-window").args(args)).map(|_| ()),
        || windows(socket),
    )
}

fn close_with(
    id: u64,
    request: impl FnOnce([&str; 2]) -> Result<(), String>,
    mut read: impl FnMut() -> Result<HashSet<u64>, String>,
) -> Result<(), String> {
    if !read()?.contains(&id) {
        return Ok(());
    }
    request(["--match", &format!("id:{id}")])?;
    for _ in 0..20 {
        if !read()?.contains(&id) {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(50));
    }
    Err("Kitty 窗口仍在运行，请重试".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_close_the_requested_window_and_confirm_it_disappears() {
        let mut snapshots = [HashSet::from([7, 8]), HashSet::from([8])].into_iter();
        close_with(
            7,
            |args| {
                assert_eq!(args, ["--match", "id:7"]);
                Ok(())
            },
            || Ok(snapshots.next().unwrap()),
        )
        .unwrap();
        assert!(snapshots.next().is_none());
        assert!(close_with(8, |_| Err("failed".into()), || Ok(HashSet::from([8]))).is_err());
        assert!(close_with(
            8,
            |_| panic!("no unverified close"),
            || Err("offline".into())
        )
        .is_err());
        close_with(7, |_| panic!("already closed"), || Ok(HashSet::from([8]))).unwrap();
    }

    #[test]
    fn distinguish_tab_and_window_ids_and_reject_bad_status() {
        let sample = br#"[{"tabs":[{"id":2,"windows":[{"id":7}]},{"id":3,"windows":[{"id":8}]}]}]"#;
        assert_eq!(parse_windows(sample).unwrap(), HashSet::from([7, 8]));
        assert!(parse_windows(b"[{}]").is_err());
    }
}
