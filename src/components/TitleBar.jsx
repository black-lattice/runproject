import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { PanelLeft, PanelTop } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { PAGE_CONFIGS } from '../config/routes';
import { useSidebar } from '../hooks/useSidebar';
import { listen } from '@tauri-apps/api/event';
import { useAppStore } from '../store/useAppStore';
import { toast } from '../hooks/use-toast';
import TrayPanel from './TrayPanel';

const SettingsIcon = PAGE_CONFIGS.settings.icon;
const macOverlay = isTauri() && /Mac/.test(navigator.platform);

export default function TitleBar({ children }) {
  const { open, toggle, closeDrawer } = useSidebar();
  const { pathname } = useLocation();
  const [trayOpen, setTrayOpen] = useState(false);
  const trayRef = useRef(null);
  const triggerRef = useRef(null);
  const navigate = useNavigate();
  const openProject = useCallback(
    (path) => {
      setTrayOpen(false);
      const state = useAppStore.getState();
      const paths = Array.isArray(path) ? path : [path];
      const projects = state.workspaces.flatMap((workspace) => workspace.projects || []);
      const target = paths.map((candidate) => projects.find((p) => p.path === candidate)).find(Boolean);
      if (target) state.setSelectedProject(target);
      else toast({ title: '此项目已不在工作区中', variant: 'destructive' });
      navigate(PAGE_CONFIGS.projects.path);
    },
    [navigate],
  );

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten;
    listen(
      'tray-open-project',
      ({ payload }) => {
        if (!disposed) openProject(payload);
      },
      { target: 'main' },
    )
      .then((off) => {
        if (disposed) off();
        else unlisten = off;
      })
      .catch((error) => console.warn('监听托盘项目跳转失败', error));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [openProject]);

  const closeTray = () => {
    setTrayOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => setTrayOpen(false), [pathname]);
  useEffect(() => {
    if (!trayOpen) return;
    const dismiss = (event) => {
      if (!trayRef.current?.contains(event.target)) setTrayOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [trayOpen]);

  return (
    <header className={`app-titlebar${macOverlay ? ' mac-overlay' : ''}`} data-tauri-drag-region>
      {pathname !== PAGE_CONFIGS.terminal.path && (
        <button
          className="app-tool"
          title="显示或隐藏侧栏"
          aria-label="显示或隐藏侧栏"
          aria-expanded={open}
          onClick={toggle}
        >
          <PanelLeft size={18} />
        </button>
      )}
      {children}
      <div className="app-tools" data-tauri-drag-region>
        <div ref={trayRef}>
          <button
            ref={triggerRef}
            className="app-tool app-tray-button"
            aria-label="托盘"
            title="托盘"
            aria-expanded={trayOpen}
            aria-haspopup="dialog"
            onClick={() => {
              closeDrawer();
              setTrayOpen(!trayOpen);
            }}
          >
            <PanelTop size={18} />
            <span>托盘</span>
          </button>
          {trayOpen && (
            <div className="app-tray-popup" role="dialog" aria-label="托盘">
              <TrayPanel onClose={closeTray} onOpenProject={openProject} />
            </div>
          )}
        </div>
        <NavLink className="app-tool" to={PAGE_CONFIGS.settings.path} aria-label="设置" title="设置">
          <SettingsIcon size={18} />
        </NavLink>
      </div>
    </header>
  );
}
