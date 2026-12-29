import { openProjectTerminal } from '@/store/useTerminalPanelStore';
import { isActiveRun } from '@/utils/scriptRuns';

export function openLog(run) {
  openProjectTerminal({
    id: run.id,
    title: `${run.project.name}-${run.command.name}`,
    cwd: run.project.path,
    viewLog: !isActiveRun(run),
  });
}
