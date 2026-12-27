use serde::Serialize;
use std::{
    collections::HashMap,
    process::Child,
    sync::{Arc, LazyLock, Mutex},
};
use tauri::{AppHandle, Emitter};

#[derive(Clone)]
pub(super) enum Target {
    Window { socket: String, window_id: u64 },
    Process(Arc<Mutex<Child>>),
}

#[derive(Clone, Serialize)]
pub struct KittyTab {
    pub id: String,
    pub project_name: String,
    pub command_name: String,
    pub working_dir: String,
    #[serde(skip)]
    pub(super) target: Target,
}

pub(super) static TABS: LazyLock<Mutex<HashMap<String, KittyTab>>> =
    LazyLock::new(Default::default);

pub(super) fn finished(app: &AppHandle, id: &str) {
    if TABS.lock().unwrap().remove(id).is_some() {
        let _ = app.emit("command-finished", serde_json::json!({"sessionId":id}));
    }
}
