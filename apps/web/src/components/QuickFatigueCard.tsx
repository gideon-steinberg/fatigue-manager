import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  TIME_OF_DAY_VALUES,
  deriveTimeOfDay,
  formatDateShort,
  getNzDateString,
  nzDateAndTimeToIso,
  type TimeOfDay,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import { useCreateFatigueEntry, useDeleteFatigueEntry } from '../api/hooks';
import { useToast } from './ToastProvider';

const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
};

function getFatigueTone(level: number): { fg: string; bg: string } {
  if (level <= 3) {
    return { fg: 'var(--fatigue-low)', bg: 'var(--fatigue-low-soft)' };
  }
  if (level <= 6) {
    return { fg: 'var(--fatigue-mid)', bg: 'var(--fatigue-mid-soft)' };
  }
  return { fg: 'var(--fatigue-high)', bg: 'var(--fatigue-high-soft)' };
}

export function QuickFatigueCard() {
  const todayNz = getNzDateString();
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [isCrashFlare, setIsCrashFlare] = useState(false);
  const [notes, setNotes] = useState('');
  const [entryDate, setEntryDate] = useState(todayNz);
  const [occurredTime, setOccurredTime] = useState('');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>(() => deriveTimeOfDay());
  const [dateControlsOpen, setDateControlsOpen] = useState(false);
  const [dateControlsTouched, setDateControlsTouched] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const createFatigue = useCreateFatigueEntry();
  const deleteFatigue = useDeleteFatigueEntry();
  const { showToast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedLevel === null) {
      setErrorMessage('Select a fatigue level from 1 to 10.');
      return;
    }

    const now = new Date();
    const submitDate = dateControlsTouched ? entryDate : getNzDateString(now);
    const submitTimeOfDay = dateControlsTouched ? timeOfDay : deriveTimeOfDay(now);

    let occurredAt: string | undefined;
    if (occurredTime) {
      try {
        occurredAt = nzDateAndTimeToIso(submitDate, occurredTime);
      } catch {
        setErrorMessage('Enter a valid 24-hour time (HH:mm) or leave blank.');
        return;
      }
    }

    setErrorMessage(null);
    try {
      const created = await createFatigue.mutateAsync({
        fatigueLevel: selectedLevel,
        entryDate: submitDate,
        ...(occurredAt !== undefined ? { occurredAt } : {}),
        timeOfDay: submitTimeOfDay,
        isCrashFlare,
        notes: notes.trim().length > 0 ? notes.trim() : null,
      });

      const savedLevel = created.fatigueLevel;
      setSelectedLevel(null);
      setIsCrashFlare(false);
      setNotes('');
      setEntryDate(getNzDateString());
      setOccurredTime('');
      setTimeOfDay(deriveTimeOfDay());
      setDateControlsOpen(false);
      setDateControlsTouched(false);

      showToast({
        message: `Fatigue ${savedLevel} saved`,
        undoLabel: 'Undo',
        onUndo: async () => {
          await deleteFatigue.mutateAsync(created.id);
        },
      });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Could not save fatigue check-in.',
      );
    }
  };

  const dateLabel = entryDate === todayNz ? 'Today' : formatDateShort(entryDate);
  const dateSummary = occurredTime
    ? `Date: ${dateLabel} · ${occurredTime}`
    : `Date: ${dateLabel} · ${TIME_OF_DAY_LABELS[timeOfDay]}`;

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      data-testid="quick-fatigue-card"
      className="flex flex-col justify-between rounded-xl border p-6"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h3
            className="text-sm font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            Quick Fatigue Check-In
          </h3>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            1 fresh → 10 exhausted
          </span>
        </div>

        <div className="grid grid-cols-5 gap-2" role="group" aria-label="Fatigue level 1 to 10">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((level) => {
            const isSelected = selectedLevel === level;
            const tone = getFatigueTone(level);
            return (
              <button
                key={level}
                type="button"
                data-testid={`fatigue-level-${level}`}
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedLevel(level);
                  setErrorMessage(null);
                }}
                className="flex h-11 items-center justify-center rounded-lg border text-sm font-semibold transition-all"
                style={{
                  backgroundColor: isSelected ? tone.bg : 'var(--bg-subtle)',
                  borderColor: isSelected ? tone.fg : 'var(--border-subtle)',
                  color: isSelected ? tone.fg : 'var(--text-primary)',
                  boxShadow: isSelected ? `inset 0 0 0 1px ${tone.fg}` : undefined,
                }}
              >
                {level}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isCrashFlare}
              onChange={(e) => setIsCrashFlare(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent-crash)]"
            />
            <span
              className="font-medium"
              style={{ color: isCrashFlare ? 'var(--accent-crash)' : 'var(--text-primary)' }}
            >
              Crash / PEM flare
            </span>
          </label>

          <button
            type="button"
            data-testid="fatigue-date-toggle"
            aria-expanded={dateControlsOpen}
            onClick={() => setDateControlsOpen((open) => !open)}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:opacity-85"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <span>{dateSummary}</span>
            {dateControlsOpen ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {dateControlsOpen && (
          <div
            data-testid="fatigue-date-controls"
            className="grid grid-cols-3 gap-3 rounded-lg border p-3"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Check-in date</span>
              <input
                type="date"
                aria-label="Check-in date"
                value={entryDate}
                max={todayNz}
                onChange={(e) => {
                  if (e.target.value) {
                    setEntryDate(e.target.value);
                    setDateControlsTouched(true);
                  }
                }}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Time (optional)</span>
              <input
                type="time"
                aria-label="Check-in time"
                value={occurredTime}
                onChange={(e) => {
                  const next = e.target.value;
                  setOccurredTime(next);
                  setDateControlsTouched(true);
                  if (next) {
                    try {
                      const iso = nzDateAndTimeToIso(entryDate, next);
                      setTimeOfDay(deriveTimeOfDay(new Date(iso)));
                    } catch {
                      // Ignore while time input is incomplete
                    }
                  }
                }}
                className="rounded-md border px-2.5 py-1.5 text-sm"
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
                aria-label="Time of day"
                value={timeOfDay}
                onChange={(e) => {
                  setTimeOfDay(e.target.value as TimeOfDay);
                  setDateControlsTouched(true);
                }}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {TIME_OF_DAY_VALUES.map((tod) => (
                  <option key={tod} value={tod}>
                    {TIME_OF_DAY_LABELS[tod]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div>
          <input
            type="text"
            aria-label="Fatigue notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Note (optional)..."
            maxLength={2000}
            className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {errorMessage && (
          <p role="alert" className="text-xs font-medium" style={{ color: 'var(--accent-crash)' }}>
            {errorMessage}
          </p>
        )}
      </div>

      <div className="mt-5 flex justify-end">
        <button
          type="submit"
          data-testid="submit-fatigue-entry"
          disabled={selectedLevel === null || createFatigue.isPending}
          className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        >
          {createFatigue.isPending ? 'Saving…' : 'Save Entry'}
        </button>
      </div>
    </form>
  );
}
