import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  ACTIVITY_KIND_VALUES,
  TIME_OF_DAY_VALUES,
  addCalendarDays,
  formatDateHeader,
  formatTime24h,
  getNzDateString,
  type ActivityKind,
  type ActivityLog,
  type DailyContextEntry,
  type FatigueEntry,
  type TimeOfDay,
  type UpdateActivityLogInput,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import {
  useActivityLogs,
  useCopyDailyContext,
  useCreateDailyContextEntry,
  useDailyContextEntries,
  useDailyFactorTemplates,
  useDeleteActivityLog,
  useDeleteDailyContextEntry,
  useDeleteFatigueEntry,
  useFatigueEntries,
  useUpdateActivityLog,
  useUpdateDailyContextEntry,
  useUpdateFatigueEntry,
} from '../api/hooks';
import {
  ActivityCheckInPicker,
  createEmptyNewCheckInDraft,
  createExistingCheckInDraft,
  createNoneCheckInDraft,
  draftToActivityCheckInInput,
  getSelectedExistingId,
  type CheckInDraft,
} from '../components/ActivityCheckInPicker';
import {
  ACTIVITY_KIND_META,
  formatActivityFatigueSummary,
  getFatigueBadgeColors,
} from '../components/activityKindMeta';
import { useToast } from '../components/ToastProvider';

const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
};

const TIME_OF_DAY_ORDER: Record<TimeOfDay, number> = {
  morning: 1,
  afternoon: 2,
  evening: 3,
  night: 4,
};

type FeedItem =
  | {
      type: 'fatigue';
      sortKey: number;
      fallbackRank: number;
      createdMs: number;
      entry: FatigueEntry;
    }
  | {
      type: 'activity';
      sortKey: number;
      fallbackRank: number;
      createdMs: number;
      log: ActivityLog;
    };

function getFatigueClockTime(entry: FatigueEntry): string | null {
  const recordedDateNz = getNzDateString(new Date(entry.recordedAt));
  return recordedDateNz === entry.entryDate ? formatTime24h(entry.recordedAt) : null;
}

