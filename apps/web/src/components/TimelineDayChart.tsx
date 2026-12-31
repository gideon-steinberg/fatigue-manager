import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatActivityTimeRange, formatDateHeader, type TimelineDay } from '@fatigue/shared';
import {
  ACTIVITY_KIND_META,
  formatActivityFatigueSummary,
  getFatigueBadgeColors,
} from './activityKindMeta';
import {
  PIN_HALF_SIZE_PX,
  buildHourTicks,
  buildTimelineDayChartModel,
  computeChartTimeWindow,
  layoutActivitySwimlane,
  type ChartTimeWindowMode,
  type PositionedTimelineActivityItem,
  type TimelineChartFatiguePoint,
} from './timelineDayChartModel';

export interface TimelineDayChartProps {
  day: TimelineDay;
  todayNz: string;
  timeWindowMode?: ChartTimeWindowMode;
  onTimeWindowModeChange?: (mode: ChartTimeWindowMode) => void;
  onSwitchToList: () => void;
}

const DEFAULT_CHART_WIDTH = 1040;
const MIN_MEASURED_WIDTH = 480;
const MARGIN_LEFT = 42;
const MARGIN_RIGHT = 52;

const FATIGUE_HEADER_Y = 16;
const FATIGUE_TOP = 28;
const FATIGUE_HEIGHT = 300;
const FATIGUE_BOTTOM = FATIGUE_TOP + FATIGUE_HEIGHT;
const FATIGUE_INNER_PAD = 14;

const SWIMLANE_HEADER_GAP = 24;
const SWIMLANE_HEADER_Y = FATIGUE_BOTTOM + SWIMLANE_HEADER_GAP;
const SWIMLANE_TOP = SWIMLANE_HEADER_Y + 10;
const SWIMLANE_ROW_HEIGHT = 38;
const SWIMLANE_BAR_HEIGHT = 28;
const SWIMLANE_PAD_Y = 10;

const X_AXIS_HEIGHT = 32;

const FATIGUE_TICKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

type HoveredTarget =
  | {
      kind: 'fatigue';
      point: TimelineChartFatiguePoint;
      anchorXPercent: number;
      anchorYPercent: number;
    }
  | {
      kind: 'activity';
      item: PositionedTimelineActivityItem;
      anchorXPercent: number;
      anchorYPercent: number;
    };

function fatigueToY(level: number): number {
  const usableHeight = FATIGUE_HEIGHT - FATIGUE_INNER_PAD * 2;
  return FATIGUE_TOP + FATIGUE_INNER_PAD + ((10 - level) / 9) * usableHeight;
}

