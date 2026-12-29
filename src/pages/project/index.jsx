import { isBranchBusy } from '@/store/useBranchState';
import { flushProjectData } from '@/store/dataSync';
import { useEffect, useCallback, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { open, confirm as confirmDialog } from '@tauri-apps/plugin-dialog';
import { useAppStore } from '@/store/useAppStore';
import Sidebar from '@/components/Sidebar';
import MainContent from '@/components/MainContent';
import CommandPalette from '@/components/CommandPalette';
import { useToast } from '@/hooks/use-toast';
import ProjectTerminalDock from '@/components/Terminal/ProjectTerminalDock';
import ScriptRuns from '@/components/ScriptRuns';
import { openProjectTerminal } from '@/store/useTerminalPanelStore';
import './project.css';
import './commands.css';

function ProjectPage() {
	const {
		workspaces,
		selectedProject,
		isLoading,
		runningCommands,
		collapsedWorkspaces,
		useKittenRemote,
		terminalType,
		workspaceTags,
		projectTags,
		commandTags,
		setWorkspaces,
		setSelectedProject,
		setIsLoading,
		setCommandRunning,
		clearRunningCommandBySessionId,
		toggleWorkspaceCollapse,
		normalizeWorkspace,
		setNodeVersionsCache,
		setWorkspaceTags,
		setProjectTags,
	} = useAppStore();

	const { toast } = useToast();
	const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
	const [refreshingWorkspacePaths, setRefreshingWorkspacePaths] = useState({});
	const getCommandKey = (project, command) =>
		`${project.path}::${command.name}`;

	const setWorkspaceRefreshing = (workspacePath, refreshing) => {
		setRefreshingWorkspacePaths(current => {
			if (!workspacePath) return current;
			if (refreshing) {
				return {
					...current,
					[workspacePath]: true
				};
			}
			const next = { ...current };
			delete next[workspacePath];
			return next;
		});
	};

	useEffect(() => {
		const handleKeyPress = event => {
			if (event.defaultPrevented || event.target?.closest?.('.xterm, .tray-panel')) return;
			if (
				(event.ctrlKey || event.metaKey) &&
				event.shiftKey &&
				event.key.toLowerCase() === 'o'
			) {
				event.preventDefault();
				handleAddWorkspace();
			}
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault();
				setCommandPaletteOpen(true);
			}
		};

		document.addEventListener('keydown', handleKeyPress);
		return () => {
			document.removeEventListener('keydown', handleKeyPress);
		};
	}, []);

	const saveWorkspaces = newWorkspaces => {
		const currentTime = new Date().getTime();
		const workspacesWithVersion = newWorkspaces.map(workspace => ({
			...workspace,
			_cacheVersion: currentTime,
			_cacheTimestamp: new Date().toLocaleString()
		}));

		if (!isTauri()) {
			localStorage.setItem(
				'nodejs-workspaces',
				JSON.stringify(workspacesWithVersion)
			);
			localStorage.setItem('nodejs-workspaces-version', currentTime.toString());
		}
		setWorkspaces(workspacesWithVersion);
	};

	const handleAddWorkspace = async () => {
		setIsLoading(true);

		try {
			const selectedPath = await open({
				title: '选择工作区文件夹',
				directory: true,
				recursive: true
			});

			if (selectedPath) {
				await handleWorkspaceAdded(selectedPath);
			} else {
				setIsLoading(false);
			}
		} catch (error) {
			console.error('选择文件夹失败:', error);
			toast({
				title: '选择失败',
				description: `选择文件夹失败: ${error.message || error}`,
				variant: 'destructive'
			});
			setIsLoading(false);
		}
	};

	const handleWorkspaceAdded = async path => {
		try {
			const currentWorkspaces = useAppStore.getState().workspaces;
			if (currentWorkspaces.some(workspace => workspace.path === path)) {
				toast({
					title: '工作区已存在',
					description: '无需重复添加同一个文件夹'
				});
				return;
			}

			const workspace = await invoke('add_workspace', { path });
			const normalizedWorkspace = normalizeWorkspace(workspace);
			// 扫描期间可能有其他导入、移除或 MCP 更新。
			const latest = useAppStore.getState().workspaces;
			if (latest.some(item => item.path === normalizedWorkspace.path)) {
				toast({ title: '工作区已存在', description: normalizedWorkspace.name });
				return;
			}
			saveWorkspaces([...latest, normalizedWorkspace]);
			toast({
				title: '添加成功',
				description: `已添加工作区“${normalizedWorkspace.name}”`,
				variant: 'default'
			});
		} catch (error) {
			toast({
				title: '添加失败',
				description: `添加工作区失败: ${error}`,
				variant: 'destructive'
			});
		} finally {
			setIsLoading(false);
		}
	};

	const removeWorkspace = async index => {
		const currentWorkspaces = useAppStore.getState().workspaces;
		const workspaceToRemove = currentWorkspaces[index];

		if (!workspaceToRemove) {
			toast({
				title: '删除失败',
				description: '未找到要删除的工作区',
				variant: 'destructive'
			});
			return;
		}

		const newWorkspaces = currentWorkspaces.filter((_, i) => i !== index);
		saveWorkspaces(newWorkspaces);
		toast({
			title: '已移除工作区',
			description: `“${workspaceToRemove.name}”的磁盘文件已保留`,
			variant: 'default'
		});

		const currentSelectedProject = useAppStore.getState().selectedProject;
		if (
			currentSelectedProject &&
			workspaceToRemove.projects?.some(
				p => p.path === currentSelectedProject.path
			)
		) {
			setSelectedProject(null);
		}
	};

	const removeProject = async (workspacePath, project) => {
		const message = `确定从当前工作区移除“${project.name}”吗？磁盘上的项目文件会保留。\n\n${project.path}`;
		try {
			const confirmed = isTauri()
				? await confirmDialog(message, { title: '移除项目', okLabel: '移除', cancelLabel: '取消' })
				: window.confirm(message);
			if (!confirmed) return;
		} catch (error) {
			toast({ title: '无法打开移除确认', description: String(error), variant: 'destructive' });
			return;
		}

		const currentWorkspaces = useAppStore.getState().workspaces;
		const index = currentWorkspaces.findIndex(workspace => workspace.path === workspacePath);
		const workspace = currentWorkspaces[index];
		if (!workspace?.projects.some(item => item.path === project.path)) return;

		const newWorkspaces = [...currentWorkspaces];
		newWorkspaces[index] = {
			...workspace,
			excludedProjectPaths: { ...workspace.excludedProjectPaths, [project.path]: true }
		};
		saveWorkspaces(newWorkspaces);
		toast({ title: '已移除项目', description: project.name });
	};

	const refreshWorkspace = async index => {
		const workspace = useAppStore.getState().workspaces[index];
		if (!workspace?.path) {
			toast({
				title: '刷新失败',
				description: '未找到要刷新的工作区',
				variant: 'destructive'
			});
			return;
		}

		if (refreshingWorkspacePaths[workspace.path]) return;

		setWorkspaceRefreshing(workspace.path, true);
		try {
			const projects = await invoke('scan_workspace_projects', {
				workspacePath: workspace.path
			});
			const currentWorkspaces = useAppStore.getState().workspaces;
			const workspaceIndex = currentWorkspaces.findIndex(
				item => item.path === workspace.path
			);

			if (workspaceIndex === -1) {
				return;
			}

			const newWorkspaces = [...currentWorkspaces];
			newWorkspaces[workspaceIndex] = {
				...currentWorkspaces[workspaceIndex],
				projects
			};
			saveWorkspaces(newWorkspaces);

			toast({
				title: '刷新成功',
				description: '工作区已刷新',
				variant: 'default'
			});
		} catch (error) {
			toast({
				title: '刷新失败',
				description: `刷新工作区失败: ${error}`,
				variant: 'destructive'
			});
		} finally {
			setWorkspaceRefreshing(workspace.path, false);
		}
	};

	const stopProjectCommand = async (project, command) => {
		const entry = useAppStore.getState().runningCommands[getCommandKey(project, command)];
		if (!entry) return;
		try {
			if (entry.id.startsWith('script-')) {
				const run = await invoke('stop_project_script', { runId: entry.id });
				toast({ title: run.status === 'stopping' ? '脚本正在停止' : '脚本已停止' });
				return;
			}
			// The terminal preference may have changed since launch.
			await invoke('terminate_command', { commandId: entry.id });
			clearRunningCommandBySessionId(entry.id);
			toast({ title: '命令已停止' });
		} catch (error) {
			toast({ title: '停止失败', description: String(error), variant: 'destructive' });
		}
	};

	const NODE_VERSIONS_CACHE_TTL = 1000 * 60 * 60 * 24;

	const getInstalledVersions = useCallback(
		async ({ forceRefresh = false } = {}) => {
			try {
				const { nodeVersionsCache } = useAppStore.getState();
				const hasCache =
					!forceRefresh &&
					nodeVersionsCache?.versions?.length > 0 &&
					Date.now() - (nodeVersionsCache.fetchedAt || 0) <
						NODE_VERSIONS_CACHE_TTL;

				if (hasCache) {
					return nodeVersionsCache.versions;
				}

				const result = await invoke('get_nvm_status');
				const versions =
					result?.available && Array.isArray(result.installed_versions)
						? result.installed_versions
						: [];

				setNodeVersionsCache(versions);
				return versions;
			} catch (error) {
				console.error('获取Node版本列表失败:', error);
				return [];
			}
		},
		[setNodeVersionsCache]
	);

	const executeProjectCommand = async (project, command) => {
		const projectPath = project.path;
		if (isBranchBusy(projectPath)) {
			toast({ title: '正在更新分支和脚本，请稍后再试' });
			return;
		}

		try {
			await flushProjectData();
		} catch (error) {
			toast({ title: '项目设置尚未保存', description: String(error), variant: 'destructive' });
			return;
		}

		const commandKey = getCommandKey(project, command);
		const existing = useAppStore.getState().runningCommands[commandKey];
		if (existing && !existing.id.startsWith('script-')) {
			toast({ title: '这条命令已在 Kitty 中运行' });
			return;
		}
		const expectedScript = command.script;
		if (terminalType === 'builtin' || existing) {
			try {
				const run = await invoke('start_project_script', { projectPath, script: command.name, expectedScript });
				openProjectTerminal({ id: run.id, title: project.name + '-' + command.name, cwd: projectPath });
			} catch (error) {
				toast({ title: '执行失败', description: String(error), variant: 'destructive' });
			}
			return;
		}

		const commandId = 'kitty-' + crypto.randomUUID();
		setCommandRunning(commandKey, { project, command, id: commandId });
		try {
			const action = useKittenRemote ? 'execute_command_with_kitten' : 'execute_command_in_kitty';
			await invoke(action, {
				commandId,
				workingDir: projectPath,
				command: command.name,
				projectName: project.name,
				expectedScript
			});
			toast({ title: '已在 Kitty 中启动命令', description: command.name });
		} catch (error) {
			clearRunningCommandBySessionId(commandId);
			toast({ title: '执行失败', description: String(error), variant: 'destructive' });
		}
	};

	return (
		<div className='project-page h-full flex flex-col overflow-hidden'>
			<div className='flex-1 min-h-0 flex overflow-hidden'>
				<Sidebar
					workspaces={workspaces}
					selectedProject={selectedProject}
					isLoading={isLoading}
					refreshingWorkspacePaths={refreshingWorkspacePaths}
					onAddWorkspace={handleAddWorkspace}
					onRefreshWorkspace={refreshWorkspace}
					onRemoveWorkspace={removeWorkspace}
					onRemoveProject={removeProject}
					onProjectSelect={setSelectedProject}
					runningCommands={runningCommands}
					collapsedWorkspaces={collapsedWorkspaces}
					onToggleCollapse={toggleWorkspaceCollapse}
					workspaceTags={workspaceTags}
					onSetWorkspaceTags={setWorkspaceTags}
					projectTags={projectTags}
					onSetProjectTags={setProjectTags}
				/>
				<div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
					<MainContent
						selectedProject={selectedProject}
						onAddWorkspace={handleAddWorkspace}
						runningCommands={runningCommands}
						onExecuteCommand={executeProjectCommand}
						onStopCommand={stopProjectCommand}
						onGetInstalledVersions={getInstalledVersions}
					/>
					<ProjectTerminalDock project={selectedProject} actions={<ScriptRuns />} />
				</div>
			</div>
			<CommandPalette
				open={commandPaletteOpen}
				onOpenChange={setCommandPaletteOpen}
				workspaces={workspaces}
				workspaceTags={workspaceTags}
				projectTags={projectTags}
				commandTags={commandTags}
				onSelectProject={setSelectedProject}
				onRunCommand={executeProjectCommand}
			/>
		</div>
	);
}

export default ProjectPage;
