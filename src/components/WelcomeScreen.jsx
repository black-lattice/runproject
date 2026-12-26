import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/useAppStore';

export default function WelcomeScreen({ onAddWorkspace }) {
  const hasProjects = useAppStore((state) => state.workspaces.some((space) => space.projects?.length));
  const shortcut = /Mac/.test(navigator.platform) ? '⌘ ⇧ O' : 'Ctrl + Shift + O';
  return (
    <section className="project-welcome">
      <span className="project-folder" aria-hidden="true" />
      <h2>{hasProjects ? '选择一个项目' : '添加工作区'}</h2>
      <p>
        {hasProjects
          ? '在侧栏选择项目，或使用快捷搜索查找项目和命令。'
          : '选择存放项目的文件夹，RunProject 会自动查找其中的项目。'}
      </p>
      <Button onClick={onAddWorkspace} size="sm">
        <Plus />
        添加工作区
      </Button>
      <small>
        快捷键 <kbd>{shortcut}</kbd>
      </small>
    </section>
  );
}
