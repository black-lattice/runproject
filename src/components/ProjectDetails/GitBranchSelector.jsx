import { GitBranch, Layers } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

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
          className="env-choice"
          aria-label="切换 Git 分支"
          title={currentBranch || '切换 Git 分支'}
        >
          <GitBranch size={14} />
          <SelectValue placeholder="选择分支" />
        </SelectTrigger>
        <SelectContent className="max-w-[80vw]">
          {branches.map((branch) => (
            <SelectItem key={branch.name} value={branch.name} className="break-all">
              {branch.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <button
        type="button"
        className="project-tool"
        onClick={onOpenWorktreeDialog}
        aria-label="管理 Worktree"
        title="管理 Worktree"
      >
        <Layers size={14} />
      </button>
    </div>
  );
}
