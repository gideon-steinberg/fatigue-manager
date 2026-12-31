import { NavLink } from 'react-router-dom';
import {
  CalendarDays,
  ClipboardCheck,
  ClipboardPenLine,
  Clock3,
  FolderKanban,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import type { Theme } from '@fatigue/shared';
import { useInProgressActivity } from '../api/hooks';
import { ACTIVITY_KIND_META } from './activityKindMeta';

interface SidebarProps {
  theme: Theme;
  onToggleTheme: () => void;
}

const NAV_ITEMS = [
  { to: '/', label: 'Log', icon: ClipboardPenLine, end: true },
  { to: '/today', label: 'Today', icon: CalendarDays, end: false },
  { to: '/timeline', label: 'Timeline', icon: Clock3, end: false },
  { to: '/data-check', label: 'Data Check', icon: ClipboardCheck, end: false },
  { to: '/library', label: 'Activities & Events', icon: FolderKanban, end: false },
  { to: '/settings', label: 'Settings & Data', icon: Settings, end: false },
] as const;

export function Sidebar({ theme, onToggleTheme }: SidebarProps) {
  const { data: inProgressActivity } = useInProgressActivity();

  return (
    <aside
      aria-label="Primary navigation"
      className="flex h-full w-60 shrink-0 flex-col justify-between border-r px-4 py-6"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div>
        <div className="mb-8 px-3">
          <h1 className="text-base font-semibold tracking-tight">Fatigue Manager</h1>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Personal energy &amp; pacing log
          </p>
        </div>

        <nav className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive ? 'shadow-xs' : 'hover:opacity-85'
                }`
              }
              style={({ isActive }) => ({
                backgroundColor: isActive ? 'var(--accent-primary-soft)' : 'transparent',
                color: isActive ? 'var(--accent-primary)' : 'var(--text-primary)',
              })}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {to === '/' && inProgressActivity && (
                <span
                  data-testid="sidebar-in-progress-dot"
                  title={`In progress: ${inProgressActivity.activityName}`}
                  aria-label="Activity in progress"
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: ACTIVITY_KIND_META[inProgressActivity.kind].accent,
                  }}
                />
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:opacity-85"
          style={{ color: 'var(--text-secondary)' }}
        >
          {theme === 'light' ? (
            <>
              <Moon className="h-4 w-4" aria-hidden="true" />
              <span>Dark mode</span>
            </>
          ) : (
            <>
              <Sun className="h-4 w-4" aria-hidden="true" />
              <span>Light mode</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
