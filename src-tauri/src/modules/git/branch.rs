use super::guard::change_guard;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Serialize)]
pub struct GitBranch {
    pub name: String,
    pub is_current: bool,
}

#[derive(Debug, Serialize)]
pub struct GitWorktree {
    pub path: String,
    pub branch: String,
    pub is_main: bool,
    pub is_current: bool,
    pub head: String,
    pub is_detached: bool,
}

fn ensure_git_repository(path: &str) -> Result<(), String> {
    if !Path::new(path).exists() {
        return Err(format!("项目路径不存在: {}", path));
    }

    if Path::new(path).join(".git").exists() {
        return Ok(());
    }

    match Command::new("git")
        .arg("rev-parse")
        .arg("--git-dir")
        .current_dir(path)
        .output()
    {
        Ok(output) if output.status.success() => Ok(()),
        Ok(_) => Err(format!("路径不是 Git 仓库: {}", path)),
        Err(err) => Err(format!("检查 Git 仓库失败: {}", err)),
    }
}

fn run_git_command(args: &[&str], working_dir: &str) -> Result<String, String> {
    match Command::new("git")
        .args(args)
        .current_dir(working_dir)
        .output()
    {
        Ok(output) => {
            if output.status.success() {
                String::from_utf8(output.stdout)
                    .map_err(|_| "Git 输出包含无法正确识别的文件或分支名称，操作已取消".to_string())
            } else {
                Err(String::from_utf8_lossy(&output.stderr).to_string())
            }
        }
        Err(err) => Err(format!("执行 git 命令失败: {}", err)),
    }
}

#[tauri::command]
pub async fn list_branches(project_path: String) -> Result<Vec<GitBranch>, String> {
    tauri::async_runtime::spawn_blocking(move || list_branches_impl(project_path))
        .await
        .map_err(|error| format!("查询 Git 分支任务失败: {}", error))?
}

fn list_branches_impl(project_path: String) -> Result<Vec<GitBranch>, String> {
    ensure_git_repository(&project_path)?;

    let output = run_git_command(
        &[
            "for-each-ref",
            "--format=%(refname:strip=2)::%(HEAD)",
            "refs/heads",
        ],
        &project_path,
    )?;

    let mut branches = Vec::new();

    for line in output.lines() {
        if line.trim().is_empty() {
            continue;
        }

        let mut parts = line.splitn(2, "::");
        let name = parts
            .next()
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        let head_flag = parts.next().unwrap_or("").trim();

        if name.is_empty() {
            continue;
        }

        branches.push(GitBranch {
            name,
            is_current: head_flag == "*",
        });
    }

    Ok(branches)
}

#[tauri::command]
pub async fn switch_branch(project_path: String, branch: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || switch_branch_impl(project_path, branch))
        .await
        .map_err(|error| format!("切换 Git 分支任务失败: {}", error))?
}

fn switch_branch_impl(project_path: String, branch: String) -> Result<String, String> {
    ensure_git_repository(&project_path)?;

    if branch.trim().is_empty() {
        return Err("分支名称不能为空".to_string());
    }

    let _guard = change_guard(Path::new(&project_path))?;
    let reference = format!("refs/heads/{branch}");
    run_git_command(
        &["show-ref", "--verify", "--quiet", &reference],
        &project_path,
    )
    .map_err(|_| "本地分支不存在或不可用，请刷新后重试".to_string())?;
    // checkout can restore files if a branch vanished and its name matches a path.
    run_git_command(
        &[
            "switch",
            "--no-guess",
            "--no-overwrite-ignore",
            "--",
            &branch,
        ],
        &project_path,
    )
    .map_err(|e| format!("切换分支失败: {e}"))?;
    let current = run_git_command(&["symbolic-ref", "HEAD"], &project_path)?;
    if current.trim_end() != reference {
        return Err("当前分支与选择不一致，请刷新后重试".into());
    }
    Ok(format!("已切换到分支 {branch}"))
}

#[tauri::command]
pub async fn list_worktrees(project_path: String) -> Result<Vec<GitWorktree>, String> {
    tauri::async_runtime::spawn_blocking(move || list_worktrees_impl(project_path))
        .await
        .map_err(|error| format!("查询 Git Worktree 任务失败: {}", error))?
}

fn list_worktrees_impl(project_path: String) -> Result<Vec<GitWorktree>, String> {
    ensure_git_repository(&project_path)?;

    let output = run_git_command(&["worktree", "list", "--porcelain", "-z"], &project_path)?;
    let project = Path::new(&project_path)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let mut worktrees = Vec::new();
    // Git lists the primary worktree first, including from linked worktrees.
    // NUL separators preserve whitespace, quotes and non-ASCII paths.
    for record in output.split("\0\0").filter(|s| !s.is_empty()) {
        let mut fields = record.split('\0');
        let path = fields
            .next()
            .and_then(|s| s.strip_prefix("worktree "))
            .ok_or("Git 工作树信息无效")?;
        let mut tree = GitWorktree {
            path: path.to_owned(),
            branch: String::new(),
            is_main: worktrees.is_empty(),
            is_current: Path::new(path)
                .canonicalize()
                .is_ok_and(|root| project.starts_with(root)),
            head: String::new(),
            is_detached: false,
        };
        for field in fields {
            if let Some(head) = field.strip_prefix("HEAD ") {
                tree.head = head.to_owned();
            } else if let Some(branch) = field.strip_prefix("branch refs/heads/") {
                tree.branch = branch.to_owned();
            } else if field == "detached" {
                tree.is_detached = true;
                tree.branch.clone_from(&tree.head);
            }
        }
        worktrees.push(tree);
    }
    Ok(worktrees)
}

