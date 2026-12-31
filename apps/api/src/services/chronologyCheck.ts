import { and, desc, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import {
  deriveTimeOfDay,
  formatActivityTimeRange,
  formatDateShort,
  formatTime24h,
  getNzDateString,
  getNzTimeParts,
  type ActivityLog,
  type ChronologyCheckQuery,
  type ChronologyCheckResponse,
  type ChronologyIssue,
  type FatigueEntry,
  type TimeOfDay,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityLogs, fatigueEntries } from '../db/schema.js';
import { serializeFatigueEntry } from '../db/serializers.js';
import { fetchLinkedActivitiesByFatigueIds, hydrateActivityLogs } from './activityCheckIns.js';

const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night',
};

function timeOfDayRank(tod: TimeOfDay, earlyMorningNight = false): number {
  switch (tod) {
    case 'morning':
      return 1;
    case 'afternoon':
      return 2;
    case 'evening':
      return 3;
    case 'night':
      return earlyMorningNight ? 0 : 4;
  }
}

function isEarlyMorningIso(iso: string | null | undefined): boolean {
  if (!iso) {
    return false;
  }
  const { hour } = getNzTimeParts(new Date(iso));
  return hour < 5;
}

function hasValidSameDayOccurredAt(entry: {
  entryDate: string;
  occurredAt: string | null;
}): boolean {
  return (
    entry.occurredAt !== null && getNzDateString(new Date(entry.occurredAt)) === entry.entryDate
  );
}

function formatCheckInWhen(entry: FatigueEntry): string {
  const datePart = formatDateShort(entry.entryDate);
  const todPart = TIME_OF_DAY_LABELS[entry.timeOfDay];
  if (entry.occurredAt) {
    return `${datePart}, ${formatTime24h(entry.occurredAt)} (${todPart})`;
  }
  return `${datePart} (${todPart})`;
}

export interface EvaluateChronologyInput {
  activities: ActivityLog[];
  fatigueEntries: FatigueEntry[];
  linkedFatigueById?: Map<string, FatigueEntry>;
  checkedFrom?: string | null;
  checkedTo?: string | null;
}

/**
 * Pure chronological integrity evaluator across completed activities and fatigue check-ins.
 * Designed for deterministic unit testing as well as DB-backed API execution.
 */
