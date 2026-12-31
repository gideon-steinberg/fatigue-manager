import { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Pencil, Trash2 } from 'lucide-react';
import {
  ACTIVITY_KIND_VALUES,
  formatDateHeader,
  formatDateShort,
  getNzDateString,
  type ActivityKind,
  type ActivityTemplate,
  type EventStatus,
  type UpcomingEvent,
} from '@fatigue/shared';
import { ApiClientError } from '../api/client';
import {
  useActivityTemplates,
  useCreateUpcomingEvent,
  useDeleteUpcomingEvent,
  usePendingConversionEvents,
  useUpcomingEvents,
  useUpdateUpcomingEvent,
} from '../api/hooks';
import { ACTIVITY_KIND_META } from './activityKindMeta';
import { ConvertEventModal } from './ConvertEventModal';
import { useToast } from './ToastProvider';

type StatusFilter = EventStatus | 'all';

const STATUS_FILTER_OPTIONS: readonly { id: StatusFilter; label: string }[] = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'all', label: 'All' },
  { id: 'converted', label: 'Converted' },
  { id: 'completed_without_log', label: "Didn't log" },
  { id: 'cancelled', label: 'Cancelled' },
];

const STATUS_BADGE_LABELS: Record<EventStatus, string> = {
  upcoming: 'Upcoming',
  converted: 'Converted',
  completed_without_log: "Didn't log",
  cancelled: 'Cancelled',
};

