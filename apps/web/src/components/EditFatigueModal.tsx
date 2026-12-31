import { useState } from 'react';
import { X } from 'lucide-react';
import {
  getNzDateString,
  isoToNzDateAndTime,
  nzDateAndTimeToIso,
  type FatigueEntry,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import { useUpdateFatigueEntry } from '../api/hooks';
import { useToast } from './ToastProvider';

interface EditFatigueModalProps {
  entry: FatigueEntry;
  onClose: () => void;
  onSaved?: () => void;
}

export function EditFatigueModal({ entry, onClose, onSaved }: EditFatigueModalProps) {
  const todayNz = getNzDateString();
  const [entryDate, setEntryDate] = useState(entry.entryDate);
  const [occurredTime, setOccurredTime] = useState(() =>
    entry.occurredAt ? isoToNzDateAndTime(entry.occurredAt).time : '',
  );
  const [fatigueLevel, setFatigueLevel] = useState(entry.fatigueLevel);
  const [notes, setNotes] = useState(entry.notes ?? '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const updateFatigue = useUpdateFatigueEntry();
  const { showToast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    let occurredAt: string | null = null;
    if (occurredTime) {
      try {
        occurredAt = nzDateAndTimeToIso(entryDate, occurredTime);
      } catch {
        setErrorMessage('Enter a valid 24-hour time (HH:mm) or leave blank.');
        return;
      }
    }

    try {
      await updateFatigue.mutateAsync({
        id: entry.id,
        input: {
          entryDate,
          occurredAt,
          fatigueLevel,
          notes: notes.trim() || null,
        },
      });
      showToast({ message: 'Check-in updated' });
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Could not update check-in.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-fatigue-heading"
      data-testid="edit-fatigue-modal"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 shadow-xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="edit-fatigue-heading" className="text-lg font-semibold">
              Edit Fatigue Check-In
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Updates immediately reflect on any linked activities.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close edit fatigue modal"
            onClick={onClose}
            className="rounded-lg p-1 hover:opacity-75"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>Date</span>
              <input
                type="date"
                aria-label="Edit fatigue date"
                value={entryDate}
                max={todayNz}
                onChange={(e) => e.target.value && setEntryDate(e.target.value)}
                className="rounded-md border px-2.5 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span className="flex items-center justify-between gap-1">
                <span style={{ color: 'var(--text-secondary)' }}>Time (24h NZ, optional)</span>
                {occurredTime && (
                  <button
                    type="button"
                    data-testid="clear-edit-fatigue-time"
                    aria-label="Clear fatigue time"
                    onClick={() => setOccurredTime('')}
                    className="text-[11px] font-medium underline hover:opacity-80"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Clear
                  </button>
                )}
              </span>
              <input
                type="time"
                aria-label="Edit fatigue time"
                value={occurredTime}
                onChange={(e) => setOccurredTime(e.target.value)}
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
            <span style={{ color: 'var(--text-secondary)' }}>Level (1–10)</span>
            <select
              aria-label="Edit fatigue level"
              value={fatigueLevel}
              onChange={(e) => setFatigueLevel(Number(e.target.value))}
              className="rounded-md border px-2.5 py-1.5 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Notes (optional)</span>
            <input
              type="text"
              aria-label="Edit fatigue notes"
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
              data-testid="save-edit-fatigue"
              disabled={updateFatigue.isPending}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              {updateFatigue.isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
