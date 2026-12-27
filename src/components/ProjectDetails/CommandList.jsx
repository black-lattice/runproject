import { useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useScriptRunStore } from '@/store/useScriptRunStore';
import { isActiveRun, runMatchesProject } from '@/utils/scriptRuns';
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
  const active = new Map(
    runs
      .filter((run) => isActiveRun(run) && runMatchesProject(run, project.path))
      .map((run) => [run.command.name, run]),
  );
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
              {tag} · {entries.length}
            </h4>
          )}
          <ul>
            {entries.map((command) => (
              <CommandCard
                key={command.name}
                project={project}
                command={command}
                run={active.get(command.name)}
                runningDisabled={runningDisabled}
                running={Boolean(runningCommands?.[keyFor(command)])}
                onExecuteCommand={onExecuteCommand}
                onStopCommand={onStopCommand}
                tags={tagsFor(command)}
                onSetTags={(tags) => onSetCommandTags(keyFor(command), tags)}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