export function evaluateChronologyIssues(input: EvaluateChronologyInput): ChronologyCheckResponse {
  const completedActivities = input.activities.filter((a) => a.status === 'completed');
  const allFatigueById = new Map<string, FatigueEntry>();

  if (input.linkedFatigueById) {
    for (const [id, entry] of input.linkedFatigueById.entries()) {
      allFatigueById.set(id, entry);
    }
  }
  for (const entry of input.fatigueEntries) {
    allFatigueById.set(entry.id, entry);
  }

  const issues: ChronologyIssue[] = [];

  for (const activity of completedActivities) {
    const startDateNz = activity.startedAt ? getNzDateString(new Date(activity.startedAt)) : null;
    const endDateNz = activity.endedAt ? getNzDateString(new Date(activity.endedAt)) : null;
    const startMatchesActivityDate = startDateNz === null || startDateNz === activity.activityDate;
    const endMatchesActivityDate = endDateNz === null || endDateNz === activity.activityDate;
    const hasTimestampDateMismatch = !startMatchesActivityDate || !endMatchesActivityDate;

    const startEntry = activity.startFatigueEntryId
      ? (allFatigueById.get(activity.startFatigueEntryId) ?? null)
      : null;
    const endEntry = activity.endFatigueEntryId
      ? (allFatigueById.get(activity.endFatigueEntryId) ?? null)
      : null;

    // 1. Internal activity timestamp vs activityDate mismatch (e.g., legacy midnight crossing)
    if (hasTimestampDateMismatch) {
      const parts: string[] = [];
      if (startDateNz && startDateNz !== activity.activityDate) {
        parts.push(
          `start time falls on ${formatDateShort(startDateNz)} (${formatTime24h(activity.startedAt!)})`,
        );
      }
      if (endDateNz && endDateNz !== activity.activityDate) {
        parts.push(
          `end time falls on ${formatDateShort(endDateNz)} (${formatTime24h(activity.endedAt!)})`,
        );
      }
      issues.push({
        id: `activity_timestamp_date_mismatch:${activity.id}`,
        code: 'activity_timestamp_date_mismatch',
        severity: 'error',
        date: activity.activityDate,
        title: 'Activity timestamp outside activity date',
        message: `"${activity.activityName}" is logged on ${formatDateShort(activity.activityDate)}, but its ${parts.join(' and ')}. Activities must stay within a single calendar day.`,
        timesAreEstimated: activity.timesAreEstimated,
        activities: [activity],
        fatigueEntries: [],
      });
    }

    // 2. Activity timeOfDay vs startedAt mismatch
    if (activity.startedAt && activity.timeOfDay && startMatchesActivityDate) {
      const derivedStartTod = deriveTimeOfDay(new Date(activity.startedAt));
      if (derivedStartTod !== activity.timeOfDay) {
        issues.push({
          id: `activity_time_of_day_mismatch:${activity.id}`,
          code: 'activity_time_of_day_mismatch',
          severity: 'warning',
          date: activity.activityDate,
          title: 'Activity time of day disagrees with start time',
          message: `"${activity.activityName}" starts at ${formatTime24h(activity.startedAt)} (${TIME_OF_DAY_LABELS[derivedStartTod]}), but is tagged as ${TIME_OF_DAY_LABELS[activity.timeOfDay]}.`,
          timesAreEstimated: activity.timesAreEstimated,
          activities: [activity],
          fatigueEntries: [],
        });
      }
    }

    // 3. Linked check-in date mismatches
    if (startEntry && startEntry.entryDate !== activity.activityDate) {
      issues.push({
        id: `checkin_date_mismatch:${activity.id}:start:${startEntry.id}`,
        code: 'checkin_date_mismatch',
        severity: 'error',
        date: activity.activityDate,
        title: 'Starting check-in is on a different date',
        message: `"${activity.activityName}" is logged on ${formatDateShort(activity.activityDate)}, but its starting check-in (Fatigue ${startEntry.fatigueLevel}) is dated ${formatDateShort(startEntry.entryDate)}.`,
        timesAreEstimated: activity.timesAreEstimated,
        activities: [activity],
        fatigueEntries: [startEntry],
      });
    }

    if (endEntry && endEntry.entryDate !== activity.activityDate) {
      issues.push({
        id: `checkin_date_mismatch:${activity.id}:end:${endEntry.id}`,
        code: 'checkin_date_mismatch',
        severity: 'error',
        date: activity.activityDate,
        title: 'Ending check-in is on a different date',
        message: `"${activity.activityName}" is logged on ${formatDateShort(activity.activityDate)}, but its ending check-in (Fatigue ${endEntry.fatigueLevel}) is dated ${formatDateShort(endEntry.entryDate)}.`,
        timesAreEstimated: activity.timesAreEstimated,
        activities: [activity],
        fatigueEntries: [endEntry],
      });
    }

    // 4. Start check-in after end check-in
    if (startEntry && endEntry) {
      const earlyStart = isEarlyMorningIso(startEntry.occurredAt ?? activity.startedAt);
      const earlyEnd = isEarlyMorningIso(
        endEntry.occurredAt ?? activity.endedAt ?? activity.startedAt,
      );

      let startAfterEnd = false;
      if (startEntry.entryDate > endEntry.entryDate) {
        startAfterEnd = true;
      } else if (startEntry.entryDate === endEntry.entryDate) {
        if (hasValidSameDayOccurredAt(startEntry) && hasValidSameDayOccurredAt(endEntry)) {
          const startOccurredMs = new Date(startEntry.occurredAt!).getTime();
          const endOccurredMs = new Date(endEntry.occurredAt!).getTime();
          if (startOccurredMs > endOccurredMs) {
            startAfterEnd = true;
          } else if (startOccurredMs === endOccurredMs) {
            startAfterEnd =
              timeOfDayRank(startEntry.timeOfDay, earlyStart) >
              timeOfDayRank(endEntry.timeOfDay, earlyEnd);
          }
        } else {
          startAfterEnd =
            timeOfDayRank(startEntry.timeOfDay, earlyStart) >
            timeOfDayRank(endEntry.timeOfDay, earlyEnd);
        }
      }

      if (startAfterEnd) {
        issues.push({
          id: `start_checkin_after_end_checkin:${activity.id}`,
          code: 'start_checkin_after_end_checkin',
          severity: 'error',
          date: activity.activityDate,
          title: 'Starting check-in is after ending check-in',
          message: `On "${activity.activityName}", the starting check-in (Fatigue ${startEntry.fatigueLevel}, ${formatCheckInWhen(startEntry)}) comes after the ending check-in (Fatigue ${endEntry.fatigueLevel}, ${formatCheckInWhen(endEntry)}).`,
          timesAreEstimated: activity.timesAreEstimated,
          activities: [activity],
          fatigueEntries: [startEntry, endEntry],
        });
      }
    }

    // 5. Linked check-in time conflicts with activity start/end times
    if (activity.startedAt && !hasTimestampDateMismatch) {
      const activityStartMs = new Date(activity.startedAt).getTime();
      const activityEndMs = activity.endedAt ? new Date(activity.endedAt).getTime() : null;
      const startTod = deriveTimeOfDay(new Date(activity.startedAt));
      const endTod = activity.endedAt ? deriveTimeOfDay(new Date(activity.endedAt)) : startTod;
      const earlyStart = isEarlyMorningIso(activity.startedAt);
      const earlyEnd = isEarlyMorningIso(activity.endedAt ?? activity.startedAt);
      const timeRangeText =
        formatActivityTimeRange(activity.startedAt, activity.endedAt, activity.timesAreEstimated) ??
        formatTime24h(activity.startedAt);

      if (startEntry && startEntry.entryDate === activity.activityDate) {
        const startCheckInEarly = isEarlyMorningIso(startEntry.occurredAt ?? activity.startedAt);
        const startTodAfterActivity =
          timeOfDayRank(startEntry.timeOfDay, startCheckInEarly) > timeOfDayRank(endTod, earlyEnd);
        const startOccurredAfterEnd =
          hasValidSameDayOccurredAt(startEntry) &&
          activityEndMs !== null &&
          new Date(startEntry.occurredAt!).getTime() > activityEndMs;

        if (startTodAfterActivity || startOccurredAfterEnd) {
          issues.push({
            id: `checkin_time_conflicts_with_activity:${activity.id}:start:${startEntry.id}`,
            code: 'checkin_time_conflicts_with_activity',
            severity: 'error',
            date: activity.activityDate,
            title: 'Starting check-in time conflicts with activity',
            message: `"${activity.activityName}" (${timeRangeText}) links a starting check-in (Fatigue ${startEntry.fatigueLevel}) from ${formatCheckInWhen(startEntry)}, which falls after the activity.`,
            timesAreEstimated: activity.timesAreEstimated,
            activities: [activity],
            fatigueEntries: [startEntry],
          });
        }
      }

      if (endEntry && endEntry.entryDate === activity.activityDate) {
        const endCheckInEarly = isEarlyMorningIso(
          endEntry.occurredAt ?? activity.endedAt ?? activity.startedAt,
        );
        const endTodBeforeActivity =
          timeOfDayRank(endEntry.timeOfDay, endCheckInEarly) < timeOfDayRank(startTod, earlyStart);
        const endOccurredBeforeStart =
          hasValidSameDayOccurredAt(endEntry) &&
          new Date(endEntry.occurredAt!).getTime() < activityStartMs;

        if (endTodBeforeActivity || endOccurredBeforeStart) {
          issues.push({
            id: `checkin_time_conflicts_with_activity:${activity.id}:end:${endEntry.id}`,
            code: 'checkin_time_conflicts_with_activity',
            severity: 'error',
            date: activity.activityDate,
            title: 'Ending check-in time conflicts with activity',
            message: `"${activity.activityName}" (${timeRangeText}) links an ending check-in (Fatigue ${endEntry.fatigueLevel}) from ${formatCheckInWhen(endEntry)}, which falls before the activity started.`,
            timesAreEstimated: activity.timesAreEstimated,
            activities: [activity],
            fatigueEntries: [endEntry],
          });
        }
      }
    }
  }

  // 6. Overlapping completed activities on the same NZ calendar date
  const timedByDate = new Map<string, ActivityLog[]>();
  for (const activity of completedActivities) {
    if (!activity.startedAt || !activity.endedAt) {
      continue;
    }
    const list = timedByDate.get(activity.activityDate) ?? [];
    list.push(activity);
    timedByDate.set(activity.activityDate, list);
  }

  for (const [date, dayActivities] of timedByDate.entries()) {
    dayActivities.sort((a, b) => {
      const startDiff = new Date(a.startedAt!).getTime() - new Date(b.startedAt!).getTime();
      if (startDiff !== 0) {
        return startDiff;
      }
      const endDiff = new Date(a.endedAt!).getTime() - new Date(b.endedAt!).getTime();
      if (endDiff !== 0) {
        return endDiff;
      }
      return a.id.localeCompare(b.id);
    });

    for (let i = 0; i < dayActivities.length; i += 1) {
      const a = dayActivities[i]!;
      const aStart = new Date(a.startedAt!).getTime();
      const aEnd = new Date(a.endedAt!).getTime();

      for (let j = i + 1; j < dayActivities.length; j += 1) {
        const b = dayActivities[j]!;
        const bStart = new Date(b.startedAt!).getTime();
        const bEnd = new Date(b.endedAt!).getTime();

        // Touching intervals (aEnd === bStart) are valid back-to-back activities
        if (bStart >= aEnd) {
          break;
        }
        if (aStart < bEnd && bStart < aEnd) {
          const rangeA = formatActivityTimeRange(a.startedAt, a.endedAt, a.timesAreEstimated);
          const rangeB = formatActivityTimeRange(b.startedAt, b.endedAt, b.timesAreEstimated);
          issues.push({
            id: `overlapping_activities:${a.id}:${b.id}`,
            code: 'overlapping_activities',
            severity: 'error',
            date,
            title: 'Overlapping completed activities',
            message: `"${a.activityName}" (${rangeA ?? ''}) and "${b.activityName}" (${rangeB ?? ''}) overlap on ${formatDateShort(date)}.`,
            timesAreEstimated: a.timesAreEstimated || b.timesAreEstimated,
            activities: [a, b],
            fatigueEntries: [],
          });
        }
      }
    }
  }

  // 7. Timed fatigue check-ins whose occurredAt disagrees with entryDate or timeOfDay
  for (const entry of input.fatigueEntries) {
    if (!entry.occurredAt) {
      continue;
    }
    const occurredDateNz = getNzDateString(new Date(entry.occurredAt));
    if (occurredDateNz !== entry.entryDate) {
      issues.push({
        id: `fatigue_timestamp_date_mismatch:${entry.id}`,
        code: 'fatigue_timestamp_date_mismatch',
        severity: 'error',
        date: entry.entryDate,
        title: 'Check-in timestamp outside entry date',
        message: `Fatigue ${entry.fatigueLevel} is dated ${formatDateShort(entry.entryDate)}, but its time falls on ${formatDateShort(occurredDateNz)} (${formatTime24h(entry.occurredAt)}).`,
        timesAreEstimated: false,
        activities: [],
        fatigueEntries: [entry],
      });
      continue;
    }
    const derivedTod = deriveTimeOfDay(new Date(entry.occurredAt));
    if (derivedTod === entry.timeOfDay) {
      continue;
    }
    issues.push({
      id: `fatigue_time_of_day_mismatch:${entry.id}`,
      code: 'fatigue_time_of_day_mismatch',
      severity: 'warning',
      date: entry.entryDate,
      title: 'Check-in time of day disagrees with check-in time',
      message: `Fatigue ${entry.fatigueLevel} on ${formatDateShort(entry.entryDate)} has time ${formatTime24h(entry.occurredAt)} (${TIME_OF_DAY_LABELS[derivedTod]}), but is tagged as ${TIME_OF_DAY_LABELS[entry.timeOfDay]}.`,
      timesAreEstimated: false,
      activities: [],
      fatigueEntries: [entry],
    });
  }

  issues.sort((a, b) => {
    if (a.date !== b.date) {
      return b.date.localeCompare(a.date);
    }
    const sevRank = (s: ChronologyIssue['severity']) => (s === 'error' ? 0 : 1);
    if (sevRank(a.severity) !== sevRank(b.severity)) {
      return sevRank(a.severity) - sevRank(b.severity);
    }
    return a.id.localeCompare(b.id);
  });

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.length - errorCount;

  return {
    checkedFrom: input.checkedFrom ?? null,
    checkedTo: input.checkedTo ?? null,
    summary: {
      totalIssues: issues.length,
      errorCount,
      warningCount,
      checkedActivitiesCount: completedActivities.length,
      checkedFatigueEntriesCount: input.fatigueEntries.length,
    },
    items: issues,
  };
}

