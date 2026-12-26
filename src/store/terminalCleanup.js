import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isActiveRun } from '@/utils/scriptRuns';
import { readTerminalPageState, removeTerminalPageSession } from '@/utils/terminalPageState';
import { useScriptRunStore } from './useScriptRunStore';
import { useTerminalPanelStore } from './useTerminalPanelStore';

const CHECK_INTERVAL = 5_000;
const LOG_RETENTION = { succeeded: 15_000, stopped: 15_000, failed: 60_000 };
const viewedLogs = new WeakSet();

// 主动从运行历史打开的日志，在可见且仍选中时允许持续阅读。
export function retainVisibleLog(terminal) {
  viewedLogs.add(terminal);
  return () => { viewedLogs.delete(terminal); };
}

// 主窗口维护一套会话，不依赖终端页或面板是否挂载。自动清理仅移除标签，
// 绝不发送 close_terminal_session，也不以空闲时长或终端输出判断进程是否存活。
export function startTerminalCleanup() {
  let disposed = false;
  let unlisten;
  const checking = new WeakSet();
  const missingSince = new WeakMap();
  const finishedSince = new WeakMap();

  const removeTab = id => {
    removeTerminalPageSession(id);
    if (!readTerminalPageState().terminals.length) useTerminalPanelStore.getState().hide();
  };

  const verifyMissing = async terminal => {
    if (checking.has(terminal)) return;
    checking.add(terminal);
    try {
      const alive = await invoke('ping_terminal_session', { sessionId: terminal.id });
      // 同一 ID 的日志可能在 IPC 往返期间被重新打开。
      if (disposed || alive !== false || !readTerminalPageState().terminals.includes(terminal)) return;
      if (terminal.id.startsWith('script-')) {
        const { loading, error, pending, runs } = useScriptRunStore.getState();
        if (loading || error || pending[terminal.id] || runs.some(run => run.id === terminal.id)) return;
      }
      removeTab(terminal.id);
    } catch {
      // IPC 异常不能证明会话已结束，等待下次检查。
    } finally {
      checking.delete(terminal);
    }
  };

  const check = () => {
    const { terminals, activeTerminalId } = readTerminalPageState();
    if (disposed || !terminals.length) return;
    const { runs, loading, error, pending } = useScriptRunStore.getState();
    const byId = new Map(runs.map(run => [run.id, run]));
    const now = Date.now();
    for (const terminal of terminals) {
      const { id } = terminal;
      if (!id.startsWith('script-')) {
        void verifyMissing(terminal);
        continue;
      }
      if (loading || error || pending[id]) continue;
      const run = byId.get(id);
      if (!run) {
        // 创建事件可能先于运行列表刷新。等待一轮后再向原生层确认。
        if (!missingSince.has(terminal)) missingSince.set(terminal, now);
        if (now - missingSince.get(terminal) >= CHECK_INTERVAL) void verifyMissing(terminal);
        continue;
      }
      missingSince.delete(terminal);
      const delay = LOG_RETENTION[run.status];
      if (isActiveRun(run) || !delay) {
        finishedSince.delete(terminal);
        continue;
      }
      if (!finishedSince.has(terminal)) {
        const endedAt = Number.isFinite(run.endedAt) ? Math.min(run.endedAt, now) : now;
        finishedSince.set(terminal, terminal.viewLog ? now : endedAt);
      }
      if (now - finishedSince.get(terminal) < delay) continue;
      if (activeTerminalId === id && !document.hidden && viewedLogs.has(terminal)) continue;
      removeTab(id);
    }
  };

  listen('terminal-closed', ({ payload }) => {
    const id = payload?.sessionId;
    if (!disposed && id && !id.startsWith('script-') && readTerminalPageState().terminals.some(t => t.id === id)) {
      removeTab(id);
    }
  }).then(off => {
    if (disposed) off();
    else unlisten = off;
  }).catch(error => console.warn('监听终端关闭失败，将定期检查会话', error));
  const timer = window.setInterval(check, CHECK_INTERVAL);
  window.addEventListener('focus', check);
  check();
  return () => {
    disposed = true;
    window.clearInterval(timer);
    window.removeEventListener('focus', check);
    unlisten?.();
  };
}
