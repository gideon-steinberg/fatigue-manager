import { z } from 'zod';

export const TIME_OF_DAY_VALUES = ['morning', 'afternoon', 'evening', 'night'] as const;
export const TimeOfDaySchema = z.enum(TIME_OF_DAY_VALUES);
export type TimeOfDay = z.infer<typeof TimeOfDaySchema>;

export const ACTIVITY_KIND_VALUES = ['draining', 'restorative', 'neutral'] as const;
export const ActivityKindSchema = z.enum(ACTIVITY_KIND_VALUES);
export type ActivityKind = z.infer<typeof ActivityKindSchema>;

export const ACTIVITY_LOG_STATUS_VALUES = ['in_progress', 'completed'] as const;
export const ActivityLogStatusSchema = z.enum(ACTIVITY_LOG_STATUS_VALUES);
export type ActivityLogStatus = z.infer<typeof ActivityLogStatusSchema>;

export const EVENT_STATUS_VALUES = [
  'upcoming',
  'converted',
  'completed_without_log',
  'cancelled',
] as const;
export const EventStatusSchema = z.enum(EVENT_STATUS_VALUES);
export type EventStatus = z.infer<typeof EventStatusSchema>;

export const THEME_VALUES = ['light', 'dark'] as const;
export const ThemeSchema = z.enum(THEME_VALUES);
export type Theme = z.infer<typeof ThemeSchema>;
