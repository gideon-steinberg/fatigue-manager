import { useMemo, useState } from 'react';
import { Outlet } from 'react-router-dom';
import type { Theme } from '@fatigue/shared';
import { Sidebar } from './Sidebar';

export interface LayoutOutletContext {
  setWideLayout: (wide: boolean) => void;
}

interface LayoutProps {
  theme: Theme;
  onToggleTheme: () => void;
}

export function Layout({ theme, onToggleTheme }: LayoutProps) {
  const [wideLayout, setWideLayout] = useState(false);

  const outletContext = useMemo<LayoutOutletContext>(() => ({ setWideLayout }), []);

  return (
    <div
      className="flex h-full min-h-screen w-full"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <Sidebar theme={theme} onToggleTheme={onToggleTheme} />
      <main className="flex-1 overflow-y-auto px-8 py-8">
        <div
          data-testid="layout-content-container"
          data-wide={wideLayout ? 'true' : 'false'}
          className={wideLayout ? 'mx-auto max-w-[1600px]' : 'mx-auto max-w-5xl'}
        >
          <Outlet context={outletContext} />
        </div>
      </main>
    </div>
  );
}
