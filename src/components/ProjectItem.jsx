import { Folder, Trash2 } from 'lucide-react';
import { PROJECT_TYPE_LABELS } from '@/utils/projectModel';
import { resolveProjectRuntime } from '@/utils/projectRuntime';
import OpenProjectFolderButton from './OpenProjectFolderButton';
import TagEditor from './ProjectDetails/TagEditor';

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
  const runtime = project.packageManager && resolveProjectRuntime(project, preference, null, []);
  const description = [
    project.path,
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
      <button
        type="button"
        className="tree-select"
        title={description}
        aria-current={selected ? 'page' : undefined}
        onClick={() => onProjectSelect(project)}
      >
        <Folder size={17} className="text-primary shrink-0" />
        <span className="min-w-0 truncate">
          {project.name}
          {tags.length > 1 && <small className="block truncate">{tags.slice(1).join(' · ')}</small>}
        </span>
        {running && <span className="project-live-dot" role="img" aria-label="有脚本在运行" />}
      </button>
      <div className="tree-actions">
        <OpenProjectFolderButton project={project} compact />
        <TagEditor
          label={`编辑项目 ${project.name} 的标签`}
          tags={tags}
          onSave={(next) => onSetTags(project.path, next)}
        />
        <button
          type="button"
          className="project-tool remove"
          title="移除项目"
          aria-label={`移除项目 ${project.name}`}
          onClick={() => onRemoveProject(project)}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}
