export const APP_TIMEZONE = 'Pacific/Auckland' as const;
export const APP_LOCALE = 'en-NZ' as const;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function toFormattableDate(input: Date | string): Date {
  if (input instanceof Date) {
    return input;
  }

  const dateOnlyMatch = ISO_DATE_RE.exec(input);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    // 00:00 UTC is 12:00 NZST or 13:00 NZDT — always inside the same NZ calendar date,
    // including across 23-hour spring-forward and 25-hour fall-back DST transition days.
    return new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  }

  return new Date(input);
}

const dateHeaderFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  timeZone: APP_TIMEZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

const dateShortFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  timeZone: APP_TIMEZONE,
  day: 'numeric',
  month: 'short',
});

const dateLongFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  timeZone: APP_TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const dateNumericFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  timeZone: APP_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const time24hFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  timeZone: APP_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Formats a date as NZ day-first header, e.g. "Wed, 30 Dec". */
export function formatDateHeader(input: Date | string): string {
  return dateHeaderFormatter.format(toFormattableDate(input));
}

/** Formats a date as NZ day-first short date, e.g. "30 Dec". */
export function formatDateShort(input: Date | string): string {
  return dateShortFormatter.format(toFormattableDate(input));
}

/** Formats a date as NZ day-first long date, e.g. "30 Dec 2026". */
export function formatDateLong(input: Date | string): string {
  return dateLongFormatter.format(toFormattableDate(input));
}

/** Formats a date as NZ day-first numeric date, e.g. "30/12/2026". */
export function formatDateNumeric(input: Date | string): string {
  return dateNumericFormatter.format(toFormattableDate(input));
}

/** Formats a timestamp in 24-hour Pacific/Auckland local time, e.g. "14:20". */
export function formatTime24h(input: Date | string): string {
  return time24hFormatter.format(toFormattableDate(input));
}

/**
 * Formats an in-progress activity start label in Pacific/Auckland time:
 * - Same NZ calendar day as todayNz: "Started 14:20"
 * - Earlier/different NZ calendar day: "Started 29 Dec, 14:20"
 */
export function formatStartedAtLabel(startedAt: Date | string, todayNz: string): string {
  const dateObj = toFormattableDate(startedAt);
  const parts = new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dateObj);
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const startedDateNz = `${year}-${month}-${day}`;
  const timeStr = formatTime24h(dateObj);

  if (startedDateNz === todayNz) {
    return `Started ${timeStr}`;
  }
  return `Started ${formatDateShort(dateObj)}, ${timeStr}`;
}

/** Formats a number using the New Zealand locale (en-NZ). */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(APP_LOCALE, options).format(value);
}

/**
 * Formats an activity's start/end time range in 24-hour Pacific/Auckland time.
 * Prefixes with "~" when timesAreEstimated is true (e.g. "~14:00–15:30" or "~14:00").
 */
export function formatActivityTimeRange(
  startedAt: Date | string | null | undefined,
  endedAt: Date | string | null | undefined,
  timesAreEstimated = false,
): string | null {
  if (!startedAt) {
    return null;
  }
  const prefix = timesAreEstimated ? '~' : '';
  const startLabel = formatTime24h(startedAt);
  if (endedAt) {
    return `${prefix}${startLabel}–${formatTime24h(endedAt)}`;
  }
  return `${prefix}${startLabel}`;
}
