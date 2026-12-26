import { useEffect, useRef } from 'react';
import { ChevronDown, FolderOpen, Plus, Terminal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { retainVisibleLog } from '@/store/terminalCleanup';
import { useScriptRunStore } from '@/store/useScriptRunStore';
import { isActiveRun, runStatusLabel } from '@/utils/scriptRuns';
import useTerminalSessions from '@/hooks/useTerminalSessions';
import XtermTerminal from './XtermTerminal';
import './terminal.css';

function RunStatus({ run, loading, error }) {
  const label = error ? '状态同步失败' : run ? runStatusLabel(run) : loading ? '同步中' : '运行记录已过期';
  return (
    <span className="term-status" role="status" data-state={error ? 'failed' : run?.status}>
      {run && !error && isActiveRun(run) && <i className="term-dot" aria-hidden="true" />}
      {label}{run?.exitCode != null && ` · 退出码 ${run.exitCode}`}
    </span>
  );
}

export default function TerminalWorkspace({ cwd, title, visible = true, onHide }) {
  const { terminals, activeTerminalId, creating, closing, addTerminal, closeTerminal, selectTerminal } = useTerminalSessions({ cwd, title });
  const { runs, loading, error } = useScriptRunStore();
  const activeTerminal = terminals.find(item => item.id === activeTerminalId);
  const activeTab = useRef(null);
  const compact = Boolean(onHide);
  const runsById = new Map(runs.map(run => [run.id, run]));
  const status = activeTerminal?.id.startsWith('script-') && (
    <RunStatus run={runsById.get(activeTerminalId)} loading={loading} error={error} />
  );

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
            const label = run ? ` · ${runStatusLabel(run)}` : '';
            return (
              <div key={terminal.id} className={`term-tab${active ? ' is-active' : ''}`} ref={active ? activeTab : null}>
                <button type="button" onClick={() => selectTerminal(terminal.id)} aria-pressed={active}
                  className="term-select" title={`${terminal.title}${label}\n${terminal.cwd}`}>
                  {run && !error && isActiveRun(run)
                    ? <i className="term-dot" aria-hidden="true" />
                    : <Terminal size={14} aria-hidden="true" />}
                  <span className="truncate">{terminal.title}</span>
                </button>
                <button type="button" className="term-tool term-close" disabled={closing[terminal.id]}
                  onClick={() => closeTerminal(terminal.id)} aria-label={`关闭终端 ${terminal.title}`}
                  title={run && !isActiveRun(run) ? '关闭日志' : '关闭会话并结束进程'}>
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
        {compact && status}
        <div className="term-actions">
          <button type="button" className="term-tool" disabled={creating} onClick={() => addTerminal(true)}
            aria-label="选择目录新建终端" title="选择目录新建终端">
            <FolderOpen size={16} aria-hidden="true" />
          </button>
          <button type="button" className="term-tool" disabled={creating} onClick={() => addTerminal()}
            aria-label="新建终端" title={cwd ? `在 ${cwd} 新建终端` : '新建终端'}>
            <Plus size={17} aria-hidden="true" />
          </button>
          {compact && <>
            <button type="button" className="term-tool" onClick={onHide}
              aria-label="隐藏终端面板" title="隐藏面板，保留会话运行">
              <ChevronDown size={16} aria-hidden="true" />
            </button>
            <button type="button" className="term-tool term-close" disabled={closing[activeTerminalId]}
              onClick={() => activeTerminal ? closeTerminal(activeTerminal.id) : onHide()}
              aria-label="关闭当前终端" title={activeTerminal ? '关闭当前会话并结束进程' : '关闭终端面板'}>
              <X size={16} aria-hidden="true" />
            </button>
          </>}
        </div>
      </div>
      {activeTerminal ? <>
        {!compact && <div className="term-location">
          <FolderOpen size={14} aria-hidden="true" />
          <span className="truncate" title={activeTerminal.cwd}>{activeTerminal.cwd}</span>
          {status}
        </div>}
        <div className="term-console">
          {terminals.map(terminal => (
            <div key={terminal.id} className="term-viewport" hidden={terminal.id !== activeTerminalId}>
              <XtermTerminal sessionId={terminal.id} cwd={terminal.cwd} existingSession
                compact={compact} active={visible && terminal.id === activeTerminalId} />
            </div>
          ))}
        </div>
      </> : <div className="term-blank">
        <Terminal size={28} strokeWidth={1.5} aria-hidden="true" />
        <p>{cwd ? '在当前项目目录打开终端' : '新建终端开始工作'}</p>
        {cwd && <p className="max-w-full truncate text-xs font-mono" title={cwd}>{cwd}</p>}
        <Button type="button" size="sm" disabled={creating} onClick={() => addTerminal()}>
          <Plus className="h-4 w-4" />{creating ? '正在创建…' : '新建终端'}
        </Button>
      </div>}
    </section>
  );
}
