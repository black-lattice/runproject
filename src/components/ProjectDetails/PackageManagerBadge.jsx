import { Package } from 'lucide-react';
import { Select, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import EnvironmentMenu from './EnvironmentMenu';
import { packageManagers } from '@/utils/projectRuntime';

export default function PackageManagerBadge({ runtime, onChange }) {
  const { managerChoice, detectedManager, packageManager } = runtime;
  const title = managerChoice === 'auto' ? `自动检测 · ${packageManager}` : `包管理器 · ${packageManager}`;
  return (
    <Select value={managerChoice} onValueChange={onChange}>
      <SelectTrigger className="env-choice" aria-label="选择包管理器" title={title}>
        <Package size={14} />
        <SelectValue>{packageManager}</SelectValue>
      </SelectTrigger>
      <EnvironmentMenu label="包管理器">
        <SelectItem value="auto">自动 · {detectedManager}</SelectItem>
        {packageManagers.map(manager => (
          <SelectItem key={manager} value={manager}>{manager}</SelectItem>
        ))}
      </EnvironmentMenu>
    </Select>
  );
}
