import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { CircleAlert, History, RotateCw, Square, SquareTerminal } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { flushProjectData } from '@/store/dataSync';
import { useAppStore } from '@/store/useAppStore';
import { useScriptRunStore } from '@/store/useScriptRunStore';
import { findRunProject, isActiveRun, runDuration, runStatusLabel } from '@/utils/scriptRuns';
import { openLog } from './openLog';
import { useToast } from '@/hooks/use-toast';
import './styles.css';

export function RunLogButton({ run, compact, onSelect }) {
  return (
    <button
      type="button"
      className={compact ? 'project-tool' : 'run-tool'}
      onClick={() => {
        openLog(run);
        onSelect?.();
      }}
      aria-label={`查看 ${run.project.name} ${run.command.name} 日志`}
      title="查看日志"
    >
      <SquareTerminal size={15} />
      {!compact && '日志'}
    </button>
  );
}

export function RunControls({
  run,
  compact = false,
  restartDisabled = false,
  hideLog = false,
  onSelect,
}) {
  const { toast } = useToast();
  const operation = useScriptRunStore((state) => state.pending[run.id]);
  const error = useScriptRunStore((state) => state.error);
  const perform = useScriptRunStore((state) => state.perform);
  const busy = Boolean(
    operation || run.restartPending || (run.status === 'stopping' && !run.error),
  );
  const name = `${run.project.name} ${run.command.name}`;
  const restart = isActiveRun(run) ? '重启' : '重新运行';
  const button = compact ? 'project-tool' : 'run-tool';

  const handleAction = async (action) => {
    try {
      if (action === 'restart') await flushProjectData();
      const result = await perform(run, action);
      if (!result) return;
      if (action === 'restart') {
        openLog(result);
        onSelect?.();
      }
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
      {!hideLog && <RunLogButton run={run} compact={compact} onSelect={onSelect} />}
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
  const [panel, setPanel] = useState(null);
  const [now, setNow] = useState(Date.now);
  const active = runs.filter(isActiveRun);
  const finished = runs.filter((run) => !isActiveRun(run));

  useEffect(() => {
    if (panel !== 'active' || !active.length) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [panel, active.length]);

  if (!isTauri()) return null;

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
              onClick={() => {
                setSelectedProject(currentProject);
                setPanel(null);
              }}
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
          <div className="script-run-meta">
            <span
              className={
                isActiveRun(run)
                  ? 'run-live-label'
                  : run.status === 'failed'
                    ? 'text-destructive'
                    : ''
              }
            >
              {label}
            </span>
            <span className="text-muted-foreground">{runDuration(run, now)}</span>
            {run.exitCode != null && (
              <span className="text-muted-foreground">退出码 {run.exitCode}</span>
            )}
          </div>
        </div>
        <RunControls run={run} onSelect={() => setPanel(null)} />
      </li>
    );
  };

  function menu(key, title, icon, entries) {
    const open = panel === key;
    return (
      <Popover open={open} onOpenChange={(value) => setPanel(value ? key : null)}>
        <PopoverTrigger>
          <button
            type="button"
            className="run-summary"
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-label={`${title} ${entries.length}`}
            title={title}
          >
            {icon}
            <span>{key === 'active' ? '运行中' : title}</span>
            {loading ? '…' : entries.length}
          </button>
        </PopoverTrigger>
        <PopoverContent className="run-history" aria-label={title}>
          <h3>
            {title} <span>{entries.length}</span>
          </h3>
          {error && (
            <div className="script-runs-warning" role="alert">
              <span>同步失败，当前显示上次结果：{error}</span>
              <Button size="sm" variant="outline" onClick={refresh}>
                重试
              </Button>
            </div>
          )}
          {loading ? (
            <p role="status">正在读取运行状态…</p>
          ) : !entries.length ? (
            <p>{key === 'active' ? '暂无运行中的脚本' : '暂无结束记录'}</p>
          ) : (
            <ul>{entries.map(renderRun)}</ul>
          )}
          {key === 'history' && <p>记录和日志仅保留在本次应用运行期间。</p>}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <section className="script-runs" aria-label="脚本运行概览">
      {menu(
        'active',
        error ? '状态同步失败，查看详情' : '运行中的脚本',
        error ? (
          <CircleAlert size={14} className="text-destructive" />
        ) : (
          active.length > 0 && <span className="project-live-dot" />
        ),
        active,
      )}
      {menu('history', '最近结束', <History size={14} />, finished)}
    </section>
  );
}
