import {
  formatTime24h,
  getNzTimeParts,
  type ActivityLog,
  type DailyContextEntry,
  type FatigueEntry,
  type TimelineDay,
} from '@fatigue/shared';

export const MINUTES_PER_DAY = 1440;
export const DEFAULT_DAYTIME_START_MINUTE = 300; // 05:00
export const DEFAULT_DAYTIME_END_MINUTE = 1320; // 22:00

export const MIN_SPAN_PACKING_MINUTES = 15;
export const PIN_PACKING_HALF_MINUTES = 10;

export const MIN_BAR_WIDTH_PX = 10;
export const PIN_HALF_SIZE_PX = 7;
export const INSIDE_LABEL_HORIZONTAL_PAD_PX = 14;
export const OUTSIDE_LABEL_GAP_PX = 7;
export const EXTERNAL_LABEL_ROW_GAP_PX = 12;
export const MIN_HOURLY_TICK_SPACING_PX = 52;

export type ChartTimeWindowMode = 'daytime' | 'full24h';

export interface ChartTimeWindow {
  startMinute: number;
  endMinute: number;
  startHour: number;
  endHour: number;
  expandedEarly: boolean;
  expandedLate: boolean;
}

export interface TimelineChartFatiguePoint {
  entry: FatigueEntry;
  minuteOfDay: number;
  epochMs: number;
  clockTime: string;
}

export type TimelineChartActivityShape = 'span' | 'pin';

export interface TimelineChartActivityItem {
  log: ActivityLog;
  shape: TimelineChartActivityShape;
  startMinute: number;
  endMinute: number;
  row: number;
}

export type TimelineActivityLabelPlacement = 'inside' | 'outside-right' | 'outside-left';

export interface PositionedTimelineActivityItem extends TimelineChartActivityItem {
  labelText: string;
  rawX: number;
  rawWidth: number;
  barX: number;
  barWidth: number;
  labelPlacement: TimelineActivityLabelPlacement;
  labelX: number;
  labelWidthPx: number;
  labelMaxWidthPx: number;
  hitX: number;
  hitWidth: number;
}

