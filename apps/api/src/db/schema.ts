import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const userSettings = pgTable(
  'user_settings',
  {
    id: smallint('id').primaryKey().default(1),
    theme: text('theme').notNull().default('light'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_user_settings_singleton', sql`${table.id} = 1`),
    check('chk_user_settings_theme', sql`${table.theme} IN ('light', 'dark')`),
  ],
);

export const fatigueEntries = pgTable(
  'fatigue_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entryDate: date('entry_date', { mode: 'string' }).notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }),
    fatigueLevel: smallint('fatigue_level').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_fatigue_entries_level', sql`${table.fatigueLevel} BETWEEN 1 AND 10`),
    index('idx_fatigue_entries_date_occurred').on(
      sql`${table.entryDate} DESC`,
      sql`${table.occurredAt} DESC NULLS LAST`,
      sql`${table.recordedAt} DESC`,
    ),
  ],
);

export const activityTemplates = pgTable(
  'activity_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    category: text('category'),
    defaultDurationMinutes: integer('default_duration_minutes'),
    notes: text('notes'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_activity_templates_name_nonempty', sql`length(trim(${table.name})) > 0`),
    check(
      'chk_activity_templates_kind',
      sql`${table.kind} IN ('draining', 'restorative', 'neutral')`,
    ),
    check(
      'chk_activity_templates_default_duration',
      sql`${table.defaultDurationMinutes} IS NULL OR ${table.defaultDurationMinutes} > 0`,
    ),
    uniqueIndex('uq_activity_templates_active_name')
      .on(sql`lower(trim(${table.name}))`, table.kind)
      .where(sql`${table.archivedAt} IS NULL`),
    index('idx_activity_templates_kind_active')
      .on(table.kind)
      .where(sql`${table.archivedAt} IS NULL`),
  ],
);