export function UpcomingEventsTab() {
  const todayNz = getNzDateString();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('upcoming');

  // Create form state
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState(todayNz);
  const [startTime, setStartTime] = useState('');
  const [kind, setKind] = useState<ActivityKind>('draining');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editStartTime, setEditStartTime] = useState('');
  const [editKind, setEditKind] = useState<ActivityKind>('draining');
  const [editNotes, setEditNotes] = useState('');

  // Conversion modal state
  const [convertingEvent, setConvertingEvent] = useState<UpcomingEvent | null>(null);

  const { data: events = [] } = useUpcomingEvents(
    statusFilter === 'all' ? undefined : { status: statusFilter },
  );
  const { data: pendingEvents = [] } = usePendingConversionEvents();
  const { data: activeTemplates = [] } = useActivityTemplates();
  const { data: allTemplates = [] } = useActivityTemplates({ includeArchived: true });

  const createEvent = useCreateUpcomingEvent();
  const updateEvent = useUpdateUpcomingEvent();
  const deleteEvent = useDeleteUpcomingEvent();
  const { showToast } = useToast();

  const templateById = useMemo(() => {
    const map = new Map<string, ActivityTemplate>();
    for (const tmpl of allTemplates) {
      map.set(tmpl.id, tmpl);
    }
    return map;
  }, [allTemplates]);

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (!templateId) {
      return;
    }
    const found = templateById.get(templateId);
    if (found) {
      setTitle(found.name);
      setKind(found.kind);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setActionError(null);

    if (!title.trim()) {
      setFormError('Event title is required.');
      return;
    }
    if (!eventDate) {
      setFormError('Event date is required.');
      return;
    }

    try {
      await createEvent.mutateAsync({
        title: title.trim(),
        eventDate,
        startTime: startTime || null,
        kind,
        activityTemplateId: selectedTemplateId || null,
        notes: notes.trim() || null,
      });
      setTitle('');
      setStartTime('');
      setNotes('');
      setSelectedTemplateId('');
      showToast({ message: 'Upcoming event saved' });
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Could not create event.');
    }
  };

  const beginEdit = (ev: UpcomingEvent) => {
    setEditingId(ev.id);
    setEditTitle(ev.title);
    setEditEventDate(ev.eventDate);
    setEditStartTime(ev.startTime ?? '');
    setEditKind(ev.kind);
    setEditNotes(ev.notes ?? '');
    setActionError(null);
  };

  const handleSaveEdit = async (id: string) => {
    setActionError(null);
    if (!editTitle.trim()) {
      setActionError('Event title is required.');
      return;
    }
    if (!editEventDate) {
      setActionError('Event date is required.');
      return;
    }

    try {
      await updateEvent.mutateAsync({
        id,
        input: {
          title: editTitle.trim(),
          eventDate: editEventDate,
          startTime: editStartTime || null,
          kind: editKind,
          notes: editNotes.trim() || null,
        },
      });
      setEditingId(null);
      showToast({ message: 'Event updated' });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Could not update event.');
    }
  };

  const handleSetStatus = async (
    ev: UpcomingEvent,
    nextStatus: 'completed_without_log' | 'cancelled',
  ) => {
    setActionError(null);
    try {
      await updateEvent.mutateAsync({
        id: ev.id,
        input: { status: nextStatus },
      });
      showToast({
        message:
          nextStatus === 'cancelled'
            ? `Marked "${ev.title}" as cancelled`
            : `Dismissed "${ev.title}" without logging`,
      });
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : 'Could not update event status.',
      );
    }
  };

  const handleDelete = async (ev: UpcomingEvent) => {
    setActionError(null);
    try {
      await deleteEvent.mutateAsync(ev.id);
      showToast({ message: `Deleted "${ev.title}"` });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Could not delete event.');
    }
  };

  return (
    <div className="space-y-6" data-testid="upcoming-events-tab">
      {/* Gentle Post-Event Conversion Banner (strictly event_date < todayNz) */}
      {pendingEvents.length > 0 && (
        <div
          data-testid="events-pending-conversion-banner"
          className="space-y-3 rounded-xl border p-5"
          style={{
            backgroundColor: 'var(--accent-event-soft)',
            borderColor: 'var(--accent-event)',
          }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
            <Calendar
              className="h-4 w-4"
              aria-hidden="true"
              style={{ color: 'var(--accent-event)' }}
            />
            <span style={{ color: 'var(--accent-event)' }}>Past Events Ready to Review</span>
          </div>

          <ul className="space-y-2.5">
            {pendingEvents.map((ev) => {
              const kindMeta = ACTIVITY_KIND_META[ev.kind];
              return (
                <li
                  key={ev.id}
                  data-testid={`events-pending-item-${ev.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{ev.title}</span>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      ({formatDateShort(ev.eventDate)}
                      {ev.startTime ? ` · ${ev.startTime}` : ''})
                    </span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: kindMeta.soft, color: kindMeta.accent }}
                    >
                      {kindMeta.badgeText}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid={`events-pending-convert-${ev.id}`}
                      onClick={() => setConvertingEvent(ev)}
                      className="rounded-md px-3 py-1 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      Log as Activity
                    </button>
                    <button
                      type="button"
                      data-testid={`events-pending-dismiss-${ev.id}`}
                      onClick={() => void handleSetStatus(ev, 'completed_without_log')}
                      className="rounded-md border px-2.5 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Happened, don&apos;t log
                    </button>
                    <button
                      type="button"
                      data-testid={`events-pending-cancel-${ev.id}`}
                      onClick={() => void handleSetStatus(ev, 'cancelled')}
                      className="rounded-md border px-2.5 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Cancelled
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Add Strictly Single-Day Event Form */}
      <form
        onSubmit={(e) => void handleCreate(e)}
        data-testid="upcoming-event-form"
        className="space-y-4 rounded-xl border p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3
            className="text-xs font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            New Single-Day Upcoming Event
          </h3>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Single NZ calendar day (split multi-day events into separate entries)
          </span>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>From Activity Library (optional)</span>
            <select
              aria-label="Event activity template"
              value={selectedTemplateId}
              onChange={(e) => handleSelectTemplate(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">None (one-off event)</option>
              {activeTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({ACTIVITY_KIND_META[t.kind].label})
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Title *</span>
            <input
              type="text"
              aria-label="Event title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Dentist appointment"
              maxLength={200}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Expected outcome *</span>
            <select
              aria-label="Event expected outcome"
              value={kind}
              onChange={(e) => setKind(e.target.value as ActivityKind)}
              className="rounded-lg border px-3 py-2 text-sm"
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
            <span style={{ color: 'var(--text-secondary)' }}>Event date *</span>
            <input
              type="date"
              aria-label="Event date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Start time (24h NZ, optional)</span>
            <input
              type="time"
              aria-label="Event start time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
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
              aria-label="Event notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Preparation or pacing notes..."
              maxLength={2000}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
        </div>

        {formError && (
          <p
            role="alert"
            data-testid="upcoming-event-form-error"
            className="text-xs font-medium"
            style={{ color: 'var(--accent-error)' }}
          >
            {formError}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            data-testid="create-upcoming-event-btn"
            disabled={createEvent.isPending}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          >
            {createEvent.isPending ? 'Adding…' : 'Add Event'}
          </button>
        </div>
      </form>

      {/* Filter & Events List */}
      <div
        className="rounded-xl border p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {STATUS_FILTER_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                data-testid={`events-filter-${option.id}`}
                onClick={() => setStatusFilter(option.id)}
                className="rounded-md border px-2.5 py-1 font-medium"
                style={{
                  backgroundColor:
                    statusFilter === option.id ? 'var(--accent-primary-soft)' : 'var(--bg-canvas)',
                  borderColor:
                    statusFilter === option.id ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  color:
                    statusFilter === option.id ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {actionError && (
          <p
            role="alert"
            data-testid="upcoming-event-action-error"
            className="mt-3 text-xs font-medium"
            style={{ color: 'var(--accent-error)' }}
          >
            {actionError}
          </p>
        )}

        {events.length === 0 ? (
          <p className="mt-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
            No events matching this filter.
          </p>
        ) : (
          <ul className="mt-4 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {events.map((ev) => {
              const kindMeta = ACTIVITY_KIND_META[ev.kind];
              const isEditing = editingId === ev.id;
              const isToday = ev.eventDate === todayNz;
              const isPast = ev.eventDate < todayNz;

              return (
                <li
                  key={ev.id}
                  data-testid={`upcoming-event-row-${ev.id}`}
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
                          aria-label="Edit event title"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <input
                          type="date"
                          aria-label="Edit event date"
                          value={editEventDate}
                          onChange={(e) => setEditEventDate(e.target.value)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <input
                          type="time"
                          aria-label="Edit event start time"
                          value={editStartTime}
                          onChange={(e) => setEditStartTime(e.target.value)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                        <select
                          aria-label="Edit event expected outcome"
                          value={editKind}
                          onChange={(e) => setEditKind(e.target.value as ActivityKind)}
                          className="rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          {ACTIVITY_KIND_VALUES.map((option) => (
                            <option key={option} value={option}>
                              {ACTIVITY_KIND_META[option].label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          aria-label="Edit event notes"
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          placeholder="Notes"
                          className="col-span-2 rounded border px-2 py-1 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          data-testid={`save-edit-event-${ev.id}`}
                          onClick={() => void handleSaveEdit(ev.id)}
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
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2.5 text-sm">
                        <span
                          className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-xs"
                          style={{
                            backgroundColor: 'var(--accent-event-soft)',
                            color: 'var(--accent-event)',
                          }}
                        >
                          {formatDateHeader(ev.eventDate)}
                          {ev.startTime ? ` · ${ev.startTime}` : ''}
                        </span>
                        {ev.status === 'upcoming' && isToday && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--accent-primary-soft)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            Today
                          </span>
                        )}
                        {ev.status === 'upcoming' && isPast && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--fatigue-mid-soft)',
                              color: 'var(--fatigue-mid)',
                            }}
                          >
                            Past
                          </span>
                        )}
                        <span
                          className="rounded-md px-2 py-0.5 text-xs font-semibold"
                          style={{
                            backgroundColor: kindMeta.soft,
                            color: kindMeta.accent,
                          }}
                        >
                          {kindMeta.badgeText}
                        </span>
                        <span className="font-medium">{ev.title}</span>
                        {ev.status !== 'upcoming' && (
                          <span
                            data-testid={`event-status-badge-${ev.id}`}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {ev.status === 'converted' && (
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            )}
                            {STATUS_BADGE_LABELS[ev.status]}
                          </span>
                        )}
                        {ev.notes && (
                          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            — {ev.notes}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {ev.status === 'upcoming' && (isPast || isToday) && (
                          <button
                            type="button"
                            data-testid={`event-row-convert-${ev.id}`}
                            onClick={() => setConvertingEvent(ev)}
                            className="rounded border px-2.5 py-1 text-xs font-medium"
                            style={{
                              backgroundColor: 'var(--accent-primary-soft)',
                              borderColor: 'var(--accent-primary)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            {isToday ? 'Log now' : 'Log as Activity'}
                          </button>
                        )}
                        {ev.status === 'upcoming' && (
                          <button
                            type="button"
                            aria-label={`Edit ${ev.title}`}
                            onClick={() => beginEdit(ev)}
                            className="rounded p-1 hover:opacity-75"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Delete ${ev.title}`}
                          onClick={() => void handleDelete(ev)}
                          className="rounded p-1 hover:opacity-75"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {convertingEvent && (
        <ConvertEventModal
          event={convertingEvent}
          linkedTemplate={
            convertingEvent.activityTemplateId
              ? templateById.get(convertingEvent.activityTemplateId)
              : undefined
          }
          onClose={() => setConvertingEvent(null)}
        />
      )}
    </div>
  );
}
