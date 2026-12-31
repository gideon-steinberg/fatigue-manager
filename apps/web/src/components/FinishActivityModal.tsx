import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  computeDurationMinutes,
  getNzDateString,
  isoToNzDateAndTime,
  nzDateAndTimeToIso,
  type ActivityLog,
  type ActivityTemplate,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import { useDeleteActivityLog, useDeleteFatigueEntry, useFinishActivityLog } from '../api/hooks';
import {
  ActivityCheckInPicker,
  createEmptyNewCheckInDraft,
  createExistingCheckInDraft,
  createNoneCheckInDraft,
  draftToActivityCheckInInput,
  getSelectedExistingId,
  type CheckInDraft,
} from './ActivityCheckInPicker';
import { ACTIVITY_KIND_META } from './activityKindMeta';
import { useToast } from './ToastProvider';

interface FinishActivityModalProps {
  activity: ActivityLog;
  linkedTemplate?: ActivityTemplate;
  onClose: () => void;
}

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

function computeSameDayEndTime(dateStr: string, startTime: string, minutesToAdd: number): string {
  const startIso = nzDateAndTimeToIso(dateStr, startTime);
  const candidate = new Date(new Date(startIso).getTime() + minutesToAdd * 60_000);
  const parts = isoToNzDateAndTime(candidate);
  // Clamp strictly to 23:59 on the same New Zealand calendar day (no midnight crossing)
  return parts.date === dateStr ? parts.time : '23:59';
}