export const upcomingEvents = pgTable(
  'upcoming_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    eventDate: date('event_date', { mode: 'string' }).notNull(),
    startTime: time('start_time'),
    kind: text('kind').notNull().default('draining'),
    activityTemplateId: uuid('activity_template_id').references(() => activityTemplates.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('upcoming'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_upcoming_events_title_nonempty', sql`length(trim(${table.title})) > 0`),
    check('chk_upcoming_events_kind', sql`${table.kind} IN ('draining', 'restorative', 'neutral')`),
    check(
      'chk_upcoming_events_status',
      sql`${table.status} IN ('upcoming', 'converted', 'completed_without_log', 'cancelled')`,
    ),
    index('idx_upcoming_events_status_date').on(table.status, sql`${table.eventDate} ASC`),
  ],
);

export const activityLogs = pgTable(
  'activity_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    status: text('status').notNull().default('completed'),
    activityDate: date('activity_date', { mode: 'string' }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    timesAreEstimated: boolean('times_are_estimated').notNull().default(false),
    activityTemplateId: uuid('activity_template_id').references(() => activityTemplates.id, {
      onDelete: 'set null',
    }),
    activityName: text('activity_name').notNull(),
    kind: text('kind').notNull(),
    category: text('category'),
    startFatigueEntryId: uuid('start_fatigue_entry_id').references(() => fatigueEntries.id, {
      onDelete: 'set null',
    }),
    endFatigueEntryId: uuid('end_fatigue_entry_id').references(() => fatigueEntries.id, {
      onDelete: 'restrict',
    }),
    durationMinutes: integer('duration_minutes'),
    notes: text('notes'),
    sourceEventId: uuid('source_event_id').references(() => upcomingEvents.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_activity_logs_status', sql`${table.status} IN ('in_progress', 'completed')`),
    check('chk_activity_logs_name_nonempty', sql`length(trim(${table.activityName})) > 0`),
    check('chk_activity_logs_kind', sql`${table.kind} IN ('draining', 'restorative', 'neutral')`),
    check(
      'chk_activity_logs_duration',
      sql`${table.durationMinutes} IS NULL OR ${table.durationMinutes} > 0`,
    ),
    check(
      'chk_activity_logs_status_fields',
      sql`(${table.status} = 'completed' AND ${table.endFatigueEntryId} IS NOT NULL) OR (${table.status} = 'in_progress' AND ${table.endFatigueEntryId} IS NULL AND ${table.startedAt} IS NOT NULL AND ${table.endedAt} IS NULL AND ${table.durationMinutes} IS NULL AND ${table.sourceEventId} IS NULL)`,
    ),
    check(
      'chk_activity_logs_distinct_fatigue_entries',
      sql`${table.startFatigueEntryId} IS NULL OR ${table.endFatigueEntryId} IS NULL OR ${table.startFatigueEntryId} <> ${table.endFatigueEntryId}`,
    ),
    check(
      'chk_activity_logs_time_order',
      sql`${table.endedAt} IS NULL OR (${table.startedAt} IS NOT NULL AND ${table.endedAt} >= ${table.startedAt})`,
    ),
    check(
      'chk_activity_logs_estimated_times',
      sql`NOT ${table.timesAreEstimated} OR ${table.startedAt} IS NOT NULL`,
    ),
    uniqueIndex('uq_activity_logs_single_in_progress')
      .on(sql`(1)`)
      .where(sql`${table.status} = 'in_progress'`),
    index('idx_activity_logs_date_kind')
      .on(sql`${table.activityDate} DESC`, table.kind)
      .where(sql`${table.status} = 'completed'`),
    index('idx_activity_logs_template_date')
      .on(table.activityTemplateId, sql`${table.activityDate} DESC`)
      .where(sql`${table.activityTemplateId} IS NOT NULL AND ${table.status} = 'completed'`),
    index('idx_activity_logs_start_fatigue')
      .on(table.startFatigueEntryId)
      .where(sql`${table.startFatigueEntryId} IS NOT NULL`),
    index('idx_activity_logs_end_fatigue')
      .on(table.endFatigueEntryId)
      .where(sql`${table.endFatigueEntryId} IS NOT NULL`),
    uniqueIndex('uq_activity_logs_source_event')
      .on(table.sourceEventId)
      .where(sql`${table.sourceEventId} IS NOT NULL`),
  ],
);

export const dailyFactorTemplates = pgTable(
  'daily_factor_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    category: text('category'),
    notes: text('notes'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_daily_factor_templates_name_nonempty', sql`length(trim(${table.name})) > 0`),
    uniqueIndex('uq_daily_factor_templates_active_name')
      .on(sql`lower(trim(${table.name}))`)
      .where(sql`${table.archivedAt} IS NULL`),
  ],
);

export const dailyContextEntries = pgTable(
  'daily_context_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entryDate: date('entry_date', { mode: 'string' }).notNull(),
    factorTemplateId: uuid('factor_template_id').references(() => dailyFactorTemplates.id, {
      onDelete: 'set null',
    }),
    label: text('label').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('chk_daily_context_entries_label_nonempty', sql`length(trim(${table.label})) > 0`),
    index('idx_daily_context_entries_date').on(
      sql`${table.entryDate} DESC`,
      sql`${table.createdAt} DESC`,
    ),
    index('idx_daily_context_entries_template_date')
      .on(table.factorTemplateId, sql`${table.entryDate} DESC`)
      .where(sql`${table.factorTemplateId} IS NOT NULL`),
  ],
);

export type UserSettingsRow = typeof userSettings.$inferSelect;
export type FatigueEntryRow = typeof fatigueEntries.$inferSelect;
export type NewFatigueEntryRow = typeof fatigueEntries.$inferInsert;
export type ActivityTemplateRow = typeof activityTemplates.$inferSelect;
export type UpcomingEventRow = typeof upcomingEvents.$inferSelect;
export type ActivityLogRow = typeof activityLogs.$inferSelect;
export type DailyFactorTemplateRow = typeof dailyFactorTemplates.$inferSelect;
export type DailyContextEntryRow = typeof dailyContextEntries.$inferSelect;
