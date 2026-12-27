use super::{
    core::{finished, Target, TABS},
    tabs,
};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
    thread,
    time::Duration,
};
use tauri::AppHandle;

// One Kitty instance per project. A fresh socket for each instance prevents an
// old numeric window id from referring to a window in a replacement instance.
static INSTANCES: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

pub(super) fn socket_for(app: &AppHandle, cwd: &str) -> Result<String, String> {
    let mut instances = INSTANCES.lock().map_err(|e| e.to_string())?;
    if let Some(socket) = instances.get(cwd) {
        return Ok(socket.clone());
    }
    let socket = format!("unix:/tmp/runproject-{}.sock", uuid::Uuid::new_v4());
    let mut child = super::command()
        .args([
            "--config",
            "NONE",
            "--listen-on",
            &socket,
            "--directory",
            cwd,
            "--override",
            "allow_remote_control=socket-only",
        ])
        .spawn()
        .map_err(|e| format!("无法启动 Kitty: {e}"))?;
    for _ in 0..40 {
        if let Ok(Some(exit)) = child.try_wait() {
            return Err(format!("Kitty 提前退出: {exit}"));
        }
        if tabs::windows(&socket).is_ok() {
            instances.insert(cwd.to_owned(), socket.clone());
            let (app, cwd, address) = (app.clone(), cwd.to_owned(), socket.clone());
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(3));
                let exited = matches!(child.try_wait(), Ok(Some(_)));
                let tracked: Vec<_> = TABS
                    .lock()
                    .unwrap()
                    .values()
                    .filter_map(|tab| match &tab.target {
                        Target::Window { socket, window_id } if socket == &address => {
                            Some((tab.id.clone(), *window_id))
                        }
                        _ => None,
                    })
                    .collect();
                if exited {
                    INSTANCES.lock().unwrap().remove(&cwd);
                    for (id, _) in tracked {
                        finished(&app, &id);
                    }
                    break;
                }
                if !tracked.is_empty() {
                    if let Ok(live) = tabs::windows(&address) {
                        for (id, window) in tracked {
                            if !live.contains(&window) {
                                finished(&app, &id);
                            }
                        }
                    }
                }
            });
            return Ok(socket);
        }
        thread::sleep(Duration::from_millis(120));
    }
    // Don't close a visible window or drop an unreaped child on a startup timeout.
    thread::spawn(move || {
        let _ = child.wait();
    });
    Err("等待 Kitty 远程控制超时，请检查终端设置".into())
}
