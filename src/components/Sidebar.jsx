import { runProjectPaths } from '@/utils/scriptRuns';
import { useState } from 'react';
import { ChevronRight, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useSidebar } from '@/hooks/useSidebar';
import { useProjectPreferences } from '@/store/dataSync';
import { projectPreference } from '@/utils/projectModel';
import ProjectItem from './ProjectItem';
import TagEditor from './ProjectDetails/TagEditor';
import { byPrimaryTag, filterWorkspaces } from './ProjectDetails/projectGroups';
import { Button } from '@/components/ui/button';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';

function RemoveWorkspace({ workspace, disabled, onRemove }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger>
        <button
          type="button"
          className="project-tool remove"
          disabled={disabled}
          aria-label={`删除工作区 ${workspace.name}`}
          title="移除工作区"
          aria-expanded={open}
        >
          <Trash2 size={14} />
        </button>
      </PopoverTrigger>
      {open && (
        <PopoverContent>
          <p className="text-sm break-all">移除工作区「{workspace.name}」？</p>
          <p className="mt-1 text-xs text-muted-foreground">磁盘上的项目文件会保留。</p>
          <div className="flex gap-2 mt-4 justify-end">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={disabled}
              onClick={() => {
                setOpen(false);
                onRemove();
              }}
            >
              移除
            </Button>
          </div>
        </PopoverContent>
      )}
    </Popover>
  );
}

export default function Sidebar({
  workspaces,
  selectedProject,
  isLoading,
  refreshingWorkspacePaths,
  runningCommands,
  onAddWorkspace,
  onRefreshWorkspace,
  onRemoveWorkspace,
  onRemoveProject,
  onProjectSelect,
  collapsedWorkspaces,
  onToggleCollapse,
  workspaceTags,
  onSetWorkspaceTags,
  projectTags,
  onSetProjectTags,
}) {
  const { closeDrawer } = useSidebar();
  const preferences = useProjectPreferences();
  const [query, setQuery] = useState('');
  const searching = Boolean(query.trim());
  const visible = filterWorkspaces(workspaces, query, workspaceTags, projectTags);
  const running = new Set(Object.values(runningCommands || {}).flatMap((job) => runProjectPaths(job.project)));
  const tagsFor = (project) => projectTags?.[project.path] || [];

  function select(project) {
    onProjectSelect(project);
    closeDrawer();
  }

  return (
    <aside className="app-sidebar project-tree" aria-label="工作区">
      <label className="project-search">
        <Search size={15} />
        <input
          type="search"
          aria-label="搜索项目"
          placeholder="搜索项目"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="tree-scroll">
        {!visible.length && (
          <p className="tree-empty">{searching ? '没有匹配的项目' : '还没有添加工作区'}</p>
        )}
        {visible.map(({ workspace, index, projects, tags }) => {
          const busy = Boolean(refreshingWorkspacePaths?.[workspace.path]);
          const expanded = searching || !collapsedWorkspaces[index];
          const groups = byPrimaryTag(projects, tagsFor);
          return (
            <section key={workspace.path} className="tree-group">
              <div className="tree-row tree-workspace">
                <button
                  type="button"
                  className="tree-select"
                  onClick={() => onToggleCollapse(index)}
                  aria-label={`${expanded ? '收起' : '展开'}工作区 ${workspace.name}`}
                  disabled={searching}
                  aria-expanded={expanded}
                  title={workspace.path}
                >
                  <ChevronRight className={expanded ? 'rotate-90' : ''} size={13} />
                  <span className="truncate">{workspace.name}</span>
                </button>
                <div className="tree-actions">
                  <button
                    type="button"
                    className="project-tool"
                    disabled={busy}
                    title="刷新工作区"
                    aria-label={`刷新工作区 ${workspace.name}`}
                    onClick={() => onRefreshWorkspace(index)}
                  >
                    <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
                  </button>
                  <TagEditor
                    label={`编辑工作区 ${workspace.name} 的标签`}
                    tags={tags}
                    onSave={(next) => onSetWorkspaceTags(workspace.path, next)}
                  />
                  <RemoveWorkspace
                    workspace={workspace}
                    disabled={isLoading}
                    onRemove={() => onRemoveWorkspace(index)}
                  />
                </div>
              </div>
              {!!tags.length && <p className="tree-meta">{tags.join(' · ')}</p>}
              {expanded && !projects.length && <p className="tree-meta">暂无项目</p>}
              {expanded &&
                groups.map(([tag, entries]) => (
                  <div key={tag}>
                    {(tag !== '未分类' || groups.length > 1) && (
                      <div className="tree-meta">
                        {tag} · {entries.length}
                      </div>
                    )}
                    {entries.map((project) => (
                      <ProjectItem
                        key={project.path}
                        project={project}
                        preference={projectPreference(project, preferences)}
                        selectedProject={selectedProject}
                        running={running.has(project.path)}
                        onProjectSelect={select}
                        onRemoveProject={(item) => onRemoveProject(workspace.path, item)}
                        tags={tagsFor(project)}
                        onSetTags={onSetProjectTags}
                      />
                    ))}
                  </div>
                ))}
            </section>
          );
        })}
      </div>
      <button
        className="tree-add"
        type="button"
        onClick={onAddWorkspace}
        disabled={isLoading}
        title="添加工作区（⌘ / Ctrl + Shift + O）"
      >
        <Plus size={17} />
        添加工作区
      </button>
    </aside>
  );
}
