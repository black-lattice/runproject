import { CircleAlert, CircleCheck, CircleStop, Play, Square } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { useScriptRunStore } from '@/store/useScriptRunStore';
import { isActiveRun } from '@/utils/scriptRuns';
import { commandState } from './commandRuns';
import { RunControls, RunLogButton } from '../ScriptRuns';
import TagEditor from './TagEditor';

export default function CommandCard({
  project,
  command,
  run,
  current,
  running,
  runningDisabled,
  onExecuteCommand,
  onStopCommand,
  tags,
  onSetTags,
}) {
  const { toast } = useToast();
  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command.script);
      toast({ description: '完整命令已复制到剪贴板' });
    } catch (error) {
      toast({ title: '复制失败', description: String(error), variant: 'destructive' });
    }
  }
  const pending = useScriptRunStore((state) => run && state.pending[run.id]);
  const stale = useScriptRunStore((state) => run && state.error);
  const { result, status } = commandState(run, running, pending, stale);
  const active = run && isActiveRun(run);
  const ResultIcon = {
    stale: CircleAlert,
    failed: CircleAlert,
    stopped: CircleStop,
    succeeded: CircleCheck,
  }[result];
  const labels = tags.slice(1);
  const production = tags.some((tag) =>
    ['线上', '生产', 'prod', 'production'].includes(tag.toLowerCase()),
  );

  return (
    <li className={`command-row${current ? ' is-current-run' : ''}`}>
      <div className="command-detail">
        <span className="command-identity">
          <span className="command-name truncate" title={command.name}>
            {command.name}
          </span>
          {labels.length > 0 && (
            <small
              className={`command-tags truncate${production ? ' is-production' : ''}`}
              title={tags.join(' · ')}
            >
              {labels.join(' · ')}
            </small>
          )}
        </span>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="command-copy truncate"
                onClick={copyCommand}
                aria-label={`复制 ${command.name} 的完整命令`}
              >
                <code>{command.script}</code>
              </button>
            </TooltipTrigger>
            <TooltipContent
              side="bottom"
              collisionPadding={12}
              className="max-w-[min(28rem,calc(100vw-24px))]"
            >
              <code className="text-xs whitespace-pre-wrap break-all">{command.script}</code>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      <TagEditor label={`编辑 ${command.name} 的标签`} tags={tags} onSave={onSetTags} />
      {status && (
        <span
          className="command-status"
          data-state={result}
          title={stale || run?.error || status}
          role="status"
        >
          {ResultIcon ? (
            <ResultIcon size={14} aria-hidden />
          ) : (
            <span className="project-live-dot" aria-hidden />
          )}
          <span>{status}</span>
        </span>
      )}
      {run && !active && <RunLogButton run={run} compact />}
      {active ? (
        <RunControls run={run} compact restartDisabled={runningDisabled} />
      ) : (
        <button
          type="button"
          className={running ? 'command-control stop' : 'command-control'}
          aria-label={`${running ? '停止' : '运行'} ${command.name}`}
          title={`${running ? '停止' : '运行'} ${command.name}${tags.length ? ' · ' + tags.join(' · ') : ''}`}
          disabled={!running && runningDisabled}
          onClick={() => (running ? onStopCommand : onExecuteCommand)(project, command)}
        >
          {running ? (
            <Square size={12} fill="currentColor" />
          ) : (
            <Play size={13} className="ml-0.5" fill="currentColor" />
          )}
        </button>
      )}
    </li>
  );
}
