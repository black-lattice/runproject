import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { createPortal } from 'react-dom';

const DialogContext = createContext(null);

export function Dialog({ open, onOpenChange, children }) {
	return <DialogContext.Provider value={{ open, onOpenChange }}>{children}</DialogContext.Provider>;
}

export function DialogContent({ children, className = '', ...props }) {
	const ctx = useContext(DialogContext);
	const ref = useRef(null);
	useLayoutEffect(() => {
		const dialog = ref.current;
		if (!dialog) return;
		dialog.showModal();
		return () => dialog.close();
	}, [ctx?.open]);
	if (!ctx?.open) return null;

	return createPortal(
		<dialog
			{...props}
			ref={ref}
			className={cn('app-dialog max-w-lg', className)}
			onCancel={(event) => {
				event.preventDefault();
				ctx.onOpenChange(false);
			}}
			onClick={(event) => {
				if (event.target === ref.current) ctx.onOpenChange(false);
			}}
		>
			{children}
		</dialog>,
		document.body,
	);
}

export function DialogHeader({ children, className = '' }) {
	return <div className={`p-5 border-b border-border/80 ${className}`}>{children}</div>;
}

export function DialogTitle({ children, className = '' }) {
	return <div className={`text-base font-semibold ${className}`}>{children}</div>;
}

export function DialogFooter({ children, className = '' }) {
	return (
		<div
			className={`p-4 border-t border-border/80 bg-muted/35 flex justify-end gap-2 ${className}`}
		>
			{children}
		</div>
	);
}

export function DialogClose({ children, className = '' }) {
	const ctx = useContext(DialogContext);
	return (
		<button type="button" className={className} onClick={() => ctx?.onOpenChange?.(false)}>
			{children}
		</button>
	);
}
