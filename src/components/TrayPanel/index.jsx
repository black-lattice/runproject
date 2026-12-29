import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { emitTo } from '@tauri-apps/api/event';
import { ArrowUpRight, Power, SquareTerminal, X } from 'lucide-react';
import { startScriptRunSync, useScriptRunStore } from '@/store/useScriptRunStore';
import { isActiveRun, runDuration, runStatusLabel, runProjectPaths } from '@/utils/scriptRuns';
import TrayProjects, { TrayRunActions } from './TrayProjects';
import TrayTodos from './TrayTodos';
import './styles.css';

const tabs = ['项目', '运行命令', '待办'];

function RunningCommands({ onOpenProject }) {
  const { runs, loading, error, refresh, pending, perform, actionErrors } = useScriptRunStore();
  const [now, setNow] = useState(Date.now);
  const activeRuns = runs.filter(isActiveRun);
  useEffect(() => {
    if (!activeRuns.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeRuns.length]);

  return (
    <>
      <div className="tray-panel-summary">
        <span>正在运行</span>
        <span>{error ? '状态待同步' : `${activeRuns.length} 个命令`}</span>
      </div>
      {error && (
        <div className="tray-panel-error" role="alert">
          状态同步失败，当前显示上次结果。<button onClick={refresh}>重试</button>
        </div>
      )}
      {loading && isTauri() ? (
        <div className="tray-panel-empty" role="status">
          正在加载运行状态…
        </div>
      ) : activeRuns.length ? (
        <ul>
          {activeRuns.map((run) => {
            const { id, project, command } = run;
            const busy = Boolean(
              error || pending[id] || run.restartPending || (run.status === 'stopping' && !run.error),
            );
            const failure = actionErrors[id] || run.error;
            const duration = runDuration(run, now);
            return (
              <li key={id} className="tray-panel-run">
                <div className="tray-panel-run-heading">
                  <button
                    title={`${project.path}\n${command.script}`}
                    onClick={() => onOpenProject(runProjectPaths(project))}
                  >
                    <strong className="truncate">{command.name}</strong>
                    <span className="truncate">{project.name}</span>
                  </button>
                  <span
                    className="tray-panel-status"
                    title={duration}
                    data-busy={Boolean(run.restartPending || run.status === 'stopping')}
                  >
                    <i />
                    {runStatusLabel(run)}
                  </span>
                  <TrayRunActions run={run} onOpenProject={onOpenProject} pending={pending[id]} busy={busy} perform={perform} />
                </div>
                <div className="tray-run-detail">
                  <code className="truncate" title={command.script}>{command.script}</code>
                  <time>{duration}</time>
                </div>
                {failure && (
                  <p className="tray-panel-error" role="alert">
                    {failure}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        !error && (
          <div className="tray-panel-empty">
            <SquareTerminal size={26} />
            <p>暂无运行中的命令</p>
          </div>
        )
      )}
    </>
  );
}

export default function TrayPanel({ onClose, onOpenProject }) {
  const [activeTab, setActiveTab] = useState(0);
  const [actionError, setActionError] = useState('');
  const tabRefs = useRef([]);
  const nativePanel = isTauri() && !onClose;
  const panelAction = async (action, target) => {
    setActionError('');
    try {
      if (target) {
        if (onOpenProject) onOpenProject(target);
        else if (nativePanel) await emitTo('main', 'tray-open-project', target);
      }
      if (nativePanel) await invoke('tray_panel_action', { action });
      else onClose?.();
    } catch (failure) {
      setActionError(String(failure));
    }
  };
  const openProject = (target) => panelAction('show', target);

  useEffect(() => {
    startScriptRunSync();
    if (onClose) tabRefs.current[0]?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      void panelAction('hide');
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const moveTab = (event) => {
    const next = {
      ArrowRight: (activeTab + 1) % tabs.length,
      ArrowLeft: (activeTab + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActiveTab(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="tray-panel">
      <header className="tray-panel-header">
        <h1>RunProject</h1>
        {nativePanel && (
          <button
            className="tray-tool"
            aria-label="退出 RunProject"
            title="退出 RunProject"
            onClick={() => panelAction('quit')}
          >
            <Power size={14} />
          </button>
        )}
        {(nativePanel || onClose) && (
          <button
            className="tray-tool"
            aria-label="收起托盘"
            title="收起托盘"
            onClick={() => panelAction('hide')}
          >
            <X size={16} />
          </button>
        )}
      </header>
      <nav
        className="tray-panel-tabs"
        role="tablist"
        aria-label="托盘内容"
        onKeyDown={moveTab}
      >
        {tabs.map((label, index) => (
          <button
            key={label}
            role="tab"
            id={`tray-tab-${index}`}
            aria-selected={activeTab === index}
            aria-controls={`tray-pane-${index}`}
            tabIndex={activeTab === index ? 0 : -1}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            onClick={() => setActiveTab(index)}
          >
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {actionError && (
        <p className="tray-panel-error" role="alert">
          {actionError}
        </p>
      )}
      {tabs.map((label, index) => (
        <section
          key={label}
          hidden={activeTab !== index}
          className="tray-panel-content"
          role="tabpanel"
          id={`tray-pane-${index}`}
          aria-labelledby={`tray-tab-${index}`}
          tabIndex={0}
        >
          {index === 0 && (
            <TrayProjects onOpenProject={nativePanel || onOpenProject ? openProject : undefined} />
          )}
          {index === 1 && activeTab === 1 && <RunningCommands onOpenProject={openProject} />}
          {index === 2 && <TrayTodos />}
        </section>
      ))}
      {(nativePanel || onClose) && (
        <footer className="tray-panel-footer">
          <button onClick={() => panelAction('show')}>
            <ArrowUpRight size={14} />
            显示主窗口
          </button>
          <kbd>Esc</kbd>
        </footer>
      )}
    </div>
  );
}
