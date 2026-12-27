use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex, Weak},
};
use tokio::sync::RwLock;

type Locks = HashMap<PathBuf, Weak<RwLock<()>>>;

// Scripts in sibling packages share the checkout, but linked worktrees have
// independent working directories. Only hold a read guard while launching.
fn project_lock(path: &Path) -> Result<Arc<RwLock<()>>, String> {
    static LOCKS: LazyLock<Mutex<Locks>> = LazyLock::new(Default::default);
    let path = path
        .canonicalize()
        .map_err(|e| format!("项目路径不可用: {e}"))?;
    let root = path
        .ancestors()
        .find(|dir| dir.join(".git").exists())
        .unwrap_or(&path);
    let mut locks = LOCKS.lock().map_err(|e| e.to_string())?;
    locks.retain(|_, lock| lock.strong_count() > 0);
    if let Some(lock) = locks.get(root).and_then(Weak::upgrade) {
        return Ok(lock);
    }
    let lock = Arc::new(RwLock::new(()));
    locks.insert(root.to_owned(), Arc::downgrade(&lock));
    Ok(lock)
}

pub(crate) fn project_run_guard(path: &Path) -> Result<impl Drop, String> {
    project_lock(path)?
        .try_read_owned()
        .map_err(|_| "项目正在切换分支或移除工作树，请稍后重试".to_string())
}

pub(super) fn change_guard(path: &Path) -> Result<impl Drop, String> {
    project_lock(path)?
        .try_write_owned()
        .map_err(|_| "项目中有脚本正在启动或 Git 操作正在进行，请稍后重试".to_string())
}
