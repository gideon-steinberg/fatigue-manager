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
      <main className="flex-1 overflow-y-auto px-10 py-8">
        <div className="mx-auto max-w-5xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
