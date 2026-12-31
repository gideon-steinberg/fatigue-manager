import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  addCalendarDays,
  formatActivityTimeRange,
  formatDateHeader,
  formatDateShort,
  formatTime24h,
  getNzDateString,
  type ActivityLog,
  type ActivityTemplate,
  type DailyContextEntry,
  type FatigueEntry,
  type UpcomingEvent,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import {
  useActivityLogs,
  useActivityTemplates,
  useCopyDailyContext,
  useCreateDailyContextEntry,
  useDailyContextEntries,
  useDailyFactorTemplates,
  useDeleteActivityLog,
  useDeleteDailyContextEntry,
  useDeleteFatigueEntry,
  useFatigueEntries,
  usePendingConversionEvents,
  useUpcomingEvents,
  useUpdateDailyContextEntry,
  useUpdateUpcomingEvent,
} from '../api/hooks';
import {
  ACTIVITY_KIND_META,
  formatActivityFatigueSummary,
  getFatigueBadgeColors,
} from '../components/activityKindMeta';
import { ConvertEventModal } from '../components/ConvertEventModal';
import { EditActivityModal } from '../components/EditActivityModal';
import { EditFatigueModal } from '../components/EditFatigueModal';
import { useToast } from '../components/ToastProvider';

type FeedItem =
  | {
      type: 'fatigue';
      sortKey: number;
      createdMs: number;
      entry: FatigueEntry;
    }
  | {
      type: 'activity';
      sortKey: number;
      createdMs: number;
      log: ActivityLog;
    };

function getFatigueClockTime(entry: FatigueEntry): string | null {
  return entry.occurredAt ? formatTime24h(entry.occurredAt) : null;
}

