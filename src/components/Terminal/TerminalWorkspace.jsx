import { useEffect, useRef } from 'react';
import {
  ChevronDown, CircleAlert, CircleCheck, CircleStop, Folder, FolderOpen, LoaderCircle, Plus, Terminal, X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RunControls } from '@/components/ScriptRuns';
import { retainVisibleLog } from '@/store/terminalCleanup';
import { useScriptRunStore } from '@/store/useScriptRunStore';
import { isActiveRun, runMatchesProject, runStatusLabel } from '@/utils/scriptRuns';
import useTerminalSessions from '@/hooks/useTerminalSessions';
import XtermTerminal from './XtermTerminal';
import './terminal.css';

function sessionStatus(terminal, run, { error, loading, pending }) {
  if (!terminal.id.startsWith('script-')) return null;
  if (error) return { state: 'failed', label: '状态同步失败' };
  if (!run) return loading
    ? { state: 'pending', label: '同步中' }
    : { state: 'expired', label: '运行记录已过期' };
  if (pending[run.id] === 'restart' || run.restartPending) return { state: 'pending', label: '重启中' };
  if (pending[run.id] === 'stop') return { state: 'pending', label: '停止中' };
  return { state: run.status, label: runStatusLabel(run) };
}

function StatusIcon({ state }) {
  if (state === 'running') return <i className="term-dot" aria-hidden="true" />;
  const Icon = {
    pending: LoaderCircle, stopping: LoaderCircle, succeeded: CircleCheck,
    stopped: CircleStop, failed: CircleAlert, expired: CircleAlert,
  }[state] ?? Terminal;
  return <Icon size={14} aria-hidden="true" className={Icon === LoaderCircle ? 'animate-spin' : ''} />;
}

function closeLabel(run) {
  return run && !isActiveRun(run) ? '关闭日志' : '关闭会话并结束进程';
}

export default function TerminalWorkspace({ cwd, title, visible = true, onHide }) {
  const { terminals, activeTerminalId, creating, closing, addTerminal, closeTerminal, selectTerminal } = useTerminalSessions({ cwd, title });
  const store = useScriptRunStore();
  const activeTerminal = terminals.find(item => item.id === activeTerminalId);
  const activeTab = useRef(null);
  const compact = Boolean(onHide);
  const runsById = new Map(store.runs.map(run => [run.id, run]));
  const activeRun = runsById.get(activeTerminalId);
  const status = activeTerminal && sessionStatus(activeTerminal, activeRun, store);

  useEffect(() => {
    if (!visible || !activeTerminal) return;
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (activeTerminal.viewLog) return retainVisibleLog(activeTerminal);
  }, [activeTerminal, visible]);

  return (
    <section className={`term-workspace${compact ? ' is-compact' : ''}`} aria-label="终端">
      <div className="term-toolbar">
        <div className="term-sessions no-scrollbar" role="group" aria-label="终端会话">
          {terminals.map(terminal => {
            const active = terminal.id === activeTerminalId;
            const run = runsById.get(terminal.id);
            const info = sessionStatus(terminal, run, store);
            // 切换项目不会切换会话。仅当前项目的底栏标签可省略项目名。
            const showProject = run && (!compact || !runMatchesProject(run, cwd));
            const name = run ? `${run.project.name} · ${run.command.name}` : terminal.title;
            const label = info ? `${name} · ${info.label}` : name;
            return (
              <div key={terminal.id} className={`term-tab${active ? ' is-active' : ''}`} ref={active ? activeTab : null}>
                <button type="button" onClick={() => selectTerminal(terminal.id)} aria-pressed={active}
                  className="term-select" aria-label={label} title={`${label}\n${terminal.cwd}`}>
                  <span className="term-icon" data-state={info?.state}><StatusIcon state={info?.state} /></span>
                  {showProject && <span className="term-project truncate">{run.project.name}</span>}
                  {showProject && <span aria-hidden="true">·</span>}
                  <span className="truncate">{run ? run.command.name : terminal.title}</span>
                </button>
                <button type="button" className="term-tool term-close" disabled={closing[terminal.id]}
                  onClick={() => closeTerminal(terminal.id)} aria-label={`${closeLabel(run)} ${name}`} title={closeLabel(run)}>
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
        <div className="term-actions">
          <button type="button" className="term-tool" disabled={creating} onClick={() => addTerminal(true)}
            aria-label="选择目录新建终端" title="选择目录新建终端">
            <FolderOpen size={15} aria-hidden="true" />
          </button>
          <button type="button" className="term-tool" disabled={creating} onClick={() => addTerminal()}
            aria-label="新建终端" title={cwd ? `在 ${cwd} 新建终端` : '新建终端'}>
            <Plus size={16} aria-hidden="true" />
          </button>
          {compact && <>
            <button type="button" className="term-tool" onClick={onHide}
              aria-label="隐藏终端面板" title="隐藏面板，保留会话运行">
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            <button type="button" className="term-tool term-close" disabled={closing[activeTerminalId]}
              onClick={() => activeTerminal ? closeTerminal(activeTerminal.id) : onHide()}
              aria-label="关闭当前终端" title={activeTerminal ? closeLabel(activeRun) : '关闭终端面板'}>
              <X size={15} aria-hidden="true" />
            </button>
          </>}
        </div>
      </div>
      {activeTerminal ? <>
        <div className="term-location">
          <Folder size={15} aria-hidden="true" />
          <span className="truncate" title={activeTerminal.cwd}>
            {compact && activeRun ? activeRun.project.name : activeTerminal.cwd}
          </span>
          {status && (
            <span className="term-status" role="status" data-state={status.state}>
              <StatusIcon state={status.state} />
              {status.label}
            </span>
          )}
        </div>
        <div className="term-console">
          {terminals.map(terminal => (
            <div key={terminal.id} className="term-viewport" hidden={terminal.id !== activeTerminalId}>
              <XtermTerminal sessionId={terminal.id} cwd={terminal.cwd} existingSession
                compact={compact} active={visible && terminal.id === activeTerminalId} />
            </div>
          ))}
        </div>
        {activeRun && (
          <div className="term-run">
            {activeRun.exitCode != null
              ? <span data-state={activeRun.status}>退出码 {activeRun.exitCode}</span>
              : <code className="truncate" title={activeRun.command.script}>{activeRun.command.name}</code>}
            <RunControls run={activeRun} hideLog />
          </div>
        )}
      </> : <div className="term-blank">
        <Terminal size={24} strokeWidth={1.5} aria-hidden="true" />
        <p>{cwd ? '在当前项目目录打开终端' : '当前没有打开的终端'}</p>
        {cwd && <p className="max-w-full truncate text-xs font-mono" title={cwd}>{cwd}</p>}
        <Button type="button" size="sm" disabled={creating} onClick={() => addTerminal()}>
          <Plus className="h-4 w-4" />{creating ? '正在创建…' : '新建终端'}
        </Button>
      </div>}
    </section>
  );
}
