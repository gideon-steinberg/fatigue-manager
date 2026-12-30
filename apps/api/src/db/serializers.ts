import type {
  ActivityKind,
  ActivityLog,
  ActivityLogStatus,
  ActivityTemplate,
  DailyContextEntry,
  DailyFactorTemplate,
  FatigueEntry,
  TimeOfDay,
} from '@fatigue/shared';
import type {
  ActivityLogRow,
  ActivityTemplateRow,
  DailyContextEntryRow,
  DailyFactorTemplateRow,
  FatigueEntryRow,
} from './schema.js';

export function serializeFatigueEntry(row: FatigueEntryRow): FatigueEntry {
  return {
    id: row.id,
    entryDate: row.entryDate,
    recordedAt: row.recordedAt.toISOString(),
    timeOfDay: row.timeOfDay as TimeOfDay,
    fatigueLevel: row.fatigueLevel,
    isCrashFlare: row.isCrashFlare,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeActivityTemplate(row: ActivityTemplateRow): ActivityTemplate {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as ActivityKind,
    defaultImpact: row.defaultImpact,
    category: row.category,
    defaultDurationMinutes: row.defaultDurationMinutes,
    notes: row.notes,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeActivityLog(row: ActivityLogRow): ActivityLog {
  return {
    id: row.id,
    status: row.status as ActivityLogStatus,
    activityDate: row.activityDate,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    timeOfDay: (row.timeOfDay as TimeOfDay | null) ?? null,
    activityTemplateId: row.activityTemplateId,
    activityName: row.activityName,
    kind: row.kind as ActivityKind,
    category: row.category,
    impactLevel: row.impactLevel,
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
