import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { FolderOpen, GitBranch, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import traeIcon from '@/assets/icons/www.trae.ai.ico';
import cursorIcon from '@/assets/icons/cursor.com.ico';

const EDITOR_ICONS = { trae: traeIcon, cursor: cursorIcon };

export default function GitWorktreeDialog({
  isOpen,
  onClose,
  worktrees,
  loading,
  branches,
  onCreateWorktree,
  onPreviewWorktree,
  onRemoveWorktree,
  onOpenWorktree,
  availableEditors,
}) {
  const dialog = useRef(null);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [worktreeName, setWorktreeName] = useState('');
  const { toast } = useToast();
  const [preview, setPreview] = useState(null);
  const [removeIgnored, setRemoveIgnored] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const panel = dialog.current;
    panel.showModal();
    return () => panel.close();
  }, [isOpen]);
  if (!isOpen) return null;

  function selectBranch(event) {
    const name = event.target.value;
    setSelectedBranch(name);
    setWorktreeName(name ? `${name.replace(/[^a-zA-Z0-9-]/g, '-')}-worktree` : '');
  }

  function create(event) {
    event.preventDefault();
    if (!selectedBranch || !worktreeName) return;
    onCreateWorktree(selectedBranch, worktreeName);
    setSelectedBranch('');
    setWorktreeName('');
  }

  async function openEditor(projectPath, editorId) {
    try {
      await invoke('open_project_in_editor', { editorId, projectPath });
    } catch (error) {
      toast({ title: '打开项目失败', description: String(error), variant: 'destructive' });
    }
  }

  async function checkRemoval(path) {
    if (pending) return;
    setPending(true);
    setError('');
    setRemoveIgnored(false);
    try {
      setPreview(await onPreviewWorktree(path));
    } catch (failure) {
      setError(String(failure));
    } finally {
      setPending(false);
    }
  }

  async function confirmRemoval() {
    if (pending || !preview || (preview.ignored.length && !removeIgnored)) return;
    setPending(true);
    try {
      await onRemoveWorktree(preview, removeIgnored);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setPreview(null);
      setPending(false);
    }
  }

  if (preview) {
    return (
      <dialog
        ref={dialog}
        className="worktree-dialog"
        aria-labelledby="worktree-delete-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!pending) setPreview(null);
        }}
      >
        <h2 id="worktree-delete-title" className="text-lg font-semibold">删除 Worktree？</h2>
        <p className="mt-3 break-all text-sm">将永久删除此目录及其中的文件。分支会保留。</p>
        <p className="mt-3 break-all text-sm font-medium">{preview.branch || 'HEAD'}</p>
        <p className="mt-1 break-all text-xs font-mono text-muted-foreground">{preview.path}</p>
        {preview.ignored.length > 0 && (
          <div className="mt-4 text-sm">
            <p className="text-destructive">
              以下 {preview.ignored.length} 项已被 Git 忽略，包含的文件也会被删除，无法通过 Git 恢复。
            </p>
            <ul className="mt-2 max-h-32 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs">
              {preview.ignored.map((name) => <li key={name} className="break-all">{name}</li>)}
            </ul>
            <label className="mt-3 flex items-center gap-2">
              <input
                type="checkbox"
                checked={removeIgnored}
                disabled={pending}
                onChange={(event) => setRemoveIgnored(event.target.checked)}
              />
              已备份或不再需要这些文件
            </label>
          </div>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button autoFocus type="button" variant="ghost" disabled={pending} onClick={() => setPreview(null)}>
            取消
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending || (preview.ignored.length > 0 && !removeIgnored)}
            onClick={confirmRemoval}
          >
            确认删除
          </Button>
        </div>
      </dialog>
    );
  }

  const supported = availableEditors.filter((editor) => EDITOR_ICONS[editor.id]);
  const installed = supported.filter((editor) => editor.installed);
  const editors = installed.length ? installed : supported;
  const used = new Set(worktrees.map((tree) => tree.branch));
  const choices = branches.filter((branch) => !used.has(branch.name));

  return (
    <dialog
      ref={dialog}
      className="worktree-dialog"
      aria-labelledby="worktree-title"
      onCancel={onClose}
    >
      <header className="flex items-center justify-between">
        <h2 id="worktree-title" className="text-lg font-semibold">
          Git Worktree 管理
        </h2>
        <button type="button" className="project-tool" aria-label="关闭" onClick={onClose}>
          <X size={17} />
        </button>
      </header>
      <p className="text-xs text-muted-foreground mt-1">为不同分支创建独立的工作目录。</p>
      <form className="flex flex-wrap gap-2 my-6" onSubmit={create}>
        <select
          className="flex-1 min-w-36 rounded-lg bg-muted px-2 h-9 text-sm"
          value={selectedBranch}
          onChange={selectBranch}
          aria-label="选择分支"
          disabled={loading || !choices.length}
        >
          <option value="">{loading || choices.length ? '选择分支' : '没有可用分支'}</option>
          {choices.map((branch) => (
            <option key={branch.name} value={branch.name}>
              {branch.name}
            </option>
          ))}
        </select>
        <Input
          aria-label="Worktree 名称"
          placeholder="Worktree 名称（自动生成）"
          value={worktreeName}
          onChange={(event) => setWorktreeName(event.target.value)}
          className="min-w-40 flex-1 bg-muted border-0"
        />
        <Button type="submit" disabled={loading || pending || !selectedBranch || !worktreeName}>
          <Plus size={15} />
          创建
        </Button>
      </form>
      <h3 className="text-sm font-semibold">现有 Worktree</h3>
      {pending && <p role="status" className="mt-2 text-sm">正在检查本地文件…</p>}
      {error && <p role="alert" className="mt-2 break-all text-sm text-destructive">{error}</p>}
      {loading && (
        <p role="status" className="text-xs text-muted-foreground mt-2">
          正在读取工作目录…
        </p>
      )}
      {!loading && !worktrees.length && (
        <p className="text-sm text-muted-foreground py-8 text-center">暂无 Worktree</p>
      )}
      <ul className="divide-y divide-border/60">
        {worktrees.map((tree) => (
          <li key={tree.path} className="flex items-center justify-between gap-3 flex-wrap py-3">
            <div className="flex-1 min-w-36">
              <div className="flex gap-2 items-center text-sm">
                <GitBranch size={14} className="shrink-0 text-muted-foreground" />
                <span className="break-all">{tree.branch || 'HEAD'}</span>
                {tree.is_main && <span className="text-xs text-primary whitespace-nowrap">主目录</span>}
                {tree.is_current && !tree.is_main && <span className="text-xs text-primary whitespace-nowrap">当前目录</span>}
                {tree.is_detached && (
                  <span className="text-xs text-warning whitespace-nowrap">分离 HEAD</span>
                )}
              </div>
              <p className="mt-1 text-xs font-mono text-muted-foreground break-all">{tree.path}</p>
            </div>
            <div className="flex gap-1 ml-auto">
              {editors.map((editor) => (
                <button
                  className="project-tool"
                  type="button"
                  key={editor.id}
                  onClick={() => openEditor(tree.path, editor.id)}
                  aria-label={`在 ${editor.name} 中打开`}
                  title={`在 ${editor.name} 中打开`}
                >
                  <img src={EDITOR_ICONS[editor.id]} alt="" className="w-4 h-4" />
                </button>
              ))}
              <button
                type="button"
                className="project-tool"
                onClick={() => onOpenWorktree(tree.path)}
                aria-label="在文件管理器中打开"
                title="在文件管理器中打开"
              >
                <FolderOpen size={16} />
              </button>
              {!tree.is_main && !tree.is_current && (
                <button
                  type="button"
                  className="project-tool remove"
                  disabled={pending || loading}
                  onClick={() => checkRemoval(tree.path)}
                  aria-label="删除 Worktree"
                  title="删除 Worktree"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
