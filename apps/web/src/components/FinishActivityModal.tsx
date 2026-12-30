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
import { useFinishActivityLog } from '../api/hooks';
import { useToast } from './ToastProvider';

interface FinishActivityModalProps {
  activity: ActivityLog;
  linkedTemplate?: ActivityTemplate;
  onClose: () => void;
}

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

export function FinishActivityModal({
  activity,
  linkedTemplate,
  onClose,
}: FinishActivityModalProps) {
  const todayNz = getNzDateString();
  const initialStart = isoToNzDateAndTime(activity.startedAt ?? new Date().toISOString());
  const initialEnd = isoToNzDateAndTime(new Date());

  const [startDate, setStartDate] = useState(initialStart.date);
  const [startTime, setStartTime] = useState(initialStart.time);
  const [endDate, setEndDate] = useState(initialEnd.date);
  const [endTime, setEndTime] = useState(initialEnd.time);
  const [durationOverride, setDurationOverride] = useState('');
  const [impactLevel, setImpactLevel] = useState<number | null>(
    linkedTemplate?.defaultImpact ?? null,
  );
  const [category, setCategory] = useState(activity.category ?? '');
  const [notes, setNotes] = useState(activity.notes ?? '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const finishMutation = useFinishActivityLog();
  const { showToast } = useToast();

  const isDraining = activity.kind === 'draining';

  const isPotentiallyForgotten = useMemo(() => {
    if (!activity.startedAt) {
      return false;
    }
    const elapsedMs = Date.now() - new Date(activity.startedAt).getTime();
    return elapsedMs > SIX_HOURS_MS || initialStart.date < todayNz;
  }, [activity.startedAt, initialStart.date, todayNz]);

  const computedPreview = useMemo(() => {
    try {
      const startIso = nzDateAndTimeToIso(startDate, startTime);
      const endIso = nzDateAndTimeToIso(endDate, endTime);
      const minutes = computeDurationMinutes(startIso, endIso);
      return { startIso, endIso, minutes, error: null as string | null };
    } catch {
      return {
        startIso: null,
        endIso: null,
        minutes: null,
        error: 'End time must be at or after start time.',
      };
    }
  }, [startDate, startTime, endDate, endTime]);

  const handleUseTypicalDuration = () => {
    if (!linkedTemplate?.defaultDurationMinutes) {
      return;
    }
    try {
      const startIso = nzDateAndTimeToIso(startDate, startTime);
      const adjustedEnd = new Date(
        new Date(startIso).getTime() + linkedTemplate.defaultDurationMinutes * 60_000,
      );
      const parts = isoToNzDateAndTime(adjustedEnd);
      setEndDate(parts.date);
      setEndTime(parts.time);
      setDurationOverride('');
      setErrorMessage(null);
    } catch {
      // Ignore if start input is temporarily incomplete
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (impactLevel === null) {
      setErrorMessage(
        isDraining ? 'Select actual drain level (1–5).' : 'Select actual recovery level (1–5).',
      );
      return;
    }
    if (!computedPreview.startIso || !computedPreview.endIso) {
      setErrorMessage(computedPreview.error ?? 'Check start and end times.');
      return;
    }

    let parsedOverride: number | undefined;
    if (durationOverride.trim().length > 0) {
      const num = Number(durationOverride.trim());
      if (!Number.isInteger(num) || num < 1) {
        setErrorMessage('Duration override must be a positive whole number of minutes.');
        return;
      }
      parsedOverride = num;
    }

    setErrorMessage(null);
    try {
      await finishMutation.mutateAsync({
        id: activity.id,
        input: {
          impactLevel,
          startedAt: computedPreview.startIso,
          endedAt: computedPreview.endIso,
          ...(parsedOverride !== undefined ? { durationMinutes: parsedOverride } : {}),
          category: category.trim().length > 0 ? category.trim() : null,
          notes: notes.trim().length > 0 ? notes.trim() : null,
        },
      });

      showToast({ message: `${activity.activityName} finished` });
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
        className="w-full max-w-lg rounded-2xl border p-6 shadow-xl"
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
                  backgroundColor: isDraining
                    ? 'var(--accent-drain-soft)'
                    : 'var(--accent-restore-soft)',
                  color: isDraining ? 'var(--accent-drain)' : 'var(--accent-restore)',
                }}
              >
                {isDraining ? '− Draining' : '+ Restorative'}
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
          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <span
                className="text-xs font-semibold uppercase tracking-wide"
                style={{ color: 'var(--text-secondary)' }}
              >
                {isDraining ? 'Actual Drain (1–5)' : 'Actual Recovery (1–5)'}
              </span>
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {isDraining ? '1 mild → 5 extreme' : '1 light → 5 deep'}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2" role="group" aria-label="Actual impact level">
              {[1, 2, 3, 4, 5].map((level) => {
                const selected = impactLevel === level;
                const accent = isDraining ? 'var(--accent-drain)' : 'var(--accent-restore)';
                const soft = isDraining ? 'var(--accent-drain-soft)' : 'var(--accent-restore-soft)';
                return (
                  <button
                    key={level}
                    type="button"
                    data-testid={`finish-impact-${level}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setImpactLevel(level);
                      setErrorMessage(null);
                    }}
                    className="h-10 rounded-lg border text-sm font-semibold transition-all"
                    style={{
                      backgroundColor: selected ? soft : 'var(--bg-subtle)',
                      borderColor: selected ? accent : 'var(--border-subtle)',
                      color: selected ? accent : 'var(--text-primary)',
                    }}
                  >
                    {level}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Start date</span>
              <input
                type="date"
                aria-label="Start date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Start time (24h NZ)</span>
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
              <span style={{ color: 'var(--text-secondary)' }}>End date</span>
              <input
                type="date"
                aria-label="End date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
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
            className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-xs"
            style={{ backgroundColor: 'var(--bg-canvas)' }}
          >
            <span data-testid="finish-auto-duration" style={{ color: 'var(--text-secondary)' }}>
              {computedPreview.minutes !== null
                ? `Auto-calculated duration: ${computedPreview.minutes} min`
                : (computedPreview.error ?? 'Check timestamps')}
            </span>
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
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>
                Duration override (min, optional)
              </span>
              <input
                type="number"
                min={1}
                aria-label="Duration override (minutes)"
                value={durationOverride}
                onChange={(e) => setDurationOverride(e.target.value)}
                placeholder={
                  computedPreview.minutes !== null ? String(computedPreview.minutes) : ''
                }
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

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
          </div>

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
