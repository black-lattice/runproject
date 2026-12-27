import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { ChevronDown, RotateCw, Square, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { flushProjectData } from '@/store/dataSync';
import { useAppStore } from '@/store/useAppStore';
import { useScriptRunStore } from '@/store/useScriptRunStore';
import { findRunProject, isActiveRun, runDuration, runStatusLabel } from '@/utils/scriptRuns';
import { openProjectTerminal } from '@/store/useTerminalPanelStore';
import { useToast } from '@/hooks/use-toast';
import './styles.css';

function openLog(run) {
  openProjectTerminal({
    id: run.id,
    title: `${run.project.name}-${run.command.name}`,
    cwd: run.project.path,
    viewLog: !isActiveRun(run),
  });
}

export function RunControls({ run, compact = false, restartDisabled = false }) {
  const { toast } = useToast();
  const operation = useScriptRunStore((state) => state.pending[run.id]);
  const error = useScriptRunStore((state) => state.error);
  const perform = useScriptRunStore((state) => state.perform);
  const busy = Boolean(operation || run.restartPending || (run.status === 'stopping' && !run.error));
  const name = `${run.project.name} ${run.command.name}`;
  const restart = isActiveRun(run) ? '重启' : '重新运行';
  const button = compact ? 'project-tool' : 'run-tool';

  const handleAction = async (action) => {
    try {
      if (action === 'restart') await flushProjectData();
      const result = await perform(run, action);
      if (!result) return;
      if (action === 'restart') openLog(result);
      const stopped = !isActiveRun(result);
      toast({
        title:
          action === 'restart'
            ? stopped
              ? '新进程已结束，请查看日志'
              : '已重新启动脚本'
            : stopped
              ? '脚本已停止'
              : '正在等待进程退出',
      });
    } catch (failure) {
      toast({
        title: action === 'restart' ? '重启失败' : '停止失败',
        description: String(failure),
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="script-run-actions">
      <button
        type="button"
        className={button}
        onClick={() => openLog(run)}
        aria-label={`查看 ${name} 日志`}
        title="查看日志"
      >
        <Terminal size={15} />
        {!compact && '日志'}
      </button>
      {!run.restartedAs && (
        <button
          type="button"
          className={button}
          disabled={restartDisabled || busy || Boolean(error)}
          onClick={() => handleAction('restart')}
          aria-label={`${restart} ${name}`}
          title={restart}
        >
          <RotateCw
            size={15}
            className={operation === 'restart' || run.restartPending ? 'animate-spin' : ''}
          />
          {!compact && restart}
        </button>
      )}
      {isActiveRun(run) && (
        <button
          type="button"
          className={compact ? 'command-control stop' : 'run-tool stop'}
          disabled={busy || Boolean(error)}
          onClick={() => handleAction('stop')}
          aria-label={`停止 ${name}`}
          title="停止"
        >
          <Square size={compact ? 12 : 14} fill={compact ? 'currentColor' : 'none'} />
          {!compact && '停止'}
        </button>
      )}
    </div>
  );
}

export default function ScriptRuns() {
  const { runs, loading, error, pending, actionErrors, refresh } = useScriptRunStore();
  const workspaces = useAppStore((state) => state.workspaces);
  const setSelectedProject = useAppStore((state) => state.setSelectedProject);
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(Date.now);
  const active = runs.filter(isActiveRun);
  const finished = runs.filter((run) => !isActiveRun(run));

  useEffect(() => {
    if (!expanded || !active.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expanded, active.length]);

  if (!isTauri() || (!loading && !error && !runs.length)) return null;

  const renderRun = (run) => {
    const operation = pending[run.id];
    const currentProject = findRunProject(workspaces, run);
    const message = actionErrors[run.id] || run.error;
    const label =
      operation === 'restart' ? '重启中' : operation === 'stop' ? '停止中' : runStatusLabel(run);
    return (
      <li
        key={run.id}
        className="script-run-row"
        aria-label={`${run.project.name} ${run.command.name} ${label}`}
      >
        <div className="script-run-identity">
          <div className="script-run-title">
            <button
              type="button"
              className="script-run-project"
              disabled={!currentProject}
              onClick={() => setSelectedProject(currentProject)}
              title={currentProject?.path || run.project.path}
            >
              {run.project.name}
            </button>
            <code>{run.command.name}</code>
          </div>
          <span className="script-run-path" title={currentProject?.path || run.project.path}>
            {currentProject?.path || run.project.path}
          </span>
          {message && (
            <p className="script-run-error" role="alert">
              {message}
            </p>
          )}
        </div>
        <div className="script-run-meta">
          <span className={run.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>
            {label}
          </span>
          <span className="text-muted-foreground">{runDuration(run, now)}</span>
          {run.exitCode != null && <span className="text-muted-foreground">退出码 {run.exitCode}</span>}
        </div>
        <RunControls run={run} />
      </li>
    );
  };

  return (
    <section className="script-runs" aria-label="脚本运行概览">
      <button
        type="button"
        className="script-runs-heading"
        aria-expanded={expanded}
        aria-controls="active-script-runs"
        onClick={() => setExpanded((value) => !value)}
      >
        <ChevronDown className={`h-4 w-4 ${expanded ? '' : '-rotate-90'}`} />
        <span>运行中的脚本</span>
        <span className="text-muted-foreground">{active.length}</span>
        {!active.length && !loading && !error && (
          <span className="script-runs-empty">暂无运行中的脚本</span>
        )}
      </button>
      {error && (
        <div className="script-runs-warning" role="alert">
          <span>状态同步失败，当前显示上次结果：{error}</span>
          <Button size="sm" variant="outline" onClick={refresh}>
            重试
          </Button>
        </div>
      )}
      {loading && (
        <p className="script-runs-note" role="status">
          正在读取运行状态…
        </p>
      )}
      <ul id="active-script-runs" className="script-run-list" hidden={!expanded}>
        {expanded && active.map(renderRun)}
      </ul>
      {finished.length > 0 && (
        <details className="script-runs-history">
          <summary>
            最近结束 <span className="text-muted-foreground">{finished.length}</span>
          </summary>
          <p className="script-runs-note">记录和日志仅保留在本次应用运行期间。</p>
          <ul className="script-run-list">{finished.map(renderRun)}</ul>
        </details>
      )}
    </section>
  );
}
