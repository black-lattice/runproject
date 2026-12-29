import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { PAGE_CONFIGS } from '../config/routes';

export const SidebarContext = createContext(null);
export const useSidebar = () => useContext(SidebarContext);

export function useSidebarState() {
  const { pathname } = useLocation();
  const [media] = useState(() => window.matchMedia('(max-width: 670px)'));
  const [compact, setCompact] = useState(media.matches);
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [splitView, setSplitView] = useState(false);
  const closeDrawer = () => setDrawerOpen(false);

  useLayoutEffect(() => {
    closeDrawer();
    setSplitView(false);
  }, [pathname]);

  useEffect(() => {
    const resize = () => {
      setCompact(media.matches);
      closeDrawer();
    };
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, [media]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onEscape = (event) => {
      if (!event.defaultPrevented && event.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [drawerOpen]);

  const hasSidebar = pathname !== PAGE_CONFIGS.terminal.path;
  const open = hasSidebar && !splitView && (compact ? drawerOpen : desktopOpen);
  const toggle = () => {
    setSplitView(false);
    if (compact) setDrawerOpen(!open);
    else setDesktopOpen(!open);
  };
  return { hasSidebar, open, toggle, compact, closeDrawer, splitView, setSplitView };
}
