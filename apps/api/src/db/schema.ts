import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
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
    timeOfDay: text('time_of_day').notNull(),
    fatigueLevel: smallint('fatigue_level').notNull(),
    isCrashFlare: boolean('is_crash_flare').notNull().default(false),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'chk_fatigue_entries_time_of_day',
      sql`${table.timeOfDay} IN ('morning', 'afternoon', 'evening', 'night')`,
    ),
    check('chk_fatigue_entries_level', sql`${table.fatigueLevel} BETWEEN 1 AND 10`),
    index('idx_fatigue_entries_date_recorded').on(
      sql`${table.entryDate} DESC`,
      sql`${table.recordedAt} DESC`,
    ),
    index('idx_fatigue_entries_crash')
      .on(table.entryDate)
      .where(sql`${table.isCrashFlare} = true`),
  ],
);

export type UserSettingsRow = typeof userSettings.$inferSelect;
export type FatigueEntryRow = typeof fatigueEntries.$inferSelect;
export type NewFatigueEntryRow = typeof fatigueEntries.$inferInsert;
