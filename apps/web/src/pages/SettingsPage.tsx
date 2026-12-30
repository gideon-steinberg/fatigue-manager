import { useQuery } from '@tanstack/react-query';
import { APP_LOCALE, APP_TIMEZONE, formatDateLong, getNzDateString } from '@fatigue/shared';
import { fetchHealth } from '../api/client';

export function SettingsPage() {
  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
  });

  const todayFormatted = formatDateLong(getNzDateString());

  return (
    <section aria-labelledby="settings-heading" className="space-y-6">
      <header>
        <h2 id="settings-heading" className="text-2xl font-semibold tracking-tight">
          Settings &amp; Data
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Local runtime preferences and system status
        </p>
      </header>

      <div
        className="space-y-4 rounded-xl border p-6 text-sm"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>Timezone (fixed)</span>
          <span className="font-mono text-xs font-medium">{APP_TIMEZONE}</span>
        </div>
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>Locale (fixed)</span>
          <span className="font-mono text-xs font-medium">
            {APP_LOCALE} ({todayFormatted})
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>API &amp; Database status</span>
          <span data-testid="api-health-status" className="font-medium">
            {healthQuery.isPending
              ? 'Checking…'
              : healthQuery.isSuccess
                ? `${healthQuery.data.status} (${healthQuery.data.db})`
                : 'Unavailable'}
          </span>
        </div>
      </div>
    </section>
  );
}
