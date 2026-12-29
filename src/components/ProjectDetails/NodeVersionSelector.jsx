import { Download, Hexagon } from 'lucide-react';
import { Select, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import EnvironmentMenu from './EnvironmentMenu';

function label(value) {
  if (value === 'system') return '系统默认';
  if (value === 'mise') return 'mise';
  return `Node ${value}`;
}

export default function NodeVersionSelector({
  runtime,
  installedVersions,
  isLoadingVersions,
  onVersionChange,
  onInstallNode,
}) {
  const { environmentChoice, automatic, environment, miseConfig, miseAvailable, installableNode } = runtime;
  const auto = environmentChoice === 'auto';
  const versions = new Set(runtime.versions ?? installedVersions);
  if (!auto && !['mise', 'system'].includes(environment)) versions.add(environment);
  const miseLabel = miseAvailable === false ? '未检测到' : miseConfig || '项目环境';
  const node = runtime.resolvedNode;
  const selectedLabel = label(node?.version || environment);
  const details = [auto ? '自动' : '', selectedLabel, runtime.environmentSource, node?.source];
  const title = [...new Set(details.filter(Boolean))].join(' · ') + (node?.bin ? `\n${node.bin}` : '');
  const installLabel = `安装 Node.js ${installableNode}`;
  return (
    <div className="env-group">
      <Select value={auto ? 'auto' : environment} onValueChange={onVersionChange}>
        <SelectTrigger className="env-choice" aria-label="选择运行环境" title={title}>
          <Hexagon className="node-icon" size={14} />
          <SelectValue>{selectedLabel}{node?.source && ` · ${node.source}`}</SelectValue>
        </SelectTrigger>
        <EnvironmentMenu label="运行环境">
          <SelectItem value="auto">自动 · {label(automatic)}</SelectItem>
          <SelectItem value="mise">mise · {miseLabel}</SelectItem>
          <SelectItem value="system">系统默认</SelectItem>
          {(versions.size > 0 || isLoadingVersions) && <SelectSeparator />}
          {[...versions].map(version => (
            <SelectItem key={version} value={version}>Node {version}</SelectItem>
          ))}
          {isLoadingVersions && <SelectItem disabled value="loading">正在检测 Node 版本…</SelectItem>}
        </EnvironmentMenu>
      </Select>
      {!isLoadingVersions && installableNode && (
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