#[tauri::command]
pub async fn create_worktree(
    project_path: String,
    branch: String,
    worktree_path: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        create_worktree_impl(project_path, branch, worktree_path)
    })
    .await
    .map_err(|error| format!("创建 Git Worktree 任务失败: {}", error))?
}

fn create_worktree_impl(
    project_path: String,
    branch: String,
    worktree_path: String,
) -> Result<String, String> {
    ensure_git_repository(&project_path)?;

    if branch.trim().is_empty() {
        return Err("分支名称不能为空".to_string());
    }

    if worktree_path.trim().is_empty() {
        return Err("Worktree 路径不能为空".to_string());
    }

    match run_git_command(
        &["worktree", "add", worktree_path.trim(), branch.trim()],
        &project_path,
    ) {
        Ok(_) => Ok(format!(
            "已为分支 {} 创建 worktree: {}",
            branch, worktree_path
        )),
        Err(err) => Err(format!("创建 worktree 失败: {}", err)),
    }
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct WorktreeRemoval {
    path: String,
    branch: String,
    head: String,
    ignored: Vec<String>,
}

#[tauri::command]
pub async fn preview_worktree_removal(
    project_path: String,
    worktree_path: String,
) -> Result<WorktreeRemoval, String> {
    tauri::async_runtime::spawn_blocking(move || preview_removal(&project_path, &worktree_path))
        .await
        .map_err(|error| format!("检查 Git Worktree 任务失败: {error}"))?
}

// Git status and worktree remove both trust these index flags, even for
// locally modified files. An absent skip-worktree entry is normal in a sparse checkout.
fn check_hidden_files(root: &str) -> Result<(), String> {
    let index = run_git_command(&["ls-files", "-v", "-z"], root)?;
    for entry in index.split_terminator('\0') {
        let (flag, file) = entry
            .split_once(' ')
            .ok_or("无法识别 Git 索引中的文件标记，已取消删除")?;
        let skipped = flag.eq_ignore_ascii_case("S");
        if !skipped && !flag.as_bytes().first().is_some_and(u8::is_ascii_lowercase) {
            continue;
        }
        if skipped {
            // A dangling symlink is still local data.
            match Path::new(root).join(file).symlink_metadata() {
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => {
                    return Err(format!("无法检查工作树文件 {file}，已取消删除：{error}"))
                }
                Ok(_) => {}
            }
        }
        let reason = if skipped {
            "skip-worktree"
        } else {
            "assume-unchanged"
        };
        return Err(format!(
            "文件 {file} 标记了 {reason}，Git 可能未显示本地修改。请先备份并检查文件标记，再删除工作树"
        ));
    }
    Ok(())
}

fn preview_removal(project_path: &str, worktree_path: &str) -> Result<WorktreeRemoval, String> {
    let path = Path::new(worktree_path)
        .canonicalize()
        .map_err(|e| format!("工作树路径不可用: {e}"))?;
    let tree = list_worktrees_impl(project_path.to_owned())?
        .into_iter()
        .find(|tree| {
            Path::new(&tree.path)
                .canonicalize()
                .is_ok_and(|p| p == path)
        })
        .ok_or("该工作树已不在仓库中，请刷新后重试")?;
    if tree.is_main || tree.is_current {
        return Err("无法删除主目录或当前工作树".into());
    }
    check_hidden_files(&tree.path)?;
    let status = run_git_command(
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--ignored=matching",
            "--untracked-files=normal",
            "--ignore-submodules=none",
        ],
        &tree.path,
    )?;
    let mut ignored = Vec::new();
    for entry in status.split('\0').filter(|s| !s.is_empty()) {
        let file = entry
            .strip_prefix("!! ")
            .ok_or("工作树中有未提交的更改或未跟踪文件，请先处理后再删除")?;
        ignored.push(file.to_owned());
    }
    Ok(WorktreeRemoval {
        path: tree.path,
        branch: tree.branch,
        head: tree.head,
        ignored,
    })
}

#[tauri::command]
pub async fn remove_worktree(
    project_path: String,
    preview: WorktreeRemoval,
    remove_ignored: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        remove_worktree_impl(&project_path, &preview, remove_ignored)
    })
    .await
    .map_err(|error| format!("删除 Git Worktree 任务失败: {error}"))?
}

fn remove_worktree_impl(
    project_path: &str,
    preview: &WorktreeRemoval,
    remove_ignored: bool,
) -> Result<String, String> {
    let _guard = change_guard(Path::new(&preview.path))?;
    if !preview.ignored.is_empty() && !remove_ignored {
        return Err("请确认已备份工作树中被 Git 忽略的文件".into());
    }
    if preview_removal(project_path, &preview.path)? != *preview {
        return Err("待删除的工作树内容已变化，请重新检查".into());
    }
    run_git_command(&["worktree", "remove", "--", &preview.path], project_path)
        .map_err(|e| format!("删除 worktree 失败: {e}"))?;
    Ok(format!("已删除 worktree: {}", preview.path))
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
