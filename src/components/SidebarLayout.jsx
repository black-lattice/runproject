import { useEffect, useState } from 'react';
import { useSidebar } from '../hooks/useSidebar';

const WIDTH_KEY = 'runproject-sidebar-width';
const MIN_WIDTH = 180;
const MAX_WIDTH = 420;
const MIN_CONTENT_WIDTH = 460;

function readWidth() {
  try {
    const value = Number(window.localStorage.getItem(WIDTH_KEY));
    if (value >= MIN_WIDTH && value <= MAX_WIDTH) return value;
  } catch {
    // 本机存储不可用时仍可在当前窗口调整宽度。
  }
  return null;
}

export default function SidebarLayout({ children }) {
  const { open, compact, closeDrawer } = useSidebar();
  const [viewport, setViewport] = useState(window.innerWidth);
  const [preferredWidth, setPreferredWidth] = useState(readWidth);
  const [drag, setDrag] = useState(null);
  const resizable = open && !compact;

  // 缩小窗口只临时限制显示宽度，保留用户在大窗口中选定的宽度。
  const max = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, viewport - MIN_CONTENT_WIDTH));
  const clamp = (value) => Math.round(Math.min(max, Math.max(MIN_WIDTH, value)));
  const defaultWidth = Math.min(224, Math.max(186, viewport * 0.23));
  const width = clamp(drag?.width ?? preferredWidth ?? defaultWidth);

  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (!resizable) setDrag(null);
  }, [resizable]);

  function saveWidth(next) {
    setPreferredWidth(next);
    try {
      if (next == null) window.localStorage.removeItem(WIDTH_KEY);
      else window.localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      // 保留内存中的选择。
    }
  }

  function onKeyDown(event) {
    if (drag) return;
    const next = {
      ArrowLeft: width - 8,
      ArrowRight: width + 8,
      Home: MIN_WIDTH,
      End: max,
    }[event.key];
    if (next == null) return;
    event.preventDefault();
    const adjusted = clamp(next);
    if (adjusted !== width) saveWidth(adjusted);
  }

  function onPointerDown(event) {
    if (event.button !== 0 || drag) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ id: event.pointerId, x: event.clientX, start: width, width });
  }

  function onPointerMove(event) {
    if (event.pointerId !== drag?.id) return;
    const next = clamp(drag.start + event.clientX - drag.x);
    if (next !== width) setDrag({ ...drag, width: next });
  }

  function onPointerUp(event) {
    if (event.pointerId !== drag?.id) return;
    const next = clamp(drag.start + event.clientX - drag.x);
    setDrag(null);
    if (next !== drag.start) saveWidth(next);
  }

  function cancelDrag(event) {
    if (event.pointerId === drag?.id) setDrag(null);
  }

  return (
    <div className="relative flex-1 overflow-hidden" style={{ '--sidebar-width': `${width}px` }}>
      {compact && open && (
        <button className="sidebar-backdrop" aria-label="收起侧栏" onClick={closeDrawer} />
      )}
      {resizable && (
        <div
          className="sidebar-resizer"
          data-dragging={drag ? '' : undefined}
          role="separator"
          aria-label="调整侧栏宽度"
          aria-orientation="vertical"
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={max}
          aria-valuenow={width}
          aria-valuetext={`${width} 像素`}
          tabIndex={0}
          title="拖动调整侧栏宽度，双击恢复默认宽度，左右方向键微调"
          onKeyDown={onKeyDown}
          onDoubleClick={() => saveWidth(null)}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
        />
      )}
      {children}
    </div>
  );
}
