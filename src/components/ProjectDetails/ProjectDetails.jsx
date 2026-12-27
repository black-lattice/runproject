import { projectPreference } from "@/utils/projectModel";
import { useState, useEffect, useCallback, useRef } from "react";
import { flushProjectData, persistProjectPreference, useProjectPreferences } from "@/store/dataSync";
import { useBranchState, withBranchChange } from "@/store/useBranchState";
import { resolveProjectRuntime } from "@/utils/projectRuntime";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Info } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAppStore } from "@/store/useAppStore";
import { Button } from "@/components/ui/button";
import ProjectInfoCard from "./ProjectInfoCard";
import CommandList from "./CommandList";

const EDITORS_CACHE_TTL = 1000 * 60 * 60 * 24;
const GIT_BRANCHES_CACHE_TTL = 15_000;
const NODE_VERSIONS_CACHE_TTL = 1000 * 60 * 60 * 24;
const PROJECT_DETAILS_IDLE_DELAY = 200;
const NO_VERSIONS = [];

function ProjectDetails({
  project,
  runningCommands,
  onExecuteCommand,
  onStopCommand,
  onGetInstalledVersions,
}) {
  const [showDebugInfo, setShowDebugInfo] = useState(false);
  const [detected, setDetected] = useState(null);
  const [installedVersions, setInstalledVersions] = useState(NO_VERSIONS);
  const [isLoadingVersions, setIsLoadingVersions] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorInfo, setErrorInfo] = useState(null);

  const [branches, setBranches] = useState([]);
  const [currentBranch, setCurrentBranch] = useState("");
  const [isLoadingBranches, setIsLoadingBranches] = useState(false);
  const [availableEditors, setAvailableEditors] = useState([]);
  const [isLoadingEditors, setIsLoadingEditors] = useState(false);
  const isRefreshingProjectInfo = useBranchState((state) => Boolean(state.busy[project?.path]));
  const latestProjectPathRef = useRef(project?.path);
  const { toast } = useToast();
  const {
    workspaces,
    setAvailableEditorsCache,
    setGitBranchesCache,
    commandTags,
    setCommandTags,
    setWorkspaces,
    normalizeProject,
  } = useAppStore();

  useEffect(() => {
    latestProjectPathRef.current = project?.path;
  }, [project?.path]);

  const preferences = useProjectPreferences();
  const workspace = workspaces.find((item) =>
    item.projects?.some((entry) => entry.path === project?.path),
  );
  const workspacePath = workspace?.path;
  const isNode = !project?.projectType || project.projectType === "node";

  useEffect(() => {
    if (!isNode || !project?.path || !isTauri() || isRefreshingProjectInfo) return;
    let cancelled = false;
    const projectPath = project.path;
    invoke("get_project_runtime", { projectPath, workspacePath })
      .then((tools) => {
        if (!cancelled) setDetected({ projectPath, ...tools });
      })
      .catch((error) => {
        if (cancelled) return;
        console.warn("检测项目运行环境失败", error);
        setDetected(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    isNode,
    project?.path,
    workspacePath,
    workspace?._cacheVersion,
    currentBranch,
    installedVersions,
    isRefreshingProjectInfo,
  ]);

  const sortedCommands = project?.commands || [];

  const getCachedBranches = useCallback((projectPath) => {
    const { gitBranchesCache } = useAppStore.getState();
    const cachedData = gitBranchesCache[projectPath];
    if (
      cachedData &&
      Date.now() - (cachedData.fetchedAt || 0) < GIT_BRANCHES_CACHE_TTL
    ) {
      return cachedData.branches || [];
    }
    return null;
  }, []);

  const applyBranches = useCallback((branchList) => {
    setBranches(branchList);
    const current = branchList.find((b) => b.is_current);
    setCurrentBranch(current ? current.name : "");
  }, []);

  const loadGitBranches = async ({ forceRefresh = false } = {}) => {
    if (!project?.path) return;
    const projectPath = project.path;
    try {
      let branchList = !forceRefresh ? getCachedBranches(projectPath) : null;
      if (!branchList) {
        if (latestProjectPathRef.current === projectPath) setIsLoadingBranches(true);
        branchList = await invoke("list_branches", {
          projectPath,
        });
        setGitBranchesCache(projectPath, branchList);
      }

      if (latestProjectPathRef.current !== projectPath) return;
      applyBranches(branchList);
    } catch (error) {
      console.error("加载 Git 分支失败:", error);
      if (latestProjectPathRef.current !== projectPath) return;
      setBranches([]);
      setCurrentBranch("");
    } finally {
      if (latestProjectPathRef.current === projectPath) {
        setIsLoadingBranches(false);
      }
    }
  };

  const getCachedEditors = useCallback(() => {
    const { availableEditorsCache } = useAppStore.getState();
    if (
      availableEditorsCache?.editors?.length > 0 &&
      Date.now() - (availableEditorsCache.fetchedAt || 0) < EDITORS_CACHE_TTL
    ) {
      return availableEditorsCache.editors;
    }
    return null;
  }, []);

  const getCachedNodeVersions = useCallback(() => {
    const { nodeVersionsCache } = useAppStore.getState();
    if (
      nodeVersionsCache?.versions?.length > 0 &&
      Date.now() - (nodeVersionsCache.fetchedAt || 0) < NODE_VERSIONS_CACHE_TTL
    ) {
      return nodeVersionsCache.versions;
    }
    return null;
  }, []);

  const loadInstalledVersions = async ({ forceRefresh = false } = {}) => {
    if (!onGetInstalledVersions || !project?.path) return;
    const projectPath = project.path;

    try {
      let versions = !forceRefresh ? getCachedNodeVersions() : null;
      if (!versions) {
        setIsLoadingVersions(true);
        versions = await onGetInstalledVersions({ forceRefresh });
      }

      if (latestProjectPathRef.current !== projectPath) return;
      setInstalledVersions(versions || []);
    } catch (error) {
      console.error("加载Node版本失败:", error);
      if (latestProjectPathRef.current !== projectPath) return;
      setInstalledVersions([]);
    } finally {
      if (latestProjectPathRef.current === projectPath) {
        setIsLoadingVersions(false);
      }
    }
  };

  const loadAvailableEditors = async ({ forceRefresh = false } = {}) => {
    if (!project?.path) return;
    const projectPath = project.path;
    try {
      let editors = !forceRefresh ? getCachedEditors() : null;
      if (!editors) {
        setIsLoadingEditors(true);
        editors = await invoke("get_available_editors");
        setAvailableEditorsCache(editors);
      }

      if (latestProjectPathRef.current !== projectPath) return;
      setAvailableEditors(editors);
    } catch (error) {
      console.error("加载编辑器列表失败:", error);
      if (latestProjectPathRef.current !== projectPath) return;
      setAvailableEditors([]);
    } finally {
      if (latestProjectPathRef.current === projectPath) {
        setIsLoadingEditors(false);
      }
    }
  };

  const handleSwitchBranch = (branchName) => {
    if (branchName && branchName !== currentBranch) return refreshProject(branchName);
  };

  useEffect(() => {
    if (!project?.name || !project?.path) return;

    const activeProject = project;
    const cachedBranches = getCachedBranches(activeProject.path);
    const cachedEditors = getCachedEditors();
    const cachedNodeVersions = getCachedNodeVersions();

    if (cachedBranches) {
      applyBranches(cachedBranches);
    } else {
      setBranches([]);
      setCurrentBranch("");
    }

    setAvailableEditors(cachedEditors || []);
    setInstalledVersions(cachedNodeVersions || NO_VERSIONS);

    setIsLoadingBranches(false);
    setIsLoadingEditors(false);
    setIsLoadingVersions(isNode && !cachedNodeVersions && Boolean(onGetInstalledVersions));

    let cancelled = false;
    const loadInBackground = () => {
      if (cancelled || latestProjectPathRef.current !== activeProject.path) {
        return;
      }

      if (!isRefreshingProjectInfo && !cachedBranches) loadGitBranches();
      if (!cachedEditors) loadAvailableEditors();
      if (isNode && !cachedNodeVersions) loadInstalledVersions();
    };

    const timer = window.setTimeout(
      loadInBackground,
      PROJECT_DETAILS_IDLE_DELAY,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    project?.name,
    project?.path,
    project?.nodeVersion,
    getCachedBranches,
    getCachedEditors,
    getCachedNodeVersions,
    applyBranches,
    isRefreshingProjectInfo,
    isNode,
  ]);

  if (!project?.name || !project?.path) {
    return (
      <div role="alert" className="project-welcome">
        <Info className="text-destructive" />
        <h2>项目数据不完整</h2>
        <p>缺少项目名称或路径，请尝试刷新工作区。</p>
      </div>
    );
  }

  const preference = projectPreference(project, preferences);
  const selectedEditor =
    availableEditors.find((item) => item.installed && item.id === preference.editor)?.id ||
    availableEditors.find((item) => item.installed)?.id || "";
  const runtime = isNode
    ? resolveProjectRuntime(
        project,
        preference,
        detected?.projectPath === project.path ? detected : null,
        installedVersions,
      )
    : null;
  const savePreference = (field) => (value) =>
    persistProjectPreference(project, field, value);

  const handleInstallNode = async (e) => {
    e.stopPropagation();
    if (!runtime?.installableNode) return;

    try {
      const result = await invoke("ensure_node_version", {
        version: runtime.installableNode,
      });

      toast({
        title: "开始安装",
        description: result || `正在安装 Node.js ${runtime.installableNode}`,
      });

      if (onGetInstalledVersions) {
        const versions = await onGetInstalledVersions({ forceRefresh: true });
        setInstalledVersions(versions || []);
      }
    } catch (error) {
      console.error("安装失败:", error);
      toast({
        title: "启动安装失败",
        description: error.toString(),
        variant: "destructive",
      });
    }
  };

  function replaceProject(path, update) {
    // Read after IPC so a navigation or workspace removal cannot be undone.
    const current = useAppStore.getState().workspaces;
    const version = Date.now();
    const next = current.map((workspace) => {
      if (!workspace.projects?.some((entry) => entry.path === path)) return workspace;
      return {
        ...workspace,
        _cacheVersion: version,
        _cacheTimestamp: new Date(version).toLocaleString(),
        projects: workspace.projects.map((entry) => entry.path === path ? update(entry) : entry),
      };
    });
    if (!next.some((item, i) => item !== current[i])) return;
    // setWorkspaces resolves the selected item by its *current* path.
    setWorkspaces(next);
    if (!isTauri()) {
      localStorage.setItem("nodejs-workspaces", JSON.stringify(next));
      localStorage.setItem("nodejs-workspaces-version", String(version));
    }
  }

  function refreshProject(branch) {
    const projectPath = project.path;
    return withBranchChange(projectPath, async () => {
      let switched = false;
      let scanned = false;
      useAppStore.getState().clearGitBranchesCache(projectPath);
      try {
        if (branch) {
          await invoke("switch_branch", { projectPath, branch });
          switched = true;
        }
        const fresh = normalizeProject(await invoke("scan_project", { projectPath, workspacePath }));
        scanned = true;
        replaceProject(projectPath, () => fresh);
        await flushProjectData();
        toast({
          title: switched ? "分支切换成功" : "刷新成功",
          description: switched ? `已切换到 ${branch} 并刷新项目信息` : `已刷新项目 ${fresh.name} 的信息`,
        });
      } catch (error) {
        if (switched && !scanned) {
          replaceProject(projectPath, (entry) => ({
            ...entry,
            commands: [],
            metadataError: "分支已切换，无法读取新脚本。请刷新项目详情。",
          }));
        }
        toast({
          title: switched ? "已切换分支，刷新项目失败" : branch ? "切换分支失败" : "刷新失败",
          description: String(error),
          variant: "destructive",
        });
      } finally {
        // Also invalidate stale branch choices when Git rejected a deleted branch.
        await loadGitBranches({ forceRefresh: true });
      }
    });
  }

  if (hasError) {
    return (
      <div role="alert" className="project-welcome">
        <Info className="text-destructive" />
        <h2>无法显示项目详情</h2>
        <p className="break-all">{errorInfo?.toString()}</p>
        <Button
          onClick={() => {
            setHasError(false);
            setErrorInfo(null);
          }}
        >
          重试
        </Button>
      </div>
    );
  }

  return (
    <>
      <ProjectInfoCard
        key={`info:${project.path}`}
        project={project}
        showDebugInfo={showDebugInfo}
        onToggleDebugInfo={() => setShowDebugInfo(!showDebugInfo)}
        branches={branches}
        currentBranch={currentBranch}
        isLoadingBranches={isLoadingBranches || isRefreshingProjectInfo}
        onSwitchBranch={handleSwitchBranch}
        runtime={runtime}
        installedVersions={installedVersions}
        isLoadingVersions={isLoadingVersions}
        onVersionChange={savePreference("nodeVersion")}
        onManagerChange={savePreference("packageManager")}
        onInstallNode={handleInstallNode}
        selectedEditor={selectedEditor}
        availableEditors={availableEditors}
        isLoadingEditors={isLoadingEditors}
        onEditorChange={savePreference("editor")}
        onRefreshEditors={loadAvailableEditors}
        onRefreshProjectInfo={() => refreshProject()}
        isRefreshingProjectInfo={isRefreshingProjectInfo}
      />

      <CommandList
        key={`scripts:${project.path}`}
        project={project}
        runningCommands={runningCommands}
        runningDisabled={isRefreshingProjectInfo}
        commands={sortedCommands}
        onExecuteCommand={onExecuteCommand}
        onStopCommand={onStopCommand}
        commandTags={commandTags}
        onSetCommandTags={setCommandTags}
      />
    </>
  );
}

export default ProjectDetails;
