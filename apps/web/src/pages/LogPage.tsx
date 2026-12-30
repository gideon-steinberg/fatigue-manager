import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatDateHeader, getNzDateString } from '@fatigue/shared';

export function LogPage() {
  const [dailyContextOpen, setDailyContextOpen] = useState(false);
  const todayNz = getNzDateString();
  const formattedDate = formatDateHeader(todayNz);

  return (
    <section aria-labelledby="log-heading" className="space-y-6">
      <header className="flex items-baseline justify-between">
        <div>
          <h2 id="log-heading" className="text-2xl font-semibold tracking-tight">
            Log
          </h2>
          <p
            data-testid="nz-current-date"
            className="mt-1 text-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            {formattedDate}
          </p>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-6">
        <div
          data-testid="quick-fatigue-card"
          className="rounded-xl border p-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <h3
            className="text-sm font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            Quick Fatigue Check-In
          </h3>
          <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Rate current fatigue from 1 (fresh) to 10 (severe exhaustion). Full 2-click check-in
            logging arrives in Phase 1.
          </p>
          <div className="mt-4 grid grid-cols-5 gap-2" aria-label="Fatigue scale preview">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((level) => (
              <div
                key={level}
                className="flex h-10 items-center justify-center rounded-lg border text-sm font-medium"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {level}
              </div>
            ))}
          </div>
        </div>

        <div
          data-testid="quick-activity-card"
          className="rounded-xl border p-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <h3
            className="text-sm font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            Quick Activity
          </h3>
          <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Log a completed draining or restorative activity, or start one now and finish later.
            Interactive activity logging arrives in Phase 1.
          </p>
          <div className="mt-4 flex gap-3">
            <span
              className="rounded-md px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--accent-drain-soft)',
                color: 'var(--accent-drain)',
              }}
            >
              − Draining (1–5)
            </span>
            <span
              className="rounded-md px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--accent-restore-soft)',
                color: 'var(--accent-restore)',
              }}
            >
              + Restorative (1–5)
            </span>
          </div>
        </div>
      </div>

      <div
        className="rounded-xl border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <button
          type="button"
          data-testid="daily-context-toggle"
          aria-expanded={dailyContextOpen}
          onClick={() => setDailyContextOpen((open) => !open)}
          className="flex w-full items-center justify-between px-5 py-3.5 text-left text-sm font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>Add daily note / factor (e.g. illness, stress)</span>
          {dailyContextOpen ? (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
        {dailyContextOpen && (
          <div
            data-testid="daily-context-panel"
            className="border-t px-5 py-4 text-sm"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            Day-level non-activity context logging (reusable factors, one-off notes, and copy from
            yesterday) arrives in Phase 1.
          </div>
        )}
      </div>
    </section>
  );
}
