use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

pub(crate) fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("获取应用数据目录失败: {}", error))?;
    fs::create_dir_all(&directory).map_err(|error| format!("创建应用数据目录失败: {}", error))?;
    #[cfg(unix)]
    {
        // Protect the database and its SQLite WAL/SHM files, which may contain
        // the MCP bearer token, from other users on this machine.
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&directory, fs::Permissions::from_mode(0o700))
            .map_err(|error| format!("保护应用数据目录失败: {}", error))?;
    }
    Ok(directory.join("runproject.db"))
}

fn open_database(app: &AppHandle) -> Result<Connection, String> {
    open_database_path(&database_path(app)?)
}

pub(crate) fn open_database_path(path: &Path) -> Result<Connection, String> {
    let mut connection =
        Connection::open(path).map_err(|error| format!("打开任务数据库失败: {}", error))?;
    connection
        .busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|e| e.to_string())?;
    connection
        .execute_batch(
            "
            PRAGMA foreign_keys = ON;
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY NOT NULL,
                data TEXT NOT NULL,
                position INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS lists (
                position INTEGER PRIMARY KEY NOT NULL,
                data TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS app_meta (
                key TEXT PRIMARY KEY NOT NULL,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS project_store (
                key TEXT PRIMARY KEY NOT NULL,
                data TEXT NOT NULL
            );
            ",
        )
        .map_err(|error| format!("初始化任务数据库失败: {}", error))?;
    // Older installed builds stored tasks without an explicit display order.
    // Serialize the migration so simultaneous UI/MCP opens cannot race ALTER.
    let has_position = |db: &Connection| -> Result<bool, String> {
        db.query_row(
            "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name='position'",
            [],
            |row| row.get::<_, i64>(0),
        )
        .map(|count| count > 0)
        .map_err(|e| e.to_string())
    };
    if !has_position(&connection)? {
        let tx = connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;
        if !has_position(&tx)? {
            tx.execute_batch("ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0; UPDATE tasks SET position = rowid;")
                .map_err(|e| format!("迁移旧版任务排序失败: {e}"))?;
        }
        tx.commit().map_err(|e| e.to_string())?;
    }
    Ok(connection)
}

// Tauri's synchronous command handlers run on the UI thread. Keep disk I/O,
// SQLite lock waits, and large document merges on a blocking worker.
async fn database_task(
    app: AppHandle,
    operation: impl FnOnce(&mut Connection) -> Result<Value, String> + Send + 'static,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || operation(&mut open_database(&app)?))
        .await
        .map_err(|error| format!("数据库任务失败: {error}"))?
}

#[tauri::command]
pub async fn load_productivity_data(app: AppHandle) -> Result<Value, String> {
    database_task(app, |connection| {
        let tx = connection.transaction().map_err(|e| e.to_string())?;
        read_productivity(&tx)
    })
    .await
}

pub(crate) fn read_productivity(connection: &Connection) -> Result<Value, String> {
    Ok(read_productivity_snapshot(connection)?.data)
}

// The transaction that reads this document must also write its delta. Physical
// ordering stays private to SQLite and never becomes part of an IPC snapshot.
pub(crate) struct ProductivitySnapshot {
    pub data: Value,
    task_positions: HashMap<String, (usize, i64)>,
    list_positions: Vec<i64>,
}

pub(crate) fn read_productivity_snapshot(
    connection: &Connection,
) -> Result<ProductivitySnapshot, String> {
    let initialized = connection
        .query_row(
            "SELECT value FROM app_meta WHERE key = 'initialized'",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .as_deref()
        == Some("1");

    let mut tasks = Vec::new();
    let mut task_positions = HashMap::new();
    let mut statement = connection
        .prepare("SELECT id, data, position FROM tasks ORDER BY position ASC")
        .map_err(|error| format!("读取任务失败: {error}"))?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (id, data, position) = row.map_err(|e| e.to_string())?;
        task_positions.insert(id, (tasks.len(), position));
        tasks.push(serde_json::from_str(&data).map_err(|e| e.to_string())?);
    }

    let mut lists = Vec::new();
    let mut list_positions = Vec::new();
    let mut statement = connection
        .prepare("SELECT data, position FROM lists ORDER BY position ASC")
        .map_err(|error| format!("读取清单失败: {error}"))?;
    let rows = statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (data, position) = row.map_err(|e| e.to_string())?;
        list_positions.push(position);
        lists.push(serde_json::from_str(&data).map_err(|e| e.to_string())?);
    }

    let mut data = serde_json::json!({"initialized": initialized});
    data["tasks"] = Value::Array(tasks);
    data["lists"] = Value::Array(lists);
    Ok(ProductivitySnapshot {
        data,
        task_positions,
        list_positions,
    })
}

