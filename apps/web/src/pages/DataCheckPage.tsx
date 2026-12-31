import { useState } from 'react';
import { AlertCircle, CheckCircle2, Pencil, RefreshCw } from 'lucide-react';
import {
  addCalendarDays,
  formatActivityTimeRange,
  formatDateLong,
  formatDateShort,
  formatTime24h,
  getNzDateString,
  type ActivityLog,
  type FatigueEntry,
  type TimeOfDay,
} from '@fatigue/shared';
import { useChronologyCheck } from '../api/hooks';
import {
  ACTIVITY_KIND_META,
  formatActivityFatigueSummary,
  getFatigueBadgeColors,
} from '../components/activityKindMeta';
import { EditActivityModal } from '../components/EditActivityModal';
import { EditFatigueModal } from '../components/EditFatigueModal';

type RangePreset = 'all' | '7d' | '30d' | 'custom';

const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
};

function formatCheckInMeta(entry: FatigueEntry): string {
  const recordedDate = getNzDateString(new Date(entry.recordedAt));
  const dateLabel = formatDateShort(entry.entryDate);
  const todLabel = TIME_OF_DAY_LABELS[entry.timeOfDay];
  if (recordedDate === entry.entryDate) {
    return `${dateLabel} · ${formatTime24h(entry.recordedAt)} (${todLabel})`;
  }
  return `${dateLabel} · ${todLabel}`;
}

