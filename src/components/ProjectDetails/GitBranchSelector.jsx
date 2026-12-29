import { GitBranch, Layers } from 'lucide-react';
import { Select, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import EnvironmentMenu from './EnvironmentMenu';

// 仅让分支前缀参与省略，避免同名需求的日期和序号被截掉。选单和切换始终用原名。
function BranchName({ name }) {
  if (name.length <= 18) return name;
  const suffix = name.match(/\d{4}-\d{2}-\d{2}(?:-\d+)?$/)?.[0] || name.slice(-8);
  return (
    <>
      <span className="truncate">{name.slice(0, -suffix.length)}</span>
      <span className="shrink-0">{suffix}</span>
    </>
  );
}

export default function GitBranchSelector({
  branches,
  currentBranch,
  isLoadingBranches,
  onSwitchBranch,
  onOpenWorktreeDialog,
}) {
  if (isLoadingBranches || !branches.length) {
    return (
      <span className="env-choice">
        <GitBranch size={14} />
        {isLoadingBranches ? '读取分支…' : '无 Git 仓库'}
      </span>
    );
  }

  return (
    <div className="env-group">
      <Select value={currentBranch} onValueChange={onSwitchBranch}>
        <SelectTrigger
          className="env-choice branch-choice"
          aria-label="切换 Git 分支"
          title={currentBranch || '切换 Git 分支'}
        >
          <GitBranch size={14} />
          <SelectValue placeholder="选择分支">
            {currentBranch && <BranchName name={currentBranch} />}
          </SelectValue>
        </SelectTrigger>
        <EnvironmentMenu label="Git 分支">
          {branches.map((branch) => (
            <SelectItem key={branch.name} value={branch.name} className="break-all">
              {branch.name}
            </SelectItem>
          ))}
        </EnvironmentMenu>
      </Select>
      <button
        type="button"
        className="project-tool"
        onClick={onOpenWorktreeDialog}
        aria-label="管理 Worktree"
        title="管理 Worktree"
      >
        <Layers size={16} />
      </button>
    </div>
  );
}
