import { useSearchParams } from 'react-router-dom';
import { SquareTerminal, Info, PlugZap, Contrast } from 'lucide-react';
import { useSidebar } from '@/hooks/useSidebar';
import { McpSettings } from './coms/McpSettings';
import { TerminalSettings } from './coms/TerminalSettings';
import { AboutSettings } from './coms/AboutSettings';
import { AppearanceSettings } from './coms/AppearanceSettings';
import './settings.css';

const sections = [
  { id: 'appearance', label: '外观', icon: Contrast, component: AppearanceSettings },
  { id: 'mcp', label: 'MCP 服务', icon: PlugZap, component: McpSettings },
  { id: 'terminal', label: '终端设置', icon: SquareTerminal, component: TerminalSettings },
  { id: 'about', label: '关于', icon: Info, component: AboutSettings },
];

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const { closeDrawer } = useSidebar();
  const active = sections.find((item) => item.id === params.get('section')) ?? sections[0];
  const Section = active.component;

  return (
    <div className="settings-page flex h-full">
      <aside className="app-sidebar settings-sidebar">
        <h1>设置</h1>
        <nav aria-label="设置">
          {sections.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              aria-current={active.id === id ? 'page' : undefined}
              onClick={() => {
                setParams({ section: id });
                closeDrawer();
              }}
            >
              <span className={`settings-icon settings-icon-${id}`}>
                <Icon size={15} />
              </span>
              {label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="settings-content" key={active.id}>
        <div className="settings-content-inner">
          <h2>{active.label}</h2>
          <Section />
        </div>
      </main>
    </div>
  );
}
