import { and, eq } from 'drizzle-orm';
import {
  computeDurationMinutes,
  getNzDateString,
  nzDateAndTimeToIso,
  type ActivityKind,
  type ActivityLogMutationResponse,
  type ConvertUpcomingEventInput,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityLogs, activityTemplates, upcomingEvents } from '../db/schema.js';
import { normalizePgTimeToHHmm } from '../db/serializers.js';
import { normalizeOptionalText } from '../utils/errors.js';
import {
  SameCheckInConflictError,
  hydrateActivityLogs,
  resolveActivityCheckIn,
} from './activityCheckIns.js';

export class EventNotFoundError extends Error {
  readonly eventId: string;

  constructor(eventId: string) {
    super(`Upcoming event ${eventId} not found`);
    this.name = 'EventNotFoundError';
    this.eventId = eventId;
  }
}

export class EventNotUpcomingError extends Error {
  readonly eventId: string;
  readonly currentStatus: string;

  constructor(eventId: string, currentStatus: string) {
    super(`Event cannot be converted because its status is "${currentStatus}"`);
    this.name = 'EventNotUpcomingError';
    this.eventId = eventId;
    this.currentStatus = currentStatus;
  }
}

export class InvalidConversionTimesError extends Error {
  readonly fieldPath: string;

  constructor(fieldPath: string, message: string) {
    super(message);
    this.name = 'InvalidConversionTimesError';
    this.fieldPath = fieldPath;
  }
}

function resolveFallbackOccurredAt(anchor: Date | null, entryDate: string, now: Date): Date | null {
  if (anchor !== null) {
    return anchor;
  }
  return entryDate === getNzDateString(now) ? now : null;
}

export async function convertUpcomingEventToActivity(
  db: DbClient['db'],
  eventId: string,
  input: ConvertUpcomingEventInput,
): Promise<ActivityLogMutationResponse> {
  const now = new Date();

  return db.transaction(async (tx) => {
    const [event] = await tx.select().from(upcomingEvents).where(eq(upcomingEvents.id, eventId));
    if (!event) {
      throw new EventNotFoundError(eventId);
    }
    if (event.status !== 'upcoming') {
      throw new EventNotUpcomingError(event.id, event.status);
    }

    let template: typeof activityTemplates.$inferSelect | undefined;
    if (event.activityTemplateId) {
      const [found] = await tx
        .select()
        .from(activityTemplates)
        .where(eq(activityTemplates.id, event.activityTemplateId));
      template = found;
    }

    const effectiveKind = (input.kind ?? event.kind) as ActivityKind;
    const effectiveTemplateId =
      template && effectiveKind !== template.kind ? null : (template?.id ?? null);
    const effectiveName = (input.activityName ?? event.title).trim();
    const effectiveCategory =
      input.category !== undefined
        ? normalizeOptionalText(input.category)
        : (template?.category ?? null);
    const effectiveNotes =
      input.notes !== undefined ? normalizeOptionalText(input.notes) : event.notes;

    const effectiveActivityDate = input.activityDate ?? event.eventDate;
    const eventStartTimeHHmm = normalizePgTimeToHHmm(event.startTime);

    let effectiveStartedAt: Date | null;
    if (input.startedAt !== undefined) {
      effectiveStartedAt = input.startedAt ? new Date(input.startedAt) : null;
    } else if (eventStartTimeHHmm) {
      effectiveStartedAt = new Date(nzDateAndTimeToIso(effectiveActivityDate, eventStartTimeHHmm));
    } else {
      effectiveStartedAt = null;
    }

    const effectiveEndedAt = input.endedAt ? new Date(input.endedAt) : null;
    const effectiveTimesAreEstimated = input.timesAreEstimated ?? false;

    if (effectiveEndedAt && !effectiveStartedAt) {
      throw new InvalidConversionTimesError(
        'endedAt',
        'endedAt requires startedAt to also be provided',
      );
    }

    if (
      effectiveStartedAt &&
      effectiveEndedAt &&
      effectiveEndedAt.getTime() < effectiveStartedAt.getTime()
    ) {
      throw new InvalidConversionTimesError(
        'endedAt',
        'endedAt must be greater than or equal to startedAt',
      );
    }

    if (effectiveTimesAreEstimated && !effectiveStartedAt) {
      throw new InvalidConversionTimesError(
        'timesAreEstimated',
        'timesAreEstimated can only be true when startedAt is provided',
      );
    }

    if (effectiveStartedAt && getNzDateString(effectiveStartedAt) !== effectiveActivityDate) {
      throw new InvalidConversionTimesError(
        'startedAt',
        `startedAt must fall on activityDate (${effectiveActivityDate}) in Pacific/Auckland time`,
      );
    }

    if (effectiveEndedAt && getNzDateString(effectiveEndedAt) !== effectiveActivityDate) {
      throw new InvalidConversionTimesError(
        'endedAt',
        `endedAt must fall on activityDate (${effectiveActivityDate}) in Pacific/Auckland time`,
      );
    }

    const effectiveDuration =
      effectiveStartedAt && effectiveEndedAt
        ? computeDurationMinutes(effectiveStartedAt, effectiveEndedAt)
        : null;

    // Atomically lock and transition the event row from 'upcoming' -> 'converted'
    const [updatedEvent] = await tx
      .update(upcomingEvents)
      .set({ status: 'converted' })
      .where(and(eq(upcomingEvents.id, event.id), eq(upcomingEvents.status, 'upcoming')))
      .returning();

    if (!updatedEvent) {
      throw new EventNotUpcomingError(event.id, 'converted');
    }

    const createdFatigueEntryIds: string[] = [];

    let startFatigueEntryId: string | null = null;
    if (input.startFatigueCheckIn) {
      const resolvedStart = await resolveActivityCheckIn(tx, input.startFatigueCheckIn, {
        entryDate: effectiveActivityDate,
        occurredAt: resolveFallbackOccurredAt(effectiveStartedAt, effectiveActivityDate, now),
        fieldPath: 'startFatigueCheckIn',
      });
      startFatigueEntryId = resolvedStart.row.id;
      if (resolvedStart.created) {
        createdFatigueEntryIds.push(resolvedStart.row.id);
      }
    }

    const resolvedEnd = await resolveActivityCheckIn(tx, input.endFatigueCheckIn, {
      entryDate: effectiveActivityDate,
      occurredAt: resolveFallbackOccurredAt(
        effectiveEndedAt ?? effectiveStartedAt,
        effectiveActivityDate,
        now,
      ),
      fieldPath: 'endFatigueCheckIn',
    });
    const endFatigueEntryId = resolvedEnd.row.id;
    if (resolvedEnd.created) {
      createdFatigueEntryIds.push(resolvedEnd.row.id);
    }

    if (startFatigueEntryId !== null && startFatigueEntryId === endFatigueEntryId) {
      throw new SameCheckInConflictError();
    }

    const [inserted] = await tx
      .insert(activityLogs)
      .values({
        status: 'completed',
        activityDate: effectiveActivityDate,
        startedAt: effectiveStartedAt,
        endedAt: effectiveEndedAt,
        timesAreEstimated: effectiveTimesAreEstimated,
        activityTemplateId: effectiveTemplateId,
        activityName: effectiveName,
        kind: effectiveKind,
        category: effectiveCategory,
        startFatigueEntryId,
        endFatigueEntryId,
        durationMinutes: effectiveDuration,
        notes: effectiveNotes,
        sourceEventId: event.id,
      })
      .returning();

    const [hydrated] = await hydrateActivityLogs(tx, [inserted!]);
    return { activity: hydrated!, createdFatigueEntryIds };
  });
}