function formatHourTick(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function TimelineDayChart({
  day,
  todayNz,
  timeWindowMode: controlledTimeWindowMode,
  onTimeWindowModeChange,
  onSwitchToList,
}: TimelineDayChartProps) {
  const clipPrefix = useId();
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(DEFAULT_CHART_WIDTH);
  const [internalTimeWindowMode, setInternalTimeWindowMode] =
    useState<ChartTimeWindowMode>('daytime');
  const [hovered, setHovered] = useState<HoveredTarget | null>(null);

  const timeWindowMode = controlledTimeWindowMode ?? internalTimeWindowMode;
  const setTimeWindowMode = (nextMode: ChartTimeWindowMode) => {
    setHovered(null);
    if (onTimeWindowModeChange) {
      onTimeWindowModeChange(nextMode);
    } else {
      setInternalTimeWindowMode(nextMode);
    }
  };

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) {
      return undefined;
    }

    let frameId: number | null = null;
    const applyWidth = (rawWidth: number) => {
      const nextWidth = Math.round(rawWidth);
      if (nextWidth >= MIN_MEASURED_WIDTH) {
        setMeasuredWidth((prev) => (prev === nextWidth ? prev : nextWidth));
      }
    };

    applyWidth(el.getBoundingClientRect().width);

    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const rawWidth = entry ? entry.contentRect.width : el.getBoundingClientRect().width;
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
      frameId = requestAnimationFrame(() => {
        frameId = null;
        applyWidth(rawWidth);
      });
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, []);

  const chartWidth = Math.max(MIN_MEASURED_WIDTH, measuredWidth);
  const plotWidth = Math.max(200, chartWidth - MARGIN_LEFT - MARGIN_RIGHT);

  const model = useMemo(() => buildTimelineDayChartModel(day), [day]);
  const isToday = day.date === todayNz;

  const timeWindow = useMemo(
    () => computeChartTimeWindow(timeWindowMode, model.timedFatiguePoints, model.timedActivities),
    [timeWindowMode, model.timedFatiguePoints, model.timedActivities],
  );

  const windowSpanMinutes = Math.max(1, timeWindow.endMinute - timeWindow.startMinute);

  const minuteToX = (minute: number): number => {
    const clampedRatio = Math.max(
      0,
      Math.min(1, (minute - timeWindow.startMinute) / windowSpanMinutes),
    );
    return MARGIN_LEFT + clampedRatio * plotWidth;
  };

  const hourTicks = useMemo(
    () => buildHourTicks(timeWindow.startHour, timeWindow.endHour, plotWidth),
    [timeWindow.startHour, timeWindow.endHour, plotWidth],
  );

  const swimlaneLayout = useMemo(
    () =>
      layoutActivitySwimlane(model.timedActivities, {
        plotWidthPx: plotWidth,
        windowStartMinute: timeWindow.startMinute,
        windowEndMinute: timeWindow.endMinute,
      }),
    [model.timedActivities, plotWidth, timeWindow.startMinute, timeWindow.endMinute],
  );

  const swimlaneHeight = swimlaneLayout.rowCount * SWIMLANE_ROW_HEIGHT + SWIMLANE_PAD_Y * 2;
  const swimlaneBottom = SWIMLANE_TOP + swimlaneHeight;
  const totalHeight = swimlaneBottom + X_AXIS_HEIGHT;

  const yHighBottom = fatigueToY(6.5);
  const yMidBottom = fatigueToY(3.5);

  const fatigueLinePath = useMemo(() => {
    if (model.timedFatiguePoints.length < 2) {
      return null;
    }
    return model.timedFatiguePoints
      .map((pt, idx) => {
        const clampedRatio = Math.max(
          0,
          Math.min(1, (pt.minuteOfDay - timeWindow.startMinute) / windowSpanMinutes),
        );
        const x = (MARGIN_LEFT + clampedRatio * plotWidth).toFixed(2);
        const y = fatigueToY(pt.entry.fatigueLevel).toFixed(2);
        return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ');
  }, [model.timedFatiguePoints, timeWindow.startMinute, windowSpanMinutes, plotWidth]);

  const hoveredActivityId = hovered?.kind === 'activity' ? hovered.item.log.id : null;
  const hoveredFatigueId = hovered?.kind === 'fatigue' ? hovered.point.entry.id : null;

  const untimedTotal = model.untimedFatigueEntries.length + model.untimedActivities.length;
  const isDaytimeAutoExpanded =
    timeWindowMode === 'daytime' && (timeWindow.expandedEarly || timeWindow.expandedLate);

  const getTooltipPositionStyle = (target: HoveredTarget): React.CSSProperties => {
    const placeBelow = target.anchorYPercent < 28;
    let leftPct = target.anchorXPercent;
    let translateX = '-50%';

    if (target.anchorXPercent < 20) {
      leftPct = Math.max(1, target.anchorXPercent);
      translateX = '0%';
    } else if (target.anchorXPercent > 80) {
      leftPct = Math.min(99, target.anchorXPercent);
      translateX = '-100%';
    }

    const translateY = placeBelow ? '14px' : 'calc(-100% - 14px)';
    return {
      left: `${leftPct}%`,
      top: `${target.anchorYPercent}%`,
      transform: `translate(${translateX}, ${translateY})`,
    };
  };

  return (
    <div className="space-y-4">
      <article
        data-testid="timeline-day-chart"
        className="rounded-xl border p-5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: isToday ? 'var(--accent-primary)' : 'var(--border-subtle)',
        }}
      >
        {/* Chart Controls (05:00–22:00 / Full 24h) + Upgraded Calm Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Chart time window"
              className="inline-flex rounded-lg border p-0.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                data-testid="timeline-chart-range-daytime"
                aria-pressed={timeWindowMode === 'daytime'}
                onClick={() => setTimeWindowMode('daytime')}
                className="rounded-md px-2.5 py-1 transition-colors"
                style={{
                  backgroundColor:
                    timeWindowMode === 'daytime' ? 'var(--bg-surface)' : 'transparent',
                  color:
                    timeWindowMode === 'daytime' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                05:00–22:00
              </button>
              <button
                type="button"
                data-testid="timeline-chart-range-full24h"
                aria-pressed={timeWindowMode === 'full24h'}
                onClick={() => setTimeWindowMode('full24h')}
                className="rounded-md px-2.5 py-1 transition-colors"
                style={{
                  backgroundColor:
                    timeWindowMode === 'full24h' ? 'var(--bg-surface)' : 'transparent',
                  color:
                    timeWindowMode === 'full24h' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                Full 24h
              </button>
            </div>

            {isDaytimeAutoExpanded && (
              <span
                data-testid="timeline-chart-expanded-badge"
                className="rounded-full border px-2.5 py-0.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                Showing {formatHourTick(timeWindow.startHour)}–{formatHourTick(timeWindow.endHour)}
              </span>
            )}

            {isToday && (
              <span
                className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--accent-primary-soft)',
                  color: 'var(--accent-primary)',
                }}
              >
                Today
              </span>
            )}
          </div>

          <div
            data-testid="timeline-chart-legend"
            className="flex flex-wrap items-center gap-4 text-[13px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              />
              Fatigue (1–10)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-5 rounded-xs border"
                style={{
                  backgroundColor: 'var(--accent-drain-soft)',
                  borderColor: 'var(--accent-drain)',
                }}
              />
              Draining
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-5 rounded-xs border"
                style={{
                  backgroundColor: 'var(--accent-restore-soft)',
                  borderColor: 'var(--accent-restore)',
                }}
              />
              Restorative
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-5 rounded-xs border"
                style={{
                  backgroundColor: 'var(--accent-neutral-soft)',
                  borderColor: 'var(--accent-neutral)',
                }}
              />
              Neutral
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-5 rounded-xs border border-dashed"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--text-secondary)',
                }}
              />
              Estimated
            </span>
          </div>
        </div>

        {/* Day-Level Daily Context Badges */}
        {model.dailyContext.length > 0 && (
          <div
            data-testid="timeline-chart-daily-context"
            className="mt-3 flex flex-wrap items-center gap-2"
          >
            <span
              className="text-xs font-semibold tracking-wide uppercase"
              style={{ color: 'var(--text-secondary)' }}
            >
              Daily context
            </span>
            {model.dailyContext.map((entry) => (
              <span
                key={entry.id}
                data-testid={`timeline-chart-context-badge-${entry.id}`}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px]"
                style={{
                  backgroundColor: 'var(--accent-context-soft)',
                  borderColor: 'var(--accent-context)',
                  color: 'var(--accent-context)',
                }}
              >
                <span className="font-semibold">{entry.label}</span>
                {entry.notes && <span className="opacity-85">— {entry.notes}</span>}
              </span>
            ))}
          </div>
        )}

        {/* 1:1 CSS-Pixel Shared-X-Axis SVG Chart + HTML Hover Tooltip */}
        <div
          ref={chartContainerRef}
          className="relative mt-4 w-full select-none"
          onMouseLeave={() => setHovered(null)}
        >
          <svg
            viewBox={`0 0 ${chartWidth} ${totalHeight}`}
            width={chartWidth}
            height={totalHeight}
            className="block h-auto max-w-full"
            role="img"
            aria-label={`Single-day fatigue and activity timeline chart for ${formatDateHeader(day.date)}`}
            data-testid="timeline-day-chart-svg"
          >
            <defs>
              {/* Plot-wide clip for external swimlane labels so text never spills past border */}
              <clipPath id={`${clipPrefix}-plot-clip`}>
                <rect
                  x={MARGIN_LEFT + 2}
                  y={SWIMLANE_TOP}
                  width={Math.max(0, plotWidth - 4)}
                  height={swimlaneHeight}
                />
              </clipPath>

              {swimlaneLayout.items.map((item) => {
                if (item.shape !== 'span' || item.labelPlacement !== 'inside') {
                  return null;
                }
                const barY =
                  SWIMLANE_TOP +
                  SWIMLANE_PAD_Y +
                  item.row * SWIMLANE_ROW_HEIGHT +
                  (SWIMLANE_ROW_HEIGHT - SWIMLANE_BAR_HEIGHT) / 2;
                return (
                  <clipPath key={`clip-${item.log.id}`} id={`${clipPrefix}-bar-${item.log.id}`}>
                    <rect
                      x={MARGIN_LEFT + item.barX + 3}
                      y={barY}
                      width={Math.max(0, item.barWidth - 6)}
                      height={SWIMLANE_BAR_HEIGHT}
                      rx={3}
                    />
                  </clipPath>
                );
              })}
            </defs>

            {/* Horizontal Section Headers (replacing small rotated/gutter labels) */}
            <text
              data-testid="timeline-chart-fatigue-header"
              x={MARGIN_LEFT}
              y={FATIGUE_HEADER_Y}
              fontSize={13}
              fontWeight={600}
              fill="var(--text-primary)"
            >
              Fatigue (1–10)
            </text>
            <text
              data-testid="timeline-chart-activities-header"
              x={MARGIN_LEFT}
              y={SWIMLANE_HEADER_Y}
              fontSize={13}
              fontWeight={600}
              fill="var(--text-primary)"
            >
              Activities
            </text>

            {/* Subtle Horizontal Fatigue Zone Bands (1–3 low, 4–6 moderate, 7–10 high) */}
            <rect
              data-testid="timeline-chart-zone-high"
              x={MARGIN_LEFT}
              y={FATIGUE_TOP}
              width={plotWidth}
              height={yHighBottom - FATIGUE_TOP}
              fill="var(--fatigue-high-soft)"
              fillOpacity={0.5}
            />
            <rect
              data-testid="timeline-chart-zone-mid"
              x={MARGIN_LEFT}
              y={yHighBottom}
              width={plotWidth}
              height={yMidBottom - yHighBottom}
              fill="var(--fatigue-mid-soft)"
              fillOpacity={0.5}
            />
            <rect
              data-testid="timeline-chart-zone-low"
              x={MARGIN_LEFT}
              y={yMidBottom}
              width={plotWidth}
              height={FATIGUE_BOTTOM - yMidBottom}
              fill="var(--fatigue-low-soft)"
              fillOpacity={0.5}
            />

            {/* Right-edge zone labels (12px crisp) */}
            <text
              x={MARGIN_LEFT + plotWidth + 10}
              y={(FATIGUE_TOP + yHighBottom) / 2 + 4}
              fontSize={12}
              fontWeight={600}
              fill="var(--fatigue-high)"
              fillOpacity={0.95}
            >
              7–10
            </text>
            <text
              x={MARGIN_LEFT + plotWidth + 10}
              y={(yHighBottom + yMidBottom) / 2 + 4}
              fontSize={12}
              fontWeight={600}
              fill="var(--fatigue-mid)"
              fillOpacity={0.95}
            >
              4–6
            </text>
            <text
              x={MARGIN_LEFT + plotWidth + 10}
              y={(yMidBottom + FATIGUE_BOTTOM) / 2 + 4}
              fontSize={12}
              fontWeight={600}
              fill="var(--fatigue-low)"
              fillOpacity={0.95}
            >
              1–3
            </text>

            {/* Activity swimlane backdrop */}
            <rect
              data-testid="timeline-chart-swimlane"
              x={MARGIN_LEFT}
              y={SWIMLANE_TOP}
              width={plotWidth}
              height={swimlaneHeight}
              fill="var(--bg-canvas)"
              fillOpacity={0.65}
            />

            {/* Vertical hour gridlines & crisp 13px X-axis ticks shared across fatigue plot & swimlane */}
            {hourTicks.map((hour) => {
              const x = minuteToX(hour * 60);
              const isBoundary = hour === timeWindow.startHour || hour === timeWindow.endHour;
              return (
                <g key={`hour-${hour}`}>
                  <line
                    x1={x}
                    y1={FATIGUE_TOP}
                    x2={x}
                    y2={FATIGUE_BOTTOM}
                    stroke={isBoundary ? 'var(--border-subtle)' : 'var(--chart-grid)'}
                    strokeWidth={1}
                  />
                  <line
                    x1={x}
                    y1={SWIMLANE_TOP}
                    x2={x}
                    y2={swimlaneBottom}
                    stroke={isBoundary ? 'var(--border-subtle)' : 'var(--chart-grid)'}
                    strokeWidth={1}
                  />
                  <text
                    data-testid={`timeline-chart-x-tick-${hour}`}
                    x={x}
                    y={swimlaneBottom + 22}
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight={500}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="var(--text-secondary)"
                  >
                    {formatHourTick(hour)}
                  </text>
                </g>
              );
            })}

            {/* Horizontal integer fatigue gridlines & crisp 13px Y-axis ticks (1–10) */}
            {FATIGUE_TICKS.map((level) => {
              const y = fatigueToY(level);
              return (
                <g key={`y-${level}`}>
                  <line
                    x1={MARGIN_LEFT}
                    y1={y}
                    x2={MARGIN_LEFT + plotWidth}
                    y2={y}
                    stroke="var(--chart-grid)"
                    strokeWidth={1}
                    strokeOpacity={0.8}
                  />
                  <text
                    data-testid={`timeline-chart-y-tick-${level}`}
                    x={MARGIN_LEFT - 10}
                    y={y + 4.5}
                    textAnchor="end"
                    fontSize={13}
                    fontWeight={500}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="var(--text-secondary)"
                  >
                    {level}
                  </text>
                </g>
              );
            })}

            {/* Plot outer borders */}
            <rect
              x={MARGIN_LEFT}
              y={FATIGUE_TOP}
              width={plotWidth}
              height={FATIGUE_HEIGHT}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth={1}
            />
            <rect
              x={MARGIN_LEFT}
              y={SWIMLANE_TOP}
              width={plotWidth}
              height={swimlaneHeight}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth={1}
            />

            {/* Subtle Vertical Translucent Activity Shading projecting up behind fatigue curve */}
            {swimlaneLayout.items.map((item) => {
              const kindMeta = ACTIVITY_KIND_META[item.log.kind];
              const isHovered = hoveredActivityId === item.log.id;
              if (item.shape === 'span') {
                return (
                  <rect
                    key={`band-${item.log.id}`}
                    data-testid={`timeline-chart-activity-band-${item.log.id}`}
                    x={MARGIN_LEFT + item.rawX}
                    y={FATIGUE_TOP}
                    width={item.rawWidth}
                    height={FATIGUE_HEIGHT}
                    fill={kindMeta.accent}
                    fillOpacity={isHovered ? 0.22 : 0.1}
                  />
                );
              }
              const cx = MARGIN_LEFT + item.rawX;
              return (
                <line
                  key={`band-${item.log.id}`}
                  data-testid={`timeline-chart-activity-band-${item.log.id}`}
                  x1={cx}
                  y1={FATIGUE_TOP}
                  x2={cx}
                  y2={FATIGUE_BOTTOM}
                  stroke={kindMeta.accent}
                  strokeWidth={isHovered ? 2 : 1.25}
                  strokeDasharray="3 3"
                  strokeOpacity={isHovered ? 0.7 : 0.35}
                />
              );
            })}

            {/* Vertical Hover Crosshair spanning fatigue plot & activity swimlane */}
            {hovered?.kind === 'fatigue' && (
              <line
                data-testid="timeline-chart-crosshair"
                x1={minuteToX(hovered.point.minuteOfDay)}
                y1={FATIGUE_TOP}
                x2={minuteToX(hovered.point.minuteOfDay)}
                y2={swimlaneBottom}
                stroke="var(--accent-primary)"
                strokeWidth={1.25}
                strokeDasharray="4 3"
                strokeOpacity={0.65}
                pointerEvents="none"
              />
            )}
            {hovered?.kind === 'activity' && (
              <g data-testid="timeline-chart-crosshair" pointerEvents="none">
                <line
                  x1={MARGIN_LEFT + hovered.item.rawX}
                  y1={FATIGUE_TOP}
                  x2={MARGIN_LEFT + hovered.item.rawX}
                  y2={swimlaneBottom}
                  stroke={ACTIVITY_KIND_META[hovered.item.log.kind].accent}
                  strokeWidth={1.25}
                  strokeDasharray="4 3"
                  strokeOpacity={0.65}
                />
                {hovered.item.shape === 'span' && hovered.item.rawWidth > 4 && (
                  <line
                    x1={MARGIN_LEFT + hovered.item.rawX + hovered.item.rawWidth}
                    y1={FATIGUE_TOP}
                    x2={MARGIN_LEFT + hovered.item.rawX + hovered.item.rawWidth}
                    y2={swimlaneBottom}
                    stroke={ACTIVITY_KIND_META[hovered.item.log.kind].accent}
                    strokeWidth={1.25}
                    strokeDasharray="4 3"
                    strokeOpacity={0.65}
                  />
                )}
              </g>
            )}

            {/* Fatigue Check-Ins Connecting Curve (only when >= 2 timed check-ins exist) */}
            {fatigueLinePath && (
              <path
                data-testid="timeline-chart-fatigue-line"
                d={fatigueLinePath}
                fill="none"
                stroke="var(--accent-primary)"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Fatigue Check-In Point Markers (no score labels above dots) */}
            {model.timedFatiguePoints.map((pt) => {
              const cx = minuteToX(pt.minuteOfDay);
              const cy = fatigueToY(pt.entry.fatigueLevel);
              const colors = getFatigueBadgeColors(pt.entry.fatigueLevel);
              const isHovered = hoveredFatigueId === pt.entry.id;

              const triggerHover = () =>
                setHovered({
                  kind: 'fatigue',
                  point: pt,
                  anchorXPercent: (cx / chartWidth) * 100,
                  anchorYPercent: (cy / totalHeight) * 100,
                });

              return (
                <g
                  key={`fatigue-${pt.entry.id}`}
                  data-testid={`timeline-chart-fatigue-point-${pt.entry.id}`}
                  data-level={pt.entry.fatigueLevel}
                  data-time={pt.clockTime}
                  role="button"
                  tabIndex={0}
                  aria-label={`Fatigue ${pt.entry.fatigueLevel} at ${pt.clockTime}`}
                  className="cursor-pointer outline-none"
                  onMouseEnter={triggerHover}
                  onFocus={triggerHover}
                  onBlur={() => setHovered(null)}
                >
                  {/* Generous transparent hit target for low-effort hover */}
                  <circle cx={cx} cy={cy} r={14} fill="transparent" />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 7 : 5.5}
                    fill={colors.color}
                    stroke="var(--bg-surface)"
                    strokeWidth={2}
                  />
                </g>
              );
            })}

            {/* Activity Swimlane Bars & Start-Only Pin Markers with Always-Visible Labels */}
            {swimlaneLayout.items.map((item) => {
              const kindMeta = ACTIVITY_KIND_META[item.log.kind];
              const isHovered = hoveredActivityId === item.log.id;
              const rowCenterY =
                SWIMLANE_TOP +
                SWIMLANE_PAD_Y +
                item.row * SWIMLANE_ROW_HEIGHT +
                SWIMLANE_ROW_HEIGHT / 2;

              if (item.shape === 'span') {
                const barX = MARGIN_LEFT + item.barX;
                const barY = rowCenterY - SWIMLANE_BAR_HEIGHT / 2;
                const centerX = barX + item.barWidth / 2;

                const triggerHover = () =>
                  setHovered({
                    kind: 'activity',
                    item,
                    anchorXPercent: (centerX / chartWidth) * 100,
                    anchorYPercent: (barY / totalHeight) * 100,
                  });

                return (
                  <g
                    key={`activity-${item.log.id}`}
                    data-testid={`timeline-chart-activity-bar-${item.log.id}`}
                    data-kind={item.log.kind}
                    data-row={item.row}
                    data-label-placement={item.labelPlacement}
                    data-estimated={item.log.timesAreEstimated ? 'true' : 'false'}
                    role="button"
                    tabIndex={0}
                    aria-label={`${item.log.activityName} (${kindMeta.label})`}
                    className="cursor-pointer outline-none"
                    onMouseEnter={triggerHover}
                    onFocus={triggerHover}
                    onBlur={() => setHovered(null)}
                  >
                    <rect
                      data-testid={`timeline-chart-activity-rect-${item.log.id}`}
                      x={barX}
                      y={barY}
                      width={item.barWidth}
                      height={SWIMLANE_BAR_HEIGHT}
                      rx={5}
                      fill={kindMeta.soft}
                      stroke={kindMeta.accent}
                      strokeWidth={isHovered ? 2.25 : 1.5}
                      strokeDasharray={item.log.timesAreEstimated ? '4 3' : undefined}
                    />
                    {item.labelPlacement === 'inside' ? (
                      <text
                        data-testid={`timeline-chart-activity-label-${item.log.id}`}
                        x={MARGIN_LEFT + item.labelX}
                        y={rowCenterY + 4.5}
                        fontSize={13}
                        fontWeight={600}
                        fill={kindMeta.accent}
                        clipPath={`url(#${clipPrefix}-bar-${item.log.id})`}
                      >
                        {item.labelText}
                      </text>
                    ) : (
                      <>
                        <text
                          data-testid={`timeline-chart-activity-label-${item.log.id}`}
                          x={MARGIN_LEFT + item.labelX}
                          y={rowCenterY + 4.5}
                          textAnchor={item.labelPlacement === 'outside-left' ? 'end' : 'start'}
                          fontSize={13}
                          fontWeight={500}
                          fill="var(--text-primary)"
                          clipPath={`url(#${clipPrefix}-plot-clip)`}
                        >
                          {item.labelText}
                        </text>
                        {/* Transparent hit target spanning bar + external label */}
                        <rect
                          x={MARGIN_LEFT + item.hitX}
                          y={rowCenterY - SWIMLANE_ROW_HEIGHT / 2}
                          width={Math.max(20, item.hitWidth)}
                          height={SWIMLANE_ROW_HEIGHT}
                          fill="transparent"
                        />
                      </>
                    )}
                  </g>
                );
              }

              // Start-only pin marker (startedAt set, endedAt null) + external label
              const cx = MARGIN_LEFT + item.rawX;
              const size = isHovered ? PIN_HALF_SIZE_PX + 1.5 : PIN_HALF_SIZE_PX;
              const diamondPoints = `${cx},${rowCenterY - size} ${cx + size},${rowCenterY} ${cx},${rowCenterY + size} ${cx - size},${rowCenterY}`;

              const triggerHover = () =>
                setHovered({
                  kind: 'activity',
                  item,
                  anchorXPercent: (cx / chartWidth) * 100,
                  anchorYPercent: ((rowCenterY - size) / totalHeight) * 100,
                });

              return (
                <g
                  key={`activity-${item.log.id}`}
                  data-testid={`timeline-chart-activity-pin-${item.log.id}`}
                  data-kind={item.log.kind}
                  data-row={item.row}
                  data-label-placement={item.labelPlacement}
                  data-estimated={item.log.timesAreEstimated ? 'true' : 'false'}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item.log.activityName} (${kindMeta.label}, start time only)`}
                  className="cursor-pointer outline-none"
                  onMouseEnter={triggerHover}
                  onFocus={triggerHover}
                  onBlur={() => setHovered(null)}
                >
                  <rect
                    x={MARGIN_LEFT + item.hitX}
                    y={rowCenterY - SWIMLANE_ROW_HEIGHT / 2}
                    width={Math.max(24, item.hitWidth)}
                    height={SWIMLANE_ROW_HEIGHT}
                    fill="transparent"
                  />
                  <polygon
                    points={diamondPoints}
                    fill={kindMeta.soft}
                    stroke={kindMeta.accent}
                    strokeWidth={isHovered ? 2.25 : 1.5}
                    strokeDasharray={item.log.timesAreEstimated ? '2.5 2' : undefined}
                  />
                  <text
                    data-testid={`timeline-chart-activity-label-${item.log.id}`}
                    x={MARGIN_LEFT + item.labelX}
                    y={rowCenterY + 4.5}
                    textAnchor={item.labelPlacement === 'outside-left' ? 'end' : 'start'}
                    fontSize={13}
                    fontWeight={500}
                    fill="var(--text-primary)"
                    clipPath={`url(#${clipPrefix}-plot-clip)`}
                  >
                    {item.labelText}
                  </text>
                </g>
              );
            })}

            {/* Neutral Empty / Partial-Data Labels (never plotting false 0 values) */}
            {!model.hasTimedData && (
              <text
                data-testid="timeline-chart-empty"
                x={MARGIN_LEFT + plotWidth / 2}
                y={FATIGUE_TOP + FATIGUE_HEIGHT / 2 + 5}
                textAnchor="middle"
                fontSize={14}
                fill="var(--text-secondary)"
              >
                No timed entries logged for this day
              </text>
            )}
            {model.hasTimedData && model.timedFatiguePoints.length === 0 && (
              <text
                x={MARGIN_LEFT + plotWidth / 2}
                y={FATIGUE_TOP + FATIGUE_HEIGHT / 2 + 5}
                textAnchor="middle"
                fontSize={13}
                fill="var(--text-secondary)"
              >
                No timed fatigue check-ins
              </text>
            )}
            {model.hasTimedData && model.timedActivities.length === 0 && (
              <text
                x={MARGIN_LEFT + plotWidth / 2}
                y={SWIMLANE_TOP + swimlaneHeight / 2 + 5}
                textAnchor="middle"
                fontSize={13}
                fill="var(--text-secondary)"
              >
                No timed activities
              </text>
            )}
          </svg>

          {/* Rich Interactive Hover Tooltip */}
          {hovered && (
            <div
              role="tooltip"
              data-testid="timeline-chart-tooltip"
              className="pointer-events-none absolute z-20 w-68 rounded-lg border p-3 text-xs shadow-md"
              style={{
                ...getTooltipPositionStyle(hovered),
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              {hovered.kind === 'fatigue' ? (
                <FatigueTooltipContent point={hovered.point} />
              ) : (
                <ActivityTooltipContent item={hovered.item} />
              )}
            </div>
          )}
        </div>
      </article>

      {/* Subtle Untimed Entries Strip (keeps untimed entries off the clock axis) */}
      {model.hasUntimedEntries && (
        <aside
          data-testid="timeline-chart-untimed-strip"
          className="rounded-xl border px-4 py-3 text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                Untimed entries ({untimedTotal})
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                Kept off the time axis because no clock time was recorded.
              </span>
            </div>
            <button
              type="button"
              data-testid="timeline-chart-switch-to-list"
              onClick={onSwitchToList}
              className="shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-80"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--accent-primary)',
              }}
            >
              Switch to List to edit
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2">
            {model.untimedFatigueEntries.map((entry) => {
              const badge = getFatigueBadgeColors(entry.fatigueLevel);
              return (
                <span
                  key={`untimed-fatigue-${entry.id}`}
                  data-testid={`timeline-chart-untimed-fatigue-${entry.id}`}
                  className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span
                    className="rounded px-1.5 py-0.5 font-semibold"
                    style={{ backgroundColor: badge.bg, color: badge.color }}
                  >
                    Fatigue {entry.fatigueLevel}
                  </span>
                  {entry.linkedActivities.map((ref) => (
                    <span
                      key={`${ref.activityLogId}-${ref.role}`}
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {ref.role === 'start' ? 'Start' : 'End'} · {ref.activityName}
                    </span>
                  ))}
                  {entry.notes && (
                    <span style={{ color: 'var(--text-secondary)' }}>— {entry.notes}</span>
                  )}
                </span>
              );
            })}

            {model.untimedActivities.map((log) => {
              const kindMeta = ACTIVITY_KIND_META[log.kind];
              const fatigueSummary = formatActivityFatigueSummary(log);
              return (
                <span
                  key={`untimed-activity-${log.id}`}
                  data-testid={`timeline-chart-untimed-activity-${log.id}`}
                  className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span
                    className="rounded px-1.5 py-0.5 font-semibold"
                    style={{ backgroundColor: kindMeta.soft, color: kindMeta.accent }}
                  >
                    {kindMeta.symbol} {log.activityName}
                  </span>
                  {fatigueSummary && <span>{fatigueSummary}</span>}
                  {log.notes && (
                    <span style={{ color: 'var(--text-secondary)' }}>— {log.notes}</span>
                  )}
                </span>
              );
            })}
          </div>
        </aside>
      )}
    </div>
  );
}

