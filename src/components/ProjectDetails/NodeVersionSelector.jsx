import { Download, Hexagon } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export default function NodeVersionSelector({
  project,
  selectedNodeVersion,
  installedVersions,
  isLoadingVersions,
  onVersionChange,
  onInstallNode,
  isNodeInstalled,
}) {
  const version = selectedNodeVersion || project.nodeVersion || 'system';
  const label = version === 'system' ? '系统默认' : version;
  const installLabel = `安装 Node.js ${version}`;
  return (
    <div className="env-group">
      <Select value={version} onValueChange={onVersionChange} disabled={isLoadingVersions}>
        <SelectTrigger className="env-choice" aria-label="选择 Node 版本" title={`Node ${label}`}>
          <Hexagon size={14} className="text-success" />
          <SelectValue>Node {isLoadingVersions ? '检测中…' : label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="system">系统默认</SelectItem>
          {[...new Set(installedVersions)].map((item) => (
            <SelectItem key={item} value={item}>
              {item}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!isLoadingVersions && version !== 'system' && !isNodeInstalled(version) && (
        <button
          type="button"
          className="project-tool"
          aria-label={installLabel}
          title={installLabel}
          onClick={onInstallNode}
        >
          <Download size={14} />
        </button>
      )}
    </div>
  );
}