export function FinishActivityModal({
  activity,
  linkedTemplate,
  onClose,
}: FinishActivityModalProps) {
  const todayNz = getNzDateString();
  const initialStart = isoToNzDateAndTime(activity.startedAt ?? new Date().toISOString());
  const nowParts = isoToNzDateAndTime(new Date());

  const defaultEndTime = (() => {
    if (initialStart.date === nowParts.date) {
      return nowParts.time >= initialStart.time ? nowParts.time : initialStart.time;
    }
    if (linkedTemplate?.defaultDurationMinutes) {
      return computeSameDayEndTime(
        initialStart.date,
        initialStart.time,
        linkedTemplate.defaultDurationMinutes,
      );
    }
    return initialStart.time;
  })();

  const [activityDate, setActivityDate] = useState(initialStart.date);
  const [startTime, setStartTime] = useState(initialStart.time);
  const [endTime, setEndTime] = useState(defaultEndTime);
  const [timesAreEstimated, setTimesAreEstimated] = useState(activity.timesAreEstimated);
  const [startCheckIn, setStartCheckIn] = useState<CheckInDraft>(() =>
    activity.startFatigueEntryId
      ? createExistingCheckInDraft(activity.startFatigueEntryId)
      : createNoneCheckInDraft(),
  );
  const [endCheckIn, setEndCheckIn] = useState<CheckInDraft>(createEmptyNewCheckInDraft);
  const [category, setCategory] = useState(activity.category ?? '');
  const [notes, setNotes] = useState(activity.notes ?? '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const finishMutation = useFinishActivityLog();
  const deleteLog = useDeleteActivityLog();
  const deleteFatigue = useDeleteFatigueEntry();
  const { showToast } = useToast();

  const kindMeta = ACTIVITY_KIND_META[activity.kind];

  const isPotentiallyForgotten = useMemo(() => {
    if (!activity.startedAt) {
      return false;
    }
    const elapsedMs = Date.now() - new Date(activity.startedAt).getTime();
    return elapsedMs > SIX_HOURS_MS || initialStart.date < todayNz;
  }, [activity.startedAt, initialStart.date, todayNz]);

  const computedPreview = useMemo(() => {
    try {
      const startIso = nzDateAndTimeToIso(activityDate, startTime);
      const endIso = nzDateAndTimeToIso(activityDate, endTime);
      const minutes = computeDurationMinutes(startIso, endIso);
      return { startIso, endIso, minutes, error: null as string | null };
    } catch {
      return {
        startIso: null,
        endIso: null,
        minutes: null,
        error: 'End time must be at or after start time on the same day.',
      };
    }
  }, [activityDate, startTime, endTime]);

  const handleUseTypicalDuration = () => {
    if (!linkedTemplate?.defaultDurationMinutes) {
      return;
    }
    try {
      const clampedEnd = computeSameDayEndTime(
        activityDate,
        startTime,
        linkedTemplate.defaultDurationMinutes,
      );
      setEndTime(clampedEnd);
      setErrorMessage(null);
    } catch {
      // Ignore if start input is temporarily incomplete
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const endCheckInInput = draftToActivityCheckInInput(endCheckIn);
    if (!endCheckInInput) {
      setErrorMessage('Select a fatigue level (1–10) or attach an existing ending check-in.');
      return;
    }

    const startCheckInInput = draftToActivityCheckInInput(startCheckIn);
    if (startCheckIn.mode !== 'none' && !startCheckInInput) {
      setErrorMessage('Complete the starting fatigue check-in or switch it to None.');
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

    if (!computedPreview.startIso || !computedPreview.endIso) {
      setErrorMessage(computedPreview.error ?? 'Check start and end times.');
      return;
    }

    // Determine whether startFatigueCheckIn should be sent (unchanged / cleared / updated)
    let startPatch:
      | { startFatigueCheckIn: null }
      | { startFatigueCheckIn: NonNullable<typeof startCheckInInput> }
      | Record<string, never> = {};
    if (startCheckIn.mode === 'none') {
      if (activity.startFatigueEntryId !== null) {
        startPatch = { startFatigueCheckIn: null };
      }
    } else if (
      startCheckInInput &&
      !(
        startCheckInInput.mode === 'existing' &&
        startCheckInInput.fatigueEntryId === activity.startFatigueEntryId
      )
    ) {
      startPatch = { startFatigueCheckIn: startCheckInInput };
    }

    setErrorMessage(null);
    try {
      const res = await finishMutation.mutateAsync({
        id: activity.id,
        input: {
          ...startPatch,
          endFatigueCheckIn: endCheckInInput,
          activityDate,
          startedAt: computedPreview.startIso,
          endedAt: computedPreview.endIso,
          timesAreEstimated,
          category: category.trim().length > 0 ? category.trim() : null,
          notes: notes.trim().length > 0 ? notes.trim() : null,
        },
      });

      showToast({
        message: `${res.activity.activityName} finished`,
        undoLabel: 'Undo',
        onUndo: async () => {
          await deleteLog.mutateAsync(res.activity.id);
          for (const createdId of res.createdFatigueEntryIds) {
            await deleteFatigue.mutateAsync(createdId);
          }
        },
      });
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Could not finish activity.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="finish-activity-heading"
      data-testid="finish-activity-modal"
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-6 shadow-xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="finish-activity-heading" className="text-lg font-semibold">
              Finish Activity
            </h3>
            <div className="mt-1 flex items-center gap-2 text-sm">
              <span
                className="rounded px-2 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor: kindMeta.soft,
                  color: kindMeta.accent,
                }}
              >
                {kindMeta.badgeText}
              </span>
              <span className="font-medium">{activity.activityName}</span>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close finish modal"
            onClick={onClose}
            className="rounded-lg p-1 hover:opacity-75"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {isPotentiallyForgotten && (
          <div
            data-testid="forgotten-activity-cue"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--fatigue-mid-soft)',
              borderColor: 'var(--fatigue-mid)',
              color: 'var(--fatigue-mid)',
            }}
          >
            <span>Started earlier — double-check end time.</span>
            {linkedTemplate?.defaultDurationMinutes && (
              <button
                type="button"
                data-testid="use-typical-duration-button"
                onClick={handleUseTypicalDuration}
                className="font-semibold underline underline-offset-2"
              >
                Use typical duration ({linkedTemplate.defaultDurationMinutes}m)
              </button>
            )}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <ActivityCheckInPicker
            label="Ending fatigue check-in"
            required
            date={activityDate}
            value={endCheckIn}
            onChange={(next) => {
              setEndCheckIn(next);
              setErrorMessage(null);
            }}
            excludeFatigueEntryId={getSelectedExistingId(startCheckIn)}
            testIdPrefix="finish-end-checkin"
            compact
          />

          <ActivityCheckInPicker
            label="Starting fatigue check-in (optional)"
            required={false}
            collapsible
            defaultOpen={Boolean(activity.startFatigueEntryId)}
            date={activityDate}
            value={startCheckIn}
            onChange={(next) => {
              setStartCheckIn(next);
              setErrorMessage(null);
            }}
            excludeFatigueEntryId={getSelectedExistingId(endCheckIn)}
            testIdPrefix="finish-start-checkin"
            compact
          />

          <div className="grid grid-cols-3 gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Activity date</span>
              <input
                type="date"
                aria-label="Activity date"
                value={activityDate}
                max={todayNz}
                onChange={(e) => e.target.value && setActivityDate(e.target.value)}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Start time (24h)</span>
              <input
                type="time"
                aria-label="Start time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>End time (24h)</span>
              <input
                type="time"
                aria-label="End time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-2 text-xs"
            style={{ backgroundColor: 'var(--bg-canvas)' }}
          >
            <span
              data-testid="finish-auto-duration"
              style={{
                color: computedPreview.error ? 'var(--accent-crash)' : 'var(--text-secondary)',
              }}
            >
              {computedPreview.minutes !== null
                ? `Auto-calculated duration: ${computedPreview.minutes} min`
                : (computedPreview.error ?? 'Check timestamps')}
            </span>

            <div className="flex items-center gap-3">
              {linkedTemplate?.defaultDurationMinutes && !isPotentiallyForgotten && (
                <button
                  type="button"
                  onClick={handleUseTypicalDuration}
                  className="font-medium underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Use {linkedTemplate.defaultDurationMinutes}m
                </button>
              )}
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  data-testid="finish-times-estimated"
                  aria-label="Times are an estimate"
                  checked={timesAreEstimated}
                  onChange={(e) => setTimesAreEstimated(e.target.checked)}
                  className="h-3.5 w-3.5 rounded"
                />
                <span style={{ color: 'var(--text-secondary)' }}>Times are an estimate</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Category (optional)</span>
              <input
                type="text"
                aria-label="Finish category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Physical, Errands"
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Notes (optional)</span>
              <input
                type="text"
                aria-label="Finish notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional context..."
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
          </div>

          {errorMessage && (
            <p
              role="alert"
              className="text-xs font-medium"
              style={{ color: 'var(--accent-crash)' }}
            >
              {errorMessage}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border px-4 py-2 text-sm font-medium"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="confirm-finish-activity"
              disabled={finishMutation.isPending}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              {finishMutation.isPending ? 'Saving…' : 'Save Finished Activity'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