#[tauri::command]
pub async fn save_productivity_data(
    app: AppHandle,
    tasks: Vec<Value>,
    lists: Vec<Value>,
    base: Value,
    initialize: Option<bool>,
) -> Result<Value, String> {
    let next = database_task(app.clone(), move |connection| {
        let tx = connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;
        let current = read_productivity_snapshot(&tx)?;
        let next = if initialize.unwrap_or(false) && current.data["initialized"] == true {
            current.data
        } else {
            let mut local = serde_json::json!({});
            local["tasks"] = Value::Array(tasks);
            local["lists"] = Value::Array(lists);
            let mut next = crate::data_merge::merge(&base, &local, &current.data, "");
            repair_removed_list_references(&base, &mut next);
            write_productivity_changes(&tx, current, next)?
        };
        tx.commit().map_err(|e| e.to_string())?;
        Ok(next)
    })
    .await?;
    let _ = app.emit("productivity-changed", ());
    Ok(next)
}

// A client may create a task while another client removes its list.
// Keep that task reachable instead of retaining a dangling category.
fn repair_removed_list_references(base: &Value, next: &mut Value) {
    let before: Vec<_> = base["lists"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|l| l[0].as_str())
        .collect();
    let after: HashSet<_> = next["lists"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|l| l[0].as_str())
        .collect();
    let removed: HashSet<_> = before
        .into_iter()
        .filter(|name| !after.contains(name))
        .collect();
    if removed.is_empty() {
        return;
    }
    for task in next["tasks"].as_array_mut().into_iter().flatten() {
        if task["list"]
            .as_str()
            .is_some_and(|name| removed.contains(&name))
        {
            task["list"] = serde_json::json!("收件箱");
        }
        for field in ["lists", "categories"] {
            if let Some(values) = task.get_mut(field).and_then(Value::as_array_mut) {
                for value in values {
                    if value.as_str().is_some_and(|name| removed.contains(&name)) {
                        *value = serde_json::json!("收件箱");
                    }
                }
            }
        }
    }
}

#[cfg(test)]
pub(crate) fn write_productivity(connection: &Connection, data: &Value) -> Result<Value, String> {
    write_productivity_changes(
        connection,
        read_productivity_snapshot(connection)?,
        data.clone(),
    )
}

