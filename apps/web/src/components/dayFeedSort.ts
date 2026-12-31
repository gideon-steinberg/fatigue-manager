import {
  nzDateAndTimeToIso,
  type ActivityLog,
  type FatigueEntry,
  type UpcomingEvent,
} from '@fatigue/shared';

export type DayFeedItem =
  | {
      type: 'fatigue';
      sortKey: number;
      createdMs: number;
      entry: FatigueEntry;
    }
  | {
      type: 'activity';
      sortKey: number;
      createdMs: number;
      log: ActivityLog;
    }
  | {
      type: 'event';
      sortKey: number;
      createdMs: number;
      event: UpcomingEvent;
    };

export function buildSortedDayFeed(params: {
  fatigueEntries: readonly FatigueEntry[];
  activities: readonly ActivityLog[];
  upcomingEvents?: readonly UpcomingEvent[];
}): DayFeedItem[] {
  const items: DayFeedItem[] = [];

  for (const entry of params.fatigueEntries) {
    items.push({
      type: 'fatigue',
      sortKey: entry.occurredAt ? new Date(entry.occurredAt).getTime() : Number.MAX_SAFE_INTEGER,
      createdMs: new Date(entry.createdAt).getTime(),
      entry,
    });
  }

  for (const log of params.activities) {
    items.push({
      type: 'activity',
      sortKey: log.startedAt ? new Date(log.startedAt).getTime() : Number.MAX_SAFE_INTEGER,
      createdMs: new Date(log.createdAt).getTime(),
      log,
    });
  }

  for (const event of params.upcomingEvents ?? []) {
    items.push({
      type: 'event',
      sortKey: event.startTime
        ? new Date(nzDateAndTimeToIso(event.eventDate, event.startTime)).getTime()
        : Number.MAX_SAFE_INTEGER,
      createdMs: new Date(event.createdAt).getTime(),
      event,
    });
  }

  return items.sort((a, b) => {
    if (a.sortKey !== b.sortKey) {
      return a.sortKey - b.sortKey;
    }
    if (a.type === 'fatigue' && b.type === 'activity') {
      if (b.log.startFatigueEntryId === a.entry.id) {
        return -1;
      }
      if (b.log.endFatigueEntryId === a.entry.id) {
        return 1;
      }
    } else if (a.type === 'activity' && b.type === 'fatigue') {
      if (a.log.startFatigueEntryId === b.entry.id) {
        return 1;
      }
      if (a.log.endFatigueEntryId === b.entry.id) {
        return -1;
      }
    } else if (a.type === 'fatigue' && b.type === 'fatigue') {
      const aStartsSame = a.entry.linkedActivities.some(
        (ref) =>
          ref.role === 'start' &&
          b.entry.linkedActivities.some(
            (other) => other.activityLogId === ref.activityLogId && other.role === 'end',
          ),
      );
      if (aStartsSame) {
        return -1;
      }
      const bStartsSame = b.entry.linkedActivities.some(
        (ref) =>
          ref.role === 'start' &&
          a.entry.linkedActivities.some(
            (other) => other.activityLogId === ref.activityLogId && other.role === 'end',
          ),
      );
      if (bStartsSame) {
        return 1;
      }
    }
    return a.createdMs - b.createdMs;
  });
}
