import { runProjectPaths } from '@/utils/scriptRuns';
import { useState } from 'react';
import { ChevronRight, Plus, RefreshCw, Search } from 'lucide-react';
import { useSidebar } from '@/hooks/useSidebar';
import { useProjectPreferences } from '@/store/dataSync';
import { projectPreference } from '@/utils/projectModel';
import ProjectItem from './ProjectItem';
import ProjectTip from './ProjectDetails/ProjectTip';
import TreeActions from './ProjectDetails/TreeActions';
import { byPrimaryTag, filterWorkspaces } from './ProjectDetails/projectGroups';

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
        <Search size={14} />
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
                <ProjectTip item={workspace} details={tags.join(' · ')}>
                  <button
                    type="button"
                    className="tree-select"
                    onClick={() => onToggleCollapse(index)}
                    aria-label={`${expanded ? '收起' : '展开'}工作区 ${workspace.name}`}
                    disabled={searching}
                    aria-expanded={expanded}
                  >
                    <ChevronRight className={expanded ? 'rotate-90' : ''} size={13} />
                    <span className="truncate">{workspace.name}</span>
                    <small>{projects.length}</small>
                  </button>
                </ProjectTip>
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
                  <TreeActions
                    workspace
                    name={workspace.name}
                    tags={tags}
                    onSave={(next) => onSetWorkspaceTags(workspace.path, next)}
                    disabled={isLoading}
                    onRemove={() => onRemoveWorkspace(index)}
                  />
                </div>
              </div>
              {!!tags.length && <p className="tree-meta" title={tags.join(' · ')}>{tags.join(' · ')}</p>}
              {expanded && !projects.length && <p className="tree-meta">暂无项目</p>}
              {expanded &&
                groups.map(([tag, entries]) => (
                  <div key={tag}>
                    {(tag !== '未分类' || groups.length > 1) && (
                      <div className="tree-meta" title={tag}>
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
        <Plus size={16} />
        添加工作区
      </button>
    </aside>
  );
}
