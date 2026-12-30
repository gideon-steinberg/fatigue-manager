import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  TIME_OF_DAY_VALUES,
  formatDateShort,
  getNzDateString,
  nzDateAndTimeToIso,
  type ActivityKind,
  type ActivityLog,
  type ActivityTemplate,
  type TimeOfDay,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import {
  useActivityTemplates,
  useCreateActivityLog,
  useCreateActivityTemplate,
  useDeleteActivityLog,
  useStartActivityLog,
} from '../api/hooks';
import { useToast } from './ToastProvider';

interface QuickActivityCardProps {
  inProgressActivity: ActivityLog | null;
  onRequestFinishActive: () => void;
  onRequestDiscardActive: () => void;
}

type ActivityLogMode = 'completed' | 'start';

export function QuickActivityCard({
  inProgressActivity,
  onRequestFinishActive,
  onRequestDiscardActive,
}: QuickActivityCardProps) {
  const todayNz = getNzDateString();
  const [mode, setMode] = useState<ActivityLogMode>('completed');
  const [kind, setKind] = useState<ActivityKind>('draining');
  const [search, setSearch] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<ActivityTemplate | null>(null);
  const [activityName, setActivityName] = useState('');
  const [saveToLibrary, setSaveToLibrary] = useState(false);
  const [impactLevel, setImpactLevel] = useState<number | null>(null);
  const [category, setCategory] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('');
  const [activityDate, setActivityDate] = useState(todayNz);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay | ''>('');
  const [notes, setNotes] = useState('');
  const [optionalOpen, setOptionalOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const { data: templates = [] } = useActivityTemplates({ kind });
  const createTemplate = useCreateActivityTemplate();
  const createLog = useCreateActivityLog();
  const startLog = useStartActivityLog();
  const deleteLog = useDeleteActivityLog();
  const { showToast } = useToast();

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      return templates;
    }
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) || (t.category && t.category.toLowerCase().includes(q)),
    );
  }, [templates, search]);

  const handleKindChange = (nextKind: ActivityKind) => {
    setKind(nextKind);
    if (selectedTemplate && selectedTemplate.kind !== nextKind) {
      setSelectedTemplate(null);
      setActivityName('');
      setImpactLevel(null);
      setCategory('');
      setDurationMinutes('');
    }
    setErrorMessage(null);
  };

  const handlePickTemplate = (template: ActivityTemplate) => {
    if (selectedTemplate?.id === template.id) {
      setSelectedTemplate(null);
      setActivityName('');
      setImpactLevel(null);
      setCategory('');
      setDurationMinutes('');
      return;
    }
    setSelectedTemplate(template);
    setActivityName(template.name);
    setSaveToLibrary(false);
    setImpactLevel(template.defaultImpact);
    setCategory(template.category ?? '');
    setDurationMinutes(
      template.defaultDurationMinutes !== null ? String(template.defaultDurationMinutes) : '',
    );
    setErrorMessage(null);
    setConflictMessage(null);
  };

  const resetForm = () => {
    setSelectedTemplate(null);
    setActivityName('');
    setSearch('');
    setSaveToLibrary(false);
    setImpactLevel(null);
    setCategory('');
    setDurationMinutes('');
    setActivityDate(getNzDateString());
    setStartTime('');
    setEndTime('');
    setTimeOfDay('');
    setNotes('');
    setOptionalOpen(false);
    setErrorMessage(null);
    setConflictMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setConflictMessage(null);

    const trimmedName = activityName.trim();
    if (!selectedTemplate && trimmedName.length === 0) {
      setErrorMessage('Pick an activity from the library or enter a one-off name.');
      return;
    }

    const trimmedCategory = category.trim().length > 0 ? category.trim() : null;
    const trimmedNotes = notes.trim().length > 0 ? notes.trim() : null;

    let parsedDuration: number | undefined;
    if (mode === 'completed' && durationMinutes.trim().length > 0) {
      const num = Number(durationMinutes.trim());
      if (!Number.isInteger(num) || num < 1) {
        setErrorMessage('Duration must be a positive whole number of minutes.');
        return;
      }
      parsedDuration = num;
    }

    if (mode === 'completed' && impactLevel === null) {
      setErrorMessage(
        kind === 'draining'
          ? 'Select a drain level (1–5) before logging.'
          : 'Select a recovery level (1–5) before logging.',
      );
      return;
    }

    let startedAtIso: string | undefined;
    let endedAtIso: string | undefined;
    if (mode === 'completed') {
      if (endTime && !startTime) {
        setErrorMessage('Enter a start time when setting an end time.');
        return;
      }
      if (startTime) {
        startedAtIso = nzDateAndTimeToIso(activityDate, startTime);
      }
      if (endTime) {
        endedAtIso = nzDateAndTimeToIso(activityDate, endTime);
        if (startedAtIso && new Date(endedAtIso).getTime() < new Date(startedAtIso).getTime()) {
          setErrorMessage('End time must be at or after start time.');
          return;
        }
      }
    }

    try {
      let templateIdToLink: string | null = selectedTemplate?.id ?? null;

      if (!selectedTemplate && saveToLibrary) {
        const createdTemplate = await createTemplate.mutateAsync({
          name: trimmedName,
          kind,
          defaultImpact: mode === 'completed' ? impactLevel : null,
          category: trimmedCategory,
          defaultDurationMinutes: parsedDuration ?? null,
        });
        templateIdToLink = createdTemplate.id;
      }

      if (mode === 'start') {
        const started = await startLog.mutateAsync({
          ...(templateIdToLink
            ? { activityTemplateId: templateIdToLink }
            : { activityName: trimmedName, kind }),
          category: trimmedCategory,
          notes: trimmedNotes,
        });
        resetForm();
        showToast({ message: `Started "${started.activityName}"` });
      } else {
        const created = await createLog.mutateAsync({
          ...(templateIdToLink
            ? { activityTemplateId: templateIdToLink }
            : { activityName: trimmedName, kind }),
          activityName: trimmedName || undefined,
          kind,
          category: trimmedCategory,
          impactLevel: impactLevel!,
          activityDate,
          ...(startedAtIso ? { startedAt: startedAtIso } : {}),
          ...(endedAtIso ? { endedAt: endedAtIso } : {}),
          ...(parsedDuration !== undefined ? { durationMinutes: parsedDuration } : {}),
          ...(timeOfDay ? { timeOfDay } : {}),
          notes: trimmedNotes,
        });
        resetForm();
        showToast({
          message: `${created.activityName} logged`,
          undoLabel: 'Undo',
          onUndo: async () => {
            await deleteLog.mutateAsync(created.id);
          },
        });
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'ACTIVE_ACTIVITY_EXISTS') {
        setConflictMessage(err.message);
      } else if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Could not save activity.');
      }
    }
  };

  const isDraining = kind === 'draining';
  const busy = createTemplate.isPending || createLog.isPending || startLog.isPending;

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      data-testid="quick-activity-card"
      className="flex flex-col justify-between rounded-xl border p-6"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3
            className="text-sm font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            Activity
          </h3>

          <div
            className="inline-flex rounded-lg border p-0.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              data-testid="activity-mode-completed"
              aria-pressed={mode === 'completed'}
              onClick={() => {
                setMode('completed');
                setConflictMessage(null);
              }}
              className="rounded-md px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: mode === 'completed' ? 'var(--bg-surface)' : 'transparent',
                color: mode === 'completed' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              Log Completed
            </button>
            <button
              type="button"
              data-testid="activity-mode-start"
              aria-pressed={mode === 'start'}
              onClick={() => {
                setMode('start');
                setErrorMessage(null);
              }}
              className="rounded-md px-2.5 py-1 transition-colors"
              style={{
                backgroundColor: mode === 'start' ? 'var(--bg-surface)' : 'transparent',
                color: mode === 'start' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              Start Now
            </button>
          </div>
        </div>

        {/* Polarity Toggle */}
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Activity polarity">
          <button
            type="button"
            data-testid="activity-kind-draining"
            aria-pressed={isDraining}
            onClick={() => handleKindChange('draining')}
            className="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: isDraining ? 'var(--accent-drain-soft)' : 'var(--bg-canvas)',
              borderColor: isDraining ? 'var(--accent-drain)' : 'var(--border-subtle)',
              color: isDraining ? 'var(--accent-drain)' : 'var(--text-secondary)',
            }}
          >
            − Draining
          </button>
          <button
            type="button"
            data-testid="activity-kind-restorative"
            aria-pressed={!isDraining}
            onClick={() => handleKindChange('restorative')}
            className="rounded-lg border px-3 py-2 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: !isDraining ? 'var(--accent-restore-soft)' : 'var(--bg-canvas)',
              borderColor: !isDraining ? 'var(--accent-restore)' : 'var(--border-subtle)',
              color: !isDraining ? 'var(--accent-restore)' : 'var(--text-secondary)',
            }}
          >
            + Restorative
          </button>
        </div>

        {/* Library Chips */}
        {templates.length > 0 && (
          <div className="space-y-2">
            {templates.length > 6 && (
              <input
                type="search"
                aria-label="Search activity templates"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter library..."
                className="w-full rounded-lg border px-3 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            )}
            <div
              className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto"
              data-testid="activity-template-chips"
            >
              {filteredTemplates.map((template) => {
                const isSelected = selectedTemplate?.id === template.id;
                const accent = isDraining ? 'var(--accent-drain)' : 'var(--accent-restore)';
                const soft = isDraining ? 'var(--accent-drain-soft)' : 'var(--accent-restore-soft)';
                return (
                  <button
                    key={template.id}
                    type="button"
                    data-testid={`activity-template-chip-${template.id}`}
                    aria-pressed={isSelected}
                    onClick={() => handlePickTemplate(template)}
                    className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: isSelected ? soft : 'var(--bg-subtle)',
                      borderColor: isSelected ? accent : 'var(--border-subtle)',
                      color: isSelected ? accent : 'var(--text-primary)',
                    }}
                  >
                    {template.name}{' '}
                    <span style={{ opacity: 0.75 }}>
                      ({template.defaultImpact !== null ? template.defaultImpact : '—'})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Activity Name Input */}
        <div className="space-y-2">
          <input
            type="text"
            aria-label="Activity name"
            value={activityName}
            onChange={(e) => {
              setActivityName(e.target.value);
              if (selectedTemplate && e.target.value !== selectedTemplate.name) {
                setSelectedTemplate(null);
              }
              setErrorMessage(null);
            }}
            placeholder={
              templates.length > 0
                ? 'Selected template or type one-off activity...'
                : 'Type an activity name...'
            }
            maxLength={200}
            className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />

          {!selectedTemplate && activityName.trim().length > 0 && (
            <label
              className="flex cursor-pointer items-center gap-2 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              <input
                type="checkbox"
                aria-label="Also save to Activity Library"
                checked={saveToLibrary}
                onChange={(e) => setSaveToLibrary(e.target.checked)}
                className="h-3.5 w-3.5 rounded"
              />
              <span>Also save to Activity Library</span>
            </label>
          )}
        </div>

        {/* Completed Mode: Impact 1-5 + Optional Details */}
        {mode === 'completed' ? (
          <>
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {isDraining ? 'Drain (1–5)' : 'Recovery (1–5)'}
                </span>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {isDraining ? '1 mild → 5 extreme' : '1 light → 5 deep'}
                </span>
              </div>
              <div
                className="grid grid-cols-5 gap-2"
                role="group"
                aria-label={isDraining ? 'Drain level 1 to 5' : 'Recovery level 1 to 5'}
              >
                {[1, 2, 3, 4, 5].map((level) => {
                  const isSelected = impactLevel === level;
                  const accent = isDraining ? 'var(--accent-drain)' : 'var(--accent-restore)';
                  const soft = isDraining
                    ? 'var(--accent-drain-soft)'
                    : 'var(--accent-restore-soft)';
                  return (
                    <button
                      key={level}
                      type="button"
                      data-testid={`activity-impact-${level}`}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setImpactLevel(level);
                        setErrorMessage(null);
                      }}
                      className="h-10 rounded-lg border text-sm font-semibold transition-all"
                      style={{
                        backgroundColor: isSelected ? soft : 'var(--bg-subtle)',
                        borderColor: isSelected ? accent : 'var(--border-subtle)',
                        color: isSelected ? accent : 'var(--text-primary)',
                      }}
                    >
                      {level}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <button
                type="button"
                data-testid="activity-optional-toggle"
                aria-expanded={optionalOpen}
                onClick={() => setOptionalOpen((o) => !o)}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>
                  {activityDate === todayNz
                    ? 'Date: Today · Optional details'
                    : `Date: ${formatDateShort(activityDate)} · Optional details`}
                </span>
                {optionalOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {optionalOpen && (
                <div
                  data-testid="activity-optional-panel"
                  className="mt-2 grid grid-cols-2 gap-2.5 rounded-lg border p-3"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <label className="flex flex-col gap-1 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Date</span>
                    <input
                      type="date"
                      aria-label="Activity date"
                      value={activityDate}
                      max={todayNz}
                      onChange={(e) => e.target.value && setActivityDate(e.target.value)}
                      className="rounded-md border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Category</span>
                    <input
                      type="text"
                      aria-label="Activity category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="Physical, Cognitive..."
                      className="rounded-md border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Duration (min)</span>
                    <input
                      type="number"
                      min={1}
                      aria-label="Activity duration (minutes)"
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value)}
                      placeholder="e.g. 45"
                      className="rounded-md border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Time of day</span>
                    <select
                      aria-label="Activity time of day"
                      value={timeOfDay}
                      onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay | '')}
                      className="rounded-md border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="">Auto / none</option>
                      {TIME_OF_DAY_VALUES.map((tod) => (
                        <option key={tod} value={tod}>
                          {tod.charAt(0).toUpperCase() + tod.slice(1)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Start time (24h)</span>
                    <input
                      type="time"
                      aria-label="Activity start time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="rounded-md border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>End time (24h)</span>
                    <input
                      type="time"
                      aria-label="Activity end time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="rounded-md border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                  <label className="col-span-2 flex flex-col gap-1 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Notes</span>
                    <input
                      type="text"
                      aria-label="Activity notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional note..."
                      className="rounded-md border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>
                </div>
              )}
            </div>
          </>
        ) : (
          /* Start Now Mode */
          <div className="space-y-2.5">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Records the start time now. You&apos;ll rate the actual{' '}
              {isDraining ? 'drain' : 'recovery'} when you finish.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                aria-label="Start activity category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category (optional)"
                className="rounded-lg border px-3 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <input
                type="text"
                aria-label="Start activity notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Note (optional)"
                className="rounded-lg border px-3 py-1.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {conflictMessage && (
              <div
                role="alert"
                data-testid="active-activity-conflict"
                className="space-y-2 rounded-lg border p-3 text-xs"
                style={{
                  backgroundColor: 'var(--fatigue-mid-soft)',
                  borderColor: 'var(--fatigue-mid)',
                  color: 'var(--fatigue-mid)',
                }}
              >
                <p className="font-medium">{conflictMessage}</p>
                {inProgressActivity && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConflictMessage(null);
                        onRequestFinishActive();
                      }}
                      className="font-semibold underline"
                    >
                      Finish &ldquo;{inProgressActivity.activityName}&rdquo;
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConflictMessage(null);
                        onRequestDiscardActive();
                      }}
                      className="font-semibold underline"
                    >
                      Discard active
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {errorMessage && (
          <p role="alert" className="text-xs font-medium" style={{ color: 'var(--accent-crash)' }}>
            {errorMessage}
          </p>
        )}
      </div>

      <div className="mt-5 flex justify-end">
        <button
          type="submit"
          data-testid={mode === 'completed' ? 'submit-activity-log' : 'submit-start-activity'}
          disabled={busy}
          className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          style={{
            backgroundColor: isDraining ? 'var(--accent-drain)' : 'var(--accent-restore)',
          }}
        >
          {busy ? 'Saving…' : mode === 'completed' ? 'Log Activity' : 'Start Activity'}
        </button>
      </div>
    </form>
  );
}
