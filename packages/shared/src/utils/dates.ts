import { APP_LOCALE, APP_TIMEZONE } from './locale.js';

export interface NzTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const nzPartsFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDateStrict(dateStr: string): { year: number; month: number; day: number } {
  const match = ISO_DATE_RE.exec(dateStr);
  if (!match) {
    throw new RangeError(`Invalid ISO calendar date (expected YYYY-MM-DD): ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new RangeError(`Non-existent calendar date: ${dateStr}`);
  }
  return { year, month, day };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Extracts Pacific/Auckland wall-clock date/time parts (DST-aware for NZST/NZDT). */
export function getNzTimeParts(date: Date = new Date()): NzTimeParts {
  const parts = nzPartsFormatter.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((p) => p.type === type);
    if (!part) {
      throw new Error(`Missing Intl date part: ${type}`);
    }
    return Number(part.value);
  };

  return {
    year: lookup('year'),
    month: lookup('month'),
    day: lookup('day'),
    hour: lookup('hour'),
    minute: lookup('minute'),
    second: lookup('second'),
  };
}

/** Returns the New Zealand (Pacific/Auckland) calendar date string YYYY-MM-DD. */
export function getNzDateString(date: Date = new Date()): string {
  const { year, month, day } = getNzTimeParts(date);
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

/** Pure civil-date arithmetic on YYYY-MM-DD strings, immune to 23h/25h DST days. */
export function addCalendarDays(dateStr: string, days: number): string {
  const { year, month, day } = parseIsoDateStrict(dateStr);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return `${String(result.getUTCFullYear()).padStart(4, '0')}-${pad2(
    result.getUTCMonth() + 1,
  )}-${pad2(result.getUTCDate())}`;
}

/** Returns the Monday (YYYY-MM-DD) starting the NZ week containing dateStr. */
export function getStartOfNzWeek(dateStr: string): string {
  const { year, month, day } = parseIsoDateStrict(dateStr);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun, 1=Mon, ...
  const daysSinceMonday = (utcDay + 6) % 7;
  return addCalendarDays(dateStr, -daysSinceMonday);
}

const TIME_24H_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Converts an ISO timestamp into Pacific/Auckland calendar date (YYYY-MM-DD) and 24h time (HH:mm). */
export function isoToNzDateAndTime(input: Date | string): { date: string; time: string } {
  const dateObj = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dateObj.getTime())) {
    throw new RangeError(`Invalid timestamp: ${String(input)}`);
  }
  const parts = getNzTimeParts(dateObj);
  return {
    date: `${String(parts.year).padStart(4, '0')}-${pad2(parts.month)}-${pad2(parts.day)}`,
    time: `${pad2(parts.hour)}:${pad2(parts.minute)}`,
  };
}

/**
 * Converts a Pacific/Auckland wall-clock date (YYYY-MM-DD) and 24-hour time (HH:mm)
 * into a UTC ISO-8601 timestamp string using DST-safe two-pass IANA offset resolution.
 */
export function nzDateAndTimeToIso(dateStr: string, timeStr: string): string {
  const { year, month, day } = parseIsoDateStrict(dateStr);
  const match = TIME_24H_RE.exec(timeStr);
  if (!match) {
    throw new RangeError(`Invalid 24-hour time (expected HH:mm): ${timeStr}`);
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);

  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const offsetAt = (ms: number): number => {
    const p = getNzTimeParts(new Date(ms));
    const nzWallMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    return nzWallMs - ms;
  };

  const firstPassMs = targetWallMs - offsetAt(targetWallMs);
  const finalMs = targetWallMs - offsetAt(firstPassMs);
  return new Date(finalMs).toISOString();
}

/**
 * Computes positive whole-minute duration between startedAt and endedAt (minimum 1 minute).
 * Throws RangeError if timestamps are invalid or endedAt < startedAt.
 */
export function computeDurationMinutes(startedAt: Date | string, endedAt: Date | string): number {
  const startMs = (startedAt instanceof Date ? startedAt : new Date(startedAt)).getTime();
  const endMs = (endedAt instanceof Date ? endedAt : new Date(endedAt)).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    throw new RangeError('Invalid start or end timestamp');
  }
  if (endMs < startMs) {
    throw new RangeError('endedAt must be greater than or equal to startedAt');
  }
  return Math.max(1, Math.round((endMs - startMs) / 60_000));
}