export function TodayPage() {
  const todayNz = getNzDateString();
  const yesterdayNz = addCalendarDays(todayNz, -1);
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

  // Mutations
  const updateFatigue = useUpdateFatigueEntry();
  const deleteFatigue = useDeleteFatigueEntry();
  const updateActivity = useUpdateActivityLog();
  const deleteActivity = useDeleteActivityLog();
  const createContext = useCreateDailyContextEntry();
  const updateContext = useUpdateDailyContextEntry();
  const deleteContext = useDeleteDailyContextEntry();
  const copyContext = useCopyDailyContext();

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

  // Inline Fatigue Edit state
  const [editingFatigueId, setEditingFatigueId] = useState<string | null>(null);
  const [editFatigueLevel, setEditFatigueLevel] = useState(5);
  const [editFatigueTod, setEditFatigueTod] = useState<TimeOfDay>('morning');
  const [editFatigueCrash, setEditFatigueCrash] = useState(false);
  const [editFatigueNotes, setEditFatigueNotes] = useState('');

  // Inline Activity Edit state
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [editActivityName, setEditActivityName] = useState('');
  const [editActivityKind, setEditActivityKind] = useState<ActivityKind>('draining');
  const [editActivityCategory, setEditActivityCategory] = useState('');
  const [editActivityDuration, setEditActivityDuration] = useState('');
  const [editActivityNotes, setEditActivityNotes] = useState('');
  const [editActivityStartCheckIn, setEditActivityStartCheckIn] =
    useState<CheckInDraft>(createNoneCheckInDraft);
  const [editActivityEndCheckIn, setEditActivityEndCheckIn] = useState<CheckInDraft>(
    createEmptyNewCheckInDraft,
  );

  const feedItems = useMemo<FeedItem[]>(() => {
    const items: FeedItem[] = [];
    for (const entry of fatigueList) {
      const sameDayClock = getFatigueClockTime(entry) !== null;
      items.push({
        type: 'fatigue',
        sortKey: sameDayClock ? new Date(entry.recordedAt).getTime() : Number.MAX_SAFE_INTEGER,
        fallbackRank: TIME_OF_DAY_ORDER[entry.timeOfDay],
        createdMs: new Date(entry.createdAt).getTime(),
        entry,
      });
    }
    for (const log of activityList) {
      items.push({
        type: 'activity',
        sortKey: log.startedAt ? new Date(log.startedAt).getTime() : Number.MAX_SAFE_INTEGER,
        fallbackRank: log.timeOfDay ? TIME_OF_DAY_ORDER[log.timeOfDay] : 5,
        createdMs: new Date(log.createdAt).getTime(),
        log,
      });
    }
    return items.sort((a, b) => {
      if (a.sortKey !== b.sortKey) {
        return a.sortKey - b.sortKey;
      }
      if (a.fallbackRank !== b.fallbackRank) {
        return a.fallbackRank - b.fallbackRank;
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

  const startEditFatigue = (entry: FatigueEntry) => {
    setFeedError(null);
    setEditingFatigueId(entry.id);
    setEditFatigueLevel(entry.fatigueLevel);
    setEditFatigueTod(entry.timeOfDay);
    setEditFatigueCrash(entry.isCrashFlare);
    setEditFatigueNotes(entry.notes ?? '');
  };

  const handleSaveFatigueEdit = async (id: string) => {
    setFeedError(null);
    try {
      await updateFatigue.mutateAsync({
        id,
        input: {
          fatigueLevel: editFatigueLevel,
          timeOfDay: editFatigueTod,
          isCrashFlare: editFatigueCrash,
          notes: editFatigueNotes.trim() || null,
        },
      });
      setEditingFatigueId(null);
      showToast({ message: 'Check-in updated' });
    } catch (err) {
      setFeedError(err instanceof ApiClientError ? err.message : 'Could not update check-in.');
    }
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

  const startEditActivity = (log: ActivityLog) => {
    setFeedError(null);
    setEditingActivityId(log.id);
    setEditActivityName(log.activityName);
    setEditActivityKind(log.kind);
    setEditActivityCategory(log.category ?? '');
    setEditActivityDuration(log.durationMinutes !== null ? String(log.durationMinutes) : '');
    setEditActivityNotes(log.notes ?? '');
    setEditActivityStartCheckIn(
      log.startFatigueEntryId
        ? createExistingCheckInDraft(log.startFatigueEntryId)
        : createNoneCheckInDraft(),
    );
    setEditActivityEndCheckIn(
      log.endFatigueEntryId
        ? createExistingCheckInDraft(log.endFatigueEntryId)
        : createEmptyNewCheckInDraft(),
    );
  };

  const handleSaveActivityEdit = async (log: ActivityLog) => {
    setFeedError(null);
    if (!editActivityName.trim()) {
      setFeedError('Activity name is required.');
      return;
    }

    const startInput = draftToActivityCheckInInput(editActivityStartCheckIn);
    if (editActivityStartCheckIn.mode !== 'none' && !startInput) {
      setFeedError('Finish selecting the starting check-in or switch it to None.');
      return;
    }

    const endInput = draftToActivityCheckInInput(editActivityEndCheckIn);
    if (!endInput) {
      setFeedError('Select or attach an ending fatigue check-in (1–10).');
      return;
    }

    const parsedDuration =
      editActivityDuration.trim().length > 0 ? Number(editActivityDuration.trim()) : null;

    const input: UpdateActivityLogInput = {
      activityName: editActivityName.trim(),
      kind: editActivityKind,
      category: editActivityCategory.trim() || null,
      durationMinutes:
        parsedDuration !== null && Number.isInteger(parsedDuration) && parsedDuration > 0
          ? parsedDuration
          : null,
      notes: editActivityNotes.trim() || null,
    };

    if (editActivityStartCheckIn.mode === 'none') {
      if (log.startFatigueEntryId !== null) {
        input.startFatigueCheckIn = null;
      }
    } else if (
      startInput &&
      !(startInput.mode === 'existing' && startInput.fatigueEntryId === log.startFatigueEntryId)
    ) {
      input.startFatigueCheckIn = startInput;
    }

    if (!(endInput.mode === 'existing' && endInput.fatigueEntryId === log.endFatigueEntryId)) {
      input.endFatigueCheckIn = endInput;
    }

    try {
      await updateActivity.mutateAsync({ id: log.id, input });
      setEditingActivityId(null);
      showToast({ message: 'Activity updated' });
    } catch (err) {
      setFeedError(err instanceof ApiClientError ? err.message : 'Could not update activity.');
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
              <p role="alert" className="text-xs" style={{ color: 'var(--accent-crash)' }}>
                {contextError}
              </p>
            )}
          </form>
        )}
      </div>

      {/* Today's Completed Log Feed */}
      <div
        data-testid="today-log-feed"
        className="rounded-xl border p-6"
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
              backgroundColor: 'var(--accent-crash-soft)',
              borderColor: 'var(--accent-crash)',
              color: 'var(--accent-crash)',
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
                const isEditing = editingFatigueId === entry.id;
                const badgeColors = getFatigueBadgeColors(entry.fatigueLevel);

                return (
                  <li
                    key={`fatigue-${entry.id}`}
                    data-testid={`today-fatigue-item-${entry.id}`}
                    className="py-3 first:pt-0 last:pb-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {isEditing ? (
                      <div
                        className="space-y-3 rounded-lg border p-3"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="flex items-center gap-1.5 text-xs">
                            <span>Level:</span>
                            <select
                              aria-label="Edit fatigue level"
                              value={editFatigueLevel}
                              onChange={(e) => setEditFatigueLevel(Number(e.target.value))}
                              className="rounded border px-2 py-1 text-xs"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                              }}
                            >
                              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                                <option key={n} value={n}>
                                  {n}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex items-center gap-1.5 text-xs">
                            <span>Time of day:</span>
                            <select
                              aria-label="Edit fatigue time of day"
                              value={editFatigueTod}
                              onChange={(e) => setEditFatigueTod(e.target.value as TimeOfDay)}
                              className="rounded border px-2 py-1 text-xs"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-subtle)',
                              }}
                            >
                              {TIME_OF_DAY_VALUES.map((tod) => (
                                <option key={tod} value={tod}>
                                  {TIME_OF_DAY_LABELS[tod]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex items-center gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              aria-label="Edit crash flare"
                              checked={editFatigueCrash}
                              onChange={(e) => setEditFatigueCrash(e.target.checked)}
                            />
                            <span>Crash / PEM flare</span>
                          </label>
                        </div>
                        <input
                          type="text"
                          aria-label="Edit fatigue notes"
                          value={editFatigueNotes}
                          onChange={(e) => setEditFatigueNotes(e.target.value)}
                          placeholder="Notes..."
                          className="w-full rounded border px-2.5 py-1.5 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSaveFatigueEdit(entry.id)}
                            className="rounded px-3 py-1 text-xs font-semibold text-white"
                            style={{ backgroundColor: 'var(--accent-primary)' }}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingFatigueId(null)}
                            className="text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-2.5 text-sm">
                          <span
                            className="w-14 shrink-0 font-mono text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {clockTime ?? TIME_OF_DAY_LABELS[entry.timeOfDay]}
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
                          {clockTime && (
                            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                              ({TIME_OF_DAY_LABELS[entry.timeOfDay]})
                            </span>
                          )}
                          {entry.isCrashFlare && (
                            <span
                              className="rounded-full border px-2 py-0.5 text-xs font-semibold"
                              style={{
                                backgroundColor: 'var(--accent-crash-soft)',
                                borderColor: 'var(--accent-crash)',
                                color: 'var(--accent-crash)',
                              }}
                            >
                              Crash / PEM
                            </span>
                          )}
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
                            onClick={() => startEditFatigue(entry)}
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
                    )}
                  </li>
                );
              }

              const { log } = item;
              const kindMeta = ACTIVITY_KIND_META[log.kind];
              const fatigueSummary = formatActivityFatigueSummary(log);
              const isEditing = editingActivityId === log.id;
              const timeLabel = log.startedAt
                ? formatTime24h(log.startedAt)
                : log.timeOfDay
                  ? TIME_OF_DAY_LABELS[log.timeOfDay]
                  : '—';

              return (
                <li
                  key={`activity-${log.id}`}
                  data-testid={`today-activity-item-${log.id}`}
                  className="py-3 first:pt-0 last:pb-0"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {isEditing ? (
                    <div
                      className="space-y-3 rounded-lg border p-3"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          aria-label="Edit activity name"
                          value={editActivityName}
                          onChange={(e) => setEditActivityName(e.target.value)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <select
                          aria-label="Edit activity expected outcome"
                          value={editActivityKind}
                          onChange={(e) => setEditActivityKind(e.target.value as ActivityKind)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          {ACTIVITY_KIND_VALUES.map((option) => (
                            <option key={option} value={option}>
                              {ACTIVITY_KIND_META[option].label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          aria-label="Edit activity category"
                          value={editActivityCategory}
                          onChange={(e) => setEditActivityCategory(e.target.value)}
                          placeholder="Category"
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <input
                          type="number"
                          min={1}
                          aria-label="Edit activity duration"
                          value={editActivityDuration}
                          onChange={(e) => setEditActivityDuration(e.target.value)}
                          placeholder="Minutes"
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <input
                          type="text"
                          aria-label="Edit activity notes"
                          value={editActivityNotes}
                          onChange={(e) => setEditActivityNotes(e.target.value)}
                          placeholder="Notes"
                          className="col-span-2 rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>

                      <div className="space-y-2">
                        <ActivityCheckInPicker
                          label="Starting fatigue check-in (optional)"
                          required={false}
                          collapsible
                          defaultOpen={Boolean(log.startFatigueEntryId)}
                          date={log.activityDate}
                          value={editActivityStartCheckIn}
                          onChange={setEditActivityStartCheckIn}
                          excludeFatigueEntryId={getSelectedExistingId(editActivityEndCheckIn)}
                          testIdPrefix={`today-edit-start-${log.id}`}
                          compact
                        />
                        <ActivityCheckInPicker
                          label="Ending fatigue check-in"
                          required
                          date={log.activityDate}
                          value={editActivityEndCheckIn}
                          onChange={setEditActivityEndCheckIn}
                          excludeFatigueEntryId={getSelectedExistingId(editActivityStartCheckIn)}
                          testIdPrefix={`today-edit-end-${log.id}`}
                          compact
                        />
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveActivityEdit(log)}
                          className="rounded px-3 py-1 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--accent-primary)' }}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingActivityId(null)}
                          className="text-xs"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2.5 text-sm">
                        <span
                          className="w-14 shrink-0 font-mono text-xs"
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
                          onClick={() => startEditActivity(log)}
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
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
