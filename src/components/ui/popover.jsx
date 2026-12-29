import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

const PopoverContext = createContext(null);

export function Popover({ open, onOpenChange, children }) {
  const anchorRef = useRef(null);
  return (
    <PopoverContext.Provider value={{ open, onOpenChange, anchorRef }}>
      <span className="relative inline-flex">{children}</span>
    </PopoverContext.Provider>
  );
}

export function PopoverTrigger({ children, className = '' }) {
  const { anchorRef, open, onOpenChange } = useContext(PopoverContext);
  return (
    <span
      ref={anchorRef}
      className={`inline-flex ${className}`}
      onClick={() => onOpenChange(!open)}
    >
      {children}
    </span>
  );
}

export function PopoverContent(props) {
  const { open } = useContext(PopoverContext);
  return open ? <FloatingPanel {...props} /> : null;
}

function FloatingPanel({ children, className, ...props }) {
  const { anchorRef, onOpenChange } = useContext(PopoverContext);
  const ref = useRef(null);
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const panel = ref.current;
    const trigger = anchor.querySelector('button');
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const { width, height } = panel.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      const below = window.innerHeight - rect.bottom;
      const top =
        below >= height + 12 || below > rect.top
          ? Math.min(rect.bottom + 5, window.innerHeight - height - 8)
          : rect.top - height - 5;
      panel.style.left = left + 'px';
      panel.style.top = Math.max(8, top) + 'px';
    };
    // 首帧绘制前完成定位，避免隐藏面板导致输入框 autoFocus 失效。
    place();
    // macOS 点击触发器时，WebKit 会在当前事件结束后才完成焦点切换。
    const focus = requestAnimationFrame(() => {
      if (panel.contains(document.activeElement) && document.activeElement !== panel) return;
      const target = panel.querySelector('input:not(:disabled), button:not(:disabled)') ?? panel;
      target.focus({ preventScroll: true });
    });
    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    observer.observe(panel);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(focus);
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      if (panel.contains(document.activeElement)) trigger?.focus({ preventScroll: true });
    };
  }, [anchorRef]);

  useLayoutEffect(() => {
    const escape = (event) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      )
        return;
      event.preventDefault();
      onOpenChange(false);
    };
    const outside = (event) => {
      if (!ref.current?.contains(event.target) && !anchorRef.current?.contains(event.target)) {
        onOpenChange(false);
      }
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [onOpenChange, anchorRef]);

  return createPortal(
    <div
      {...props}
      role="dialog"
      ref={ref}
      tabIndex={-1}
      className={cn(
        'app-popover rounded-xl border bg-popover p-3 text-popover-foreground',
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  );
}
