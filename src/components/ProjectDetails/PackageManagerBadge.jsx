import { Package } from 'lucide-react';

export default function PackageManagerBadge({ project }) {
  return (
    <span className="env-choice" title="包管理器">
      <Package size={14} />
      {project.packageManager || project.package_manager || 'npm'}
    </span>
  );
}
