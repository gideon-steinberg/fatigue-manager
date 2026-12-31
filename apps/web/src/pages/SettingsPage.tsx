import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Database, Download, FileJson, FileSpreadsheet, Moon, Sun, Terminal } from 'lucide-react';
import {
  APP_LOCALE,
  APP_TIMEZONE,
  formatDateLong,
  getNzDateString,
  type ExportCsvDataset,
  type Theme,
} from '@fatigue/shared';
import { buildQueryString, fetchHealth } from '../api/client';
import { useSettings, useUpdateSettings } from '../api/hooks';
import { useToast } from '../components/ToastProvider';

const CSV_DATASETS: ReadonlyArray<{
  dataset: ExportCsvDataset;
  label: string;
  description: string;
}> = [
  {
    dataset: 'fatigue_entries',
    label: 'Fatigue Check-Ins',
    description: 'All 1–10 check-ins with entry dates, occurred times, and notes',
  },
  {
    dataset: 'activity_logs',
    label: 'Completed Activities',
    description:
      'Completed activities with expected outcome, est. flag, duration, and linked fatigue',
  },
  {
    dataset: 'daily_context_entries',
    label: 'Daily Context',
    description: 'Single-day non-activity factors and notes',
  },
  {
    dataset: 'upcoming_events',
    label: 'Upcoming Events',
    description: 'Single-day scheduled events and conversion statuses',
  },
];

function extractFilename(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) {
    return fallback;
  }
  const match = /filename="([^"]+)"/i.exec(contentDisposition);
  return match?.[1] ?? fallback;
}

