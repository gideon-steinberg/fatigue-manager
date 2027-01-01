import { Outlet } from 'react-router-dom';
import type { Theme } from '@fatigue/shared';
import { Sidebar } from './Sidebar';

interface LayoutProps {
  theme: Theme;
  onToggleTheme: () => void;
}

export function Layout({ theme, onToggleTheme }: LayoutProps) {
  return (
    <div
      className="flex h-full min-h-screen w-full"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <Sidebar theme={theme} onToggleTheme={onToggleTheme} />
      <main className="flex-1 overflow-y-auto px-8 py-8">
        <div data-testid="layout-content-container" className="mx-auto max-w-[1600px]">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
