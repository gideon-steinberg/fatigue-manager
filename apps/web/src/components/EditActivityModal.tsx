import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  ACTIVITY_KIND_VALUES,
  TIME_OF_DAY_VALUES,
  computeDurationMinutes,
  getNzDateString,
  isoToNzDateAndTime,
  nzDateAndTimeToIso,
  type ActivityKind,
  type ActivityLog,
  type TimeOfDay,
  type UpdateActivityLogInput,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import { useUpdateActivityLog } from '../api/hooks';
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

const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
};

interface EditActivityModalProps {
  activity: ActivityLog;
  onClose: () => void;
  onSaved?: () => void;
}

export function EditActivityModal({ activity, onClose, onSaved }: EditActivityModalProps) {
  const todayNz = getNzDateString();
  const initialStartTime = activity.startedAt ? isoToNzDateAndTime(activity.startedAt).time : '';
  const initialEndTime = activity.endedAt ? isoToNzDateAndTime(activity.endedAt).time : '';

  const [activityName, setActivityName] = useState(activity.activityName);
  const [kind, setKind] = useState<ActivityKind>(activity.kind);
  const [activityDate, setActivityDate] = useState(activity.activityDate);
  const [category, setCategory] = useState(activity.category ?? '');
  const [startTime, setStartTime] = useState(initialStartTime);
  const [endTime, setEndTime] = useState(initialEndTime);
  const [timesAreEstimated, setTimesAreEstimated] = useState(activity.timesAreEstimated);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay | ''>(activity.timeOfDay ?? '');
  const [notes, setNotes] = useState(activity.notes ?? '');
  const [startCheckIn, setStartCheckIn] = useState<CheckInDraft>(() =>
    activity.startFatigueEntryId
      ? createExistingCheckInDraft(activity.startFatigueEntryId)
      : createNoneCheckInDraft(),
  );
  const [endCheckIn, setEndCheckIn] = useState<CheckInDraft>(() =>
    activity.endFatigueEntryId
      ? createExistingCheckInDraft(activity.endFatigueEntryId)
      : createEmptyNewCheckInDraft(),
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const updateActivity = useUpdateActivityLog();
  const { showToast } = useToast();

  const durationPreview = useMemo(() => {
    if (!startTime && !endTime) {
      return { startIso: null, endIso: null, minutes: null, error: null as string | null };
    }
    if (endTime && !startTime) {
      return {
        startIso: null,
        endIso: null,
        minutes: null,
        error: 'Enter a start time when setting an end time.',
      };
    }
    try {
      const startIso = nzDateAndTimeToIso(activityDate, startTime);
      if (!endTime) {
        return { startIso, endIso: null, minutes: null, error: null };
      }
      const endIso = nzDateAndTimeToIso(activityDate, endTime);
      const minutes = computeDurationMinutes(startIso, endIso);
      return { startIso, endIso, minutes, error: null };
    } catch {
      return {
        startIso: null,
        endIso: null,
        minutes: null,
        error: 'End time must be at or after start time on the same day.',
      };
    }
  }, [activityDate, startTime, endTime]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!activityName.trim()) {
      setErrorMessage('Activity name is required.');
      return;
    }

    const startInput = draftToActivityCheckInInput(startCheckIn);
    if (startCheckIn.mode !== 'none' && !startInput) {
      setErrorMessage('Finish selecting the starting check-in or switch it to None.');
      return;
    }

    const endInput = draftToActivityCheckInInput(endCheckIn);
    if (!endInput) {
      setErrorMessage('Select or attach an ending fatigue check-in (1–10).');
      return;
    }

    if (
      startInput?.mode === 'existing' &&
      endInput.mode === 'existing' &&
      startInput.fatigueEntryId === endInput.fatigueEntryId
    ) {
      setErrorMessage('Starting and ending check-ins must be different entries.');
      return;
    }

    if (durationPreview.error) {
      setErrorMessage(durationPreview.error);
      return;
    }

    const hadInitialTimes = Boolean(activity.startedAt || activity.endedAt);
    const hasFormTimes = Boolean(startTime || endTime);

    const input: UpdateActivityLogInput = {
      activityDate,
      activityName: activityName.trim(),
      kind,
      category: category.trim() || null,
      timeOfDay: timeOfDay === '' ? null : timeOfDay,
      notes: notes.trim() || null,
    };

    if (hasFormTimes) {
      input.startedAt = durationPreview.startIso;
      input.endedAt = durationPreview.endIso;
      input.timesAreEstimated = timesAreEstimated;
    } else if (hadInitialTimes) {
      input.startedAt = null;
      input.endedAt = null;
      input.timesAreEstimated = false;
    }

    if (startCheckIn.mode === 'none') {
      if (activity.startFatigueEntryId !== null) {
        input.startFatigueCheckIn = null;
      }
    } else if (
      startInput &&
      !(
        startInput.mode === 'existing' && startInput.fatigueEntryId === activity.startFatigueEntryId
      )
    ) {
      input.startFatigueCheckIn = startInput;
    }

    if (!(endInput.mode === 'existing' && endInput.fatigueEntryId === activity.endFatigueEntryId)) {
      input.endFatigueCheckIn = endInput;
    }

    try {
      await updateActivity.mutateAsync({ id: activity.id, input });
      showToast({ message: 'Activity updated' });
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Could not update activity.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-activity-heading"
      data-testid="edit-activity-modal"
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
            <h3 id="edit-activity-heading" className="text-lg font-semibold">
              Edit Activity
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Duration is calculated automatically from same-day start and end times.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close edit activity modal"
            onClick={onClose}
            className="rounded-lg p-1 hover:opacity-75"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Activity name</span>
              <input
                type="text"
                aria-label="Edit activity name"
                value={activityName}
                onChange={(e) => setActivityName(e.target.value)}
                maxLength={200}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Expected outcome</span>
              <select
                aria-label="Edit activity expected outcome"
                value={kind}
                onChange={(e) => setKind(e.target.value as ActivityKind)}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {ACTIVITY_KIND_VALUES.map((option) => (
                  <option key={option} value={option}>
                    {ACTIVITY_KIND_META[option].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Category (optional)</span>
              <input
                type="text"
                aria-label="Edit activity category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Physical, Cognitive..."
                maxLength={100}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Date</span>
              <input
                type="date"
                aria-label="Edit activity date"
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
              <span style={{ color: 'var(--text-secondary)' }}>Time of day</span>
              <select
                aria-label="Edit activity time of day"
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay | '')}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="">Auto / none</option>
                {TIME_OF_DAY_VALUES.map((tod) => (
                  <option key={tod} value={tod}>
                    {TIME_OF_DAY_LABELS[tod]}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Start time (24h NZ)</span>
              <input
                type="time"
                aria-label="Edit activity start time"
                value={startTime}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartTime(next);
                  if (!next) {
                    setTimesAreEstimated(false);
                  }
                }}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>End time (24h NZ)</span>
              <input
                type="time"
                aria-label="Edit activity end time"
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
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
            style={{ backgroundColor: 'var(--bg-canvas)' }}
          >
            <span
              data-testid="edit-activity-auto-duration"
              style={{
                color: durationPreview.error ? 'var(--accent-crash)' : 'var(--text-secondary)',
              }}
            >
              {durationPreview.error
                ? durationPreview.error
                : durationPreview.minutes !== null
                  ? `Auto-calculated duration: ${durationPreview.minutes} min`
                  : 'Add start and end times to auto-calculate duration'}
            </span>
            <label
              className={`flex items-center gap-1.5 text-xs ${startTime ? 'cursor-pointer' : 'opacity-50'}`}
            >
              <input
                type="checkbox"
                data-testid="edit-activity-times-estimated"
                aria-label="Times are an estimate"
                disabled={!startTime}
                checked={timesAreEstimated}
                onChange={(e) => setTimesAreEstimated(e.target.checked)}
                className="h-3.5 w-3.5 rounded"
              />
              <span>Times are an estimate</span>
            </label>
          </div>

          <div className="space-y-2.5">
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
              testIdPrefix="edit-activity-start-checkin"
              compact
            />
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
              testIdPrefix="edit-activity-end-checkin"
              compact
            />
          </div>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Notes (optional)</span>
            <input
              type="text"
              aria-label="Edit activity notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note..."
              maxLength={2000}
              className="rounded-md border px-2.5 py-1.5 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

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
              data-testid="save-edit-activity"
              disabled={updateActivity.isPending}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              {updateActivity.isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
