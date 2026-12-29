import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useScriptRunStore } from '@/store/useScriptRunStore';
import { commandRun, projectRunIndex } from './commandRuns';
import { useTerminalSessionState } from '@/hooks/useTerminalSessions';
import { useTerminalPanelStore } from '@/store/useTerminalPanelStore';
import { byPrimaryTag, matchWords } from './projectGroups';
import CommandCard from './CommandCard';

export default function CommandList({
  project,
  runningCommands,
  runningDisabled,
  commands,
  onExecuteCommand,
  onStopCommand,
  commandTags,
  onSetCommandTags,
}) {
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);
  const runs = useScriptRunStore((state) => state.runs);
  const byCommand = useMemo(() => projectRunIndex(runs, project.path), [runs, project.path]);
  const { activeTerminalId } = useTerminalSessionState();
  const dockOpen = useTerminalPanelStore((state) => state.visible);
  const focusedRun =
    dockOpen && [...byCommand.values()].find((run) => run.id === activeTerminalId)?.id;
  const list = useRef(null);
  useLayoutEffect(() => {
    list.current.scrollTop = 0;
  }, [query]);
  useLayoutEffect(() => {
    // 会话可能先于脚本快照到达，只在对应行首次就绪时定位，避免轮询打断手动滚动。
    if (focusedRun)
      list.current.querySelector('.is-current-run')?.scrollIntoView({ block: 'nearest' });
  }, [focusedRun]);
  const keyFor = (command) => `${project.path}::${command.name}`;
  const tagsFor = (command) => commandTags?.[keyFor(command)] || [];
  const matches = matchWords(query);
  const visible = commands.filter((command) =>
    matches(command.name, command.script, tagsFor(command)),
  );
  const groups = byPrimaryTag(visible, tagsFor);

  function clearSearch() {
    setQuery('');
    searchRef.current?.focus();
  }

  return (
    <section className="project-commands" aria-label="脚本">
      <div className="command-heading">
        <h3>
          脚本{' '}
          <span role="status">
            {query.trim() ? `${visible.length} / ${commands.length}` : commands.length}
          </span>
        </h3>
        {commands.length > 0 && (
          <div className="project-search">
            <Search size={14} />
            <input
              aria-label="搜索命令"
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                  event.stopPropagation();
                  clearSearch();
                }
              }}
              placeholder="搜索脚本"
              title="搜索命令、内容或标签，多个关键词用空格分隔"
            />
            {query && (
              <button
                type="button"
                aria-label="清空命令搜索"
                title="清空搜索（Esc）"
                onClick={clearSearch}
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}
      </div>
      <div className="command-list" ref={list}>
        {visible.length === 0 && (
          <div className="command-empty">
            <p>
              {commands.length
                ? '没有匹配的命令，试试更短的关键词或标签。'
                : project.projectType && project.projectType !== 'node'
                  ? '该项目没有 Node 脚本，可在终端中操作。'
                  : '当前项目没有可运行的命令。'}
            </p>
            {query && (
              <button type="button" className="mt-2 text-primary" onClick={clearSearch}>
                清空搜索
              </button>
            )}
          </div>
        )}
        {groups.map(([tag, entries]) => (
          <div key={tag}>
            {(tag !== '未分类' || groups.length > 1) && (
              <h4 className="command-section">
                <span className="truncate" title={tag}>
                  {tag}
                </span>{' '}
                <small>{entries.length}</small>
              </h4>
            )}
            <ul>
              {entries.map((command) => {
                const running = Boolean(runningCommands?.[keyFor(command)]);
                const run = commandRun(byCommand, command, running);
                return (
                  <CommandCard
                    key={command.name}
                    project={project}
                    command={command}
                    run={run}
                    current={Boolean(focusedRun && run?.id === focusedRun)}
                    runningDisabled={runningDisabled}
                    running={running}
                    onExecuteCommand={onExecuteCommand}
                    onStopCommand={onStopCommand}
                    tags={tagsFor(command)}
                    onSetTags={(tags) => onSetCommandTags(keyFor(command), tags)}
                  />
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
