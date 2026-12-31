import { desc, eq, inArray, or } from 'drizzle-orm';
import {
  deriveTimeOfDay,
  getNzDateString,
  type ActivityCheckInInput,
  type ActivityLog,
  type LinkedActivityRef,
  type TimeOfDay,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import {
  activityLogs,
  fatigueEntries,
  type ActivityLogRow,
  type FatigueEntryRow,
} from '../db/schema.js';
import { serializeActivityLog } from '../db/serializers.js';
import { normalizeOptionalText } from '../utils/errors.js';

export type DbOrTx = DbClient['db'] | Parameters<Parameters<DbClient['db']['transaction']>[0]>[0];

export class FatigueEntryNotFoundError extends Error {
  readonly fatigueEntryId: string;

  constructor(fatigueEntryId: string) {
    super(`Fatigue entry ${fatigueEntryId} not found`);
    this.name = 'FatigueEntryNotFoundError';
    this.fatigueEntryId = fatigueEntryId;
  }
}

export class SameCheckInConflictError extends Error {
  constructor() {
    super('Starting and ending fatigue check-ins cannot reference the same check-in');
    this.name = 'SameCheckInConflictError';
  }
}

export class InvalidCheckInOccurredAtError extends Error {
  readonly fieldPath: 'startFatigueCheckIn' | 'endFatigueCheckIn';

  constructor(entryDate: string, fieldPath: 'startFatigueCheckIn' | 'endFatigueCheckIn') {
    super(`Check-in occurredAt must fall on activityDate (${entryDate}) in Pacific/Auckland time`);
    this.name = 'InvalidCheckInOccurredAtError';
    this.fieldPath = fieldPath;
  }
}

export interface CheckInFallbackContext {
  entryDate: string;
  timeOfDay: TimeOfDay;
  occurredAt: Date | null;
  fieldPath: 'startFatigueCheckIn' | 'endFatigueCheckIn';
}

export interface ResolvedCheckIn {
  row: FatigueEntryRow;
  created: boolean;
}

export async function resolveActivityCheckIn(
  tx: DbOrTx,
  input: ActivityCheckInInput,
  fallback: CheckInFallbackContext,
): Promise<ResolvedCheckIn> {
  if (input.mode === 'existing') {
    const [existing] = await tx
      .select()
      .from(fatigueEntries)
      .where(eq(fatigueEntries.id, input.fatigueEntryId));

    if (!existing) {
      throw new FatigueEntryNotFoundError(input.fatigueEntryId);
    }

    return { row: existing, created: false };
  }

  let resolvedOccurredAt: Date | null;
  if (input.occurredAt !== undefined) {
    if (input.occurredAt === null) {
      resolvedOccurredAt = null;
    } else {
      const parsed = new Date(input.occurredAt);
      if (getNzDateString(parsed) !== fallback.entryDate) {
        throw new InvalidCheckInOccurredAtError(fallback.entryDate, fallback.fieldPath);
      }
      resolvedOccurredAt = parsed;
    }
  } else {
    resolvedOccurredAt = fallback.occurredAt;
  }

  const resolvedTimeOfDay: TimeOfDay =
    input.timeOfDay ??
    (input.occurredAt && resolvedOccurredAt
      ? deriveTimeOfDay(resolvedOccurredAt)
      : fallback.timeOfDay);

  const [inserted] = await tx
    .insert(fatigueEntries)
    .values({
      entryDate: fallback.entryDate,
      occurredAt: resolvedOccurredAt,
      timeOfDay: resolvedTimeOfDay,
      fatigueLevel: input.fatigueLevel,
      isCrashFlare: input.isCrashFlare ?? false,
      notes: normalizeOptionalText(input.notes),
    })
    .returning();

  return { row: inserted!, created: true };
}

export async function hydrateActivityLogs(
  dbOrTx: DbOrTx,
  rows: ActivityLogRow[],
): Promise<ActivityLog[]> {
  if (rows.length === 0) {
    return [];
  }

  const fatigueIds = new Set<string>();
  for (const row of rows) {
    if (row.startFatigueEntryId) {
      fatigueIds.add(row.startFatigueEntryId);
    }
    if (row.endFatigueEntryId) {
      fatigueIds.add(row.endFatigueEntryId);
    }
  }

  if (fatigueIds.size === 0) {
    return rows.map((row) => serializeActivityLog(row));
  }

  const linkedRows = await dbOrTx
    .select()
    .from(fatigueEntries)
    .where(inArray(fatigueEntries.id, Array.from(fatigueIds)));

  const byId = new Map<string, FatigueEntryRow>();
  for (const entry of linkedRows) {
    byId.set(entry.id, entry);
  }

  return rows.map((row) =>
    serializeActivityLog(row, {
      start: row.startFatigueEntryId ? (byId.get(row.startFatigueEntryId) ?? null) : null,
      end: row.endFatigueEntryId ? (byId.get(row.endFatigueEntryId) ?? null) : null,
    }),
  );
}

export async function fetchLinkedActivitiesByFatigueIds(
  dbOrTx: DbOrTx,
  fatigueIds: string[],
): Promise<Map<string, LinkedActivityRef[]>> {
  const result = new Map<string, LinkedActivityRef[]>();
  if (fatigueIds.length === 0) {
    return result;
  }

  const requestedSet = new Set(fatigueIds);
  const rows = await dbOrTx
    .select({
      id: activityLogs.id,
      activityName: activityLogs.activityName,
      startFatigueEntryId: activityLogs.startFatigueEntryId,
      endFatigueEntryId: activityLogs.endFatigueEntryId,
    })
    .from(activityLogs)
    .where(
      or(
        inArray(activityLogs.startFatigueEntryId, fatigueIds),
        inArray(activityLogs.endFatigueEntryId, fatigueIds),
      ),
    )
    .orderBy(desc(activityLogs.activityDate), desc(activityLogs.createdAt));

  for (const row of rows) {
    if (row.startFatigueEntryId && requestedSet.has(row.startFatigueEntryId)) {
      const list = result.get(row.startFatigueEntryId) ?? [];
      list.push({
        activityLogId: row.id,
        activityName: row.activityName,
        role: 'start',
      });
      result.set(row.startFatigueEntryId, list);
    }
    if (row.endFatigueEntryId && requestedSet.has(row.endFatigueEntryId)) {
      const list = result.get(row.endFatigueEntryId) ?? [];
      list.push({
        activityLogId: row.id,
        activityName: row.activityName,
        role: 'end',
      });
      result.set(row.endFatigueEntryId, list);
    }
  }

  return result;
}