function FatigueTooltipContent({ point }: { point: TimelineChartFatiguePoint }) {
  const { entry, clockTime } = point;
  const badge = getFatigueBadgeColors(entry.fatigueLevel);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span
          className="rounded px-2 py-0.5 font-semibold"
          style={{ backgroundColor: badge.bg, color: badge.color }}
        >
          Fatigue {entry.fatigueLevel}
        </span>
        <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
          {clockTime}
        </span>
      </div>
      {entry.linkedActivities.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {entry.linkedActivities.map((ref) => (
            <span
              key={`${ref.activityLogId}-${ref.role}`}
              className="rounded border px-1.5 py-0.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {ref.role === 'start' ? 'Start' : 'End'} · {ref.activityName}
            </span>
          ))}
        </div>
      )}
      {entry.notes && (
        <p className="leading-snug" style={{ color: 'var(--text-secondary)' }}>
          {entry.notes}
        </p>
      )}
    </div>
  );
}

function ActivityTooltipContent({ item }: { item: PositionedTimelineActivityItem }) {
  const { log } = item;
  const kindMeta = ACTIVITY_KIND_META[log.kind];
  const timeRange = formatActivityTimeRange(log.startedAt, log.endedAt, log.timesAreEstimated);
  const fatigueSummary = formatActivityFatigueSummary(log);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="font-semibold">{log.activityName}</span>
        <span
          className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
          style={{ backgroundColor: kindMeta.soft, color: kindMeta.accent }}
        >
          {kindMeta.badgeText}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {timeRange && (
          <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
            {timeRange}
          </span>
        )}
        {log.timesAreEstimated && (
          <span
            className="rounded border px-1 py-0.25 text-[10px] font-medium"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            est.
          </span>
        )}
        {log.durationMinutes !== null && (
          <span style={{ color: 'var(--text-secondary)' }}>{log.durationMinutes}m</span>
        )}
        {item.shape === 'pin' && (
          <span style={{ color: 'var(--text-secondary)' }}>(start time only)</span>
        )}
      </div>

      {fatigueSummary && <p className="font-medium">{fatigueSummary}</p>}

      {log.category && (
        <span
          className="inline-block rounded border px-1.5 py-0.5 text-[11px]"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {log.category}
        </span>
      )}

      {log.notes && (
        <p className="leading-snug" style={{ color: 'var(--text-secondary)' }}>
          {log.notes}
        </p>
      )}
    </div>
  );
}
