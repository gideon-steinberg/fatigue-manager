import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  LineChart,
  List,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  addCalendarDays,
  formatActivityTimeRange,
  formatDateHeader,
  formatTime24h,
  getNzDateString,
  getStartOfNzWeek,
  type ActivityLog,
  type ActivityTemplate,
  type DailyContextEntry,
  type FatigueEntry,
  type TimelineDay,
  type UpcomingEvent,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import {
  useActivityTemplates,
  useCreateDailyContextEntry,
  useDailyFactorTemplates,
  useDeleteActivityLog,
  useDeleteDailyContextEntry,
  useDeleteFatigueEntry,
  useTimeline,
  useUpdateDailyContextEntry,
} from '../api/hooks';
import {
  ACTIVITY_KIND_META,
  formatActivityFatigueSummary,
  getFatigueBadgeColors,
} from '../components/activityKindMeta';
import { ConvertEventModal } from '../components/ConvertEventModal';
import { buildSortedDayFeed } from '../components/dayFeedSort';
import { EditActivityModal } from '../components/EditActivityModal';
import { EditFatigueModal } from '../components/EditFatigueModal';
import type { LayoutOutletContext } from '../components/Layout';
import { TimelineDayChart } from '../components/TimelineDayChart';
import type { ChartTimeWindowMode } from '../components/timelineDayChartModel';
import { useToast } from '../components/ToastProvider';

type TimelineMode = 'week' | 'day';
type TimelineViewMode = 'list' | 'chart';

