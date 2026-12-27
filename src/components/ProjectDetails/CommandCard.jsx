import { Play, Square } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/hooks/use-toast';
import { runStatusLabel } from '@/utils/scriptRuns';
import { RunControls } from '../ScriptRuns';
import TagEditor from './TagEditor';

export default function CommandCard({
  project,
  command,
  run,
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
  const status = run ? runStatusLabel(run) : running ? '运行中' : '';

  return (
    <li className="command-row">
      <div className="command-detail">
        <span className="command-name truncate" title={command.name}>
          {command.name}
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
        {tags.length > 1 && (
          <small className="command-tags truncate" title={tags.join(' · ')}>
            {tags.slice(1).join(' · ')}
          </small>
        )}
      </div>
      <TagEditor label={`编辑 ${command.name} 的标签`} tags={tags} onSave={onSetTags} />
      {status && (
        <span className="command-status" title={status} role="status">
          <span className="project-live-dot" aria-hidden="true" />
          <span>{status}</span>
        </span>
      )}
      {run ? (
        <RunControls run={run} compact restartDisabled={runningDisabled} />
      ) : (
        <button
          type="button"
          className={running ? 'command-control stop' : 'command-control'}
          aria-label={`${running ? '停止' : '运行'} ${command.name}`}
          title={running ? '停止' : '运行命令'}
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