export interface TimelineDayChartModel {
  date: string;
  dailyContext: DailyContextEntry[];
  timedFatiguePoints: TimelineChartFatiguePoint[];
  untimedFatigueEntries: FatigueEntry[];
  timedActivities: TimelineChartActivityItem[];
  untimedActivities: ActivityLog[];
  swimlaneRowCount: number;
  hasTimedData: boolean;
  hasUntimedEntries: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Converts an ISO-8601 timestamp into Pacific/Auckland wall-clock minutes since 00:00 (0..1440).
 * Returns null if the timestamp is invalid or falls on a different NZ calendar date than expectedDate.
 */
export function isoToNzMinutesOfDay(iso: string, expectedDate: string): number | null {
  const dateObj = new Date(iso);
  if (Number.isNaN(dateObj.getTime())) {
    return null;
  }
  const parts = getNzTimeParts(dateObj);
  const nzDate = `${String(parts.year).padStart(4, '0')}-${pad2(parts.month)}-${pad2(parts.day)}`;
  if (nzDate !== expectedDate) {
    return null;
  }
  const minutes = parts.hour * 60 + parts.minute + parts.second / 60;
  return Math.max(0, Math.min(MINUTES_PER_DAY, minutes));
}

/**
 * Computes the active X-axis time window in minutes (0..1440).
 * - 'daytime' defaults to 05:00–22:00 and automatically expands to whole-hour bounds if any
 *   timed fatigue point or activity falls before 05:00 or after 22:00.
 * - 'full24h' always returns 00:00–24:00.
 */
export function computeChartTimeWindow(
  mode: ChartTimeWindowMode,
  timedFatiguePoints: readonly TimelineChartFatiguePoint[],
  timedActivities: readonly Pick<TimelineChartActivityItem, 'startMinute' | 'endMinute'>[],
): ChartTimeWindow {
  if (mode === 'full24h') {
    return {
      startMinute: 0,
      endMinute: MINUTES_PER_DAY,
      startHour: 0,
      endHour: 24,
      expandedEarly: false,
      expandedLate: false,
    };
  }

  let minMinute = DEFAULT_DAYTIME_START_MINUTE;
  let maxMinute = DEFAULT_DAYTIME_END_MINUTE;

  for (const pt of timedFatiguePoints) {
    if (pt.minuteOfDay < minMinute) {
      minMinute = pt.minuteOfDay;
    }
    if (pt.minuteOfDay > maxMinute) {
      maxMinute = pt.minuteOfDay;
    }
  }

  for (const act of timedActivities) {
    if (act.startMinute < minMinute) {
      minMinute = act.startMinute;
    }
    if (act.endMinute > maxMinute) {
      maxMinute = act.endMinute;
    }
  }

  const startMinute =
    minMinute < DEFAULT_DAYTIME_START_MINUTE
      ? Math.max(0, Math.floor(minMinute / 60) * 60)
      : DEFAULT_DAYTIME_START_MINUTE;
  const endMinute =
    maxMinute > DEFAULT_DAYTIME_END_MINUTE
      ? Math.min(MINUTES_PER_DAY, Math.ceil(maxMinute / 60) * 60)
      : DEFAULT_DAYTIME_END_MINUTE;

  return {
    startMinute,
    endMinute,
    startHour: Math.round(startMinute / 60),
    endHour: Math.round(endMinute / 60),
    expandedEarly: startMinute < DEFAULT_DAYTIME_START_MINUTE,
    expandedLate: endMinute > DEFAULT_DAYTIME_END_MINUTE,
  };
}

/**
 * Generates X-axis hour ticks for [startHour, endHour].
 * Uses 1-hour ticks when spacing is >= 52px; otherwise steps by 2 hours to prevent crowding.
 */
export function buildHourTicks(startHour: number, endHour: number, plotWidthPx: number): number[] {
  const spanHours = Math.max(1, endHour - startHour);
  const pxPerHour = plotWidthPx / spanHours;
  const step = pxPerHour >= MIN_HOURLY_TICK_SPACING_PX ? 1 : 2;

  const ticks: number[] = [];
  for (let h = startHour; h <= endHour; h += step) {
    ticks.push(h);
  }
  const last = ticks[ticks.length - 1];
  if (last !== undefined && last < endHour && (endHour - last) * pxPerHour >= 44) {
    ticks.push(endHour);
  }
  return ticks;
}

const NARROW_CHARS = new Set([
  ' ',
  'i',
  'l',
  'I',
  'j',
  't',
  'f',
  'r',
  '1',
  '.',
  ',',
  ':',
  ';',
  '!',
  '|',
  "'",
  '(',
  ')',
  '[',
  ']',
  '/',
]);

const WIDE_CHARS = new Set([
  'm',
  'w',
  'M',
  'W',
  '@',
  '%',
  '&',
  'G',
  'O',
  'Q',
  'D',
  'H',
  'N',
  'U',
  '—',
]);

/**
 * Deterministic, zero-DOM pixel width estimate for 13px system-ui activity labels.
 * Includes a conservative safety factor so adjacent labels never collide in Chrome.
 */
export function estimateActivityLabelWidthPx(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (NARROW_CHARS.has(ch)) {
      width += 4.5;
    } else if (WIDE_CHARS.has(ch)) {
      width += 10.6;
    } else if (ch >= 'A' && ch <= 'Z') {
      width += 8.9;
    } else {
      width += 7.6;
    }
  }
  return Math.ceil(width * 1.08);
}

interface PackableActivityCandidate {
  log: ActivityLog;
  shape: TimelineChartActivityShape;
  startMinute: number;
  endMinute: number;
  packStart: number;
  packEnd: number;
  createdMs: number;
}

/**
 * Greedy first-fit interval row packing in minute space (base ordering & overlap packing).
 * - Back-to-back spans (>= 15 min) share one row cleanly (prevEnd <= nextStart).
 * - Overlapping spans and colliding start-only pins stack onto separate rows.
 */
