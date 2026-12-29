import { useState } from "react";
import { RefreshCw, Info } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import ProjectTip from "./ProjectTip";
import DebugInfoPanel from "./DebugInfoPanel";
import GitBranchSelector from "./GitBranchSelector";
import NodeVersionSelector from "./NodeVersionSelector";
import PackageManagerBadge from "./PackageManagerBadge";
import EditorSelector from "./EditorSelector";
import GitWorktreeDialog from "./GitWorktreeDialog";
import { useToast } from "@/hooks/use-toast";
import OpenProjectFolderButton from "@/components/OpenProjectFolderButton";

function ProjectInfoCard({
  project,
  showDebugInfo,
  onToggleDebugInfo,
  branches,
  currentBranch,
  isLoadingBranches,
  onSwitchBranch,
  runtime,
  onManagerChange,
  installedVersions,
  isLoadingVersions,
  onVersionChange,
  onInstallNode,
  selectedEditor,
  availableEditors,
  isLoadingEditors,
  onEditorChange,
  onRefreshEditors,
  onRefreshProjectInfo,
  isRefreshingProjectInfo,
}) {
  const [worktrees, setWorktrees] = useState([]);
  const [showWorktreeDialog, setShowWorktreeDialog] = useState(false);
  const [isLoadingWorktrees, setIsLoadingWorktrees] = useState(false);
  const { toast } = useToast();

  const handleCopyProjectPath = async () => {
    try {
      await navigator.clipboard.writeText(project.path);
      toast({ description: "项目地址已复制到剪贴板" });
    } catch (error) {
      toast({
        title: "复制失败",
        description: String(error),
        variant: "destructive",
      });
    }
  };

  const loadWorktrees = async () => {
    if (!project?.path) return;
    setIsLoadingWorktrees(true);
    try {
      const worktreeList = await invoke("list_worktrees", {
        projectPath: project.path,
      });
      setWorktrees(worktreeList);
    } catch (error) {
      console.error("加载 Worktree 失败:", error);
      setWorktrees([]);
    } finally {
      setIsLoadingWorktrees(false);
    }
  };

  const handleCreateWorktree = async (branch, worktreeName) => {
    try {
      const worktreePath = `${project.path}/${worktreeName}`;
      await invoke("create_worktree", {
        projectPath: project.path,
        branch: branch,
        worktreePath: worktreePath,
      });
      toast({
        title: "创建成功",
        description: `已为分支 ${branch} 创建 worktree`,
      });
      loadWorktrees();
    } catch (error) {
      console.error("创建 Worktree 失败:", error);
      toast({
        title: "创建失败",
        description: error.toString(),
        variant: "destructive",
      });
    }
  };

  const previewWorktree = (worktreePath) =>
    invoke("preview_worktree_removal", { projectPath: project.path, worktreePath });

  const handleRemoveWorktree = async (preview, removeIgnored) => {
    await invoke("remove_worktree", { projectPath: project.path, preview, removeIgnored });
    toast({ title: "已删除 Worktree", description: preview.path });
    await loadWorktrees();
  };

  const handleOpenWorktree = async (worktreePath) => {
    try {
      await invoke("open_in_finder", { path: worktreePath });
    } catch (error) {
      console.error("打开 Worktree 失败:", error);
      toast({
        title: "打开失败",
        description: error.toString(),
        variant: "destructive",
      });
    }
  };

  const handleOpenWorktreeDialog = () => {
    loadWorktrees();
    setShowWorktreeDialog(true);
  };

  return (
    <section className="project-info" aria-label="项目详情">
      <div className="project-heading">
        <span className="project-folder" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate" title={project.name}>
            {project.name}
          </h2>
          <ProjectTip item={project}>
            <button
              type="button"
              className="project-path"
              onClick={handleCopyProjectPath}
              aria-label="复制项目地址"
            >
              {project.path}
            </button>
          </ProjectTip>
        </div>
        <div className="project-actions">
          <OpenProjectFolderButton
            key={project.path}
            project={project}
            iconOnly
          />
          <button
            type="button"
            className="project-tool"
            disabled={isRefreshingProjectInfo}
            title="刷新项目详情"
            aria-label="刷新项目详情"
            onClick={onRefreshProjectInfo}
          >
            <RefreshCw
              size={16}
              className={isRefreshingProjectInfo ? "animate-spin" : ""}
            />
          </button>
          <button
            type="button"
            className="project-tool"
            title="调试信息"
            aria-label="调试信息"
            aria-expanded={showDebugInfo}
            onClick={onToggleDebugInfo}
          >
            <Info size={16} />
          </button>
        </div>
      </div>
      <div className="project-env">
        <EditorSelector
          project={project}
          selectedEditor={selectedEditor}
          availableEditors={availableEditors}
          isLoadingEditors={isLoadingEditors}
          onEditorChange={onEditorChange}
          onRefreshEditors={onRefreshEditors}
        />

        <GitBranchSelector
          branches={branches}
          currentBranch={currentBranch}
          isLoadingBranches={isLoadingBranches}
          onSwitchBranch={onSwitchBranch}
          onOpenWorktreeDialog={handleOpenWorktreeDialog}
        />

        {runtime && (
          <div className="env-group env-runtimes">
            <NodeVersionSelector
              runtime={runtime}
              installedVersions={installedVersions}
              isLoadingVersions={isLoadingVersions}
              onVersionChange={onVersionChange}
              onInstallNode={onInstallNode}
            />

            <PackageManagerBadge runtime={runtime} onChange={onManagerChange} />
          </div>
        )}
      </div>
      {(runtime?.missingMise || runtime?.missingBun) && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {runtime.missingMise
            ? "未检测到 mise，请安装后刷新项目，或切换运行环境。"
            : "未检测到 Bun，请安装后刷新项目，或切换包管理器。"}
        </p>
      )}
      {project.metadataError && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          {project.metadataError}
        </p>
      )}
      {showDebugInfo && (
        <DebugInfoPanel
          project={project}
          runtime={runtime}
          sortedCommands={project.commands || []}
        />
      )}

      {showWorktreeDialog && (
        <GitWorktreeDialog
          isOpen
          project={project}
          onClose={() => setShowWorktreeDialog(false)}
          worktrees={worktrees}
          branches={branches}
          onCreateWorktree={handleCreateWorktree}
          onPreviewWorktree={previewWorktree}
          onRemoveWorktree={handleRemoveWorktree}
          onOpenWorktree={handleOpenWorktree}
          loading={isLoadingWorktrees}
          availableEditors={availableEditors}
        />
      )}
    </section>
  );
}

export default ProjectInfoCard;
