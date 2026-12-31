import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  formatDateShort,
  formatTime24h,
  getNzDateString,
  type ActivityCheckInInput,
  type FatigueEntry,
  type TimeOfDay,
} from '@fatigue/shared';
import { useFatigueEntries } from '../api/hooks';
import { getFatigueBadgeColors } from './activityKindMeta';

export type CheckInDraft =
  | { mode: 'none' }
  | { mode: 'new'; fatigueLevel: number | null; isCrashFlare: boolean; notes: string }
  | { mode: 'existing'; fatigueEntryId: string | null };

export function createEmptyNewCheckInDraft(): CheckInDraft {
  return { mode: 'new', fatigueLevel: null, isCrashFlare: false, notes: '' };
}

export function createNoneCheckInDraft(): CheckInDraft {
  return { mode: 'none' };
}

export function createExistingCheckInDraft(fatigueEntryId: string | null = null): CheckInDraft {
  return { mode: 'existing', fatigueEntryId };
}

export function draftToActivityCheckInInput(draft: CheckInDraft): ActivityCheckInInput | null {
  if (draft.mode === 'none') {
    return null;
  }
  if (draft.mode === 'existing') {
    if (!draft.fatigueEntryId) {
      return null;
    }
    return { mode: 'existing', fatigueEntryId: draft.fatigueEntryId };
  }
  if (draft.fatigueLevel === null) {
    return null;
  }
  return {
    mode: 'new',
    fatigueLevel: draft.fatigueLevel,
    isCrashFlare: draft.isCrashFlare,
    notes: draft.notes.trim().length > 0 ? draft.notes.trim() : null,
  };
}

export function getSelectedExistingId(draft: CheckInDraft): string | null {
  return draft.mode === 'existing' ? draft.fatigueEntryId : null;
}

const TIME_OF_DAY_SHORT: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
};

function getEntryDisplayTime(entry: FatigueEntry): string {
  const recordedDate = getNzDateString(new Date(entry.recordedAt));
  return recordedDate === entry.entryDate
    ? `${formatTime24h(entry.recordedAt)} · ${TIME_OF_DAY_SHORT[entry.timeOfDay]}`
    : TIME_OF_DAY_SHORT[entry.timeOfDay];
}

interface ActivityCheckInPickerProps {
  label: string;
  required: boolean;
  date: string;
  value: CheckInDraft;
  onChange: (next: CheckInDraft) => void;
  testIdPrefix: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  excludeFatigueEntryId?: string | null;
  compact?: boolean;
}