pub(crate) fn write_productivity_changes(
    transaction: &Connection,
    current: ProductivitySnapshot,
    next: Value,
) -> Result<Value, String> {
    let mut data = crate::task_lifecycle::apply(&current.data, next);
    let tasks = data["tasks"].as_array().ok_or("tasks 必须为数组")?;
    let lists = data["lists"].as_array().ok_or("lists 必须为数组")?;
    if current.data["tasks"] != data["tasks"] {
        write_tasks(
            transaction,
            &current.data["tasks"],
            current.task_positions,
            tasks,
        )
        .map_err(|e| format!("保存任务失败: {e}"))?;
    }
    if current.data["lists"] != data["lists"] {
        write_lists(
            transaction,
            &current.data["lists"],
            &current.list_positions,
            lists,
        )
        .map_err(|e| format!("保存清单失败: {e}"))?;
    }
    if current.data["initialized"] != true {
        transaction
            .execute(
                "INSERT INTO app_meta (key, value) VALUES ('initialized', '1')
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .map_err(|e| format!("保存数据库状态失败: {e}"))?;
    }
    data["initialized"] = Value::Bool(true);
    Ok(data)
}

fn write_tasks(
    connection: &Connection,
    before: &Value,
    mut remaining: HashMap<String, (usize, i64)>,
    tasks: &[Value],
) -> Result<(), String> {
    let ids: Vec<_> = tasks
        .iter()
        .map(|task| {
            task["id"]
                .as_str()
                .map(std::borrow::Cow::Borrowed)
                .unwrap_or_else(|| std::borrow::Cow::Owned(task["id"].to_string()))
        })
        .collect();
    // Keep survivors at their old positions when possible. Negative positions
    // allow inserts at the front without renumbering every existing task.
    let mut position = ids
        .iter()
        .enumerate()
        .find_map(|(i, id)| {
            remaining
                .get(id.as_ref())
                .map(|(_, pos)| pos.saturating_sub(i as i64))
        })
        .unwrap_or(0);
    let mut insert = connection.prepare(
        "INSERT INTO tasks (id, data, position, updated_at) VALUES (?1, ?2, ?3, strftime('%s','now'))"
    ).map_err(|e| e.to_string())?;
    let mut update = connection
        .prepare(
            "UPDATE tasks SET data=?2, position=?3, updated_at=strftime('%s','now') WHERE id=?1",
        )
        .map_err(|e| e.to_string())?;
    let mut reorder = connection
        .prepare("UPDATE tasks SET position=?2 WHERE id=?1")
        .map_err(|e| e.to_string())?;
    for (id, task) in ids.iter().zip(tasks) {
        if let Some((index, old_position)) = remaining.remove(id.as_ref()) {
            position = position.max(old_position);
            if before[index] != *task {
                update
                    .execute(params![id.as_ref(), task.to_string(), position])
                    .map_err(|e| e.to_string())?;
            } else if position != old_position {
                reorder
                    .execute(params![id.as_ref(), position])
                    .map_err(|e| e.to_string())?;
            }
        } else {
            insert
                .execute(params![id.as_ref(), task.to_string(), position])
                .map_err(|e| e.to_string())?;
        }
        position = position.checked_add(1).ok_or("任务排序值超出范围")?;
    }
    let mut delete = connection
        .prepare("DELETE FROM tasks WHERE id=?1")
        .map_err(|e| e.to_string())?;
    for id in remaining.keys() {
        delete.execute([id]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn write_lists(
    connection: &Connection,
    before: &Value,
    positions: &[i64],
    lists: &[Value],
) -> rusqlite::Result<()> {
    let mut save = connection.prepare(
        "INSERT INTO lists (position, data) VALUES (?1, ?2)
         ON CONFLICT(position) DO UPDATE SET data=excluded.data",
    )?;
    for (i, list) in lists.iter().enumerate() {
        if positions.get(i) != Some(&(i as i64)) || before[i] != *list {
            save.execute(params![i as i64, list.to_string()])?;
        }
    }
    connection.execute(
        "DELETE FROM lists WHERE position < 0 OR position >= ?1",
        [lists.len() as i64],
    )?;
    Ok(())
}

#[tauri::command]
pub async fn load_project_data(app: AppHandle) -> Result<Value, String> {
    database_task(app, |connection| read_projects(connection)).await
}

pub(crate) fn read_projects(connection: &Connection) -> Result<Value, String> {
    let raw: Option<String> = connection
        .query_row(
            "SELECT data FROM project_store WHERE key = 'state'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let mut data = raw
        .map(|raw| serde_json::from_str::<Value>(&raw))
        .transpose()
        .map_err(|e| e.to_string())?;
    if let Some(data) = data.as_mut() {
        retain_workspace_project_lists(data);
    }
    Ok(
        serde_json::json!({"initialized": data.is_some(), "data": data.unwrap_or_else(|| serde_json::json!({"workspaces": [], "workspaceTags": {}, "projectTags": {}, "commandTags": {}, "preferences": {}}))}),
    )
}

fn retain_workspace_project_lists(data: &mut Value) {
    if let Some(workspaces) = data.get_mut("workspaces").and_then(Value::as_array_mut) {
        workspaces.iter_mut().for_each(retain_workspace_projects);
    }
}

pub(crate) fn retain_workspace_projects(workspace: &mut Value) {
    let Some(workspace) = workspace.as_object_mut() else {
        return;
    };
    workspace.remove("scanMode");
    let Some(root) = workspace
        .get("path")
        .and_then(Value::as_str)
        .map(PathBuf::from)
    else {
        return;
    };
    let mut canonical_root = None;
    let mut project_key = |path: &str| {
        let path = Path::new(path);
        let relative = path.strip_prefix(&root).ok().or_else(|| {
            // MCP may return canonical paths for a workspace added via a symlink.
            let canonical = canonical_root.get_or_insert_with(|| root.canonicalize().ok());
            path.strip_prefix(canonical.as_deref()?).ok()
        })?;
        let empty = Path::new("");
        // A workspace may point to a project itself.
        (relative == empty || (relative.file_name().is_some() && relative.parent() == Some(empty)))
            .then(|| relative.to_path_buf())
    };
    let excluded = workspace
        .entry("excludedProjectPaths")
        .or_insert_with(|| serde_json::json!({}))
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, excluded)| **excluded == true)
        .filter_map(|(path, _)| project_key(path))
        .collect::<std::collections::HashSet<_>>();
    if let Some(projects) = workspace.get_mut("projects").and_then(Value::as_array_mut) {
        projects.retain(|project| {
            project["path"]
                .as_str()
                .and_then(&mut project_key)
                .is_some_and(|key| !excluded.contains(&key))
        });
    }
}

pub(crate) fn write_projects(connection: &Connection, data: &Value) -> Result<(), String> {
    connection.execute("INSERT INTO project_store (key, data) VALUES ('state', ?1) ON CONFLICT(key) DO UPDATE SET data = excluded.data", params![data.to_string()]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn save_project_data(
    app: AppHandle,
    data: Value,
    base: Value,
    initialize: Option<bool>,
) -> Result<Value, String> {
    let next = database_task(app.clone(), move |connection| {
        let tx = connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;
        let current = read_projects(&tx)?;
        let next = if initialize.unwrap_or(false) && current["initialized"] == true {
            current["data"].clone()
        } else {
            let mut next = crate::data_merge::merge(&base, &data, &current["data"], "");
            retain_workspace_project_lists(&mut next);
            write_projects(&tx, &next)?;
            next
        };
        tx.commit().map_err(|e| e.to_string())?;
        Ok(next)
    })
    .await?;
    let _ = app.emit("projects-changed", ());
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn incremental_saves_preserve_order_without_rewriting_unchanged_rows() {
        let db = open_database_path(Path::new(":memory:")).unwrap();
        let mut data = json!({
            "tasks": [{"id":1,"title":"A"},{"id":"b","title":"B"},{"id":"c","title":"C"}],
            "lists": [["工作","1"],["个人","2"]]
        });
        write_productivity(&db, &data).unwrap();
        let save = |next: &Value, expected_writes| {
            let before = db.total_changes();
            write_productivity(&db, next).unwrap();
            assert_eq!(db.total_changes() - before, expected_writes);
            let loaded = read_productivity(&db).unwrap();
            assert_eq!(loaded["tasks"], next["tasks"]);
            assert_eq!(loaded["lists"], next["lists"]);
        };
        save(&data, 0);
        data["tasks"][1]["title"] = json!("修改一条");
        save(&data, 1);
        data["tasks"]
            .as_array_mut()
            .unwrap()
            .insert(0, json!({"id":"new"}));
        save(&data, 1);
        data["tasks"].as_array_mut().unwrap().remove(1);
        save(&data, 1);
        data["lists"][0][0] = json!("改名");
        save(&data, 1);
        data["lists"].as_array_mut().unwrap().pop();
        save(&data, 1);
        data["tasks"].as_array_mut().unwrap().reverse();
        write_productivity(&db, &data).unwrap();
        assert_eq!(read_productivity(&db).unwrap()["tasks"], data["tasks"]);
    }

    #[test]
    fn editing_one_task_preserves_missing_fields_and_rolls_back_failed_writes() {
        let mut db = open_database_path(Path::new(":memory:")).unwrap();
        let base = json!({"tasks":[{"id":"a","title":"A"},{"id":"b","title":"B"}],"lists":[]});
        write_productivity(&db, &base).unwrap();
        let before = db.total_changes();
        let mut local = base.clone();
        local["tasks"][0]["title"] = json!("改名");
        {
            let tx = db.transaction().unwrap();
            let current = read_productivity_snapshot(&tx).unwrap();
            let mut data = crate::data_merge::merge(&base, &local, &current.data, "");
            repair_removed_list_references(&base, &mut data);
            write_productivity_changes(&tx, current, data).unwrap();
            tx.commit().unwrap();
        }
        assert_eq!(db.total_changes() - before, 1);
        assert_eq!(read_productivity(&db).unwrap()["tasks"], local["tasks"]);
        {
            let tx = db.transaction().unwrap();
            let invalid = json!({"tasks":[{"id":"a","title":"不应写入"},{"id":"a"}],"lists":[]});
            assert!(write_productivity(&tx, &invalid).is_err());
        }
        assert_eq!(read_productivity(&db).unwrap()["tasks"], local["tasks"]);
    }

    #[test]
    fn stale_completion_uses_current_recurrence_settings_and_current_title() {
        let base = json!({"tasks":[{"id":"a","title":"旧","repeat":"每天","date":"2099-01-01","done":false}],"lists":[]});
        let mut ui = base.clone();
        ui["tasks"][0]["done"] = json!(true);
        for change in [
            json!({"deleted":true}),
            json!({"repeat":""}),
            json!({"title":"新"}),
        ] {
            let db = open_database_path(Path::new(":memory:")).unwrap();
            let mut remote = base.clone();
            for (key, value) in change.as_object().unwrap() {
                remote["tasks"][0][key] = value.clone();
            }
            write_productivity(&db, &remote).unwrap();
            for _ in 0..2 {
                let current = read_productivity(&db).unwrap();
                let merged = crate::data_merge::merge(&base, &ui, &current, "");
                write_productivity(&db, &merged).unwrap();
                let saved = read_productivity(&db).unwrap();
                let tasks = saved["tasks"].as_array().unwrap();
                if change.get("title").is_some() {
                    assert_eq!(tasks.len(), 2);
                    let child = tasks.iter().find(|task| task["id"] != "a").unwrap();
                    assert_eq!(child["title"], "新");
                    assert_eq!(child["date"], "2099-01-02");
                    assert!(child.get("completedAt").is_none());
                } else {
                    assert_eq!(tasks.len(), 1);
                    assert!(tasks[0].get("recurrenceNextId").is_none());
                }
            }
        }
    }

    #[test]
    fn reads_legacy_workspaces_without_nested_projects() {
        let db = open_database_path(Path::new(":memory:")).unwrap();
        let direct = "/workspace/callbridge-service";
        let nested = "/workspace/callbridge-app/artifacts/ios-h5-dev/releases/2";
        let data = json!({
            "workspaces": [
                {"path": "/workspace", "projects": [{"path": direct}, {"path": nested}]},
                {"path": direct, "scanMode": "recursive", "projects": [
                    {"path": direct}, {"path": "/workspace/callbridge-service/web/examples/demo"}
                ]}
            ],
            "projectTags": { (direct): ["服务"], (nested): ["发布"] },
            "preferences": { "project": { "editor": "code" } }
        });
        write_projects(&db, &data).unwrap();

        let cached = read_projects(&db).unwrap()["data"].clone();
        assert_eq!(
            cached["workspaces"],
            json!([
                {"path": "/workspace", "projects": [{"path": direct}], "excludedProjectPaths": {}},
                {"path": direct, "projects": [{"path": direct}], "excludedProjectPaths": {}}
            ])
        );
        assert_eq!(cached["projectTags"], data["projectTags"]);
        assert_eq!(cached["preferences"], data["preferences"]);
    }

    #[test]
    fn migrates_legacy_tasks_without_losing_records() {
        let path =
            std::env::temp_dir().join(format!("runproject-legacy-{}.db", uuid::Uuid::new_v4()));
        {
            let db = Connection::open(&path).unwrap();
            db.execute_batch("CREATE TABLE tasks(id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL);").unwrap();
            db.execute(
                "INSERT INTO tasks VALUES(?1,?2,?3)",
                params!["old", r#"{"id":"old","title":"保留旧任务"}"#, 10],
            )
            .unwrap();
        }
        for _ in 0..2 {
            let db = open_database_path(&path).unwrap();
            let data = read_productivity(&db).unwrap();
            assert_eq!(data["tasks"], json!([{"id":"old","title":"保留旧任务"}]));
            assert_eq!(
                db.query_row("SELECT position FROM tasks", [], |r| r.get::<_, i64>(0))
                    .unwrap(),
                1
            );
        }
        std::fs::remove_file(path).unwrap();
    }
    #[test]
    fn shared_write_lifecycle_survives_stale_ui_merges_and_persists_exactly_once() {
        let path =
            std::env::temp_dir().join(format!("runproject-recurrence-{}.db", uuid::Uuid::new_v4()));
        let mut db = open_database_path(&path).unwrap();
        let base = json!({"tasks":[{"id":"monthly","title":"保留笔记","date":"2099-01-31","repeat":"每月","done":false,"status":"pending","custom":{"nested":"kept"}}],"lists":[]});
        {
            let tx = db
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .unwrap();
            write_productivity(&tx, &base).unwrap();
            tx.commit().unwrap();
        }
        // MCP mutates the authoritative document in an immediate transaction.
        let first = {
            let tx = db
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .unwrap();
            let mut data = read_productivity(&tx).unwrap();
            data["tasks"][0]["done"] = json!(true);
            data["tasks"][0]["status"] = json!("done");
            let saved = write_productivity(&tx, &data).unwrap();
            tx.commit().unwrap();
            saved
        };
        assert_eq!(first["tasks"].as_array().unwrap().len(), 2);
        assert_eq!(first["tasks"][0]["date"], "2099-02-28");
        assert_eq!(first["tasks"][0]["custom"], base["tasks"][0]["custom"]);
        let next_id = first["tasks"][0]["id"].clone();
        // A UI still holding the pre-completion snapshot concurrently changes the title.
        {
            let tx = db
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .unwrap();
            let mut local = base.clone();
            local["tasks"][0]["title"] = json!("另一端编辑");
            local["tasks"][0]["done"] = json!(true);
            local["tasks"][0]["status"] = json!("done");
            let current = read_productivity(&tx).unwrap();
            let merged = crate::data_merge::merge(&base, &local, &current, "");
            let saved = write_productivity(&tx, &merged).unwrap();
            assert_eq!(saved["tasks"].as_array().unwrap().len(), 2);
            assert_eq!(saved["tasks"][0]["title"], "另一端编辑");
            assert_eq!(saved["tasks"][0]["recurrenceNextId"], next_id);
            tx.commit().unwrap();
        }
        // Editing the child, undoing the parent, and completing again never resets that edit.
        for completed in [false, true] {
            let tx = db
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .unwrap();
            let mut data = read_productivity(&tx).unwrap();
            for task in data["tasks"].as_array_mut().unwrap() {
                if task["id"] == "monthly" {
                    task["done"] = json!(completed);
                    task["status"] = json!(if completed { "done" } else { "pending" });
                } else {
                    task["title"] = json!("独立修改下次任务");
                }
            }
            let saved = write_productivity(&tx, &data).unwrap();
            assert_eq!(saved["tasks"].as_array().unwrap().len(), 2);
            assert_eq!(
                saved["tasks"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|task| task["id"] == next_id)
                    .unwrap()["title"],
                "独立修改下次任务"
            );
            tx.commit().unwrap();
        }
        drop(db);
        let db = open_database_path(&path).unwrap();
        assert_eq!(
            read_productivity(&db).unwrap()["tasks"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        drop(db);
        std::fs::remove_file(path).unwrap();
    }
    #[test]
    fn new_task_in_concurrently_removed_list_moves_to_inbox() {
        let base = json!({"lists":[["已移除","0"]],"tasks":[]});
        let local = json!({"lists":[["已移除","0"]],"tasks":[{"id":"new","list":"已移除","lists":["已移除"]}]});
        let remote = json!({"lists":[],"tasks":[]});
        let mut result = crate::data_merge::merge(&base, &local, &remote, "");
        repair_removed_list_references(&base, &mut result);
        assert_eq!(result["tasks"][0]["list"], "收件箱");
        assert_eq!(result["tasks"][0]["lists"], json!(["收件箱"]));
    }
}
