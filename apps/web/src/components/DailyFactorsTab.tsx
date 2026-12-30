import { useState } from 'react';
import { Archive, Pencil, RotateCcw } from 'lucide-react';
import type { DailyFactorTemplate } from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import {
  useArchiveDailyFactorTemplate,
  useCreateDailyFactorTemplate,
  useDailyFactorTemplates,
  useRestoreDailyFactorTemplate,
  useUpdateDailyFactorTemplate,
} from '../api/hooks';
import { useToast } from './ToastProvider';

export function DailyFactorsTab() {
  const [includeArchived, setIncludeArchived] = useState(false);

  // Create form
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Edit form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const { data: factors = [] } = useDailyFactorTemplates({ includeArchived });
  const createFactor = useCreateDailyFactorTemplate();
  const updateFactor = useUpdateDailyFactorTemplate();
  const archiveFactor = useArchiveDailyFactorTemplate();
  const restoreFactor = useRestoreDailyFactorTemplate();
  const { showToast } = useToast();

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setActionError(null);

    if (!name.trim()) {
      setFormError('Factor name is required.');
      return;
    }

    try {
      await createFactor.mutateAsync({
        name: name.trim(),
        category: category.trim() || null,
        notes: notes.trim() || null,
      });
      setName('');
      setCategory('');
      setNotes('');
      showToast({ message: 'Daily factor saved' });
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Could not create daily factor.');
    }
  };

  const beginEdit = (f: DailyFactorTemplate) => {
    setEditingId(f.id);
    setEditName(f.name);
    setEditCategory(f.category ?? '');
    setEditNotes(f.notes ?? '');
    setActionError(null);
  };

  const handleSaveEdit = async (id: string) => {
    setActionError(null);
    if (!editName.trim()) {
      setActionError('Factor name is required.');
      return;
    }
    try {
      await updateFactor.mutateAsync({
        id,
        input: {
          name: editName.trim(),
          category: editCategory.trim() || null,
          notes: editNotes.trim() || null,
        },
      });
      setEditingId(null);
      showToast({ message: 'Daily factor updated' });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Could not update factor.');
    }
  };

  const handleArchive = async (f: DailyFactorTemplate) => {
    setActionError(null);
    try {
      await archiveFactor.mutateAsync(f.id);
      showToast({ message: `Archived "${f.name}"` });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Could not archive factor.');
    }
  };

  const handleRestore = async (f: DailyFactorTemplate) => {
    setActionError(null);
    try {
      await restoreFactor.mutateAsync(f.id);
      showToast({ message: `Restored "${f.name}"` });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Could not restore factor.');
    }
  };

  return (
    <div className="space-y-6" data-testid="daily-factors-tab">
      <form
        onSubmit={(e) => void handleCreate(e)}
        className="space-y-4 rounded-xl border p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <h3
          className="text-xs font-semibold tracking-wide uppercase"
          style={{ color: 'var(--text-secondary)' }}
        >
          New Reusable Daily Factor
        </h3>

        <div className="grid grid-cols-3 gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Factor label *</span>
            <input
              type="text"
              aria-label="Factor name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Illness, High stress, Migraine"
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Category (optional)</span>
            <input
              type="text"
              aria-label="Factor category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Health, Stress, Environment..."
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Notes (optional)</span>
            <input
              type="text"
              aria-label="Factor notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional description..."
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </label>
        </div>

        {formError && (
          <p
            role="alert"
            data-testid="daily-factor-form-error"
            className="text-xs font-medium"
            style={{ color: 'var(--accent-crash)' }}
          >
            {formError}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            data-testid="create-daily-factor-btn"
            disabled={createFactor.isPending}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent-context)' }}
          >
            {createFactor.isPending ? 'Adding…' : 'Add Daily Factor'}
          </button>
        </div>
      </form>

      <div
        className="rounded-xl border p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center justify-between">
          <h3
            className="text-xs font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            Reusable Daily Factors
          </h3>
          <label
            className="flex cursor-pointer items-center gap-2 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            <input
              type="checkbox"
              aria-label="Show archived daily factors"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
            />
            <span>Show archived</span>
          </label>
        </div>

        {actionError && (
          <p
            role="alert"
            data-testid="daily-factor-action-error"
            className="mt-3 text-xs font-medium"
            style={{ color: 'var(--accent-crash)' }}
          >
            {actionError}
          </p>
        )}

        {factors.length === 0 ? (
          <p className="mt-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
            No reusable daily factors yet. Add common non-activity context labels like Illness or
            High stress above.
          </p>
        ) : (
          <ul className="mt-4 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {factors.map((f) => {
              const isArchived = f.archivedAt !== null;
              const isEditing = editingId === f.id;

              return (
                <li
                  key={f.id}
                  data-testid={`daily-factor-row-${f.id}`}
                  className="py-3 first:pt-0 last:pb-0"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {isEditing ? (
                    <div
                      className="space-y-2.5 rounded-lg border p-3"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          aria-label="Edit factor name"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <input
                          type="text"
                          aria-label="Edit factor category"
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value)}
                          placeholder="Category"
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <input
                          type="text"
                          aria-label="Edit factor notes"
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          placeholder="Notes"
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(f.id)}
                          className="rounded px-3 py-1 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--accent-context)' }}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="text-xs"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2.5 text-sm">
                        <span
                          className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-context-soft)',
                            color: 'var(--accent-context)',
                          }}
                        >
                          {f.name}
                        </span>
                        {f.category && (
                          <span
                            className="rounded px-1.5 py-0.5 text-xs"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {f.category}
                          </span>
                        )}
                        {f.notes && (
                          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {f.notes}
                          </span>
                        )}
                        {isArchived && (
                          <span
                            className="rounded px-1.5 py-0.5 text-xs font-medium"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            Archived
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Edit ${f.name}`}
                          onClick={() => beginEdit(f)}
                          className="rounded p-1 hover:opacity-75"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isArchived ? (
                          <button
                            type="button"
                            aria-label={`Restore ${f.name}`}
                            onClick={() => void handleRestore(f)}
                            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Restore</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Archive ${f.name}`}
                            onClick={() => void handleArchive(f)}
                            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <Archive className="h-3 w-3" aria-hidden="true" />
                            <span>Archive</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
