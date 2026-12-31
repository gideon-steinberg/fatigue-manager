import { and, asc, gte, lte, sql, type SQL } from 'drizzle-orm';
import {
  APP_LOCALE,
  APP_TIMEZONE,
  type ExportDateRangeQuery,
  type ExportJsonSnapshot,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import {
  activityLogs,
  activityTemplates,
  dailyContextEntries,
  dailyFactorTemplates,
  fatigueEntries,
  upcomingEvents,
} from '../db/schema.js';
import {
  serializeActivityTemplate,
  serializeDailyContextEntry,
  serializeDailyFactorTemplate,
  serializeFatigueEntry,
  serializeUpcomingEvent,
  serializeUserSettings,
} from '../db/serializers.js';
import { ensureUserSettingsRow } from '../routes/settings.js';
import { fetchLinkedActivitiesByFatigueIds, hydrateActivityLogs } from './activityCheckIns.js';

export async function buildJsonExport(
  db: DbClient['db'],
  range: ExportDateRangeQuery = {},
): Promise<ExportJsonSnapshot> {
  const { from, to } = range;

  const fatigueConditions: SQL[] = [];
  if (from) {
    fatigueConditions.push(gte(fatigueEntries.entryDate, from));
  }
  if (to) {
    fatigueConditions.push(lte(fatigueEntries.entryDate, to));
  }

  const activityConditions: SQL[] = [];
  if (from) {
    activityConditions.push(gte(activityLogs.activityDate, from));
  }
  if (to) {
    activityConditions.push(lte(activityLogs.activityDate, to));
  }

  const contextConditions: SQL[] = [];
  if (from) {
    contextConditions.push(gte(dailyContextEntries.entryDate, from));
  }
  if (to) {
    contextConditions.push(lte(dailyContextEntries.entryDate, to));
  }

  const eventConditions: SQL[] = [];
  if (from) {
    eventConditions.push(gte(upcomingEvents.eventDate, from));
  }
  if (to) {
    eventConditions.push(lte(upcomingEvents.eventDate, to));
  }

  const [settingsRow, templateRows, factorRows, fatigueRows, activityRows, contextRows, eventRows] =
    await Promise.all([
      ensureUserSettingsRow(db),
      db
        .select()
        .from(activityTemplates)
        .orderBy(sql`lower(${activityTemplates.name}) ASC`, asc(activityTemplates.createdAt)),
      db
        .select()
        .from(dailyFactorTemplates)
        .orderBy(sql`lower(${dailyFactorTemplates.name}) ASC`, asc(dailyFactorTemplates.createdAt)),
      db
        .select()
        .from(fatigueEntries)
        .where(fatigueConditions.length > 0 ? and(...fatigueConditions) : undefined)
        .orderBy(
          asc(fatigueEntries.entryDate),
          sql`${fatigueEntries.occurredAt} ASC NULLS LAST`,
          asc(fatigueEntries.recordedAt),
        ),
      db
        .select()
        .from(activityLogs)
        .where(activityConditions.length > 0 ? and(...activityConditions) : undefined)
        .orderBy(
          asc(activityLogs.activityDate),
          sql`${activityLogs.startedAt} ASC NULLS LAST`,
          asc(activityLogs.createdAt),
        ),
      db
        .select()
        .from(dailyContextEntries)
        .where(contextConditions.length > 0 ? and(...contextConditions) : undefined)
        .orderBy(asc(dailyContextEntries.entryDate), asc(dailyContextEntries.createdAt)),
      db
        .select()
        .from(upcomingEvents)
        .where(eventConditions.length > 0 ? and(...eventConditions) : undefined)
        .orderBy(
          asc(upcomingEvents.eventDate),
          sql`${upcomingEvents.startTime} ASC NULLS LAST`,
          asc(upcomingEvents.createdAt),
        ),
    ]);

  const [linkedMap, hydratedActivities] = await Promise.all([
    fetchLinkedActivitiesByFatigueIds(
      db,
      fatigueRows.map((row) => row.id),
    ),
    hydrateActivityLogs(db, activityRows),
  ]);

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    timezone: APP_TIMEZONE,
    locale: APP_LOCALE,
    dateRange: {
      from: from ?? null,
      to: to ?? null,
    },
    settings: serializeUserSettings(settingsRow),
    activityTemplates: templateRows.map(serializeActivityTemplate),
    dailyFactorTemplates: factorRows.map(serializeDailyFactorTemplate),
    fatigueEntries: fatigueRows.map((row) =>
      serializeFatigueEntry(row, linkedMap.get(row.id) ?? []),
    ),
    activityLogs: hydratedActivities,
    dailyContextEntries: contextRows.map(serializeDailyContextEntry),
    upcomingEvents: eventRows.map(serializeUpcomingEvent),
  };
}