export function TodayPage() {
  const todayNz = getNzDateString();
  const yesterdayNz = addCalendarDays(todayNz, -1);
  const nextWeekNz = addCalendarDays(todayNz, 7);
  const formattedDate = formatDateHeader(todayNz);
  const { showToast } = useToast();

  // Queries
  const { data: fatigueList = [] } = useFatigueEntries({ from: todayNz, to: todayNz });
  const { data: activityList = [] } = useActivityLogs({
    from: todayNz,
    to: todayNz,
    status: 'completed',
  });
  const { data: todayContext = [] } = useDailyContextEntries({ from: todayNz, to: todayNz });
  const { data: yesterdayContext = [] } = useDailyContextEntries({
    from: yesterdayNz,
    to: yesterdayNz,
  });
  const { data: factorTemplates = [] } = useDailyFactorTemplates();
  const { data: pendingEvents = [] } = usePendingConversionEvents();
  const { data: comingUpEvents = [] } = useUpcomingEvents({
    status: 'upcoming',
    from: todayNz,
    to: nextWeekNz,
  });
  const { data: allTemplates = [] } = useActivityTemplates({ includeArchived: true });

  // Mutations
  const deleteFatigue = useDeleteFatigueEntry();
  const deleteActivity = useDeleteActivityLog();
  const createContext = useCreateDailyContextEntry();
  const updateContext = useUpdateDailyContextEntry();
  const deleteContext = useDeleteDailyContextEntry();
  const copyContext = useCopyDailyContext();
  const updateEvent = useUpdateUpcomingEvent();

  // Inline Daily Context Add state
  const [addingContext, setAddingContext] = useState(false);
  const [newContextLabel, setNewContextLabel] = useState('');
  const [newContextTemplateId, setNewContextTemplateId] = useState<string | null>(null);
  const [newContextNotes, setNewContextNotes] = useState('');
  const [contextError, setContextError] = useState<string | null>(null);

  // Inline Daily Context Edit state
  const [editingContextId, setEditingContextId] = useState<string | null>(null);
  const [editContextLabel, setEditContextLabel] = useState('');
  const [editContextNotes, setEditContextNotes] = useState('');

  // Feed-level calm error notice (e.g. 409 when deleting an activity's ending check-in)
  const [feedError, setFeedError] = useState<string | null>(null);

  // Modal state (reusable across Today, Data Check & Events)
  const [editingFatigue, setEditingFatigue] = useState<FatigueEntry | null>(null);
  const [editingActivity, setEditingActivity] = useState<ActivityLog | null>(null);
  const [convertingEvent, setConvertingEvent] = useState<UpcomingEvent | null>(null);

  const templateById = useMemo(() => {
    const map = new Map<string, ActivityTemplate>();
    for (const tmpl of allTemplates) {
      map.set(tmpl.id, tmpl);
    }
    return map;
  }, [allTemplates]);

  const feedItems = useMemo<FeedItem[]>(() => {
    const items: FeedItem[] = [];
    for (const entry of fatigueList) {
      items.push({
        type: 'fatigue',
        sortKey: entry.occurredAt ? new Date(entry.occurredAt).getTime() : Number.MAX_SAFE_INTEGER,
        createdMs: new Date(entry.createdAt).getTime(),
        entry,
      });
    }
    for (const log of activityList) {
      items.push({
        type: 'activity',
        sortKey: log.startedAt ? new Date(log.startedAt).getTime() : Number.MAX_SAFE_INTEGER,
        createdMs: new Date(log.createdAt).getTime(),
        log,
      });
    }
    return items.sort((a, b) => {
      if (a.sortKey !== b.sortKey) {
        return a.sortKey - b.sortKey;
      }
      if (a.type === 'fatigue' && b.type === 'activity') {
        if (b.log.startFatigueEntryId === a.entry.id) {
          return -1;
        }
        if (b.log.endFatigueEntryId === a.entry.id) {
          return 1;
        }
      } else if (a.type === 'activity' && b.type === 'fatigue') {
        if (a.log.startFatigueEntryId === b.entry.id) {
          return 1;
        }
        if (a.log.endFatigueEntryId === b.entry.id) {
          return -1;
        }
      } else if (a.type === 'fatigue' && b.type === 'fatigue') {
        const aStartsSame = a.entry.linkedActivities.some(
          (ref) =>
            ref.role === 'start' &&
            b.entry.linkedActivities.some(
              (other) => other.activityLogId === ref.activityLogId && other.role === 'end',
            ),
        );
        if (aStartsSame) {
          return -1;
        }
        const bStartsSame = b.entry.linkedActivities.some(
          (ref) =>
            ref.role === 'start' &&
            a.entry.linkedActivities.some(
              (other) => other.activityLogId === ref.activityLogId && other.role === 'end',
            ),
        );
        if (bStartsSame) {
          return 1;
        }
      }
      return a.createdMs - b.createdMs;
    });
  }, [fatigueList, activityList]);

  const handleAddContext = async (e: React.FormEvent) => {
    e.preventDefault();
    setContextError(null);
    const trimmed = newContextLabel.trim();
    if (!newContextTemplateId && !trimmed) {
      setContextError('Enter a label or pick a factor.');
      return;
    }
    try {
      await createContext.mutateAsync({
        entryDate: todayNz,
        ...(newContextTemplateId ? { factorTemplateId: newContextTemplateId } : {}),
        label: trimmed || undefined,
        notes: newContextNotes.trim() || null,
      });
      setNewContextLabel('');
      setNewContextTemplateId(null);
      setNewContextNotes('');
      setAddingContext(false);
      showToast({ message: 'Daily context added' });
    } catch (err) {
      setContextError(err instanceof ApiClientError ? err.message : 'Could not add daily context.');
    }
  };

  const handleCopyYesterday = async () => {
    const res = await copyContext.mutateAsync({ sourceDate: yesterdayNz, targetDate: todayNz });
    if (res.copied.length > 0) {
      showToast({
        message: `Copied ${res.copied.length} factor${res.copied.length === 1 ? '' : 's'} from yesterday`,
      });
    } else {
      showToast({ message: "Yesterday's factors are already logged today" });
    }
  };

  const startEditContext = (entry: DailyContextEntry) => {
    setEditingContextId(entry.id);
    setEditContextLabel(entry.label);
    setEditContextNotes(entry.notes ?? '');
  };

  const handleSaveContextEdit = async (id: string) => {
    if (!editContextLabel.trim()) {
      return;
    }
    await updateContext.mutateAsync({
      id,
      input: {
        label: editContextLabel.trim(),
        notes: editContextNotes.trim() || null,
      },
    });
    setEditingContextId(null);
    showToast({ message: 'Daily context updated' });
  };

  const handleDeleteFatigue = async (id: string) => {
    setFeedError(null);
    try {
      await deleteFatigue.mutateAsync(id);
      showToast({ message: 'Check-in deleted' });
    } catch (err) {
      setFeedError(err instanceof ApiClientError ? err.message : 'Could not delete check-in.');
    }
  };

  const handleDeleteActivity = async (log: ActivityLog) => {
    setFeedError(null);
    try {
      await deleteActivity.mutateAsync(log.id);
      showToast({ message: `Deleted "${log.activityName}" (linked check-ins kept)` });
    } catch (err) {
      setFeedError(err instanceof ApiClientError ? err.message : 'Could not delete activity.');
    }
  };

  const handleDismissPendingEvent = async (
    ev: UpcomingEvent,
    nextStatus: 'completed_without_log' | 'cancelled',
  ) => {
    setFeedError(null);
    try {
      await updateEvent.mutateAsync({ id: ev.id, input: { status: nextStatus } });
      showToast({
        message:
          nextStatus === 'cancelled'
            ? `Marked "${ev.title}" as cancelled`
            : `Dismissed "${ev.title}" without logging`,
      });
    } catch (err) {
      setFeedError(err instanceof ApiClientError ? err.message : 'Could not update event.');
    }
  };

  return (
    <section aria-labelledby="today-heading" className="space-y-6">
      <header className="flex items-baseline justify-between">
        <div>
          <h2 id="today-heading" className="text-2xl font-semibold tracking-tight">
            Today
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            {formattedDate}
          </p>
        </div>
        <Link
          to="/"
          className="rounded-lg border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--accent-primary)',
          }}
        >
          Go to Log
        </Link>
      </header>

      {/* Gentle Post-Event Conversion Banner (strictly event_date < todayNz) */}
      {pendingEvents.length > 0 && (
        <div
          data-testid="today-pending-conversion-banner"
          className="space-y-3 rounded-xl border p-5"
          style={{
            backgroundColor: 'var(--accent-event-soft)',
            borderColor: 'var(--accent-event)',
          }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
            <Calendar
              className="h-4 w-4"
              aria-hidden="true"
              style={{ color: 'var(--accent-event)' }}
            />
            <span style={{ color: 'var(--accent-event)' }}>Past Events to Review</span>
          </div>
          <ul className="space-y-2.5">
            {pendingEvents.map((ev) => (
              <li
                key={ev.id}
                data-testid={`today-pending-event-${ev.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <span>
                  <span className="font-medium">{ev.title}</span>{' '}
                  <span style={{ color: 'var(--text-secondary)' }}>
                    ({formatDateShort(ev.eventDate)}
                    {ev.startTime ? ` · ${ev.startTime}` : ''}) passed. Log as activity?
                  </span>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid={`today-convert-event-${ev.id}`}
                    onClick={() => setConvertingEvent(ev)}
                    className="rounded-md px-3 py-1 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    Log as Activity
                  </button>
                  <button
                    type="button"
                    data-testid={`today-dismiss-event-${ev.id}`}
                    onClick={() => void handleDismissPendingEvent(ev, 'completed_without_log')}
                    className="rounded-md border px-2.5 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Happened, don&apos;t log
                  </button>
                  <button
                    type="button"
                    data-testid={`today-cancel-event-${ev.id}`}
                    onClick={() => void handleDismissPendingEvent(ev, 'cancelled')}
                    className="rounded-md border px-2.5 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Cancelled
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Daily Context Strip */}
      <div
        data-testid="today-daily-context"
        className="rounded-xl border p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3
            className="text-xs font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            Daily Context
          </h3>
          <div className="flex items-center gap-2">
            {yesterdayContext.length > 0 && (
              <button
                type="button"
                data-testid="today-copy-yesterday-btn"
                disabled={copyContext.isPending}
                onClick={() => void handleCopyYesterday()}
                className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--accent-context-soft)',
                  borderColor: 'var(--accent-context)',
                  color: 'var(--accent-context)',
                }}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy from yesterday</span>
              </button>
            )}
            <button
              type="button"
              data-testid="today-add-context-btn"
              onClick={() => setAddingContext((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {todayContext.length === 0 && !addingContext ? (
          <p className="mt-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
            No day-level notes or factors logged for today.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {todayContext.map((entry) =>
              editingContextId === entry.id ? (
                <div
                  key={entry.id}
                  data-testid={`today-context-edit-${entry.id}`}
                  className="flex flex-wrap items-center gap-2 rounded-lg border p-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--accent-context)',
                  }}
                >
                  <input
                    type="text"
                    aria-label="Edit context label"
                    value={editContextLabel}
                    onChange={(e) => setEditContextLabel(e.target.value)}
                    className="rounded border px-2 py-1 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                  <input
                    type="text"
                    aria-label="Edit context notes"
                    value={editContextNotes}
                    onChange={(e) => setEditContextNotes(e.target.value)}
                    placeholder="Notes..."
                    className="rounded border px-2 py-1 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveContextEdit(entry.id)}
                    className="rounded px-2.5 py-1 text-xs font-semibold text-white"
                    style={{ backgroundColor: 'var(--accent-context)' }}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingContextId(null)}
                    className="text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div
                  key={entry.id}
                  data-testid={`today-context-pill-${entry.id}`}
                  className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs"
                  style={{
                    backgroundColor: 'var(--accent-context-soft)',
                    borderColor: 'var(--accent-context)',
                    color: 'var(--accent-context)',
                  }}
                >
                  <span className="font-semibold">{entry.label}</span>
                  {entry.notes && <span className="opacity-85">— {entry.notes}</span>}
                  <button
                    type="button"
                    aria-label={`Edit ${entry.label}`}
                    onClick={() => startEditContext(entry)}
                    className="opacity-75 hover:opacity-100"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${entry.label}`}
                    onClick={() => void deleteContext.mutateAsync(entry.id)}
                    className="opacity-75 hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ),
            )}
          </div>
        )}

        {addingContext && (
          <form
            onSubmit={(e) => void handleAddContext(e)}
            className="mt-3 space-y-2.5 rounded-lg border p-3"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {factorTemplates.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {factorTemplates.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setNewContextTemplateId(f.id);
                      setNewContextLabel(f.name);
                    }}
                    className="rounded-full border px-2.5 py-0.5 text-xs"
                    style={{
                      backgroundColor:
                        newContextTemplateId === f.id
                          ? 'var(--accent-context-soft)'
                          : 'var(--bg-surface)',
                      borderColor:
                        newContextTemplateId === f.id
                          ? 'var(--accent-context)'
                          : 'var(--border-subtle)',
                    }}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="New today context label"
                value={newContextLabel}
                onChange={(e) => {
                  setNewContextLabel(e.target.value);
                  setNewContextTemplateId(null);
                }}
                placeholder="Factor or context label..."
                className="flex-1 rounded border px-2.5 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              />
              <input
                type="text"
                aria-label="New today context notes"
                value={newContextNotes}
                onChange={(e) => setNewContextNotes(e.target.value)}
                placeholder="Optional note..."
                className="flex-1 rounded border px-2.5 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              />
              <button
                type="submit"
                className="rounded-md px-3 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--accent-context)' }}
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setAddingContext(false)}
                className="text-xs"
                style={{ color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
            </div>
            {contextError && (
              <p role="alert" className="text-xs" style={{ color: 'var(--accent-error)' }}>
                {contextError}
              </p>
            )}
          </form>
        )}
      </div>

      {/* Today's Completed Log Feed + Coming Up Preview */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div
          data-testid="today-log-feed"
          className="rounded-xl border p-6 lg:col-span-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <h3
            className="text-xs font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            Today&apos;s Log
          </h3>

          {feedError && (
            <div
              role="alert"
              data-testid="today-feed-error"
              className="mt-3 flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs"
              style={{
                backgroundColor: 'var(--accent-error-soft)',
                borderColor: 'var(--accent-error)',
                color: 'var(--accent-error)',
              }}
            >
              <span>{feedError}</span>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setFeedError(null)}
                className="shrink-0 opacity-75 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {feedItems.length === 0 ? (
            <p className="mt-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Nothing logged for today yet. Visit{' '}
              <Link to="/" className="underline" style={{ color: 'var(--accent-primary)' }}>
                Log
              </Link>{' '}
              to record a fatigue check-in or activity.
            </p>
          ) : (
            <ul className="mt-4 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {feedItems.map((item) => {
                if (item.type === 'fatigue') {
                  const { entry } = item;
                  const clockTime = getFatigueClockTime(entry);
                  const badgeColors = getFatigueBadgeColors(entry.fatigueLevel);

                  return (
                    <li
                      key={`fatigue-${entry.id}`}
                      data-testid={`today-fatigue-item-${entry.id}`}
                      className="py-3 first:pt-0 last:pb-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-2.5 text-sm">
                          <span
                            className="w-28 shrink-0 font-mono text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {clockTime ?? '—'}
                          </span>
                          <span
                            className="rounded-md px-2 py-0.5 text-xs font-semibold"
                            style={{
                              backgroundColor: badgeColors.bg,
                              color: badgeColors.color,
                            }}
                          >
                            Fatigue {entry.fatigueLevel}
                          </span>
                          {entry.linkedActivities.map((ref) => (
                            <span
                              key={`${ref.activityLogId}-${ref.role}`}
                              data-testid={`today-fatigue-link-${ref.activityLogId}-${ref.role}`}
                              className="rounded border px-1.5 py-0.5 text-[11px]"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {ref.role === 'start' ? 'Start' : 'End'} · {ref.activityName}
                            </span>
                          ))}
                          {entry.notes && (
                            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                              — {entry.notes}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            aria-label="Edit fatigue check-in"
                            onClick={() => {
                              setFeedError(null);
                              setEditingFatigue(entry);
                            }}
                            className="rounded p-1 hover:opacity-75"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete fatigue check-in"
                            onClick={() => void handleDeleteFatigue(entry.id)}
                            className="rounded p-1 hover:opacity-75"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                }

                const { log } = item;
                const kindMeta = ACTIVITY_KIND_META[log.kind];
                const fatigueSummary = formatActivityFatigueSummary(log);
                const timeRange = formatActivityTimeRange(
                  log.startedAt,
                  log.endedAt,
                  log.timesAreEstimated,
                );
                const timeLabel = timeRange ?? '—';

                return (
                  <li
                    key={`activity-${log.id}`}
                    data-testid={`today-activity-item-${log.id}`}
                    className="py-3 first:pt-0 last:pb-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2.5 text-sm">
                        <span
                          data-testid={`today-activity-time-${log.id}`}
                          className="w-28 shrink-0 font-mono text-xs"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {timeLabel}
                        </span>
                        <span
                          className="rounded-md px-2 py-0.5 text-xs font-semibold"
                          style={{
                            backgroundColor: kindMeta.soft,
                            color: kindMeta.accent,
                          }}
                        >
                          {kindMeta.symbol} {log.activityName}
                        </span>
                        {log.timesAreEstimated && (
                          <span
                            data-testid={`today-activity-estimated-${log.id}`}
                            className="rounded border px-1.5 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            est.
                          </span>
                        )}
                        {fatigueSummary && (
                          <span
                            data-testid={`today-activity-fatigue-${log.id}`}
                            className="text-xs font-medium"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {fatigueSummary}
                            {log.durationMinutes !== null ? ` · ${log.durationMinutes}m` : ''}
                          </span>
                        )}
                        {log.category && (
                          <span
                            className="rounded px-1.5 py-0.5 text-xs"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {log.category}
                          </span>
                        )}
                        {log.notes && (
                          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            — {log.notes}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Edit ${log.activityName}`}
                          onClick={() => {
                            setFeedError(null);
                            setEditingActivity(log);
                          }}
                          className="rounded p-1 hover:opacity-75"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${log.activityName}`}
                          onClick={() => void handleDeleteActivity(log)}
                          className="rounded p-1 hover:opacity-75"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Coming Up (Next 7 Days) */}
        <aside
          data-testid="today-coming-up"
          aria-labelledby="coming-up-heading"
          className="flex flex-col justify-between rounded-xl border p-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <h3
              id="coming-up-heading"
              className="text-xs font-semibold tracking-wide uppercase"
              style={{ color: 'var(--text-secondary)' }}
            >
              Coming Up (Next 7 Days)
            </h3>

            {comingUpEvents.length === 0 ? (
              <p className="mt-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
                No upcoming events scheduled in the next 7 days.
              </p>
            ) : (
              <ul className="mt-4 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {comingUpEvents.map((ev) => {
                  const kindMeta = ACTIVITY_KIND_META[ev.kind];
                  const isToday = ev.eventDate === todayNz;
                  return (
                    <li
                      key={ev.id}
                      data-testid={`today-coming-up-item-${ev.id}`}
                      className="py-3 first:pt-0 last:pb-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 text-sm">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="font-mono text-xs font-medium"
                              style={{ color: 'var(--accent-event)' }}
                            >
                              {formatDateShort(ev.eventDate)}
                              {ev.startTime ? ` · ${ev.startTime}` : ''}
                            </span>
                            {isToday && (
                              <span
                                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                                style={{
                                  backgroundColor: 'var(--accent-primary-soft)',
                                  color: 'var(--accent-primary)',
                                }}
                              >
                                Today
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                              style={{
                                backgroundColor: kindMeta.soft,
                                color: kindMeta.accent,
                              }}
                            >
                              {kindMeta.symbol}
                            </span>
                            <span className="font-medium">{ev.title}</span>
                          </div>
                          {ev.notes && (
                            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                              {ev.notes}
                            </p>
                          )}
                        </div>

                        {isToday && (
                          <button
                            type="button"
                            data-testid={`today-coming-up-log-now-${ev.id}`}
                            onClick={() => setConvertingEvent(ev)}
                            className="shrink-0 rounded-md border px-2 py-1 text-xs font-medium"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            Log now
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="mt-5 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <Link
              to="/library?tab=events"
              data-testid="today-add-event-link"
              className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
              style={{ color: 'var(--accent-primary)' }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Event</span>
            </Link>
          </div>
        </aside>
      </div>

      {editingFatigue && (
        <EditFatigueModal entry={editingFatigue} onClose={() => setEditingFatigue(null)} />
      )}
      {editingActivity && (
        <EditActivityModal activity={editingActivity} onClose={() => setEditingActivity(null)} />
      )}
      {convertingEvent && (
        <ConvertEventModal
          event={convertingEvent}
          linkedTemplate={
            convertingEvent.activityTemplateId
              ? templateById.get(convertingEvent.activityTemplateId)
              : undefined
          }
          onClose={() => setConvertingEvent(null)}
        />
      )}
    </section>
  );
}