export function packActivitySwimlane(
  candidates: readonly Omit<PackableActivityCandidate, 'packStart' | 'packEnd'>[],
): { items: TimelineChartActivityItem[]; rowCount: number } {
  if (candidates.length === 0) {
    return { items: [], rowCount: 1 };
  }

  const enriched: PackableActivityCandidate[] = candidates.map((item) => {
    if (item.shape === 'span') {
      return {
        ...item,
        packStart: item.startMinute,
        packEnd: Math.min(
          MINUTES_PER_DAY,
          Math.max(item.endMinute, item.startMinute + MIN_SPAN_PACKING_MINUTES),
        ),
      };
    }
    return {
      ...item,
      packStart: Math.max(0, item.startMinute - PIN_PACKING_HALF_MINUTES),
      packEnd: Math.min(MINUTES_PER_DAY, item.startMinute + PIN_PACKING_HALF_MINUTES),
    };
  });

  enriched.sort((a, b) => {
    if (a.packStart !== b.packStart) {
      return a.packStart - b.packStart;
    }
    const spanDiff = b.packEnd - b.packStart - (a.packEnd - a.packStart);
    if (spanDiff !== 0) {
      return spanDiff;
    }
    if (a.startMinute !== b.startMinute) {
      return a.startMinute - b.startMinute;
    }
    if (a.createdMs !== b.createdMs) {
      return a.createdMs - b.createdMs;
    }
    return a.log.id.localeCompare(b.log.id);
  });

  const rowEndMinutes: number[] = [];
  const packed: TimelineChartActivityItem[] = [];

  for (const item of enriched) {
    let assignedRow = -1;
    for (let r = 0; r < rowEndMinutes.length; r++) {
      const currentRowEnd = rowEndMinutes[r];
      if (currentRowEnd !== undefined && currentRowEnd <= item.packStart) {
        assignedRow = r;
        break;
      }
    }

    if (assignedRow === -1) {
      assignedRow = rowEndMinutes.length;
      rowEndMinutes.push(item.packEnd);
    } else {
      rowEndMinutes[assignedRow] = item.packEnd;
    }

    packed.push({
      log: item.log,
      shape: item.shape,
      startMinute: item.startMinute,
      endMinute: item.endMinute,
      row: assignedRow,
    });
  }

  return {
    items: packed,
    rowCount: Math.max(1, rowEndMinutes.length),
  };
}

export interface ActivitySwimlaneLayoutOptions {
  plotWidthPx: number;
  windowStartMinute: number;
  windowEndMinute: number;
}

/**
 * Computes pixel-space bar/pin geometry and label-aware multi-row swimlane placement so
 * every timed activity (including short spans and start-only pins) displays a readable,
 * non-overlapping label:
 * - Wide spans place their label cleanly inside the bar (exact back-to-back wide spans share row 0).
 * - Narrow spans and pins place their label outside-right (or flip outside-left near the right edge).
 * - Greedy first-fit row packing reserves horizontal space for bar + external label so labels never collide.
 */
