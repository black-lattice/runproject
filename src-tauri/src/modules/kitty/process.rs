use super::{
    core::{finished, KittyTab, Target, TABS},
    tabs,
};
use tauri::AppHandle;

#[tauri::command]
pub async fn terminate_command(app: AppHandle, command_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = TABS
            .lock()
            .map_err(|e| e.to_string())?
            .get(&command_id)
            .map(|tab| tab.target.clone())
            .ok_or("未找到该 Kitty 窗口，请检查运行状态")?;
        match target {
            Target::Window { socket, window_id } => tabs::close(&socket, window_id)?,
            Target::Process(child) => {
                let mut child = child.lock().map_err(|e| e.to_string())?;
                if child.try_wait().map_err(|e| e.to_string())?.is_none() {
                    child.kill().map_err(|e| format!("终止 Kitty 失败: {e}"))?;
                    child
                        .wait()
                        .map_err(|e| format!("等待 Kitty 退出失败: {e}"))?;
                }
            }
        }
        finished(&app, &command_id);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_running_processes() -> Result<Vec<KittyTab>, String> {
    Ok(TABS
        .lock()
        .map_err(|e| e.to_string())?
        .values()
        .cloned()
        .collect())
}
