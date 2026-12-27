//! Resolve the same workspace, saved preferences and on-disk versions for both PTY types.
use super::*;
use crate::storage;

pub struct ProjectRuntime {
    pub project: Value,
    pub tools: Executables,
    pub version: Option<String>,
    // A malformed package.json must not prevent opening a shell to fix it.
    pub package: Result<Value, String>,
}

impl ProjectRuntime {
    pub fn load(database: &Path, requested: &Path) -> Result<Option<Self>, String> {
        let path = requested
            .canonicalize()
            .map_err(|e| format!("项目路径不可用: {e}"))?;
        let db = storage::open_database_path(database)?;
        let data = storage::read_projects(&db)?["data"].clone();
        let mut project = None;
        let mut source_paths = Vec::new();
        for w in data["workspaces"].as_array().into_iter().flatten() {
            for p in w["projects"].as_array().into_iter().flatten() {
                let Some(source) = p["path"].as_str() else {
                    continue;
                };
                if source_paths.contains(&source)
                    || !std::fs::canonicalize(source).is_ok_and(|p| p == path)
                {
                    continue;
                }
                source_paths.push(source);
                // Preserve aliases for UI matching, but keep a single canonical run identity.
                if project.is_none() || Path::new(source) == requested {
                    project = Some((p, w["path"].as_str()));
                }
            }
        }
        let Some((stored, workspace)) = project else {
            return Ok(None);
        };
        let mut project = stored.clone();
        let manifest = std::fs::read_to_string(path.join("package.json"))
            .map_err(|e| e.to_string())
            .and_then(|text| serde_json::from_str::<Value>(&text).map_err(|e| e.to_string()));
        let package = manifest.as_ref().unwrap_or(&Value::Null);
        let canonical = path.to_string_lossy().to_string();
        let stored_path = stored["path"].as_str().unwrap_or("");
        let key = |name: &Value| format!("{}_{stored_path}", name.as_str().unwrap_or(""));
        // A saved "automatic" selection removes that field. Never revive a
        // previously overridden version from a legacy package-name preference.
        let preferences = &data["preferences"];
        let preference = preferences
            .get(key(&project["name"]))
            .or_else(|| preferences.get(key(&package["name"])))
            .unwrap_or(&Value::Null);
        let root = workspace.and_then(|dir| std::fs::canonicalize(dir).ok());
        let tools = project_scanner::detect_project_tools(&path, root.as_deref());
        project["nodeVersion"] = json!(tools.node_version);
        let manager = preference["packageManager"]
            .as_str()
            .filter(|v| !matches!(*v, "" | "auto"))
            .unwrap_or(&tools.package_manager);
        let installed = Executables::discover();
        let version = runtime_version(
            preference,
            &project,
            tools.mise_config.is_some() && installed.mise.is_some(),
            manager,
        );
        let version = version.map(str::to_owned);
        project["packageManager"] = json!(manager);
        project["miseConfig"] = json!(tools.mise_config);
        project["sourcePath"] = json!(stored_path);
        project["sourcePaths"] = json!(source_paths);
        project["path"] = json!(canonical);
        Ok(Some(Self {
            project,
            tools: installed,
            version,
            package: manifest,
        }))
    }

    pub fn manager(&self) -> Result<&str, String> {
        self.project["packageManager"]
            .as_str()
            .ok_or_else(|| "包管理器无效".into())
    }
}