export function DataCheckPage() {
  const todayNz = getNzDateString();
  const [preset, setPreset] = useState<RangePreset>('all');
  const [customFrom, setCustomFrom] = useState(() => addCalendarDays(todayNz, -13));
  const [customTo, setCustomTo] = useState(todayNz);

  const [editingActivity, setEditingActivity] = useState<ActivityLog | null>(null);
  const [editingFatigue, setEditingFatigue] = useState<FatigueEntry | null>(null);

  const queryParams = (() => {
    if (preset === '7d') {
      return { from: addCalendarDays(todayNz, -6), to: todayNz };
    }
    if (preset === '30d') {
      return { from: addCalendarDays(todayNz, -29), to: todayNz };
    }
    if (preset === 'custom') {
      return {
        ...(customFrom ? { from: customFrom } : {}),
        ...(customTo ? { to: customTo } : {}),
      };
    }
    return undefined;
  })();

  const invalidCustomRange = preset === 'custom' && customFrom && customTo && customFrom > customTo;
  const { data, isLoading, isFetching, error, refetch } = useChronologyCheck(
    invalidCustomRange ? undefined : queryParams,
  );

  const issues = data?.items ?? [];
  const summary = data?.summary;

  return (
    <section aria-labelledby="data-check-heading" className="space-y-6">
      <header className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h2 id="data-check-heading" className="text-2xl font-semibold tracking-tight">
            Data Check
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Spot and repair out-of-order timestamps, linked check-ins, or overlapping activities.
          </p>
        </div>

        <button
          type="button"
          data-testid="data-check-refresh-btn"
          disabled={isFetching}
          onClick={() => void refetch()}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Re-check</span>
        </button>
      </header>

      {/* Range Filter Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All dates' },
              { id: '7d', label: 'Last 7 days' },
              { id: '30d', label: 'Last 30 days' },
              { id: 'custom', label: 'Custom range' },
            ] as const
          ).map((option) => {
            const active = preset === option.id;
            return (
              <button
                key={option.id}
                type="button"
                data-testid={`data-check-range-${option.id}`}
                aria-pressed={active}
                onClick={() => setPreset(option.id)}
                className="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
                  borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                {option.label}
              </button>
            );
          })}

          {preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 pl-1">
              <label className="flex items-center gap-1.5 text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>From</span>
                <input
                  type="date"
                  aria-label="Check from date"
                  value={customFrom}
                  max={todayNz}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="rounded-md border px-2 py-1 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>To</span>
                <input
                  type="date"
                  aria-label="Check to date"
                  value={customTo}
                  max={todayNz}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="rounded-md border px-2 py-1 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            </div>
          )}
        </div>

        {summary && !invalidCustomRange && (
          <p
            data-testid="data-check-summary"
            className="text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            Checked {summary.checkedActivitiesCount}{' '}
            {summary.checkedActivitiesCount === 1 ? 'activity' : 'activities'} &middot;{' '}
            {summary.checkedFatigueEntriesCount}{' '}
            {summary.checkedFatigueEntriesCount === 1 ? 'check-in' : 'check-ins'}
          </p>
        )}
      </div>

      {invalidCustomRange && (
        <div
          role="alert"
          className="rounded-xl border p-4 text-sm"
          style={{
            backgroundColor: 'var(--accent-crash-soft)',
            borderColor: 'var(--accent-crash)',
            color: 'var(--accent-crash)',
          }}
        >
          &ldquo;To&rdquo; date must be on or after &ldquo;From&rdquo; date.
        </div>
      )}

      {error && !invalidCustomRange && (
        <div
          role="alert"
          className="rounded-xl border p-4 text-sm"
          style={{
            backgroundColor: 'var(--accent-crash-soft)',
            borderColor: 'var(--accent-crash)',
            color: 'var(--accent-crash)',
          }}
        >
          Could not load chronological checks. Try re-checking in a moment.
        </div>
      )}

      {isLoading && !invalidCustomRange ? (
        <div
          className="rounded-xl border p-6 text-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          Checking chronological order…
        </div>
      ) : !invalidCustomRange && !error && issues.length === 0 ? (
        <div
          data-testid="data-check-all-clear"
          className="flex items-start gap-3.5 rounded-xl border p-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0"
            style={{ color: 'var(--accent-restore)' }}
            aria-hidden="true"
          />
          <div>
            <h3 className="text-base font-semibold">All clear — no chronological issues found</h3>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Your logged activities and linked fatigue check-ins are in chronological order across
              the selected range.
            </p>
          </div>
        </div>
      ) : !invalidCustomRange && !error ? (
        <div className="space-y-3" data-testid="data-check-issues-list">
          {issues.map((issue) => {
            const isError = issue.severity === 'error';
            const badgeBg = isError ? 'var(--accent-crash-soft)' : 'var(--fatigue-mid-soft)';
            const badgeColor = isError ? 'var(--accent-crash)' : 'var(--fatigue-mid)';

            return (
              <article
                key={issue.id}
                data-testid={`data-check-issue-${issue.id}`}
                data-issue-code={issue.code}
                className="space-y-3.5 rounded-xl border p-5"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                      style={{
                        backgroundColor: badgeBg,
                        color: badgeColor,
                      }}
                    >
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isError ? 'Order issue' : 'Time-of-day check'}</span>
                    </span>
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {formatDateLong(issue.date)}
                    </span>
                    {issue.timesAreEstimated && (
                      <span
                        data-testid="data-check-estimated-badge"
                        className="rounded border px-1.5 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        Est. times
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-semibold">{issue.title}</h3>
                  <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                    {issue.message}
                  </p>
                </div>

                {/* Involved records with direct inline Edit actions */}
                <div
                  className="space-y-2 border-t pt-3"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {issue.activities.map((activity) => {
                    const kindMeta = ACTIVITY_KIND_META[activity.kind];
                    const timeRange = formatActivityTimeRange(
                      activity.startedAt,
                      activity.endedAt,
                      activity.timesAreEstimated,
                    );
                    const fatigueSummary = formatActivityFatigueSummary(activity);

                    return (
                      <div
                        key={activity.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="rounded px-2 py-0.5 font-semibold"
                            style={{
                              backgroundColor: kindMeta.soft,
                              color: kindMeta.accent,
                            }}
                          >
                            {kindMeta.symbol} {activity.activityName}
                          </span>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {formatDateShort(activity.activityDate)}
                          </span>
                          {timeRange && (
                            <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
                              {timeRange}
                              {activity.timesAreEstimated ? ' (est.)' : ''}
                            </span>
                          )}
                          {fatigueSummary && (
                            <span style={{ color: 'var(--text-primary)' }}>{fatigueSummary}</span>
                          )}
                        </div>

                        <button
                          type="button"
                          data-testid={`data-check-edit-activity-${activity.id}`}
                          aria-label={`Edit activity ${activity.activityName}`}
                          onClick={() => setEditingActivity(activity)}
                          className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-85"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit activity</span>
                        </button>
                      </div>
                    );
                  })}

                  {issue.fatigueEntries.map((entry) => {
                    const colors = getFatigueBadgeColors(entry.fatigueLevel);
                    return (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="rounded px-2 py-0.5 font-semibold"
                            style={{
                              backgroundColor: colors.bg,
                              color: colors.color,
                            }}
                          >
                            Fatigue {entry.fatigueLevel}
                          </span>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {formatCheckInMeta(entry)}
                          </span>
                          {entry.notes && (
                            <span style={{ color: 'var(--text-secondary)' }}>— {entry.notes}</span>
                          )}
                        </div>

                        <button
                          type="button"
                          data-testid={`data-check-edit-fatigue-${entry.id}`}
                          aria-label={`Edit check-in Fatigue ${entry.fatigueLevel}`}
                          onClick={() => setEditingFatigue(entry)}
                          className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-85"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit check-in</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {editingActivity && (
        <EditActivityModal activity={editingActivity} onClose={() => setEditingActivity(null)} />
      )}
      {editingFatigue && (
        <EditFatigueModal entry={editingFatigue} onClose={() => setEditingFatigue(null)} />
      )}
    </section>
  );
}
