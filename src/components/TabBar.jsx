import { NavLink } from 'react-router-dom';
import { PAGE_CONFIGS } from '../config/routes';

const mainPages = Object.values(PAGE_CONFIGS).filter((page) => page.id !== 'settings');

export default function TabBar() {
  return (
    <nav className="app-tabbar app-segments" aria-label="主导航" data-tauri-drag-region>
      {mainPages.map(({ path, title, icon: Icon }) => (
        <NavLink key={path} to={path} aria-label={title} title={title}>
          <Icon size={15} aria-hidden="true" />
          <span>{title}</span>
        </NavLink>
      ))}
    </nav>
  );
}
