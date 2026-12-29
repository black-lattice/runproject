import { useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ArrowUpRight, Folder, Play, ChevronRight, RotateCw, Square, SquareTerminal } from 'lucide-react';
import { useScriptRunStore } from '@/store/useScriptRunStore';
import { isActiveRun, runStatusLabel, runMatchesProject, runProjectPaths } from '@/utils/scriptRuns';
import { trayProjects } from '@/utils/trayProjects';
import useTrayProjects from './useTrayProjects';
import './projects.css';

// 两个托盘页操作同一次运行，始终用启动时记录的项目路径和会话 ID 打开日志。
export function TrayRunActions({ run, onOpenProject, pending, busy, perform }) {
  const name = `${run.project.name} ${run.command.name}`;
  return (
    <div className="tray-run-actions">
      {onOpenProject && run.id?.startsWith('script-') && (
        <button
          className="tray-tool"
          title="查看日志"
          aria-label={`查看 ${name} 日志`}
          onClick={() => onOpenProject({ paths: runProjectPaths(run.project), runId: run.id })}
        >
          <SquareTerminal size={16} />
        </button>
      )}
      {!run.restartedAs && (
        <button
          className="tray-tool"
          disabled={busy}
          title="重启"
          aria-label={`重启 ${name}`}
          onClick={() => perform(run, 'restart').catch(() => {})}
        >
          <RotateCw size={16} className={pending === 'restart' ? 'animate-spin' : ''} />
        </button>
      )}
      <button
        className="tray-tool tray-stop"
        title="停止"
        aria-label={`停止 ${name}`}
        disabled={busy}
        onClick={() => perform(run, 'stop').catch(() => {})}
      >
        <Square size={15} fill="currentColor" />
      </button>
    </div>
  );
}

export default function TrayProjects({ onOpenProject } = {}) {
  const { data, loading, error, refresh } = useTrayProjects();
  const {
    runs,
    perform,
    actionErrors,
    pending: operations,
    loading: runsLoading,
    error: runsError,
    refresh: refreshRuns,
  } = useScriptRunStore();
  const [pending, setPending] = useState({});
  const [messages, setMessages] = useState({});
  const starting = useRef(new Set());
  const projects = trayProjects(data);

  const start = async (project, command) => {
    const key = `${project.path}::${command.name}`;
    if (starting.current.has(key)) return;
    starting.current.add(key);
    setPending((previous) => ({ ...previous, [key]: true }));
    setMessages((previous) => ({ ...previous, [key]: null }));
    try {
      const run = await invoke('start_project_script', {
        projectPath: project.path,
        script: command.name,
        expectedScript: command.script,
      });
      setMessages((previous) => ({
        ...previous,
        [key]: {
          text: isActiveRun(run) ? '已启动' : runStatusLabel(run),
          failed: run.status === 'failed',
        },
      }));
    } catch (failure) {
      setMessages((previous) => ({
        ...previous,
        [key]: { text: `启动失败：${String(failure)}`, failed: true },
      }));
    } finally {
      await refreshRuns();
      starting.current.delete(key);
      setPending((previous) => ({ ...previous, [key]: false }));
    }
  };

  return (
    <div className="tray-projects">
      <div className="tray-panel-summary" title="按近 30 天启动次数排序，次数相同则最近启动的优先">
        <span>项目列表</span>
        <span>{projects.length} 个项目</span>
      </div>
      {error && (
        <div className="tray-panel-error" role="alert">
          项目同步失败：{error}
          <button type="button" onClick={refresh}>
            重试
          </button>
        </div>
      )}
      {runsError && (
        <div className="tray-panel-error" role="alert">
          运行状态同步失败
          <button type="button" onClick={refreshRuns}>
            重试
          </button>
        </div>
      )}
      {loading ? (
        <div className="tray-panel-empty" role="status">
          正在加载项目…
        </div>
      ) : (
        <>
          {projects.map((project, index) => (
            <div key={project.path} className="tray-project">
              <details open={index === 0}>
                <summary title={project.path}>
                  <ChevronRight size={12} className="tray-project-chevron" aria-hidden="true" />
                  <Folder size={14} aria-hidden="true" />
                  <strong>{project.name}</strong>
                  {runs.some((run) => runMatchesProject(run, project.path) && run.status === 'running') && (
                    <span
                      className="tray-project-running-dot"
                      role="img"
                      aria-label={`${project.name} 有命令正在运行`}
                      title="有命令正在运行"
                    />
                  )}
                  <span>{project.commands.length}</span>
                </summary>
                {project.commands.length ? (
                  <ul className="tray-project-commands">
                    {project.commands.map((command) => {
                      const key = `${project.path}::${command.name}`;
                      const run = runs.find(
                        (item) =>
                          runMatchesProject(item, project.path) &&
                          item.command.name === command.name &&
                          isActiveRun(item),
                      );
                      const message = messages[key];
                      const busy =
                        run &&
                        (run.restartPending ||
                          operations?.[run.id] ||
                          (run.status === 'stopping' && !run.error));
                      return (
                        <li key={command.name}>
                          <div className="tray-project-command-row">
                            <button
                              type="button"
                              className="tray-project-launch"
                              title={`${command.name}\n${command.script}\n${command.tags.join(' · ')}`}
                              aria-label={`启动 ${project.name} ${command.name}`}
                              disabled={Boolean(
                                pending[key] || run || error || runsError || runsLoading,
                              )}
                              onClick={() => start(project, command)}
                            >
                              <span className="truncate">{command.name}</span>
                              <span className="tray-project-tags">
                                {command.tags.map((tag) => (
                                  <span key={tag} className={tag === '线上' ? 'text-warning' : undefined}>
                                    {tag}
                                  </span>
                                ))}
                              </span>
                              <span className="tray-project-launch-state">
                                {pending[key] ? (
                                  '启动中…'
                                ) : run ? (
                                  <span className="tray-panel-status" data-busy={Boolean(run.restartPending || run.status === 'stopping')}>
                                    <i />
                                    {runStatusLabel(run)}
                                  </span>
                                ) : (
                                  <Play size={15} fill="currentColor" aria-hidden="true" />
                                )}
                              </span>
                            </button>
                            {run && (
                              <TrayRunActions run={run} onOpenProject={onOpenProject}
                                pending={operations?.[run.id]} perform={perform}
                                busy={Boolean(busy || runsError || error || runsLoading)} />
                            )}
                          </div>
                          {run && actionErrors?.[run.id] && (
                            <p className="tray-panel-error" role="alert">
                              {actionErrors[run.id]}
                            </p>
                          )}
                          {message && (
                            <p
                              className={message.failed ? 'tray-panel-error' : 'sr-only'}
                              role={message.failed ? 'alert' : 'status'}
                            >
                              {message.text}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="tray-project-no-commands">暂无带标签的命令</p>
                )}
              </details>
              {onOpenProject && (
                <button
                  className="tray-tool tray-project-open"
                  aria-label={`打开 ${project.name}`}
                  onClick={() => onOpenProject(project.path)}
                  title="在项目管理中打开"
                >
                  <ArrowUpRight size={15} />
                </button>
              )}
            </div>
          ))}
          {!projects.length && !error && (
            <div className="tray-panel-empty">
              <Folder size={28} strokeWidth={1.5} aria-hidden="true" />
              <p>暂无项目</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