export function layoutActivitySwimlane(
  timedActivities: readonly TimelineChartActivityItem[],
  options: ActivitySwimlaneLayoutOptions,
): { items: PositionedTimelineActivityItem[]; rowCount: number } {
  if (timedActivities.length === 0) {
    return { items: [], rowCount: 1 };
  }

  const plotWidth = Math.max(100, options.plotWidthPx);
  const windowSpan = Math.max(1, options.windowEndMinute - options.windowStartMinute);
  const minuteToPlotX = (minute: number): number => {
    const ratio = (minute - options.windowStartMinute) / windowSpan;
    return Math.max(0, Math.min(plotWidth, ratio * plotWidth));
  };

  interface LayoutCandidate {
    item: TimelineChartActivityItem;
    labelText: string;
    rawX: number;
    rawWidth: number;
    barX: number;
    barWidth: number;
    labelPlacement: TimelineActivityLabelPlacement;
    labelX: number;
    labelWidthPx: number;
    labelMaxWidthPx: number;
    hitX: number;
    hitWidth: number;
    occStartPx: number;
    occEndPx: number;
    createdMs: number;
  }

  const candidates: LayoutCandidate[] = timedActivities.map((item) => {
    const labelText = `${item.log.activityName}${item.log.timesAreEstimated ? ' (est.)' : ''}`;
    const labelWidthPx = estimateActivityLabelWidthPx(labelText);
    const createdMs = new Date(item.log.createdAt).getTime();

    if (item.shape === 'span') {
      const rawX = minuteToPlotX(item.startMinute);
      const rawX2 = minuteToPlotX(item.endMinute);
      const rawWidth = Math.max(0, rawX2 - rawX);

      const inset = rawWidth >= 4 ? 1 : 0;
      const insetX = rawX + inset;
      const insetWidth = Math.max(MIN_BAR_WIDTH_PX, rawWidth - inset * 2);
      const barX = Math.min(insetX, Math.max(0, plotWidth - MIN_BAR_WIDTH_PX));
      const barWidth = Math.min(insetWidth, Math.max(MIN_BAR_WIDTH_PX, plotWidth - barX));
      const barRight = barX + barWidth;

      if (barWidth >= labelWidthPx + INSIDE_LABEL_HORIZONTAL_PAD_PX) {
        return {
          item,
          labelText,
          rawX,
          rawWidth: Math.max(2, rawWidth),
          barX,
          barWidth,
          labelPlacement: 'inside',
          labelX: barX + 7,
          labelWidthPx,
          labelMaxWidthPx: Math.max(0, barWidth - 10),
          hitX: barX,
          hitWidth: barWidth,
          // Inside-labeled bars already carry a 1px inset on each side, so exact back-to-back bars share row 0 cleanly
          occStartPx: barX,
          occEndPx: barRight,
          createdMs,
        };
      }

      const spaceRight = Math.max(0, plotWidth - (barRight + OUTSIDE_LABEL_GAP_PX));
      const spaceLeft = Math.max(0, barX - OUTSIDE_LABEL_GAP_PX);
      const placeLeft = labelWidthPx > spaceRight && spaceLeft > spaceRight;

      if (placeLeft) {
        const clampedLabelWidth = Math.min(labelWidthPx, spaceLeft);
        const labelX = barX - OUTSIDE_LABEL_GAP_PX;
        const labelLeft = Math.max(0, labelX - clampedLabelWidth);
        return {
          item,
          labelText,
          rawX,
          rawWidth: Math.max(2, rawWidth),
          barX,
          barWidth,
          labelPlacement: 'outside-left',
          labelX,
          labelWidthPx,
          labelMaxWidthPx: spaceLeft,
          hitX: labelLeft,
          hitWidth: Math.max(barWidth, barRight - labelLeft),
          occStartPx: Math.max(0, labelLeft - EXTERNAL_LABEL_ROW_GAP_PX),
          occEndPx: Math.min(plotWidth, barRight + 2),
          createdMs,
        };
      }

      const clampedLabelWidth = Math.min(labelWidthPx, spaceRight);
      const labelX = barRight + OUTSIDE_LABEL_GAP_PX;
      const labelRight = Math.min(plotWidth, labelX + clampedLabelWidth);
      return {
        item,
        labelText,
        rawX,
        rawWidth: Math.max(2, rawWidth),
        barX,
        barWidth,
        labelPlacement: 'outside-right',
        labelX,
        labelWidthPx,
        labelMaxWidthPx: spaceRight,
        hitX: barX,
        hitWidth: Math.max(barWidth, labelRight - barX),
        occStartPx: Math.max(0, barX - 2),
        occEndPx: Math.min(plotWidth, labelRight + EXTERNAL_LABEL_ROW_GAP_PX),
        createdMs,
      };
    }

    // Start-only pin marker (diamond centered at cx)
    const cx = minuteToPlotX(item.startMinute);
    const barX = Math.max(0, cx - PIN_HALF_SIZE_PX);
    const barWidth = PIN_HALF_SIZE_PX * 2;
    const pinRight = Math.min(plotWidth, cx + PIN_HALF_SIZE_PX);
    const pinLeft = Math.max(0, cx - PIN_HALF_SIZE_PX);

    const spaceRight = Math.max(0, plotWidth - (pinRight + OUTSIDE_LABEL_GAP_PX));
    const spaceLeft = Math.max(0, pinLeft - OUTSIDE_LABEL_GAP_PX);
    const placeLeft = labelWidthPx > spaceRight && spaceLeft > spaceRight;

    if (placeLeft) {
      const clampedLabelWidth = Math.min(labelWidthPx, spaceLeft);
      const labelX = pinLeft - OUTSIDE_LABEL_GAP_PX;
      const labelLeft = Math.max(0, labelX - clampedLabelWidth);
      return {
        item,
        labelText,
        rawX: cx,
        rawWidth: 2,
        barX,
        barWidth,
        labelPlacement: 'outside-left',
        labelX,
        labelWidthPx,
        labelMaxWidthPx: spaceLeft,
        hitX: labelLeft,
        hitWidth: Math.max(barWidth, pinRight - labelLeft),
        occStartPx: Math.max(0, labelLeft - EXTERNAL_LABEL_ROW_GAP_PX),
        occEndPx: Math.min(plotWidth, pinRight + 4),
        createdMs,
      };
    }

    const clampedLabelWidth = Math.min(labelWidthPx, spaceRight);
    const labelX = pinRight + OUTSIDE_LABEL_GAP_PX;
    const labelRight = Math.min(plotWidth, labelX + clampedLabelWidth);
    return {
      item,
      labelText,
      rawX: cx,
      rawWidth: 2,
      barX,
      barWidth,
      labelPlacement: 'outside-right',
      labelX,
      labelWidthPx,
      labelMaxWidthPx: spaceRight,
      hitX: pinLeft,
      hitWidth: Math.max(barWidth, labelRight - pinLeft),
      occStartPx: Math.max(0, pinLeft - 4),
      occEndPx: Math.min(plotWidth, labelRight + EXTERNAL_LABEL_ROW_GAP_PX),
      createdMs,
    };
  });

  candidates.sort((a, b) => {
    if (a.item.startMinute !== b.item.startMinute) {
      return a.item.startMinute - b.item.startMinute;
    }
    const spanDiff =
      b.item.endMinute - b.item.startMinute - (a.item.endMinute - a.item.startMinute);
    if (spanDiff !== 0) {
      return spanDiff;
    }
    if (a.createdMs !== b.createdMs) {
      return a.createdMs - b.createdMs;
    }
    return a.item.log.id.localeCompare(b.item.log.id);
  });

  const rowEndPx: number[] = [];
  const positioned: PositionedTimelineActivityItem[] = [];

  for (const c of candidates) {
    let assignedRow = -1;
    for (let r = 0; r < rowEndPx.length; r++) {
      const currentEnd = rowEndPx[r];
      if (currentEnd !== undefined && currentEnd <= c.occStartPx) {
        assignedRow = r;
        break;
      }
    }

    if (assignedRow === -1) {
      assignedRow = rowEndPx.length;
      rowEndPx.push(c.occEndPx);
    } else {
      rowEndPx[assignedRow] = c.occEndPx;
    }

    positioned.push({
      ...c.item,
      row: assignedRow,
      labelText: c.labelText,
      rawX: c.rawX,
      rawWidth: c.rawWidth,
      barX: c.barX,
      barWidth: c.barWidth,
      labelPlacement: c.labelPlacement,
      labelX: c.labelX,
      labelWidthPx: c.labelWidthPx,
      labelMaxWidthPx: c.labelMaxWidthPx,
      hitX: c.hitX,
      hitWidth: c.hitWidth,
    });
  }

  return {
    items: positioned,
    rowCount: Math.max(1, rowEndPx.length),
  };
}