export function TimelinePage() {
  const todayNz = getNzDateString();
  const { showToast } = useToast();
  const layoutContext = useOutletContext<LayoutOutletContext | null>();

  const [viewMode, setViewMode] = useState<TimelineViewMode>('list');
  const [mode, setMode] = useState<TimelineMode>('week');
  const [anchorDate, setAnchorDate] = useState<string>(todayNz);
  const [chartTimeWindowMode, setChartTimeWindowMode] = useState<ChartTimeWindowMode>('daytime');

  useEffect(() => {
    layoutContext?.setWideLayout(viewMode === 'chart');
    return () => {
      layoutContext?.setWideLayout(false);
    };
  }, [layoutContext, viewMode]);

  const isSingleDay = viewMode === 'chart' || mode === 'day';

  const range = useMemo(() => {
    if (isSingleDay) {
      return { from: anchorDate, to: anchorDate };
    }
    const monday = getStartOfNzWeek(anchorDate);
    return { from: monday, to: addCalendarDays(monday, 6) };
  }, [isSingleDay, anchorDate]);

  const timelineQuery = useTimeline(range);
  const { data: factorTemplates = [] } = useDailyFactorTemplates();
  const { data: allTemplates = [] } = useActivityTemplates({ includeArchived: true });

  const createContext = useCreateDailyContextEntry();
  const updateContext = useUpdateDailyContextEntry();
  const deleteContext = useDeleteDailyContextEntry();
  const deleteFatigue = useDeleteFatigueEntry();
  const deleteActivity = useDeleteActivityLog();

  // Inline Daily Context Add state (scoped to one day at a time)
  const [addingContextDate, setAddingContextDate] = useState<string | null>(null);
  const [newContextLabel, setNewContextLabel] = useState('');
  const [newContextTemplateId, setNewContextTemplateId] = useState<string | null>(null);
  const [newContextNotes, setNewContextNotes] = useState('');
  const [contextError, setContextError] = useState<string | null>(null);

  // Inline Daily Context Edit state
  const [editingContextId, setEditingContextId] = useState<string | null>(null);
  const [editContextLabel, setEditContextLabel] = useState('');
  const [editContextNotes, setEditContextNotes] = useState('');

  // Feed-level error banner (e.g. 409 when deleting an activity's ending check-in)
  const [feedError, setFeedError] = useState<string | null>(null);

  // Reusable edit/conversion modals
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

  const rangeLabel = isSingleDay
    ? formatDateHeader(range.from)
    : `${formatDateHeader(range.from)} – ${formatDateHeader(range.to)}`;

  const stepDays = isSingleDay ? 1 : 7;

  const openAddContext = (date: string) => {
    setContextError(null);
    setNewContextLabel('');
    setNewContextTemplateId(null);
    setNewContextNotes('');
    setAddingContextDate((prev) => (prev === date ? null : date));
  };

  const handleAddContext = async (e: React.FormEvent, entryDate: string) => {
    e.preventDefault();
    setContextError(null);
    const trimmed = newContextLabel.trim();
    if (!newContextTemplateId && !trimmed) {
      setContextError('Enter a label or pick a factor.');
      return;
    }
    try {
      await createContext.mutateAsync({
        entryDate,
        ...(newContextTemplateId ? { factorTemplateId: newContextTemplateId } : {}),
        label: trimmed || undefined,
        notes: newContextNotes.trim() || null,
      });
      setNewContextLabel('');
      setNewContextTemplateId(null);
      setNewContextNotes('');
      setAddingContextDate(null);
      showToast({ message: 'Daily context added' });
    } catch (err) {
      setContextError(err instanceof ApiClientError ? err.message : 'Could not add daily context.');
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

  const handleDeleteContext = async (id: string) => {
    await deleteContext.mutateAsync(id);
    showToast({ message: 'Daily context deleted' });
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

  const days: TimelineDay[] = useMemo(
    () => timelineQuery.data?.days ?? [],
    [timelineQuery.data?.days],
  );
  const activeChartDay: TimelineDay = useMemo(
    () =>
      days.find((d) => d.date === anchorDate) ??
      days[0] ?? {
        date: anchorDate,
        dailyContext: [],
        fatigueEntries: [],
        activities: [],
        upcomingEvents: [],
      },
    [days, anchorDate],
  );

  return (
    <section aria-labelledby="timeline-heading" className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="timeline-heading" className="text-2xl font-semibold tracking-tight">
            Timeline
          </h2>
          <p
            data-testid="timeline-range-label"
            className="mt-1 text-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            {rangeLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Persistent List / Chart View Toggle */}
          <div
            role="group"
            aria-label="Timeline display mode"
            className="inline-flex rounded-lg border p-0.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              data-testid="timeline-view-list"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors"
              style={{
                backgroundColor: viewMode === 'list' ? 'var(--bg-surface)' : 'transparent',
                color: viewMode === 'list' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              <span>List</span>
            </button>
            <button
              type="button"
              data-testid="timeline-view-chart"
              aria-pressed={viewMode === 'chart'}
              onClick={() => setViewMode('chart')}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors"
              style={{
                backgroundColor: viewMode === 'chart' ? 'var(--bg-surface)' : 'transparent',
                color: viewMode === 'chart' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <LineChart className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chart</span>
            </button>
          </div>

          {/* Day / 7-Day Week Switcher (strictly List mode only) */}
          {viewMode === 'list' && (
            <div
              role="group"
              aria-label="Timeline view mode"
              className="inline-flex rounded-lg border p-0.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                data-testid="timeline-mode-day"
                aria-pressed={mode === 'day'}
                onClick={() => setMode('day')}
                className="rounded-md px-3 py-1.5 transition-colors"
                style={{
                  backgroundColor: mode === 'day' ? 'var(--bg-surface)' : 'transparent',
                  color: mode === 'day' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                Day
              </button>
              <button
                type="button"
                data-testid="timeline-mode-week"
                aria-pressed={mode === 'week'}
                onClick={() => setMode('week')}
                className="rounded-md px-3 py-1.5 transition-colors"
                style={{
                  backgroundColor: mode === 'week' ? 'var(--bg-surface)' : 'transparent',
                  color: mode === 'week' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                7-Day Week
              </button>
            </div>
          )}

          {/* Date Navigation */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="timeline-prev"
              aria-label={isSingleDay ? 'Previous day' : 'Previous week'}
              onClick={() => setAnchorDate((d) => addCalendarDays(d, -stepDays))}
              className="rounded-lg border p-1.5 transition-opacity hover:opacity-80"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="timeline-today"
              onClick={() => setAnchorDate(todayNz)}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-80"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              Today
            </button>
            <button
              type="button"
              data-testid="timeline-next"
              aria-label={isSingleDay ? 'Next day' : 'Next week'}
              onClick={() => setAnchorDate((d) => addCalendarDays(d, stepDays))}
              className="rounded-lg border p-1.5 transition-opacity hover:opacity-80"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <input
            type="date"
            aria-label="Jump to date"
            data-testid="timeline-date-picker"
            value={anchorDate}
            onChange={(e) => {
              if (e.target.value) {
                setAnchorDate(e.target.value);
              }
            }}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          />
        </div>
      </header>

      {viewMode === 'list' && feedError && (
        <div
          role="alert"
          data-testid="timeline-feed-error"
          className="flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs"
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

      {timelineQuery.isPending ? (
        <div
          className="rounded-xl border p-6 text-sm"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          Loading timeline…
        </div>
      ) : timelineQuery.isError ? (
        <div
          role="alert"
          className="rounded-xl border p-6 text-sm"
          style={{
            backgroundColor: 'var(--accent-error-soft)',
            borderColor: 'var(--accent-error)',
            color: 'var(--accent-error)',
          }}
        >
          Could not load timeline entries.
        </div>
      ) : viewMode === 'chart' ? (
        <TimelineDayChart
          day={activeChartDay}
          todayNz={todayNz}
          timeWindowMode={chartTimeWindowMode}
          onTimeWindowModeChange={setChartTimeWindowMode}
          onSwitchToList={() => setViewMode('list')}
        />
      ) : (
        <div className="space-y-4">
          {days.map((day) => {
            const isToday = day.date === todayNz;
            const feedItems = buildSortedDayFeed({
              fatigueEntries: day.fatigueEntries,
              activities: day.activities,
              upcomingEvents: day.upcomingEvents,
            });

            return (
              <article
                key={day.date}
                data-testid={`timeline-day-${day.date}`}
                className="rounded-xl border p-5"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: isToday ? 'var(--accent-primary)' : 'var(--border-subtle)',
                }}
              >
                {/* Day Header */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm font-semibold">{formatDateHeader(day.date)}</h3>
                    {isToday && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: 'var(--accent-primary-soft)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        Today
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid={`timeline-add-context-btn-${day.date}`}
                    onClick={() => openAddContext(day.date)}
                    className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Daily context</span>
                  </button>
                </div>

                {/* Day-Level Daily Context Pills */}
                {(day.dailyContext.length > 0 || addingContextDate === day.date) && (
                  <div
                    data-testid={`timeline-day-context-${day.date}`}
                    className="mt-3 space-y-2.5"
                  >
                    {day.dailyContext.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {day.dailyContext.map((entry) =>
                          editingContextId === entry.id ? (
                            <div
                              key={entry.id}
                              data-testid={`timeline-context-edit-${entry.id}`}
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
                              data-testid={`timeline-context-pill-${entry.id}`}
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
                                onClick={() => void handleDeleteContext(entry.id)}
                                className="opacity-75 hover:opacity-100"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </div>
                          ),
                        )}
                      </div>
                    )}

                    {addingContextDate === day.date && (
                      <form
                        onSubmit={(e) => void handleAddContext(e, day.date)}
                        className="space-y-2.5 rounded-lg border p-3"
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
                            aria-label="New timeline context label"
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
                            aria-label="New timeline context notes"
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
                            onClick={() => setAddingContextDate(null)}
                            className="text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Cancel
                          </button>
                        </div>
                        {contextError && (
                          <p
                            role="alert"
                            className="text-xs"
                            style={{ color: 'var(--accent-error)' }}
                          >
                            {contextError}
                          </p>
                        )}
                      </form>
                    )}
                  </div>
                )}

                {/* Chronological Day Feed */}
                <div data-testid={`timeline-day-feed-${day.date}`} className="mt-3">
                  {feedItems.length === 0 ? (
                    <p
                      data-testid={`timeline-day-empty-${day.date}`}
                      className="text-xs"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      No entries logged
                    </p>
                  ) : (
                    <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                      {feedItems.map((item) => {
                        if (item.type === 'fatigue') {
                          const { entry } = item;
                          const clockTime = entry.occurredAt
                            ? formatTime24h(entry.occurredAt)
                            : null;
                          const badgeColors = getFatigueBadgeColors(entry.fatigueLevel);

                          return (
                            <li
                              key={`fatigue-${entry.id}`}
                              data-testid={`timeline-fatigue-item-${entry.id}`}
                              className="py-2.5 first:pt-0 last:pb-0"
                              style={{ borderColor: 'var(--border-subtle)' }}
                            >
                              <div className="flex items-start justify-between gap-4">
                                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                                  <span
                                    data-testid={`timeline-fatigue-time-${entry.id}`}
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
                                      data-testid={`timeline-fatigue-link-${ref.activityLogId}-${ref.role}`}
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
                                    <span
                                      className="text-xs"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      — {entry.notes}
                                    </span>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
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

                        if (item.type === 'activity') {
                          const { log } = item;
                          const kindMeta = ACTIVITY_KIND_META[log.kind];
                          const fatigueSummary = formatActivityFatigueSummary(log);
                          const timeRange = formatActivityTimeRange(
                            log.startedAt,
                            log.endedAt,
                            log.timesAreEstimated,
                          );

                          return (
                            <li
                              key={`activity-${log.id}`}
                              data-testid={`timeline-activity-item-${log.id}`}
                              className="py-2.5 first:pt-0 last:pb-0"
                              style={{ borderColor: 'var(--border-subtle)' }}
                            >
                              <div className="flex items-start justify-between gap-4">
                                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                                  <span
                                    data-testid={`timeline-activity-time-${log.id}`}
                                    className="w-28 shrink-0 font-mono text-xs"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    {timeRange ?? '—'}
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
                                      data-testid={`timeline-activity-estimated-${log.id}`}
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
                                      data-testid={`timeline-activity-fatigue-${log.id}`}
                                      className="text-xs font-medium"
                                      style={{ color: 'var(--text-primary)' }}
                                    >
                                      {fatigueSummary}
                                    </span>
                                  )}
                                  {log.durationMinutes !== null && (
                                    <span
                                      className="text-xs"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      {log.durationMinutes}m
                                    </span>
                                  )}
                                  {log.category && (
                                    <span
                                      className="rounded border px-1.5 py-0.5 text-[11px]"
                                      style={{
                                        borderColor: 'var(--border-subtle)',
                                        color: 'var(--text-secondary)',
                                      }}
                                    >
                                      {log.category}
                                    </span>
                                  )}
                                  {log.notes && (
                                    <span
                                      className="text-xs"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      — {log.notes}
                                    </span>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <button
                                    type="button"
                                    aria-label="Edit activity log"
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
                                    aria-label="Delete activity log"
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
                        }

                        // Upcoming event (status === 'upcoming')
                        const { event } = item;
                        const kindMeta = ACTIVITY_KIND_META[event.kind];
                        return (
                          <li
                            key={`event-${event.id}`}
                            data-testid={`timeline-event-item-${event.id}`}
                            className="py-2.5 first:pt-0 last:pb-0"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex flex-wrap items-center gap-2.5 text-sm">
                                <span
                                  className="w-28 shrink-0 font-mono text-xs"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {event.startTime ?? '—'}
                                </span>
                                <span
                                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold"
                                  style={{
                                    backgroundColor: 'var(--accent-event-soft)',
                                    color: 'var(--accent-event)',
                                  }}
                                >
                                  <Calendar className="h-3 w-3" aria-hidden="true" />
                                  <span>{event.title}</span>
                                </span>
                                <span
                                  className="rounded border px-1.5 py-0.5 text-[11px]"
                                  style={{
                                    backgroundColor: kindMeta.soft,
                                    borderColor: 'var(--border-subtle)',
                                    color: kindMeta.accent,
                                  }}
                                >
                                  {kindMeta.badgeText}
                                </span>
                                {event.notes && (
                                  <span
                                    className="text-xs"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    — {event.notes}
                                  </span>
                                )}
                              </div>
                              {event.eventDate <= todayNz && (
                                <button
                                  type="button"
                                  data-testid={`timeline-convert-event-${event.id}`}
                                  onClick={() => setConvertingEvent(event)}
                                  className="shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium"
                                  style={{
                                    backgroundColor: 'var(--bg-subtle)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--accent-primary)',
                                  }}
                                >
                                  Log as Activity
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editingFatigue && (
        <EditFatigueModal
          entry={editingFatigue}
          onClose={() => setEditingFatigue(null)}
          onSaved={() => {
            setEditingFatigue(null);
            showToast({ message: 'Check-in updated' });
          }}
        />
      )}

      {editingActivity && (
        <EditActivityModal
          activity={editingActivity}
          onClose={() => setEditingActivity(null)}
          onSaved={() => {
            setEditingActivity(null);
            showToast({ message: 'Activity updated' });
          }}
        />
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
