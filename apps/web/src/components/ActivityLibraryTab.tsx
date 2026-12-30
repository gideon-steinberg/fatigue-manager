import { useState } from 'react';
import { Archive, Pencil, RotateCcw } from 'lucide-react';
import type { ActivityKind, ActivityTemplate } from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import {
  useActivityTemplates,
  useArchiveActivityTemplate,
  useCreateActivityTemplate,
  useRestoreActivityTemplate,
  useUpdateActivityTemplate,
} from '../api/hooks';
import { useToast } from './ToastProvider';

export function ActivityLibraryTab() {
  const [kindFilter, setKindFilter] = useState<ActivityKind | 'all'>('all');
  const [includeArchived, setIncludeArchived] = useState(false);

  // Create form state
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ActivityKind>('draining');
  const [defaultImpact, setDefaultImpact] = useState<string>('');
  const [category, setCategory] = useState('');
  const [defaultDuration, setDefaultDuration] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editKind, setEditKind] = useState<ActivityKind>('draining');
  const [editImpact, setEditImpact] = useState<string>('');
  const [editCategory, setEditCategory] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const { data: templates = [] } = useActivityTemplates({
    kind: kindFilter === 'all' ? undefined : kindFilter,
    includeArchived,
  });

  const createTemplate = useCreateActivityTemplate();
  const updateTemplate = useUpdateActivityTemplate();
  const archiveTemplate = useArchiveActivityTemplate();
  const restoreTemplate = useRestoreActivityTemplate();
  const { showToast } = useToast();

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setActionError(null);

    if (!name.trim()) {
      setFormError('Template name is required.');
      return;
    }

    const parsedImpact = defaultImpact !== '' ? Number(defaultImpact) : null;
    const parsedDuration = defaultDuration.trim() !== '' ? Number(defaultDuration.trim()) : null;

    if (parsedDuration !== null && (!Number.isInteger(parsedDuration) || parsedDuration < 1)) {
      setFormError('Default duration must be a positive whole number of minutes.');
      return;
    }

    try {
      await createTemplate.mutateAsync({
        name: name.trim(),
        kind,
        defaultImpact: parsedImpact,
        category: category.trim() || null,
        defaultDurationMinutes: parsedDuration,
        notes: notes.trim() || null,
      });
      setName('');
      setDefaultImpact('');
      setCategory('');
      setDefaultDuration('');
      setNotes('');
      showToast({ message: 'Activity template saved' });
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Could not create template.');
    }
  };

  const beginEdit = (t: ActivityTemplate) => {
    setEditingId(t.id);
    setEditName(t.name);
    setEditKind(t.kind);
    setEditImpact(t.defaultImpact !== null ? String(t.defaultImpact) : '');
    setEditCategory(t.category ?? '');
    setEditDuration(t.defaultDurationMinutes !== null ? String(t.defaultDurationMinutes) : '');
    setEditNotes(t.notes ?? '');
    setActionError(null);
  };

  const handleSaveEdit = async (id: string) => {
    setActionError(null);
    if (!editName.trim()) {
      setActionError('Template name is required.');
      return;
    }
    const parsedImpact = editImpact !== '' ? Number(editImpact) : null;
    const parsedDuration = editDuration.trim() !== '' ? Number(editDuration.trim()) : null;

    try {
      await updateTemplate.mutateAsync({
        id,
        input: {
          name: editName.trim(),
          kind: editKind,
          defaultImpact: parsedImpact,
          category: editCategory.trim() || null,
          defaultDurationMinutes: parsedDuration,
          notes: editNotes.trim() || null,
        },
      });
      setEditingId(null);
      showToast({ message: 'Activity template updated' });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Could not update template.');
    }
  };

  const handleArchive = async (t: ActivityTemplate) => {
    setActionError(null);
    try {
      await archiveTemplate.mutateAsync(t.id);
      showToast({ message: `Archived "${t.name}"` });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Could not archive template.');
    }
  };

  const handleRestore = async (t: ActivityTemplate) => {
    setActionError(null);
    try {
      await restoreTemplate.mutateAsync(t.id);
      showToast({ message: `Restored "${t.name}"` });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Could not restore template.');
    }
  };

  return (
    <div className="space-y-6" data-testid="activity-library-tab">
      {/* Add Form */}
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
          New Activity Template
        </h3>

        <div className="grid grid-cols-3 gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Name *</span>
            <input
              type="text"
              aria-label="Template name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Grocery shopping"
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Polarity *</span>
            <select
              aria-label="Template polarity"
              value={kind}
              onChange={(e) => setKind(e.target.value as ActivityKind)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <option value="draining">Draining</option>
              <option value="restorative">Restorative</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Default impact (optional)</span>
            <select
              aria-label="Template default impact"
              value={defaultImpact}
              onChange={(e) => setDefaultImpact(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <option value="">None (ask when logging)</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Category (optional)</span>
            <input
              type="text"
              aria-label="Template category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Physical, Cognitive, Rest..."
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Typical duration (min, optional)</span>
            <input
              type="number"
              min={1}
              aria-label="Template default duration"
              value={defaultDuration}
              onChange={(e) => setDefaultDuration(e.target.value)}
              placeholder="e.g. 30"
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
              aria-label="Template notes"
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
            data-testid="activity-template-form-error"
            className="text-xs font-medium"
            style={{ color: 'var(--accent-crash)' }}
          >
            {formError}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            data-testid="create-activity-template-btn"
            disabled={createTemplate.isPending}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          >
            {createTemplate.isPending ? 'Adding…' : 'Add Template'}
          </button>
        </div>
      </form>

      {/* Filters & List */}
      <div
        className="rounded-xl border p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-xs">
            {(['all', 'draining', 'restorative'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setKindFilter(option)}
                className="rounded-md border px-2.5 py-1 font-medium capitalize"
                style={{
                  backgroundColor:
                    kindFilter === option ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
                  borderColor:
                    kindFilter === option ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  color: kindFilter === option ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                {option}
              </button>
            ))}
          </div>

          <label
            className="flex cursor-pointer items-center gap-2 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            <input
              type="checkbox"
              aria-label="Show archived activity templates"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
            />
            <span>Show archived</span>
          </label>
        </div>

        {actionError && (
          <p
            role="alert"
            data-testid="activity-template-action-error"
            className="mt-3 text-xs font-medium"
            style={{ color: 'var(--accent-crash)' }}
          >
            {actionError}
          </p>
        )}

        {templates.length === 0 ? (
          <p className="mt-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
            No activity templates yet. Add frequently repeated draining or restorative activities
            above.
          </p>
        ) : (
          <ul className="mt-4 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {templates.map((t) => {
              const isDraining = t.kind === 'draining';
              const isArchived = t.archivedAt !== null;
              const isEditing = editingId === t.id;

              return (
                <li
                  key={t.id}
                  data-testid={`activity-template-row-${t.id}`}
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
                          aria-label="Edit template name"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <select
                          aria-label="Edit template polarity"
                          value={editKind}
                          onChange={(e) => setEditKind(e.target.value as ActivityKind)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <option value="draining">Draining</option>
                          <option value="restorative">Restorative</option>
                        </select>
                        <select
                          aria-label="Edit template default impact"
                          value={editImpact}
                          onChange={(e) => setEditImpact(e.target.value)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <option value="">No default impact</option>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>
                              Impact {n}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          aria-label="Edit template category"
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
                          type="number"
                          min={1}
                          aria-label="Edit template duration"
                          value={editDuration}
                          onChange={(e) => setEditDuration(e.target.value)}
                          placeholder="Minutes"
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <input
                          type="text"
                          aria-label="Edit template notes"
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
                          onClick={() => void handleSaveEdit(t.id)}
                          className="rounded px-3 py-1 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--accent-primary)' }}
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
                          className="rounded-md px-2 py-0.5 text-xs font-semibold"
                          style={{
                            backgroundColor: isDraining
                              ? 'var(--accent-drain-soft)'
                              : 'var(--accent-restore-soft)',
                            color: isDraining ? 'var(--accent-drain)' : 'var(--accent-restore)',
                          }}
                        >
                          {isDraining ? '− Draining' : '+ Restorative'}
                        </span>
                        <span className="font-medium">{t.name}</span>
                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {t.defaultImpact !== null
                            ? `${isDraining ? 'Drain' : 'Recovery'} ${t.defaultImpact}`
                            : 'Impact unset'}
                          {t.defaultDurationMinutes !== null
                            ? ` · ${t.defaultDurationMinutes}m`
                            : ''}
                        </span>
                        {t.category && (
                          <span
                            className="rounded px-1.5 py-0.5 text-xs"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {t.category}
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
                          aria-label={`Edit ${t.name}`}
                          onClick={() => beginEdit(t)}
                          className="rounded p-1 hover:opacity-75"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isArchived ? (
                          <button
                            type="button"
                            aria-label={`Restore ${t.name}`}
                            onClick={() => void handleRestore(t)}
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
                            aria-label={`Archive ${t.name}`}
                            onClick={() => void handleArchive(t)}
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