export function SettingsPage() {
  const { showToast } = useToast();
  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    retry: false,
  });
  const settingsQuery = useSettings();
  const updateSettings = useUpdateSettings();

  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const currentTheme: Theme = settingsQuery.data?.theme ?? 'light';
  const todayFormatted = formatDateLong(getNzDateString());
  const hasInvalidDateRange = Boolean(exportFrom && exportTo && exportFrom > exportTo);

  const handleSelectTheme = async (nextTheme: Theme) => {
    if (nextTheme === currentTheme) {
      return;
    }
    try {
      await updateSettings.mutateAsync({ theme: nextTheme });
      showToast({
        message: nextTheme === 'dark' ? 'Dark theme saved' : 'Light theme saved',
      });
    } catch {
      showToast({ message: 'Could not save theme preference' });
    }
  };

  const triggerDownload = async (
    key: string,
    url: string,
    fallbackFilename: string,
    successLabel: string,
  ) => {
    if (hasInvalidDateRange) {
      return;
    }
    setExportError(null);
    setDownloadingKey(key);
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Export failed with HTTP ${response.status}`);
      }
      const blob = await response.blob();
      const filename = extractFilename(
        response.headers.get('content-disposition'),
        fallbackFilename,
      );
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      showToast({ message: successLabel });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not download export.');
    } finally {
      setDownloadingKey(null);
    }
  };

  const jsonExportUrl = `/api/v1/export/json${buildQueryString({
    from: exportFrom || undefined,
    to: exportTo || undefined,
  })}`;

  const getCsvExportUrl = (dataset: ExportCsvDataset) =>
    `/api/v1/export/csv${buildQueryString({
      dataset,
      from: exportFrom || undefined,
      to: exportTo || undefined,
    })}`;

  return (
    <section aria-labelledby="settings-heading" className="space-y-6">
      <header>
        <h2 id="settings-heading" className="text-2xl font-semibold tracking-tight">
          Settings &amp; Data
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Appearance preferences, one-way data exports, backup reference, and system status
        </p>
      </header>

      {/* Appearance */}
      <div
        data-testid="settings-appearance-card"
        className="space-y-4 rounded-xl border p-6"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold">Appearance</h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Calm light mode by default, or low-glare dark mode for dim environments. Saved
              automatically.
            </p>
          </div>

          <div
            role="group"
            aria-label="Theme preference"
            className="inline-flex rounded-lg border p-0.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              data-testid="theme-option-light"
              aria-pressed={currentTheme === 'light'}
              disabled={updateSettings.isPending}
              onClick={() => void handleSelectTheme('light')}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors"
              style={{
                backgroundColor: currentTheme === 'light' ? 'var(--bg-surface)' : 'transparent',
                color: currentTheme === 'light' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Light</span>
            </button>
            <button
              type="button"
              data-testid="theme-option-dark"
              aria-pressed={currentTheme === 'dark'}
              disabled={updateSettings.isPending}
              onClick={() => void handleSelectTheme('dark')}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors"
              style={{
                backgroundColor: currentTheme === 'dark' ? 'var(--bg-surface)' : 'transparent',
                color: currentTheme === 'dark' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dark</span>
            </button>
          </div>
        </div>
      </div>

      {/* One-Way Data Export */}
      <div
        data-testid="settings-export-card"
        className="space-y-5 rounded-xl border p-6"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div>
          <h3 className="text-sm font-semibold">One-Way Data Export (JSON &amp; CSV)</h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Download a portable copy of your fatigue check-ins, completed activities, daily context,
            and upcoming events for spreadsheets or ad-hoc AI analysis.
          </p>
        </div>

        <div
          data-testid="settings-export-notice"
          className="rounded-lg border px-4 py-3 text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <strong style={{ color: 'var(--text-primary)' }}>One-way export only:</strong> JSON and
          CSV exports are read-only snapshots (in-app import is intentionally out of scope). For
          full database backup and disaster recovery, use PostgreSQL{' '}
          <code className="font-mono">pg_dump</code> / <code className="font-mono">pg_restore</code>{' '}
          via <code className="font-mono">scripts/backup-db.ps1</code> and{' '}
          <code className="font-mono">scripts/restore-db.ps1</code> (documented in{' '}
          <code className="font-mono">docs/database-backup.md</code>).
        </div>

        {/* Optional Date Filter */}
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor="export-from-date"
              className="block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              From date (optional)
            </label>
            <input
              id="export-from-date"
              data-testid="export-from-date"
              type="date"
              value={exportFrom}
              onChange={(e) => setExportFrom(e.target.value)}
              className="mt-1 rounded-lg border px-2.5 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>
          <div>
            <label
              htmlFor="export-to-date"
              className="block text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              To date (optional)
            </label>
            <input
              id="export-to-date"
              data-testid="export-to-date"
              type="date"
              value={exportTo}
              onChange={(e) => setExportTo(e.target.value)}
              className="mt-1 rounded-lg border px-2.5 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </div>
          {(exportFrom || exportTo) && (
            <button
              type="button"
              onClick={() => {
                setExportFrom('');
                setExportTo('');
              }}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              Clear range
            </button>
          )}
        </div>

        {hasInvalidDateRange && (
          <p role="alert" className="text-xs" style={{ color: 'var(--accent-error)' }}>
            &ldquo;To date&rdquo; must be on or after &ldquo;From date&rdquo;.
          </p>
        )}

        {exportError && (
          <p role="alert" className="text-xs" style={{ color: 'var(--accent-error)' }}>
            {exportError}
          </p>
        )}

        {/* JSON Export */}
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-start gap-3">
            <FileJson
              className="mt-0.5 h-5 w-5 shrink-0"
              aria-hidden="true"
              style={{ color: 'var(--accent-primary)' }}
            />
            <div>
              <div className="text-sm font-medium">Complete JSON Snapshot</div>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Includes settings, full template libraries, fatigue check-ins, activity logs (with{' '}
                <code className="font-mono">timesAreEstimated</code>), daily context, and events.
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="export-json-btn"
            disabled={hasInvalidDateRange || downloadingKey !== null}
            onClick={() =>
              void triggerDownload(
                'json',
                jsonExportUrl,
                'fatigue-manager-export.json',
                'Exported JSON snapshot',
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{downloadingKey === 'json' ? 'Exporting…' : 'Export JSON'}</span>
          </button>
        </div>

        {/* CSV Exports */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
            <FileSpreadsheet
              className="h-3.5 w-3.5"
              aria-hidden="true"
              style={{ color: 'var(--text-secondary)' }}
            />
            <span style={{ color: 'var(--text-secondary)' }}>CSV Datasets (RFC 4180)</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {CSV_DATASETS.map(({ dataset, label, description }) => (
              <div
                key={dataset}
                className="flex items-center justify-between gap-3 rounded-lg border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{label}</div>
                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {description}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`export-csv-${dataset}`}
                  disabled={hasInvalidDateRange || downloadingKey !== null}
                  onClick={() =>
                    void triggerDownload(
                      `csv-${dataset}`,
                      getCsvExportUrl(dataset),
                      `fatigue-manager-${dataset}.csv`,
                      `Exported ${label} CSV`,
                    )
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  <span>{downloadingKey === `csv-${dataset}` ? 'Exporting…' : 'CSV'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          Printable A4 Weekly PDF export arrives in Phase 4; configurable crash-detection thresholds
          arrive in Phase 5 after real data review.
        </p>
      </div>

      {/* Backup & Antigravity Read-Only Access Reference */}
      <div
        data-testid="settings-backup-ai-card"
        className="space-y-4 rounded-xl border p-6 text-xs"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2">
          <Database
            className="h-4 w-4"
            aria-hidden="true"
            style={{ color: 'var(--accent-primary)' }}
          />
          <h3 className="text-sm font-semibold">
            Database Backups &amp; Antigravity Read-Only SQL Access
          </h3>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div
            className="space-y-1.5 rounded-lg border p-3.5"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="font-semibold">PostgreSQL Backup &amp; Restore</div>
            <p style={{ color: 'var(--text-secondary)' }}>
              Binary custom-format dumps stored in <code className="font-mono">./backups/</code>{' '}
              (see <code className="font-mono">docs/database-backup.md</code>):
            </p>
            <pre
              className="overflow-x-auto rounded border p-2 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >{`scripts/backup-db.ps1
scripts/restore-db.ps1 -BackupFile backups\\<file>.dump`}</pre>
          </div>

          <div
            className="space-y-1.5 rounded-lg border p-3.5"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Read-Only SQL &amp; OpenAPI</span>
            </div>
            <p style={{ color: 'var(--text-secondary)' }}>
              Query <code className="font-mono">v_unified_timeline</code> safely via{' '}
              <code className="font-mono">fatigue_readonly</code>, or inspect{' '}
              <a
                href="/api/v1/openapi.json"
                target="_blank"
                rel="noreferrer"
                className="underline"
                style={{ color: 'var(--accent-primary)' }}
              >
                OpenAPI JSON
              </a>{' '}
              /{' '}
              <a
                href="/api/docs"
                target="_blank"
                rel="noreferrer"
                className="underline"
                style={{ color: 'var(--accent-primary)' }}
              >
                Swagger UI
              </a>
              :
            </p>
            <pre
              className="overflow-x-auto rounded border p-2 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >{`scripts/query-readonly.ps1 "SELECT * FROM v_unified_timeline ORDER BY item_date DESC LIMIT 20;"`}</pre>
          </div>
        </div>
      </div>

      {/* System & Runtime Status */}
      <div
        data-testid="settings-system-card"
        className="space-y-4 rounded-xl border p-6 text-sm"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <h3 className="text-sm font-semibold">Runtime &amp; Locale</h3>
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>Timezone (fixed)</span>
          <span data-testid="settings-timezone" className="font-mono text-xs font-medium">
            {APP_TIMEZONE}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span style={{ color: 'var(--text-secondary)' }}>Locale (fixed)</span>
          <span data-testid="settings-locale" className="font-mono text-xs font-medium">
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
