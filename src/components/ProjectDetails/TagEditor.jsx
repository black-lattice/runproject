import { useState } from 'react';
import { Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';

export function TagForm({ label, tags, onSave, onClose }) {
  const [draft, setDraft] = useState(() => tags.join(', '));

  function submit(event) {
    event.preventDefault();
    const names = draft
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    onSave([...new Set(names)]);
    onClose();
  }

  return (
    <form className="project-tag-form" onSubmit={submit}>
      <h3>{label}</h3>
      <label>
        标签（逗号分隔）
        <Input
          autoFocus
          className="mt-1.5 h-8 bg-muted px-2"
          placeholder="前端, 开发"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" size="sm">
          保存
        </Button>
      </div>
    </form>
  );
}

export default function TagEditor({ label, tags, onSave }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger>
        <button
          type="button"
          className="project-tool tag-trigger"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          title="编辑标签"
        >
          <Tag size={14} />
        </button>
      </PopoverTrigger>
      {open && (
        <PopoverContent className="project-popup" aria-label={label}>
          <TagForm label={label} tags={tags} onSave={onSave} onClose={() => setOpen(false)} />
        </PopoverContent>
      )}
    </Popover>
  );
}
