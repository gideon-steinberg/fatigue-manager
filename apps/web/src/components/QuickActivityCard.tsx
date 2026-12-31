import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  ACTIVITY_KIND_VALUES,
  TIME_OF_DAY_VALUES,
  computeDurationMinutes,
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
  useDeleteFatigueEntry,
  useStartActivityLog,
} from '../api/hooks';
import {
  ActivityCheckInPicker,
  createEmptyNewCheckInDraft,
  createNoneCheckInDraft,
  draftToActivityCheckInInput,
  getSelectedExistingId,
  type CheckInDraft,
} from './ActivityCheckInPicker';
import { ACTIVITY_KIND_META } from './activityKindMeta';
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
  const [startCheckIn, setStartCheckIn] = useState<CheckInDraft>(createNoneCheckInDraft);
  const [endCheckIn, setEndCheckIn] = useState<CheckInDraft>(createEmptyNewCheckInDraft);
  const [pickerResetKey, setPickerResetKey] = useState(0);
  const [category, setCategory] = useState('');
  const [activityDate, setActivityDate] = useState(todayNz);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [timesAreEstimated, setTimesAreEstimated] = useState(false);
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
  const deleteFatigue = useDeleteFatigueEntry();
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

  const autoDurationPreview = useMemo(() => {
    if (!startTime && !endTime) {
      return { minutes: null as number | null, error: null as string | null };
    }
    if (endTime && !startTime) {
      return { minutes: null, error: 'Enter a start time when setting an end time.' };
    }
    if (!endTime) {
      return { minutes: null, error: null };
    }
    try {
      const startIso = nzDateAndTimeToIso(activityDate, startTime);
      const endIso = nzDateAndTimeToIso(activityDate, endTime);
      return { minutes: computeDurationMinutes(startIso, endIso), error: null };
    } catch {
      return { minutes: null, error: 'End time must be at or after start time.' };
    }
  }, [activityDate, startTime, endTime]);

  const handleKindChange = (nextKind: ActivityKind) => {
    setKind(nextKind);
    if (selectedTemplate && selectedTemplate.kind !== nextKind) {
      setSelectedTemplate(null);
      setActivityName('');
      setCategory('');
    }
    setErrorMessage(null);
  };

  const handlePickTemplate = (template: ActivityTemplate) => {
    if (selectedTemplate?.id === template.id) {
      setSelectedTemplate(null);
      setActivityName('');
      setCategory('');
      return;
    }
    setSelectedTemplate(template);
    setActivityName(template.name);
    setSaveToLibrary(false);
    setCategory(template.category ?? '');
    setErrorMessage(null);
    setConflictMessage(null);
  };

  const resetForm = () => {
    setSelectedTemplate(null);
    setActivityName('');
    setSearch('');
    setSaveToLibrary(false);
    setStartCheckIn(createNoneCheckInDraft());
    setEndCheckIn(createEmptyNewCheckInDraft());
    setPickerResetKey((k) => k + 1);
    setCategory('');
    setActivityDate(getNzDateString());
    setStartTime('');
    setEndTime('');
    setTimesAreEstimated(false);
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

    const startCheckInInput = draftToActivityCheckInInput(startCheckIn);
    if (startCheckIn.mode !== 'none' && !startCheckInInput) {
      setErrorMessage('Complete the starting fatigue check-in or switch it to None.');
      return;
    }

    let endCheckInInput = null as ReturnType<typeof draftToActivityCheckInInput>;

    if (mode === 'completed') {
      endCheckInInput = draftToActivityCheckInInput(endCheckIn);
      if (!endCheckInInput) {
        setErrorMessage(
          'Select a fatigue level (1–10) or attach an existing ending check-in before logging.',
        );
        return;
      }

      if (
        startCheckInInput?.mode === 'existing' &&
        endCheckInInput.mode === 'existing' &&
        startCheckInInput.fatigueEntryId === endCheckInInput.fatigueEntryId
      ) {
        setErrorMessage('Starting and ending check-ins must be different entries.');
        return;
      }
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
          category: trimmedCategory,
          defaultDurationMinutes: autoDurationPreview.minutes ?? null,
        });
        templateIdToLink = createdTemplate.id;
      }

      if (mode === 'start') {
        const res = await startLog.mutateAsync({
          ...(templateIdToLink
            ? { activityTemplateId: templateIdToLink }
            : { activityName: trimmedName, kind }),
          category: trimmedCategory,
          ...(startCheckInInput ? { startFatigueCheckIn: startCheckInInput } : {}),
          notes: trimmedNotes,
        });
        resetForm();
        showToast({ message: `Started "${res.activity.activityName}"` });
      } else {
        const res = await createLog.mutateAsync({
          ...(templateIdToLink
            ? { activityTemplateId: templateIdToLink }
            : { activityName: trimmedName, kind }),
          activityName: trimmedName || undefined,
          kind,
          category: trimmedCategory,
          ...(startCheckInInput ? { startFatigueCheckIn: startCheckInInput } : {}),
          endFatigueCheckIn: endCheckInInput!,
          activityDate,
          ...(startedAtIso ? { startedAt: startedAtIso } : {}),
          ...(endedAtIso ? { endedAt: endedAtIso } : {}),
          ...(startedAtIso ? { timesAreEstimated } : {}),
          ...(timeOfDay ? { timeOfDay } : {}),
          notes: trimmedNotes,
        });
        resetForm();
        showToast({
          message: `${res.activity.activityName} logged`,
          undoLabel: 'Undo',
          onUndo: async () => {
            await deleteLog.mutateAsync(res.activity.id);
            for (const createdId of res.createdFatigueEntryIds) {
              await deleteFatigue.mutateAsync(createdId);
            }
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

  const kindMeta = ACTIVITY_KIND_META[kind];
  const busy = createTemplate.isPending || createLog.isPending || startLog.isPending;
  const checkInDate = mode === 'completed' ? activityDate : todayNz;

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

        {/* Expected Outcome Toggle */}
        <div className="space-y-1">
          <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            Expected outcome
          </span>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Expected outcome">
            {ACTIVITY_KIND_VALUES.map((option) => {
              const meta = ACTIVITY_KIND_META[option];
              const isSelected = kind === option;
              return (
                <button
                  key={option}
                  type="button"
                  data-testid={`activity-kind-${option}`}
                  aria-pressed={isSelected}
                  onClick={() => handleKindChange(option)}
                  className="rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: isSelected ? meta.soft : 'var(--bg-canvas)',
                    borderColor: isSelected ? meta.accent : 'var(--border-subtle)',
                    color: isSelected ? meta.accent : 'var(--text-secondary)',
                  }}
                >
                  {meta.badgeText}
                </button>
              );
            })}
          </div>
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
                return (
                  <button
                    key={template.id}
                    type="button"
                    data-testid={`activity-template-chip-${template.id}`}
                    aria-pressed={isSelected}
                    onClick={() => handlePickTemplate(template)}
                    className="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: isSelected ? kindMeta.soft : 'var(--bg-subtle)',
                      borderColor: isSelected ? kindMeta.accent : 'var(--border-subtle)',
                      color: isSelected ? kindMeta.accent : 'var(--text-primary)',
                    }}
                  >
                    {template.name}
                    {template.defaultDurationMinutes !== null && (
                      <span style={{ opacity: 0.75 }}> ({template.defaultDurationMinutes}m)</span>
                    )}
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

        {/* Optional Starting Fatigue Check-In (both Completed & Start modes) */}
        <ActivityCheckInPicker
          key={`start-${pickerResetKey}`}
          label="Starting fatigue check-in (optional)"
          required={false}
          collapsible
          date={checkInDate}
          value={startCheckIn}
          onChange={(next) => {
            setStartCheckIn(next);
            setErrorMessage(null);
          }}
          excludeFatigueEntryId={mode === 'completed' ? getSelectedExistingId(endCheckIn) : null}
          testIdPrefix="activity-start-checkin"
          compact
        />

        {/* Completed Mode: Mandatory Ending Check-In + Optional Details */}
        {mode === 'completed' ? (
          <>
            <ActivityCheckInPicker
              key={`end-${pickerResetKey}`}
              label="Ending fatigue check-in"
              required
              date={activityDate}
              value={endCheckIn}
              onChange={(next) => {
                setEndCheckIn(next);
                setErrorMessage(null);
              }}
              excludeFatigueEntryId={getSelectedExistingId(startCheckIn)}
              testIdPrefix="activity-end-checkin"
              compact
            />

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
                    <span style={{ color: 'var(--text-secondary)' }}>Start time (24h)</span>
                    <input
                      type="time"
                      aria-label="Activity start time"
                      value={startTime}
                      onChange={(e) => {
                        const next = e.target.value;
                        setStartTime(next);
                        if (!next) {
                          setTimesAreEstimated(false);
                        }
                      }}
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
                  <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      data-testid="quick-activity-auto-duration"
                      style={{
                        color: autoDurationPreview.error
                          ? 'var(--accent-crash)'
                          : 'var(--text-secondary)',
                      }}
                    >
                      {autoDurationPreview.error
                        ? autoDurationPreview.error
                        : autoDurationPreview.minutes !== null
                          ? `Auto-calculated duration: ${autoDurationPreview.minutes} min`
                          : 'Duration auto-calculates from start & end times'}
                    </span>
                    <label
                      className={`flex items-center gap-1.5 ${startTime ? 'cursor-pointer' : 'opacity-50'}`}
                    >
                      <input
                        type="checkbox"
                        data-testid="activity-times-estimated"
                        aria-label="Times are an estimate"
                        disabled={!startTime}
                        checked={timesAreEstimated}
                        onChange={(e) => setTimesAreEstimated(e.target.checked)}
                        className="h-3.5 w-3.5 rounded"
                      />
                      <span style={{ color: 'var(--text-secondary)' }}>Times are an estimate</span>
                    </label>
                  </div>
                  <label className="col-span-2 flex flex-col gap-1 text-xs">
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
              Records the start time now. You&apos;ll record or attach your ending fatigue check-in
              when you finish.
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
            backgroundColor: kind === 'neutral' ? 'var(--accent-primary)' : kindMeta.accent,
          }}
        >
          {busy ? 'Saving…' : mode === 'completed' ? 'Log Activity' : 'Start Activity'}
        </button>
      </div>
    </form>
  );
}
