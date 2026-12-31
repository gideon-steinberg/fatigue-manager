import { and, asc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import type { ExportCsvDataset, ExportDateRangeQuery } from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityLogs, dailyContextEntries, fatigueEntries, upcomingEvents } from '../db/schema.js';
import { normalizePgTimeToHHmm } from '../db/serializers.js';
import { hydrateActivityLogs } from './activityCheckIns.js';

export type CsvCellValue = string | number | boolean | null | undefined;

/**
 * Encodes a single cell strictly per RFC 4180:
 * wraps in double quotes whenever the value contains ',', '"', '\r', or '\n'
 * and doubles any embedded quotes.
 */
export function escapeCsvCell(value: CsvCellValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\r') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Formats headers and rows as RFC 4180 CSV with CRLF line endings. */
export function formatCsv(
  headers: readonly string[],
  rows: readonly (readonly CsvCellValue[])[],
): string {
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export async function buildCsvExport(
  db: DbClient['db'],
  dataset: ExportCsvDataset,
  range: ExportDateRangeQuery = {},
): Promise<string> {
  const { from, to } = range;

  if (dataset === 'fatigue_entries') {
    const conditions: SQL[] = [];
    if (from) {
      conditions.push(gte(fatigueEntries.entryDate, from));
    }
    if (to) {
      conditions.push(lte(fatigueEntries.entryDate, to));
    }

    const rows = await db
      .select()
      .from(fatigueEntries)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(
        asc(fatigueEntries.entryDate),
        sql`${fatigueEntries.occurredAt} ASC NULLS LAST`,
        asc(fatigueEntries.recordedAt),
      );

    return formatCsv(
      [
        'id',
        'entry_date',
        'occurred_at',
        'recorded_at',
        'fatigue_level',
        'notes',
        'created_at',
        'updated_at',
      ],
      rows.map((r) => [
        r.id,
        r.entryDate,
        r.occurredAt ? r.occurredAt.toISOString() : '',
        r.recordedAt.toISOString(),
        r.fatigueLevel,
        r.notes,
        r.createdAt.toISOString(),
        r.updatedAt.toISOString(),
      ]),
    );
  }

  if (dataset === 'activity_logs') {
    const conditions: SQL[] = [eq(activityLogs.status, 'completed')];
    if (from) {
      conditions.push(gte(activityLogs.activityDate, from));
    }
    if (to) {
      conditions.push(lte(activityLogs.activityDate, to));
    }

    const rows = await db
      .select()
      .from(activityLogs)
      .where(and(...conditions))
      .orderBy(
        asc(activityLogs.activityDate),
        sql`${activityLogs.startedAt} ASC NULLS LAST`,
        asc(activityLogs.createdAt),
      );

    const hydrated = await hydrateActivityLogs(db, rows);

    return formatCsv(
      [
        'id',
        'activity_date',
        'status',
        'activity_name',
        'kind',
        'category',
        'activity_template_id',
        'started_at',
        'ended_at',
        'times_are_estimated',
        'duration_minutes',
        'start_fatigue_entry_id',
        'start_fatigue_level',
        'end_fatigue_entry_id',
        'end_fatigue_level',
        'source_event_id',
        'notes',
        'created_at',
        'updated_at',
      ],
      hydrated.map((log) => [
        log.id,
        log.activityDate,
        log.status,
        log.activityName,
        log.kind,
        log.category,
        log.activityTemplateId,
        log.startedAt,
        log.endedAt,
        log.timesAreEstimated,
        log.durationMinutes,
        log.startFatigueEntryId,
        log.startFatigueEntry?.fatigueLevel ?? null,
        log.endFatigueEntryId,
        log.endFatigueEntry?.fatigueLevel ?? null,
        log.sourceEventId,
        log.notes,
        log.createdAt,
        log.updatedAt,
      ]),
    );
  }

  if (dataset === 'daily_context_entries') {
    const conditions: SQL[] = [];
    if (from) {
      conditions.push(gte(dailyContextEntries.entryDate, from));
    }
    if (to) {
      conditions.push(lte(dailyContextEntries.entryDate, to));
    }

    const rows = await db
      .select()
      .from(dailyContextEntries)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(dailyContextEntries.entryDate), asc(dailyContextEntries.createdAt));

    return formatCsv(
      ['id', 'entry_date', 'factor_template_id', 'label', 'notes', 'created_at', 'updated_at'],
      rows.map((r) => [
        r.id,
        r.entryDate,
        r.factorTemplateId,
        r.label,
        r.notes,
        r.createdAt.toISOString(),
        r.updatedAt.toISOString(),
      ]),
    );
  }

  // upcoming_events
  const conditions: SQL[] = [];
  if (from) {
    conditions.push(gte(upcomingEvents.eventDate, from));
  }
  if (to) {
    conditions.push(lte(upcomingEvents.eventDate, to));
  }

  const rows = await db
    .select()
    .from(upcomingEvents)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      asc(upcomingEvents.eventDate),
      sql`${upcomingEvents.startTime} ASC NULLS LAST`,
      asc(upcomingEvents.createdAt),
    );

  return formatCsv(
    [
      'id',
      'event_date',
      'start_time',
      'title',
      'kind',
      'activity_template_id',
      'status',
      'notes',
      'created_at',
      'updated_at',
    ],
    rows.map((r) => [
      r.id,
      r.eventDate,
      normalizePgTimeToHHmm(r.startTime),
      r.title,
      r.kind,
      r.activityTemplateId,
      r.status,
      r.notes,
      r.createdAt.toISOString(),
      r.updatedAt.toISOString(),
    ]),
  );
}
