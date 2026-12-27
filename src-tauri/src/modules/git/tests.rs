use super::*;
use std::fs;
use tempfile::TempDir;

fn git(path: &str, args: &[&str]) {
    let output = Command::new("git")
        .current_dir(path)
        .env(
            "GIT_CONFIG_GLOBAL",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
        )
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .args([
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@example.org",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

fn repo() -> (TempDir, String) {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("测试 repo");
    fs::create_dir_all(root.join("docs")).unwrap();
    let path = root.to_str().unwrap().to_string();
    git(&path, &["init", "-q", "-b", "main"]);
    fs::write(root.join(".gitignore"), "ignored-file\ncache/\n").unwrap();
    fs::write(root.join("docs/text"), "committed").unwrap();
    git(&path, &["add", "."]);
    git(&path, &["commit", "-qm", "initial"]);
    git(&path, &["branch", "docs"]);
    (temp, path)
}

fn linked_tree(temp: &TempDir, path: &str) -> String {
    let linked = temp
        .path()
        .join("测试 linked")
        .to_str()
        .unwrap()
        .to_string();
    git(path, &["worktree", "add", &linked, "docs"]);
    linked
}

#[test]
fn deleted_branch_never_restores_the_same_named_directory() {
    let (_temp, path) = repo();
    assert!(list_branches_impl(path.clone())
        .unwrap()
        .iter()
        .any(|b| b.name == "docs"));
    git(&path, &["branch", "-d", "docs"]);
    let edited = Path::new(&path).join("docs/text");
    fs::write(&edited, "local changes").unwrap();
    let result = switch_branch_impl(path.clone(), "docs".into());
    assert_eq!(fs::read_to_string(edited).unwrap(), "local changes");
    assert!(result.is_err());
    assert_eq!(
        run_git_command(&["symbolic-ref", "HEAD"], &path)
            .unwrap()
            .trim(),
        "refs/heads/main"
    );
}

#[test]
fn switch_checks_out_local_branch_even_if_a_tag_has_the_same_name() {
    let (_temp, path) = repo();
    git(&path, &["tag", "docs"]);
    assert!(list_branches_impl(path.clone())
        .unwrap()
        .iter()
        .any(|b| b.name == "docs"));
    switch_branch_impl(path.clone(), "docs".into()).unwrap();
    assert_eq!(
        run_git_command(&["symbolic-ref", "HEAD"], &path)
            .unwrap()
            .trim(),
        "refs/heads/docs"
    );
}

#[test]
fn first_worktree_is_main_even_when_viewed_from_a_linked_directory() {
    let (temp, path) = repo();
    let linked = linked_tree(&temp, &path);
    let trees = list_worktrees_impl(linked).unwrap();
    assert!(trees[0].is_main);
    assert_eq!(trees[0].branch, "main");
    assert!(!trees[1].is_main);
    assert_eq!(trees[1].branch, "docs");
}

#[test]
fn script_launches_share_the_checkout_and_block_branch_changes() {
    let (_temp, path) = repo();
    let root = Path::new(&path);
    let _first = crate::modules::git::project_run_guard(root).unwrap();
    let _second = crate::modules::git::project_run_guard(&root.join("docs")).unwrap();
    assert!(switch_branch_impl(path.clone(), "docs".into()).is_err());
    drop(_first);
    drop(_second);
    let _changing = super::super::guard::change_guard(root).unwrap();
    assert!(crate::modules::git::project_run_guard(&root.join("docs")).is_err());
}

#[test]
fn worktree_removal_checks_ignored_files_and_revalidates_after_preview() {
    let (temp, path) = repo();
    let linked = linked_tree(&temp, &path);
    let preview = preview_removal(&path, &linked).unwrap();
    assert!(preview.ignored.is_empty());
    let ignored = Path::new(&linked).join("ignored-file");
    fs::write(&ignored, "local test data").unwrap();
    assert!(remove_worktree_impl(&path, &preview, false).is_err());
    let changed = preview_removal(&path, &linked).unwrap();
    assert_eq!(changed.ignored, vec!["ignored-file"]);
    assert!(remove_worktree_impl(&path, &changed, false).is_err());
    assert!(ignored.exists());
    fs::remove_file(&ignored).unwrap();
    assert!(remove_worktree_impl(&path, &changed, true).is_err());
    let clean = preview_removal(&path, &linked).unwrap();
    remove_worktree_impl(&path, &clean, false).unwrap();
    assert!(!Path::new(&linked).exists());
}

#[test]
fn worktree_removal_rejects_local_files_hidden_from_git_status() {
    for flag in ["--assume-unchanged", "--skip-worktree"] {
        let (temp, path) = repo();
        let linked = linked_tree(&temp, &path);
        let clean = preview_removal(&path, &linked).unwrap();
        git(&linked, &["update-index", flag, "--", "docs/text"]);
        let local = Path::new(&linked).join("docs/text");
        fs::write(&local, "local changes invisible to status").unwrap();

        let error = preview_removal(&path, &linked).unwrap_err();
        assert!(error.contains("docs/text"), "{flag}: {error}");
        assert!(remove_worktree_impl(&path, &clean, true).is_err());
        assert_eq!(
            fs::read_to_string(local).unwrap(),
            "local changes invisible to status"
        );
    }
}

#[test]
fn absent_sparse_checkout_files_do_not_block_worktree_removal() {
    let (temp, path) = repo();
    let linked = linked_tree(&temp, &path);
    git(
        &linked,
        &["update-index", "--skip-worktree", "--", "docs/text"],
    );
    fs::remove_file(Path::new(&linked).join("docs/text")).unwrap();
    let preview = preview_removal(&path, &linked).unwrap();
    remove_worktree_impl(&path, &preview, false).unwrap();
    assert!(!Path::new(&linked).exists());
}

#[test]
fn primary_current_unrelated_and_dirty_worktrees_cannot_be_removed() {
    let (temp, path) = repo();
    let linked = linked_tree(&temp, &path);
    assert!(preview_removal(&linked, &path).is_err());
    assert!(preview_removal(&linked, &linked).is_err());
    assert!(preview_removal(&path, &path).is_err());
    assert!(preview_removal(&path, temp.path().to_str().unwrap()).is_err());
    let preview = preview_removal(&path, &linked).unwrap();
    fs::write(Path::new(&linked).join("docs/text"), "local changes").unwrap();
    assert!(preview_removal(&path, &linked).is_err());
    assert!(remove_worktree_impl(&path, &preview, true).is_err());
    assert!(Path::new(&linked).is_dir());
}

#[test]
fn switching_branches_preserves_ignored_local_files() {
    let (_temp, path) = repo();
    git(&path, &["switch", "docs"]);
    let local = Path::new(&path).join("ignored-file");
    fs::write(&local, "belongs to branch docs").unwrap();
    git(&path, &["add", "-f", "ignored-file"]);
    git(&path, &["commit", "-qm", "tracked only on docs"]);
    git(&path, &["switch", "main"]);
    fs::write(&local, "local changes").unwrap();
    let result = switch_branch_impl(path, "docs".into());
    assert_eq!(fs::read_to_string(local).unwrap(), "local changes");
    assert!(result.is_err());
}

#[test]
fn worktree_with_ignored_directory_requires_matching_preview_and_consent() {
    let (temp, path) = repo();
    let linked = linked_tree(&temp, &path);
    let local = Path::new(&linked).join("cache");
    fs::create_dir(&local).unwrap();
    fs::write(local.join("data"), "test-only").unwrap();
    let preview = preview_removal(&path, &linked).unwrap();
    assert_eq!(preview.ignored, vec!["cache/"]);
    assert!(remove_worktree_impl(&path, &preview, false).is_err());
    git(&linked, &["commit", "--allow-empty", "-qm", "updated head"]);
    assert!(remove_worktree_impl(&path, &preview, true).is_err());
    assert!(local.join("data").is_file());
    let fresh = preview_removal(&path, &linked).unwrap();
    remove_worktree_impl(&path, &fresh, true).unwrap();
    assert!(!local.exists());
}
