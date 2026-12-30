import { useState } from 'react';
import { ChevronDown, ChevronRight, Copy } from 'lucide-react';
import {
  addCalendarDays,
  formatDateShort,
  getNzDateString,
  type DailyFactorTemplate,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import {
  useCopyDailyContext,
  useCreateDailyContextEntry,
  useCreateDailyFactorTemplate,
  useDailyContextEntries,
  useDailyFactorTemplates,
  useDeleteDailyContextEntry,
} from '../api/hooks';
import { useToast } from './ToastProvider';

export function DailyContextQuickAdd() {
  const todayNz = getNzDateString();
  const [open, setOpen] = useState(false);
  const [selectedFactor, setSelectedFactor] = useState<DailyFactorTemplate | null>(null);
  const [label, setLabel] = useState('');
  const [saveAsFactor, setSaveAsFactor] = useState(false);
  const [notes, setNotes] = useState('');
  const [entryDate, setEntryDate] = useState(todayNz);
  const [dateOpen, setDateOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const sourceDate = addCalendarDays(entryDate, -1);

  const { data: factors = [] } = useDailyFactorTemplates();
  const { data: previousDayEntries = [] } = useDailyContextEntries(
    { from: sourceDate, to: sourceDate },
    { enabled: open },
  );

  const createFactor = useCreateDailyFactorTemplate();
  const createContext = useCreateDailyContextEntry();
  const deleteContext = useDeleteDailyContextEntry();
  const copyFromPrev = useCopyDailyContext();
  const { showToast } = useToast();

  const handleSelectFactor = (factor: DailyFactorTemplate) => {
    if (selectedFactor?.id === factor.id) {
      setSelectedFactor(null);
      setLabel('');
      return;
    }
    setSelectedFactor(factor);
    setLabel(factor.name);
    setSaveAsFactor(false);
    setErrorMessage(null);
  };

  const handleCopyFromYesterday = async () => {
    setErrorMessage(null);
    try {
      const result = await copyFromPrev.mutateAsync({
        sourceDate,
        targetDate: entryDate,
      });
      if (result.copied.length > 0) {
        const count = result.copied.length;
        showToast({
          message: `Copied ${count} factor${count === 1 ? '' : 's'} from yesterday`,
        });
      } else {
        showToast({ message: "Yesterday's factors are already logged" });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Could not copy factors from yesterday.',
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedLabel = label.trim();
    if (!selectedFactor && trimmedLabel.length === 0) {
      setErrorMessage('Pick a reusable factor or enter a label.');
      return;
    }

    try {
      let factorTemplateId: string | null = selectedFactor?.id ?? null;
      if (!selectedFactor && saveAsFactor) {
        const createdFactor = await createFactor.mutateAsync({ name: trimmedLabel });
        factorTemplateId = createdFactor.id;
      }

      const created = await createContext.mutateAsync({
        entryDate,
        ...(factorTemplateId ? { factorTemplateId } : {}),
        label: trimmedLabel || undefined,
        notes: notes.trim().length > 0 ? notes.trim() : null,
      });

      setSelectedFactor(null);
      setLabel('');
      setSaveAsFactor(false);
      setNotes('');
      setEntryDate(getNzDateString());
      setDateOpen(false);

      showToast({
        message: `"${created.label}" saved`,
        undoLabel: 'Undo',
        onUndo: async () => {
          await deleteContext.mutateAsync(created.id);
        },
      });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Could not save daily context.',
      );
    }
  };

  const previousLabelsPreview = Array.from(new Set(previousDayEntries.map((e) => e.label))).join(
    ', ',
  );
  const busy = createFactor.isPending || createContext.isPending;

  return (
    <div
      className="rounded-xl border"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <button
        type="button"
        data-testid="daily-context-toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left text-sm font-medium"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span>Add daily note / factor (e.g. illness, stress)</span>
        {open ? (
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {open && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          data-testid="daily-context-panel"
          className="space-y-4 border-t px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {previousDayEntries.length > 0 && (
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                data-testid="copy-yesterday-context-btn"
                disabled={copyFromPrev.isPending}
                onClick={() => void handleCopyFromYesterday()}
                className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent-context-soft)',
                  borderColor: 'var(--accent-context)',
                  color: 'var(--accent-context)',
                }}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy from yesterday: {previousLabelsPreview}</span>
              </button>
            </div>
          )}

          {factors.length > 0 && (
            <div className="flex flex-wrap gap-1.5" data-testid="daily-factor-chips">
              {factors.map((factor) => {
                const selected = selectedFactor?.id === factor.id;
                return (
                  <button
                    key={factor.id}
                    type="button"
                    data-testid={`daily-factor-chip-${factor.id}`}
                    aria-pressed={selected}
                    onClick={() => handleSelectFactor(factor)}
                    className="rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--accent-context-soft)' : 'var(--bg-subtle)',
                      borderColor: selected ? 'var(--accent-context)' : 'var(--border-subtle)',
                      color: selected ? 'var(--accent-context)' : 'var(--text-primary)',
                    }}
                  >
                    {factor.name}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <input
                type="text"
                aria-label="Daily context label"
                value={label}
                onChange={(e) => {
                  setLabel(e.target.value);
                  if (selectedFactor && e.target.value !== selectedFactor.name) {
                    setSelectedFactor(null);
                  }
                  setErrorMessage(null);
                }}
                placeholder="Factor or context label (e.g. Illness, High stress)..."
                maxLength={200}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              {!selectedFactor && label.trim().length > 0 && (
                <label
                  className="flex cursor-pointer items-center gap-2 text-xs"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <input
                    type="checkbox"
                    aria-label="Also save as reusable factor"
                    checked={saveAsFactor}
                    onChange={(e) => setSaveAsFactor(e.target.checked)}
                    className="h-3.5 w-3.5 rounded"
                  />
                  <span>Also save as reusable factor</span>
                </label>
              )}
            </div>

            <div>
              <input
                type="text"
                aria-label="Daily context notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional note (no rating needed)..."
                maxLength={2000}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="daily-context-date-toggle"
                aria-expanded={dateOpen}
                onClick={() => setDateOpen((d) => !d)}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>
                  {entryDate === todayNz ? 'Date: Today' : `Date: ${formatDateShort(entryDate)}`}
                </span>
                {dateOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {dateOpen && (
                <input
                  type="date"
                  aria-label="Daily context date"
                  value={entryDate}
                  max={todayNz}
                  onChange={(e) => e.target.value && setEntryDate(e.target.value)}
                  className="rounded-md border px-2 py-1 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              )}
            </div>

            <button
              type="submit"
              data-testid="submit-daily-context"
              disabled={busy}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-context)' }}
            >
              {busy ? 'Saving…' : 'Save Context'}
            </button>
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
        </form>
      )}
    </div>
  );
}
