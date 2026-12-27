use super::{
    connection::socket_for,
    core::{finished, KittyTab, Target, TABS},
    tabs,
};
use crate::modules::{git, runtime, script_runner::ScriptRunner};
use std::{
    path::Path,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::AppHandle;

pub fn build_execution_command(
    command: &str,
    node_version: Option<&str>,
    package_manager: &str,
) -> Result<String, String> {
    runtime::script_command(
        package_manager,
        command,
        node_version,
        &runtime::Executables::discover(),
    )
}

struct Launch {
    command_id: String,
    working_dir: String,
    command: String,
    project_name: String,
    expected_script: Option<String>,
}
impl Launch {
    async fn run(self, app: AppHandle, remote: bool) -> Result<(), String> {
        let db = crate::storage::database_path(&app)?;
        tauri::async_runtime::spawn_blocking(move || {
            let Self {
                command_id,
                working_dir,
                command,
                project_name,
                expected_script,
            } = self;
            let target_path = Path::new(&working_dir)
                .canonicalize()
                .map_err(|e| format!("项目路径不可用: {e}"))?;
            let _guard = git::project_run_guard(&target_path)?;
            let (project, _, program) = ScriptRunner::prepare_start(&db, &working_dir, &command)?
                .check_preview(expected_script.as_deref())?
                .for_terminal()?;
            let cwd = project["path"].as_str().ok_or("项目路径无效")?;
            if Path::new(cwd) != target_path {
                return Err("项目路径已变更，请重新打开项目".into());
            }
            let title = format!("{project_name} - {command}");
            let target = if remote {
                let socket = socket_for(&app, cwd)?;
                let window_id = tabs::launch(&socket, cwd, &title, &program)?;
                Target::Window { socket, window_id }
            } else {
                let child = super::command()
                    .args([
                        "--title",
                        &title,
                        "--config",
                        "NONE",
                        "--directory",
                        cwd,
                        "--hold",
                        "--",
                    ])
                    .envs(program.iter_extra_env_as_str())
                    .args(program.get_argv())
                    .spawn()
                    .map_err(|e| format!("启动 Kitty 失败: {e}"))?;
                Target::Process(Arc::new(Mutex::new(child)))
            };
            let tab = KittyTab {
                id: command_id.clone(),
                project_name,
                command_name: command,
                working_dir,
                target: target.clone(),
            };
            TABS.lock()
                .map_err(|e| e.to_string())?
                .insert(command_id.clone(), tab);
            if let Target::Process(child) = target {
                thread::spawn(move || loop {
                    if matches!(child.lock().unwrap().try_wait(), Ok(Some(_))) {
                        finished(&app, &command_id);
                        break;
                    }
                    thread::sleep(Duration::from_millis(300));
                });
            }
            Ok(())
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

#[tauri::command]
pub async fn execute_command_in_kitty(
    app: AppHandle,
    command_id: String,
    working_dir: String,
    command: String,
    project_name: String,
    expected_script: Option<String>,
) -> Result<(), String> {
    Launch {
        command_id,
        working_dir,
        command,
        project_name,
        expected_script,
    }
    .run(app, false)
    .await
}

#[tauri::command]
pub async fn execute_command_with_kitten(
    app: AppHandle,
    command_id: String,
    working_dir: String,
    command: String,
    project_name: String,
    expected_script: Option<String>,
) -> Result<(), String> {
    Launch {
        command_id,
        working_dir,
        command,
        project_name,
        expected_script,
    }
    .run(app, true)
    .await
}
