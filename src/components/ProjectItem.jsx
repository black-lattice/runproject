import { Folder, FolderOpen } from 'lucide-react';
import { PROJECT_TYPE_LABELS } from '@/utils/projectModel';
import { resolveProjectRuntime } from '@/utils/projectRuntime';
import OpenProjectFolderButton from './OpenProjectFolderButton';
import ProjectTip from './ProjectDetails/ProjectTip';
import TreeActions from './ProjectDetails/TreeActions';

export default function ProjectItem({
  project,
  preference,
  selectedProject,
  running,
  onProjectSelect,
  onRemoveProject,
  tags,
  onSetTags,
}) {
  const selected = selectedProject?.path === project.path;
  const FolderIcon = selected ? FolderOpen : Folder;
  const runtime = project.packageManager && resolveProjectRuntime(project, preference, null, []);
  const description = [
    project.packageName !== project.name && project.packageName,
    runtime?.packageManager || PROJECT_TYPE_LABELS[project.projectType] || '项目目录',
    runtime?.environmentChoice === 'auto' && project.miseConfig
      ? project.miseConfig
      : runtime?.environment !== 'system' && runtime?.environment,
    ...tags,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="tree-row tree-project">
      <ProjectTip item={project} details={description}>
        <button
          type="button"
          className="tree-select"
          aria-current={selected ? 'page' : undefined}
          onClick={() => onProjectSelect(project)}
        >
          <FolderIcon size={15} />
          <span className="min-w-0 truncate">
            {project.name}
            {tags.length > 1 && <small className="block truncate">{tags.slice(1).join(' · ')}</small>}
          </span>
          {running && <span className="project-live-dot" role="img" aria-label="有脚本在运行" />}
        </button>
      </ProjectTip>
      <div className="tree-actions">
        <OpenProjectFolderButton project={project} compact />
        <TreeActions
          name={project.name}
          tags={tags}
          onSave={(next) => onSetTags(project.path, next)}
          onRemove={() => onRemoveProject(project)}
        />
      </div>
    </div>
  );
}
