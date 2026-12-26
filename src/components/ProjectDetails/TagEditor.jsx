import { useState } from 'react';
import { Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';

export default function TagEditor({ label, tags, onSave }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  function changeOpen(next) {
    if (next) setDraft(tags.join(', '));
    setOpen(next);
  }
  function submit(event) {
    event.preventDefault();
    const names = draft
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    onSave([...new Set(names)]);
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger>
        <button
          type="button"
          className="project-tool tag-trigger"
          aria-label={label}
          aria-expanded={open}
          title="编辑标签"
        >
          <Tag size={14} />
        </button>
      </PopoverTrigger>
      {open && (
        <PopoverContent>
          <form
            className="space-y-3"
            onSubmit={submit}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) setOpen(false);
            }}
          >
            <label className="block text-sm">
              标签（逗号分隔）
              <Input
                autoFocus
                className="mt-2 border-0 bg-muted"
                placeholder="前端, 开发"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
            <div className="flex gap-2 justify-end">
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                取消
              </Button>
              <Button type="submit" size="sm">
                保存
              </Button>
            </div>
          </form>
        </PopoverContent>
      )}
    </Popover>
  );
}