/**
 * Builds the pure chart model for a single TimelineDay:
 * - Partitions fatigue check-ins and completed activities into timed (00:00-24:00) vs. untimed.
 * - Sorts timed fatigue check-ins chronologically by UTC epoch (preserving order on DST fall-back days).
 * - Packs timed activities (spans and start-only pins) into non-overlapping swimlane rows.
 */
export function buildTimelineDayChartModel(day: TimelineDay): TimelineDayChartModel {
  const timedFatiguePoints: TimelineChartFatiguePoint[] = [];
  const untimedFatigueEntries: FatigueEntry[] = [];

  for (const entry of day.fatigueEntries) {
    if (!entry.occurredAt) {
      untimedFatigueEntries.push(entry);
      continue;
    }
    const minuteOfDay = isoToNzMinutesOfDay(entry.occurredAt, day.date);
    if (minuteOfDay === null) {
      untimedFatigueEntries.push(entry);
      continue;
    }
    timedFatiguePoints.push({
      entry,
      minuteOfDay,
      epochMs: new Date(entry.occurredAt).getTime(),
      clockTime: formatTime24h(entry.occurredAt),
    });
  }

  timedFatiguePoints.sort((a, b) => {
    if (a.epochMs !== b.epochMs) {
      return a.epochMs - b.epochMs;
    }
    const createdDiff =
      new Date(a.entry.createdAt).getTime() - new Date(b.entry.createdAt).getTime();
    if (createdDiff !== 0) {
      return createdDiff;
    }
    return a.entry.id.localeCompare(b.entry.id);
  });

  const packCandidates: Omit<PackableActivityCandidate, 'packStart' | 'packEnd'>[] = [];
  const untimedActivities: ActivityLog[] = [];

  for (const log of day.activities) {
    if (log.status !== 'completed') {
      continue;
    }
    if (!log.startedAt) {
      untimedActivities.push(log);
      continue;
    }
    const startMinute = isoToNzMinutesOfDay(log.startedAt, day.date);
    if (startMinute === null) {
      untimedActivities.push(log);
      continue;
    }

    const createdMs = new Date(log.createdAt).getTime();
    if (log.endedAt) {
      const endMinute = isoToNzMinutesOfDay(log.endedAt, day.date);
      if (endMinute !== null && endMinute >= startMinute) {
        packCandidates.push({
          log,
          shape: 'span',
          startMinute,
          endMinute,
          createdMs,
        });
        continue;
      }
    }

    packCandidates.push({
      log,
      shape: 'pin',
      startMinute,
      endMinute: startMinute,
      createdMs,
    });
  }

  const { items: timedActivities, rowCount: swimlaneRowCount } =
    packActivitySwimlane(packCandidates);

  return {
    date: day.date,
    dailyContext: [...day.dailyContext],
    timedFatiguePoints,
    untimedFatigueEntries,
    timedActivities,
    untimedActivities,
    swimlaneRowCount,
    hasTimedData: timedFatiguePoints.length > 0 || timedActivities.length > 0,
    hasUntimedEntries: untimedFatigueEntries.length > 0 || untimedActivities.length > 0,
  };
}