export async function runChronologyCheck(
  db: DbClient['db'],
  query: ChronologyCheckQuery,
): Promise<ChronologyCheckResponse> {
  const activityConditions: SQL[] = [eq(activityLogs.status, 'completed')];
  if (query.from) {
    activityConditions.push(gte(activityLogs.activityDate, query.from));
  }
  if (query.to) {
    activityConditions.push(lte(activityLogs.activityDate, query.to));
  }

  const activityRows = await db
    .select()
    .from(activityLogs)
    .where(and(...activityConditions))
    .orderBy(desc(activityLogs.activityDate), desc(activityLogs.createdAt));

  const fatigueConditions: SQL[] = [];
  if (query.from) {
    fatigueConditions.push(gte(fatigueEntries.entryDate, query.from));
  }
  if (query.to) {
    fatigueConditions.push(lte(fatigueEntries.entryDate, query.to));
  }

  const rangeFatigueRows = await db
    .select()
    .from(fatigueEntries)
    .where(fatigueConditions.length > 0 ? and(...fatigueConditions) : undefined)
    .orderBy(
      desc(fatigueEntries.entryDate),
      sql`${fatigueEntries.occurredAt} DESC NULLS LAST`,
      desc(fatigueEntries.recordedAt),
    );

  const rangeFatigueIds = new Set(rangeFatigueRows.map((r) => r.id));
  const extraLinkedIds = new Set<string>();
  for (const row of activityRows) {
    if (row.startFatigueEntryId && !rangeFatigueIds.has(row.startFatigueEntryId)) {
      extraLinkedIds.add(row.startFatigueEntryId);
    }
    if (row.endFatigueEntryId && !rangeFatigueIds.has(row.endFatigueEntryId)) {
      extraLinkedIds.add(row.endFatigueEntryId);
    }
  }

  const extraFatigueRows =
    extraLinkedIds.size > 0
      ? await db
          .select()
          .from(fatigueEntries)
          .where(inArray(fatigueEntries.id, Array.from(extraLinkedIds)))
      : [];

  const allFatigueRows = [...rangeFatigueRows, ...extraFatigueRows];
  const linkedMap = await fetchLinkedActivitiesByFatigueIds(
    db,
    allFatigueRows.map((r) => r.id),
  );

  const hydratedRangeFatigue = rangeFatigueRows.map((row) =>
    serializeFatigueEntry(row, linkedMap.get(row.id) ?? []),
  );
  const linkedFatigueById = new Map<string, FatigueEntry>();
  for (const row of allFatigueRows) {
    linkedFatigueById.set(row.id, serializeFatigueEntry(row, linkedMap.get(row.id) ?? []));
  }

  const hydratedActivities = await hydrateActivityLogs(db, activityRows);

  return evaluateChronologyIssues({
    activities: hydratedActivities,
    fatigueEntries: hydratedRangeFatigue,
    linkedFatigueById,
    checkedFrom: query.from ?? null,
    checkedTo: query.to ?? null,
  });
}
