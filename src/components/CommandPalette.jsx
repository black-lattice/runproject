import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent } from './ui/dialog';
import { Folder, Play, Search, X } from 'lucide-react';
import { Input } from './ui/input';
import { cn } from '@/lib/utils';
import { paletteItems } from './ProjectDetails/projectGroups';

function CommandPalette({
	open,
	onOpenChange,
	workspaces,
	workspaceTags,
	projectTags,
	commandTags,
	onSelectProject,
	onRunCommand,
}) {
	const [query, setQuery] = useState('');
	const highlighted = useRef(null);
	const [highlightIndex, setHighlightIndex] = useState(0);

	const items = useMemo(
		() => (open ? paletteItems(workspaces, query, workspaceTags, projectTags, commandTags) : []),
		[open, workspaces, query, workspaceTags, projectTags, commandTags],
	);

	useEffect(() => {
		if (open) {
			setQuery('');
			setHighlightIndex(0);
		}
	}, [open]);

	useEffect(() => {
		if (highlightIndex >= items.length) {
			setHighlightIndex(0);
		} else {
			highlighted.current?.scrollIntoView({ block: 'nearest' });
		}
	}, [highlightIndex, items]);

	const handleSelect = (item) => {
		if (!item) return;
		if (item.type === 'project') {
			onSelectProject?.(item.project);
			onOpenChange(false);
			return;
		}
		if (item.type === 'command') {
			onSelectProject?.(item.project);
			onRunCommand?.(item.project, item.command);
			onOpenChange(false);
		}
	};

	const handleKeyDown = (event) => {
		if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			setHighlightIndex((current) => Math.max(0, Math.min(current + 1, items.length - 1)));
		}
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			setHighlightIndex((current) => Math.max(current - 1, 0));
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			handleSelect(items[highlightIndex]);
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			onOpenChange(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="command-palette max-w-xl" aria-label="快速搜索">
				<div className="flex items-center gap-2 border-b px-3 py-2">
					<Search size={16} className="shrink-0 text-muted-foreground" />
					<Input
						autoFocus
						className="min-w-0 h-8 px-1 bg-transparent focus:bg-transparent"
						aria-label="搜索项目或命令"
						aria-activedescendant={items[highlightIndex] ? 'palette-' + highlightIndex : undefined}
						placeholder="搜索项目、命令或 #标签…"
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
							setHighlightIndex(0);
						}}
						onKeyDown={handleKeyDown}
					/>
					<button
						type="button"
						onClick={() => onOpenChange(false)}
						className="app-tool text-muted-foreground"
						aria-label="关闭快速搜索"
						title="关闭（Esc）"
					>
						<X size={15} />
					</button>
				</div>
				<div className="p-1.5">
					<div className="max-h-[min(26rem,58vh)] overflow-auto">
						{items.length === 0 ? (
							<div className="p-6 text-center text-sm text-muted-foreground">没有匹配项</div>
						) : (
							<div className="space-y-0.5">
								{items.map((item, index) => {
									const isActive = index === highlightIndex;

									return (
										<button
											key={item.id}
											id={`palette-${index}`}
											ref={isActive ? highlighted : null}
											type="button"
											className={cn(
												'w-full flex items-center gap-3 rounded-md text-left px-2.5 py-1.5 text-[13px] transition-colors',
												isActive ? 'bg-accent text-primary' : 'hover:bg-muted text-foreground',
											)}
											onMouseMove={() => setHighlightIndex(index)}
											onClick={() => handleSelect(item)}
										>
											{item.type === 'command' ? (
												<Play size={14} className="shrink-0" />
											) : (
												<Folder size={15} className="shrink-0" />
											)}
											<div className="min-w-0 flex-1">
												<div className="font-medium break-all">
													{item.type === 'command'
														? item.command.name + ' · ' + item.project.name
														: item.project.name}
												</div>
												<div
													className="break-all text-[11px] text-muted-foreground"
													title={item.project.path}
												>
													{item.location}
												</div>
											</div>
											{isActive && (
												<kbd className="shrink-0 text-xs">
													{item.type === 'command' ? '运行' : '打开'} ↵
												</kbd>
											)}
										</button>
									);
								})}
							</div>
						)}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}

export default CommandPalette;
