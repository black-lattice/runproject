import { useState } from 'react';
import { Ellipsis, Tag, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TagForm } from './TagEditor';

export default function TreeActions({ name, workspace = false, tags, onSave, onRemove, disabled }) {
  const [view, setView] = useState(null);
  const kind = workspace ? '工作区' : '项目';
  const label = `${kind}操作 ${name}`;
  const editLabel = `编辑${kind} ${name} 的标签`;
  const title = { actions: label, tags: editLabel, remove: `移除工作区 ${name}` }[view];
  const close = () => setView(null);

  function remove() {
    close();
    onRemove();
  }

  return (
    <Popover open={Boolean(view)} onOpenChange={(open) => setView(open ? 'actions' : null)}>
      <PopoverTrigger>
        <button
          className="project-tool"
          type="button"
          title={label}
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={Boolean(view)}
        >
          <Ellipsis size={15} />
        </button>
      </PopoverTrigger>
      {view && (
        <PopoverContent className="project-popup" aria-label={title}>
          {view === 'actions' && (
            <div className="tree-menu">
              <p>{name}</p>
              <button type="button" autoFocus aria-label={editLabel} onClick={() => setView('tags')}>
                <Tag size={15} />
                编辑标签
              </button>
              <hr />
              {/* 项目移除由项目页再次确认，工作区沿用弹层内确认。两者都保留磁盘文件。 */}
              <button
                type="button"
                className="text-destructive"
                disabled={disabled}
                aria-label={`移除${kind} ${name}`}
                onClick={workspace ? () => setView('remove') : remove}
              >
                <Trash2 size={15} />
                移除{kind}
              </button>
            </div>
          )}
          {view === 'tags' && (
            <TagForm label={editLabel} tags={tags} onSave={onSave} onClose={close} />
          )}
          {view === 'remove' && (
            <div className="tree-confirm">
              <p>移除工作区「{name}」？</p>
              <p className="mt-1 text-xs text-muted-foreground">磁盘上的项目文件会保留。</p>
              <div className="mt-4 flex justify-end gap-2">
                <Button autoFocus variant="ghost" size="sm" onClick={close}>
                  取消
                </Button>
                <Button variant="destructive" size="sm" disabled={disabled} onClick={remove}>
                  移除
                </Button>
              </div>
            </div>
          )}
        </PopoverContent>
      )}
    </Popover>
  );
}