export function ActivityCheckInPicker({
  label,
  required,
  date,
  value,
  onChange,
  testIdPrefix,
  collapsible = false,
  defaultOpen = false,
  excludeFatigueEntryId = null,
  compact = false,
}: ActivityCheckInPickerProps) {
  const [open, setOpen] = useState(!collapsible || defaultOpen);
  const { data: dayEntries = [] } = useFatigueEntries(
    { from: date, to: date },
    { enabled: open || value.mode === 'existing' },
  );

  const selectedExistingEntry =
    value.mode === 'existing' && value.fatigueEntryId
      ? (dayEntries.find((e) => e.id === value.fatigueEntryId) ?? null)
      : null;

  const summaryText = (() => {
    if (value.mode === 'none') {
      return 'None';
    }
    if (value.mode === 'new') {
      return value.fatigueLevel !== null
        ? `New · Fatigue ${value.fatigueLevel}`
        : 'New (pick 1–10)';
    }
    if (selectedExistingEntry) {
      return `Existing · Fatigue ${selectedExistingEntry.fatigueLevel}`;
    }
    return value.fatigueEntryId ? 'Existing check-in selected' : 'Existing (choose)';
  })();

  const handleSelectMode = (nextMode: 'none' | 'new' | 'existing') => {
    if (nextMode === 'none') {
      onChange({ mode: 'none' });
      return;
    }
    if (nextMode === 'new') {
      if (value.mode !== 'new') {
        onChange(createEmptyNewCheckInDraft());
      }
      return;
    }
    if (value.mode !== 'existing') {
      onChange(createExistingCheckInDraft(null));
    }
  };

  return (
    <div
      data-testid={`${testIdPrefix}-container`}
      className="rounded-lg border"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {collapsible ? (
        <button
          type="button"
          data-testid={`${testIdPrefix}-toggle`}
          aria-expanded={open}
          onClick={() => {
            const nextOpen = !open;
            setOpen(nextOpen);
            if (nextOpen && value.mode === 'none') {
              onChange(createEmptyNewCheckInDraft());
            }
          }}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span className="flex items-center gap-1.5">
            {open ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              {label}
            </span>
          </span>
          <span
            className="rounded px-1.5 py-0.5 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {summaryText}
          </span>
        </button>
      ) : (
        <div className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-1 text-xs">
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {label}
            {required && (
              <span className="ml-1 font-normal" style={{ color: 'var(--text-secondary)' }}>
                (required)
              </span>
            )}
          </span>
          <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            1 fresh → 10 exhausted
          </span>
        </div>
      )}

      {open && (
        <div className={compact ? 'space-y-2.5 px-3 pb-3 pt-1' : 'space-y-3 px-3 pb-3 pt-1.5'}>
          {/* Mode selector */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {!required && (
              <button
                type="button"
                data-testid={`${testIdPrefix}-mode-none`}
                aria-pressed={value.mode === 'none'}
                onClick={() => handleSelectMode('none')}
                className="rounded-md border px-2 py-1 font-medium transition-colors"
                style={{
                  backgroundColor:
                    value.mode === 'none' ? 'var(--accent-primary-soft)' : 'var(--bg-surface)',
                  borderColor:
                    value.mode === 'none' ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  color: value.mode === 'none' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                None
              </button>
            )}
            <button
              type="button"
              data-testid={`${testIdPrefix}-mode-new`}
              aria-pressed={value.mode === 'new'}
              onClick={() => handleSelectMode('new')}
              className="rounded-md border px-2 py-1 font-medium transition-colors"
              style={{
                backgroundColor:
                  value.mode === 'new' ? 'var(--accent-primary-soft)' : 'var(--bg-surface)',
                borderColor:
                  value.mode === 'new' ? 'var(--accent-primary)' : 'var(--border-subtle)',
                color: value.mode === 'new' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              }}
            >
              New 1–10
            </button>
            <button
              type="button"
              data-testid={`${testIdPrefix}-mode-existing`}
              aria-pressed={value.mode === 'existing'}
              onClick={() => handleSelectMode('existing')}
              className="rounded-md border px-2 py-1 font-medium transition-colors"
              style={{
                backgroundColor:
                  value.mode === 'existing' ? 'var(--accent-primary-soft)' : 'var(--bg-surface)',
                borderColor:
                  value.mode === 'existing' ? 'var(--accent-primary)' : 'var(--border-subtle)',
                color:
                  value.mode === 'existing' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              }}
            >
              Use existing ({dayEntries.length})
            </button>
          </div>

          {/* New 1-10 mode */}
          {value.mode === 'new' && (
            <div className="space-y-2.5">
              <div
                className="grid grid-cols-5 gap-1.5"
                role="group"
                aria-label={`${label} fatigue level 1 to 10`}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((level) => {
                  const selected = value.fatigueLevel === level;
                  const colors = getFatigueBadgeColors(level);
                  return (
                    <button
                      key={level}
                      type="button"
                      data-testid={`${testIdPrefix}-level-${level}`}
                      aria-pressed={selected}
                      onClick={() =>
                        onChange({
                          ...value,
                          fatigueLevel: level,
                        })
                      }
                      className="h-9 rounded-md border text-xs font-semibold transition-all"
                      style={{
                        backgroundColor: selected ? colors.bg : 'var(--bg-surface)',
                        borderColor: selected ? colors.color : 'var(--border-subtle)',
                        color: selected ? colors.color : 'var(--text-primary)',
                      }}
                    >
                      {level}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    data-testid={`${testIdPrefix}-crash`}
                    aria-label={`${label} crash or PEM flare`}
                    checked={value.isCrashFlare}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        isCrashFlare: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 rounded"
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>Crash / PEM flare</span>
                </label>

                <input
                  type="text"
                  data-testid={`${testIdPrefix}-notes`}
                  aria-label={`${label} note`}
                  value={value.notes}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      notes: e.target.value,
                    })
                  }
                  placeholder="Optional check-in note..."
                  maxLength={2000}
                  className="min-w-[160px] flex-1 rounded-md border px-2.5 py-1 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          )}

          {/* Existing check-in picker mode */}
          {value.mode === 'existing' && (
            <div className="space-y-1.5">
              {dayEntries.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  No fatigue check-ins logged on {formatDateShort(date)} yet. Switch to{' '}
                  <button
                    type="button"
                    onClick={() => handleSelectMode('new')}
                    className="font-medium underline"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    New 1–10
                  </button>{' '}
                  to record one now.
                </p>
              ) : (
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
                  {dayEntries.map((entry) => {
                    const isSelected = value.fatigueEntryId === entry.id;
                    const isExcluded = excludeFatigueEntryId === entry.id;
                    const colors = getFatigueBadgeColors(entry.fatigueLevel);
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        disabled={isExcluded}
                        data-testid={`${testIdPrefix}-existing-${entry.id}`}
                        aria-pressed={isSelected}
                        onClick={() =>
                          onChange({
                            mode: 'existing',
                            fatigueEntryId: entry.id,
                          })
                        }
                        className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-45"
                        style={{
                          backgroundColor: isSelected
                            ? 'var(--accent-primary-soft)'
                            : 'var(--bg-surface)',
                          borderColor: isSelected
                            ? 'var(--accent-primary)'
                            : 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="rounded px-1.5 py-0.5 font-semibold"
                            style={{ backgroundColor: colors.bg, color: colors.color }}
                          >
                            Fatigue {entry.fatigueLevel}
                          </span>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {getEntryDisplayTime(entry)}
                          </span>
                          {entry.isCrashFlare && (
                            <span
                              className="rounded-full border px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'var(--accent-crash-soft)',
                                borderColor: 'var(--accent-crash)',
                                color: 'var(--accent-crash)',
                              }}
                            >
                              Crash
                            </span>
                          )}
                          {entry.notes && (
                            <span
                              className="max-w-[160px] truncate"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              — {entry.notes}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          {entry.linkedActivities.map((ref) => (
                            <span
                              key={`${ref.activityLogId}-${ref.role}`}
                              className="rounded px-1.5 py-0.5 text-[10px]"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {ref.role === 'start' ? 'Start' : 'End'} · {ref.activityName}
                            </span>
                          ))}
                          {isExcluded && (
                            <span
                              className="text-[10px] italic"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              (already selected)
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
