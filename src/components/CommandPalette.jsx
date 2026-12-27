import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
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
	onRunCommand
}) {
	const [query, setQuery] = useState('');
	const highlighted = useRef(null);
	const [highlightIndex, setHighlightIndex] = useState(0);

	const items = useMemo(
		() => open ? paletteItems(workspaces, query, workspaceTags, projectTags, commandTags) : [],
		[open, workspaces, query, workspaceTags, projectTags, commandTags]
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

	const handleSelect = item => {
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

	const handleKeyDown = event => {
		if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			setHighlightIndex(current =>
				Math.max(0, Math.min(current + 1, items.length - 1))
			);
		}
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			setHighlightIndex(current => Math.max(current - 1, 0));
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
			<DialogContent className='max-w-xl'>
				<DialogHeader>
					<DialogTitle className='flex items-center justify-between'>
						<span>快速搜索</span>
						<span className='text-xs text-muted-foreground'>Cmd/Ctrl+K</span>
					</DialogTitle>
				</DialogHeader>
				<div className='p-4 space-y-3'>
					<Input
						autoFocus
						aria-label='搜索项目或命令'
						placeholder='搜索项目、命令或 #标签…'
						value={query}
						onChange={event => {
							setQuery(event.target.value);
							setHighlightIndex(0);
						}}
						onKeyDown={handleKeyDown}
					/>
					<div className='max-h-[min(24rem,55vh)] overflow-auto rounded-lg'>
						{items.length === 0 ? (
							<div className='p-6 text-center text-sm text-muted-foreground'>
								没有匹配项
							</div>
						) : (
							<div className='space-y-0.5'>
								{items.map((item, index) => {
									const isActive = index === highlightIndex;

									return (
										<button
											key={item.id}
											ref={isActive ? highlighted : null}
											type='button'
											className={cn(
												'w-full text-left px-4 py-3 text-sm transition-colors',
												isActive
													? 'bg-accent text-primary'
													: 'hover:bg-muted text-foreground'
											)}
											onMouseEnter={() => setHighlightIndex(index)}
											onClick={() => handleSelect(item)}>
											<div className='font-medium'>
												{item.type === 'command' ? item.command.name + ' · ' + item.project.name : item.project.name}
											</div>
											<div className='text-xs text-muted-foreground break-all' title={item.project.path}>
												{item.location}
											</div>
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
