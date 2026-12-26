import { useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { HashRouter as Router } from 'react-router-dom';
import { Toaster } from './components/ui/toaster';
import TabBar from './components/TabBar';
import TitleBar from './components/TitleBar';
import { AppRouter } from './router';
import { useAppStore } from './store/useAppStore';
import ReminderBridge from './components/ReminderBridge';
import { startDataSync } from './store/dataSync';
import { startScriptRunSync } from './store/useScriptRunStore';
import { startTerminalCleanup } from './store/terminalCleanup';
import { SidebarContext, useSidebarState } from './hooks/useSidebar';

function AppShell() {
	const sidebar = useSidebarState();
	return (
		<SidebarContext.Provider value={sidebar}>
			<div className={`app-shell${sidebar.open ? '' : ' sidebar-hidden'}`}>
				<TitleBar>
					<TabBar />
				</TitleBar>
				<div className="relative flex-1 overflow-hidden">
					{sidebar.compact && sidebar.open && (
						<button className="sidebar-backdrop" aria-label="收起侧栏" onClick={sidebar.closeDrawer} />
					)}
					<AppRouter />
				</div>
				<Toaster />
			</div>
		</SidebarContext.Provider>
	);
}

function App() {
	useEffect(() => {
		startDataSync();
		localStorage.removeItem('agent-storage');
		localStorage.removeItem('mcp-store');

		if (isTauri()) {
			startScriptRunSync();
			useAppStore.getState().initCommandStatusSync();
			return startTerminalCleanup();
		}
	}, []);

	useEffect(() => {
		if (isTauri()) return;
		const state = useAppStore.getState();
		if (state.workspaces?.length) return;

		const savedWorkspaces = localStorage.getItem('nodejs-workspaces');
		if (!savedWorkspaces) return;

		try {
			state.setWorkspaces(JSON.parse(savedWorkspaces));
		} catch (error) {
			console.error('加载保存的工作区失败:', error);
		}
	}, []);

	return (
		<Router>
			<ReminderBridge />
			<AppShell />
		</Router>
	);
}

export default App;
