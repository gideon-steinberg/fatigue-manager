import type {
  ActivityKind,
  ActivityLog,
  ActivityLogStatus,
  ActivityTemplate,
  DailyContextEntry,
  DailyFactorTemplate,
  EventStatus,
  FatigueEntry,
  LinkedActivityRef,
  LinkedFatigueSummary,
  Theme,
  UpcomingEvent,
  UserSettings,
} from '@fatigue/shared';
import type {
  ActivityLogRow,
  ActivityTemplateRow,
  DailyContextEntryRow,
  DailyFactorTemplateRow,
  FatigueEntryRow,
  UpcomingEventRow,
  UserSettingsRow,
} from './schema.js';

export function serializeUserSettings(row: UserSettingsRow): UserSettings {
  return {
    theme: row.theme as Theme,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeLinkedFatigueSummary(row: FatigueEntryRow): LinkedFatigueSummary {
  return {
    id: row.id,
    entryDate: row.entryDate,
    recordedAt: row.recordedAt.toISOString(),
    occurredAt: row.occurredAt ? row.occurredAt.toISOString() : null,
    fatigueLevel: row.fatigueLevel,
    notes: row.notes,
  };
}

export function serializeFatigueEntry(
  row: FatigueEntryRow,
  linkedActivities: LinkedActivityRef[] = [],
): FatigueEntry {
  return {
    id: row.id,
    entryDate: row.entryDate,
    recordedAt: row.recordedAt.toISOString(),
    occurredAt: row.occurredAt ? row.occurredAt.toISOString() : null,
    fatigueLevel: row.fatigueLevel,
    notes: row.notes,
    linkedActivities,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeActivityTemplate(row: ActivityTemplateRow): ActivityTemplate {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as ActivityKind,
    category: row.category,
    defaultDurationMinutes: row.defaultDurationMinutes,
    notes: row.notes,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface LinkedFatigueRows {
  start?: FatigueEntryRow | null;
  end?: FatigueEntryRow | null;
}

export function serializeActivityLog(
  row: ActivityLogRow,
  linked: LinkedFatigueRows = {},
): ActivityLog {
  return {
    id: row.id,
    status: row.status as ActivityLogStatus,
    activityDate: row.activityDate,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    timesAreEstimated: row.timesAreEstimated,
    activityTemplateId: row.activityTemplateId,
    activityName: row.activityName,
    kind: row.kind as ActivityKind,
    category: row.category,
    startFatigueEntryId: row.startFatigueEntryId,
    endFatigueEntryId: row.endFatigueEntryId,
    startFatigueEntry: linked.start ? serializeLinkedFatigueSummary(linked.start) : null,
    endFatigueEntry: linked.end ? serializeLinkedFatigueSummary(linked.end) : null,
    durationMinutes: row.durationMinutes,
    notes: row.notes,
    sourceEventId: row.sourceEventId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeDailyFactorTemplate(row: DailyFactorTemplateRow): DailyFactorTemplate {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    notes: row.notes,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function normalizePgTimeToHHmm(value: string | null): string | null {
  if (!value) {
    return null;
  }
  return value.slice(0, 5);
}

export function serializeUpcomingEvent(row: UpcomingEventRow): UpcomingEvent {
  return {
    id: row.id,
    title: row.title,
    eventDate: row.eventDate,
    startTime: normalizePgTimeToHHmm(row.startTime),
    kind: row.kind as ActivityKind,
    activityTemplateId: row.activityTemplateId,
    status: row.status as EventStatus,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeDailyContextEntry(row: DailyContextEntryRow): DailyContextEntry {
  return {
    id: row.id,
    entryDate: row.entryDate,
    factorTemplateId: row.factorTemplateId,
    label: row.label,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
