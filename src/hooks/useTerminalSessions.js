import { useRef, useState, useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { homeDir } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { useToast } from '@/hooks/use-toast';
import { flushProjectData } from '@/store/dataSync';
import {
  readTerminalPageState, subscribeTerminalPageState, upsertTerminalPageSession,
  selectTerminalPageSession, removeTerminalPageSession,
} from '@/utils/terminalPageState';

export function useTerminalSessionState() {
  return useSyncExternalStore(subscribeTerminalPageState, readTerminalPageState, readTerminalPageState);
}

export default function useTerminalSessions({ cwd, title } = {}) {
  const state = useTerminalSessionState();
  const { toast } = useToast();
  const [creating, setCreating] = useState(false);
  const [closing, setClosing] = useState({});
  const creatingRef = useRef(false);
  const closingRef = useRef(new Set());

  const addTerminal = async (chooseDirectory = false) => {
    if (creatingRef.current) return;
    if (!isTauri()) {
      toast({ title: '请在桌面应用中使用终端', variant: 'destructive' });
      return;
    }
    creatingRef.current = true;
    setCreating(true);
    try {
      const directory = chooseDirectory
        ? await open({ directory: true, multiple: false, title: '选择终端工作目录' })
        : cwd || await homeDir();
      if (!directory) return;
      // The native shell reads the project's runtime from SQLite at creation.
      if (cwd || chooseDirectory) {
        try {
          await flushProjectData();
        } catch (error) {
          toast({ title: '项目设置尚未保存', description: String(error), variant: 'destructive' });
          return;
        }
      }
      const id = `terminal-${crypto.randomUUID()}`;
      // Create once before publishing the tab. Every view only attaches to this session.
      await invoke('create_terminal_session', { sessionId: id, config: { cwd: directory, cols: 80, rows: 24 } });
      upsertTerminalPageSession({
        id, cwd: directory,
        title: !chooseDirectory && title ? `${title} · 终端` : `Terminal ${readTerminalPageState().terminals.length + 1}`,
      });
    } catch (error) {
      toast({ title: '新建终端失败', description: String(error), variant: 'destructive' });
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const closeTerminal = async id => {
    if (!id || closingRef.current.has(id)) return;
    const closingTab = readTerminalPageState().terminals.find(terminal => terminal.id === id);
    if (!closingTab) return;
    closingRef.current.add(id);
    setClosing(current => ({ ...current, [id]: true }));
    try {
      if (isTauri()) {
        await invoke('close_terminal_session', { sessionId: id });
        if (await invoke('ping_terminal_session', { sessionId: id })) {
          throw new Error('进程仍在停止中，请稍后重试。');
        }
      }
      // 停止期间同一条日志可能又从历史中打开，只移除发起关闭的标签。
      if (readTerminalPageState().terminals.includes(closingTab)) removeTerminalPageSession(id);
    } catch (error) {
      toast({ title: '关闭终端失败', description: String(error), variant: 'destructive' });
    } finally {
      closingRef.current.delete(id);
      setClosing(current => { const next = { ...current }; delete next[id]; return next; });
    }
  };

  return { ...state, creating, closing, addTerminal, closeTerminal, selectTerminal: selectTerminalPageSession };
}
