import { useMemo, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import {
  ACTIVITY_KIND_VALUES,
  computeDurationMinutes,
  formatDateLong,
  getNzDateString,
  isoToNzDateAndTime,
  nzDateAndTimeToIso,
  type ActivityKind,
  type ActivityTemplate,
  type UpcomingEvent,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import { useConvertUpcomingEvent } from '../api/hooks';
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

interface ConvertEventModalProps {
  event: UpcomingEvent;
  linkedTemplate?: ActivityTemplate;
  onClose: () => void;
}

function computeSameDayEndTime(dateStr: string, startTime: string, minutesToAdd: number): string {
  const startIso = nzDateAndTimeToIso(dateStr, startTime);
  const candidate = new Date(new Date(startIso).getTime() + minutesToAdd * 60_000);
  const parts = isoToNzDateAndTime(candidate);
  return parts.date === dateStr ? parts.time : '23:59';
}

export function ConvertEventModal({ event, linkedTemplate, onClose }: ConvertEventModalProps) {
  const todayNz = getNzDateString();

  const [activityName, setActivityName] = useState(event.title);
  const [kind, setKind] = useState<ActivityKind>(event.kind);
  const [activityDate, setActivityDate] = useState(event.eventDate);
  const [startTime, setStartTime] = useState(event.startTime ?? '');
  const [endTime, setEndTime] = useState('');
  const [timesAreEstimated, setTimesAreEstimated] = useState(false);
  const [category, setCategory] = useState(linkedTemplate?.category ?? '');
  const [notes, setNotes] = useState(event.notes ?? '');
  const [startCheckIn, setStartCheckIn] = useState<CheckInDraft>(createNoneCheckInDraft);
  const [endCheckIn, setEndCheckIn] = useState<CheckInDraft>(createEmptyNewCheckInDraft);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const convertEvent = useConvertUpcomingEvent();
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

  const handleUseTypicalDuration = () => {
    if (!linkedTemplate?.defaultDurationMinutes || !startTime) {
      return;
    }
    try {
      setEndTime(
        computeSameDayEndTime(activityDate, startTime, linkedTemplate.defaultDurationMinutes),
      );
      setErrorMessage(null);
    } catch {
      // Ignore if start input is temporarily incomplete
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!activityName.trim()) {
      setErrorMessage('Activity name is required.');
      return;
    }

    const endInput = draftToActivityCheckInInput(endCheckIn);
    if (!endInput) {
      setErrorMessage('Select a fatigue level (1–10) or attach an existing ending check-in.');
      return;
    }

    const startInput = draftToActivityCheckInInput(startCheckIn);
    if (startCheckIn.mode !== 'none' && !startInput) {
      setErrorMessage('Complete the starting fatigue check-in or switch it to None.');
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

    try {
      const res = await convertEvent.mutateAsync({
        id: event.id,
        input: {
          activityDate,
          activityName: activityName.trim(),
          kind,
          category: category.trim() || null,
          startFatigueCheckIn: startInput ?? null,
          endFatigueCheckIn: endInput,
          startedAt: durationPreview.startIso,
          endedAt: durationPreview.endIso,
          timesAreEstimated: startTime ? timesAreEstimated : false,
          notes: notes.trim() || null,
        },
      });

      showToast({
        message: `Logged "${res.activity.activityName}" from event`,
      });
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Could not convert event.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="convert-event-heading"
      data-testid="convert-event-modal"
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
            <h3 id="convert-event-heading" className="text-lg font-semibold">
              Log Event as Activity
            </h3>
            <div
              className="mt-1 flex flex-wrap items-center gap-2 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium"
                style={{
                  backgroundColor: 'var(--accent-event-soft)',
                  color: 'var(--accent-event)',
                }}
              >
                <Calendar className="h-3 w-3" aria-hidden="true" />
                {formatDateLong(event.eventDate)}
                {event.startTime ? ` · ${event.startTime}` : ''}
              </span>
              <span>Duration is calculated automatically from same-day times.</span>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close convert event modal"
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
                aria-label="Converted activity name"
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

            <div className="col-span-2">
              <span className="mb-1.5 block text-xs" style={{ color: 'var(--text-secondary)' }}>
                Expected outcome
              </span>
              <div
                role="radiogroup"
                aria-label="Converted expected outcome"
                className="grid grid-cols-3 gap-2"
              >
                {ACTIVITY_KIND_VALUES.map((option) => {
                  const meta = ACTIVITY_KIND_META[option];
                  const selected = kind === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`convert-kind-${option}`}
                      onClick={() => setKind(option)}
                      className="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
                      style={{
                        backgroundColor: selected ? meta.soft : 'var(--bg-canvas)',
                        borderColor: selected ? meta.accent : 'var(--border-subtle)',
                        color: selected ? meta.accent : 'var(--text-secondary)',
                      }}
                    >
                      {meta.badgeText}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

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
            testIdPrefix="convert-end-checkin"
            compact
          />

          <ActivityCheckInPicker
            label="Starting fatigue check-in (optional)"
            required={false}
            collapsible
            defaultOpen={false}
            date={activityDate}
            value={startCheckIn}
            onChange={(next) => {
              setStartCheckIn(next);
              setErrorMessage(null);
            }}
            excludeFatigueEntryId={getSelectedExistingId(endCheckIn)}
            testIdPrefix="convert-start-checkin"
            compact
          />

          <div className="grid grid-cols-3 gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Activity date</span>
              <input
                type="date"
                aria-label="Converted activity date"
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
                aria-label="Converted start time"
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
              <span style={{ color: 'var(--text-secondary)' }}>End time (24h)</span>
              <input
                type="time"
                aria-label="Converted end time"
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
              data-testid="convert-auto-duration"
              style={{
                color: durationPreview.error ? 'var(--accent-error)' : 'var(--text-secondary)',
              }}
            >
              {durationPreview.error
                ? durationPreview.error
                : durationPreview.minutes !== null
                  ? `Auto-calculated duration: ${durationPreview.minutes} min`
                  : 'Add start and end times to auto-calculate duration'}
            </span>

            <div className="flex items-center gap-3">
              {linkedTemplate?.defaultDurationMinutes && startTime && (
                <button
                  type="button"
                  data-testid="convert-use-typical-duration"
                  onClick={handleUseTypicalDuration}
                  className="font-medium underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Use {linkedTemplate.defaultDurationMinutes}m
                </button>
              )}
              <label
                className={`flex items-center gap-1.5 ${startTime ? 'cursor-pointer' : 'opacity-50'}`}
              >
                <input
                  type="checkbox"
                  data-testid="convert-times-estimated"
                  aria-label="Times are an estimate"
                  disabled={!startTime}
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
                aria-label="Converted category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Social, Errands"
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
              <span style={{ color: 'var(--text-secondary)' }}>Notes (optional)</span>
              <input
                type="text"
                aria-label="Converted notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional context..."
                maxLength={2000}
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
              data-testid="convert-event-error"
              className="text-xs font-medium"
              style={{ color: 'var(--accent-error)' }}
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
              data-testid="confirm-convert-event"
              disabled={convertEvent.isPending}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              {convertEvent.isPending ? 'Saving…' : 'Log Activity'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
