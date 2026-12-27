import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { emitTo } from '@tauri-apps/api/event';
import {
  ArrowUpRight,
  CircleCheck,
  Folder,
  PanelTop,
  Power,
  RotateCw,
  Square,
  SquareTerminal,
  X,
} from 'lucide-react';
import { startScriptRunSync, useScriptRunStore } from '@/store/useScriptRunStore';
import { isActiveRun, runDuration, runStatusLabel, runProjectPaths } from '@/utils/scriptRuns';
import TrayProjects from './TrayProjects';
import TrayTodos from './TrayTodos';
import './styles.css';

const tabs = [
  { label: '项目', icon: Folder },
  { label: '运行命令', icon: SquareTerminal },
  { label: '待办', icon: CircleCheck },
];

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
            const name = `${project.name} ${command.name}`;
            const failure = actionErrors[id] || run.error;
            return (
              <li key={id} className="tray-panel-run">
                <div className="tray-panel-run-heading">
                  <button title={project.path} onClick={() => onOpenProject(runProjectPaths(project))}>
                    <Folder size={15} />
                    <strong className="truncate">{project.name}</strong>
                  </button>
                  <span className="tray-panel-status">
                    <i />
                    {runStatusLabel(run)}
                  </span>
                </div>
                <p className="truncate" title={command.script}>
                  <code>{command.name}</code> · {command.script}
                </p>
                <div className="tray-panel-run-footer">
                  <time>{runDuration(run, now)}</time>
                  {!run.restartedAs && (
                    <button
                      className="tray-tool"
                      disabled={busy}
                      title="重启"
                      aria-label={`重启 ${name}`}
                      onClick={() => perform(run, 'restart').catch(() => {})}
                    >
                      <RotateCw size={15} className={pending[id] === 'restart' ? 'animate-spin' : ''} />
                    </button>
                  )}
                  <button
                    className="tray-tool tray-stop"
                    disabled={busy}
                    title="停止"
                    aria-label={`停止 ${name}`}
                    onClick={() => perform(run, 'stop').catch(() => {})}
                  >
                    <Square size={12} fill="currentColor" />
                  </button>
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
  const panelAction = async (action, path) => {
    setActionError('');
    try {
      if (path) {
        if (onOpenProject) onOpenProject(path);
        else if (nativePanel) await emitTo('main', 'tray-open-project', path);
      }
      if (nativePanel) await invoke('tray_panel_action', { action });
      else onClose?.();
    } catch (failure) {
      setActionError(String(failure));
    }
  };
  const openProject = (path) => panelAction('show', path);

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
        <PanelTop size={16} />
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
        className="tray-panel-tabs app-segments"
        role="tablist"
        aria-label="托盘内容"
        onKeyDown={moveTab}
      >
        {tabs.map(({ label, icon: Icon }, index) => (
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
            <Icon size={14} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {actionError && (
        <p className="tray-panel-error" role="alert">
          {actionError}
        </p>
      )}
      {tabs.map(({ label }, index) => (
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
