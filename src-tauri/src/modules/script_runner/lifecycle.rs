use super::*;

pub(crate) struct ProjectScript {
    context: runtime::ProjectRuntime,
    command: Value,
}

impl ProjectScript {
    pub(crate) fn check_preview(self, expected: Option<&str>) -> Result<Self, String> {
        if expected.is_some_and(|body| self.command["script"] != body) {
            return Err("脚本内容已变化，请刷新项目，核对命令后再运行".into());
        }
        Ok(self)
    }

    fn build<T>(
        &self,
        builder: fn(&str, &str, Option<&str>, &runtime::Executables) -> Result<T, String>,
    ) -> Result<T, String> {
        let version = self.context.version.as_deref();
        if let (Some("mise"), Some(mise)) = (version, self.context.tools.mise.as_deref()) {
            runtime::check_mise(
                mise,
                Path::new(
                    self.context.project["path"]
                        .as_str()
                        .ok_or("项目路径无效")?,
                ),
            )?;
        }
        builder(
            self.context.manager()?,
            self.command["name"].as_str().ok_or("脚本名称无效")?,
            version,
            &self.context.tools,
        )
    }

    #[cfg(test)]
    pub(crate) fn for_kitty(self) -> Result<(Value, Value, String), String> {
        let line = self.build(runtime::script_command)?;
        Ok((self.context.project, self.command, line))
    }

    pub(crate) fn for_terminal(self) -> Result<(Value, Value, CommandBuilder), String> {
        let cmd = self.build(runtime::pty_command)?;
        Ok((self.context.project, self.command, cmd))
    }
}

impl ScriptRunner {
    pub(super) fn operation_lock(
        &self,
        path: &str,
        script: &str,
    ) -> Result<Arc<Mutex<()>>, String> {
        let mut operations = self.operations.lock().map_err(|e| e.to_string())?;
        operations.retain(|_, lock| lock.strong_count() > 0);
        let key = (path.to_owned(), script.to_owned());
        if let Some(lock) = operations.get(&key).and_then(Weak::upgrade) {
            return Ok(lock);
        }
        let lock = Arc::new(Mutex::new(()));
        operations.insert(key, Arc::downgrade(&lock));
        Ok(lock)
    }

    pub(crate) fn prepare_start(
        database: &Path,
        project_path: &str,
        script: &str,
    ) -> Result<ProjectScript, String> {
        let context = runtime::ProjectRuntime::load(database, Path::new(project_path))?
            .ok_or("项目未添加到工作区，请先 add_workspace 或 refresh_workspace")?;
        let package = context.package.as_ref().map_err(Clone::clone)?;
        let script_body = package["scripts"][script]
            .as_str()
            .ok_or("package.json 中不存在该脚本，请刷新项目后重试")?;
        let command = json!({"name":script,"script":script_body});
        Ok(ProjectScript { context, command })
    }

    pub fn start(
        &self,
        database: &Path,
        project_path: &str,
        script: &str,
        emit: EventSink,
    ) -> Result<ScriptRun, String> {
        self.start_checked(database, project_path, script, None, emit)
    }

    pub(super) fn start_checked(
        &self,
        database: &Path,
        project_path: &str,
        script: &str,
        expected: Option<&str>,
        emit: EventSink,
    ) -> Result<ScriptRun, String> {
        let path =
            std::fs::canonicalize(project_path).map_err(|e| format!("项目路径不可用: {e}"))?;
        let path = path.to_string_lossy().to_string();
        let lock = self.operation_lock(&path, script)?;
        let _operation = lock.lock().map_err(|e| e.to_string())?;
        let _branch_guard = crate::modules::git::project_run_guard(Path::new(&path))?;
        let request =
            Self::prepare_start(database, project_path, script)?.check_preview(expected)?;
        if request.context.project["path"] != path {
            return Err("项目路径已变更，请重新打开项目".into());
        }
        if let Some(run) = self
            .list(Some(&path), true)?
            .into_iter()
            .find(|run| run.command["name"] == script)
        {
            return Ok(run);
        }
        let (project, command, program) = request.for_terminal()?;
        let run = self.launch(project, command, program, emit)?;
        crate::command_usage::record(database, &run);
        Ok(run)
    }

    pub fn restart(&self, database: &Path, id: &str, emit: EventSink) -> Result<ScriptRun, String> {
        let entry = self.entry(id)?;
        let original = entry.lock().map_err(|e| e.to_string())?.info.clone();
        let path = original.project["path"].as_str().ok_or("项目路径无效")?;
        let script = original.command["name"].as_str().ok_or("脚本名称无效")?;
        let lock = self.operation_lock(path, script)?;
        let _operation = lock.lock().map_err(|e| e.to_string())?;
        // Retried requests refer to the old execution, never restart its successor.
        let successor = entry
            .lock()
            .map_err(|e| e.to_string())?
            .info
            .restarted_as
            .clone();
        if let Some(id) = successor {
            return self.get(&id);
        }
        if let Some(run) = self
            .list(Some(path), true)?
            .into_iter()
            .find(|run| run.id != original.id && run.command["name"] == script)
        {
            entry.lock().unwrap().info.restarted_as = Some(run.id.clone());
            self.publish_run(id);
            return Ok(run);
        }
        let _branch_guard = crate::modules::git::project_run_guard(Path::new(path))?;
        let original_path = original.project["sourcePath"].as_str().unwrap_or(path);
        let prepared = Self::prepare_start(database, original_path, script)
            .and_then(|request| {
                if request.context.project["path"] != path {
                    return Err("原项目路径已变更，请重新打开项目".into());
                }
                Ok(request)
            })
            .and_then(ProjectScript::for_terminal)
            .inspect_err(|error| {
                entry.lock().unwrap().info.error = Some(error.clone());
                self.publish_run(id);
            })?;
        {
            let mut record = entry.lock().unwrap();
            record.info.restart_pending = true;
            record.info.error = None;
        }
        self.publish_run(id);
        let result: Result<ScriptRun, String> = (|| {
            let stopped = self.stop(id, false)?;
            if active(&stopped.status) {
                return Err("旧进程尚未退出，请稍后重试".into());
            }
            let run = self.launch(prepared.0, prepared.1, prepared.2, emit)?;
            crate::command_usage::record(database, &run);
            Ok(run)
        })();
        {
            let mut record = entry.lock().unwrap();
            record.info.restart_pending = false;
            match &result {
                Ok(run) => record.info.restarted_as = Some(run.id.clone()),
                Err(error) => record.info.error = Some(error.clone()),
            }
        }
        self.publish_run(id);
        result
    }

    pub(super) fn publish_run(&self, id: &str) {
        if let Ok(entry) = self.entry(id) {
            let (info, emit) = {
                let record = entry.lock().unwrap();
                (record.info.clone(), record.emit.clone())
            };
            emit("script-run-updated", json!(info));
        }
    }
}
