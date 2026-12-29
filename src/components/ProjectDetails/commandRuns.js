import { isActiveRun, runMatchesProject, runStatusLabel } from '../../utils/scriptRuns.js';

// 同名脚本仍在运行时优先保留停止入口。切分支后内容变化的旧结果只在历史中展示。
export function projectRunIndex(runs, path) {
  const latest = new Map();
  for (const run of runs) {
    if (!runMatchesProject(run, path)) continue;
    const previous = latest.get(run.command.name);
    const prefer =
      !previous ||
      (isActiveRun(run) !== isActiveRun(previous)
        ? isActiveRun(run)
        : run.startedAt > previous.startedAt);
    if (prefer) {
      latest.set(run.command.name, run);
    }
  }
  return latest;
}

export function commandRun(index, command, running) {
  const run = index.get(command.name);
  if (!run || isActiveRun(run)) return run;
  // Kitty 运行时没有内置日志，不能误把上次内置终端的结果标到当前进程。
  return !running && command.script === run.command.script ? run : undefined;
}

export function commandState(run, running, pending, stale) {
  if (stale) return { result: 'stale', status: '待同步' };
  if (pending) return { result: 'busy', status: pending === 'restart' ? '重启中' : '停止中' };
  if (!run) return running ? { result: 'running', status: '运行中' } : {};
  const busy = run.restartPending || run.status === 'stopping';
  return { result: busy ? 'busy' : run.status, status: runStatusLabel(run) };
}
