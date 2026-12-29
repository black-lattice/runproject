import { invoke } from '@tauri-apps/api/core';
import { Code2 } from 'lucide-react';
import {
  Select,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import EnvironmentMenu from './EnvironmentMenu';
import { useToast } from '@/hooks/use-toast';

export default function EditorSelector({
  project,
  selectedEditor,
  availableEditors,
  isLoadingEditors,
  onEditorChange,
  onRefreshEditors,
}) {
  const { toast } = useToast();
  const installed = availableEditors.filter((editor) => editor.installed);
  const editors = installed.length
    ? installed
    : availableEditors.filter((editor) => ['trae', 'cursor'].includes(editor.id));
  const selected = editors.find((editor) => editor.id === selectedEditor);

  async function choose(editorId) {
    if (editorId === 'refresh') return onRefreshEditors({ forceRefresh: true });
    const editor = editors.find((item) => item.id === editorId);
    if (!editor) return;
    try {
      await invoke('open_project_in_editor', { editorId, projectPath: project.path });
      onEditorChange(editorId);
      toast({ title: '打开成功', description: `已在 ${editor.name} 中打开项目` });
    } catch (error) {
      toast({ title: '打开失败', description: String(error), variant: 'destructive' });
    }
  }

  // This is an action menu. Keep the selected editor actionable on every visit.
  return (
    <Select value="" onValueChange={choose} disabled={isLoadingEditors}>
      <SelectTrigger className="env-choice" aria-label="在编辑器中打开" title="在编辑器中打开">
        <Code2 size={14} />
        <SelectValue placeholder={isLoadingEditors ? '检测中…' : selected?.name || '编辑器'} />
      </SelectTrigger>
      <EnvironmentMenu label="编辑器">
        {editors.map((editor) => (
          <SelectItem key={editor.id} value={editor.id}>
            {editor.name}
          </SelectItem>
        ))}
        {editors.length > 0 && <SelectSeparator />}
        <SelectItem value="refresh">重新检测编辑器</SelectItem>
      </EnvironmentMenu>
    </Select>
  );
}
