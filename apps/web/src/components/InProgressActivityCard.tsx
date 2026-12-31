import { formatStartedAtLabel, getNzDateString, type ActivityLog } from '@fatigue/shared';
import { ACTIVITY_KIND_META, getFatigueBadgeColors } from './activityKindMeta';

interface InProgressActivityCardProps {
  activity: ActivityLog;
  onFinishClick: () => void;
  onDiscardClick: () => void;
  discardPending: boolean;
}

export function InProgressActivityCard({
  activity,
  onFinishClick,
  onDiscardClick,
  discardPending,
}: InProgressActivityCardProps) {
  const todayNz = getNzDateString();
  const kindMeta = ACTIVITY_KIND_META[activity.kind];
  const startedLabel = activity.startedAt
    ? formatStartedAtLabel(activity.startedAt, todayNz)
    : 'In progress';
  const startFatigue = activity.startFatigueEntry;
  const startColors = startFatigue ? getFatigueBadgeColors(startFatigue.fatigueLevel) : null;

  return (
    <div
      data-testid="in-progress-activity-card"
      className="flex items-center justify-between gap-4 rounded-xl border px-5 py-4"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: kindMeta.accent,
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          className="rounded-md px-2.5 py-1 text-xs font-semibold"
          style={{
            backgroundColor: kindMeta.soft,
            color: kindMeta.accent,
          }}
        >
          {kindMeta.badgeText}
        </span>

        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-sm font-semibold">{activity.activityName}</span>
          {activity.category && (
            <span
              className="rounded px-1.5 py-0.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {activity.category}
            </span>
          )}
          <span
            data-testid="in-progress-started-at"
            className="text-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            · {startedLabel}
            {activity.timesAreEstimated ? ' (est.)' : ''}
          </span>
          {startFatigue && startColors && (
            <span
              data-testid="in-progress-start-fatigue"
              className="rounded-md px-2 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: startColors.bg,
                color: startColors.color,
              }}
            >
              Start fatigue: {startFatigue.fatigueLevel}
            </span>
          )}
          {startFatigue?.isCrashFlare && (
            <span
              className="rounded-full border px-2 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--accent-crash-soft)',
                borderColor: 'var(--accent-crash)',
                color: 'var(--accent-crash)',
              }}
            >
              Crash / PEM
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <button
          type="button"
          data-testid="finish-in-progress-button"
          onClick={onFinishClick}
          className="rounded-lg px-3.5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        >
          Finish Activity
        </button>
        <button
          type="button"
          data-testid="discard-in-progress-button"
          disabled={discardPending}
          onClick={onDiscardClick}
          className="rounded-lg border px-3 py-2 text-sm font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {discardPending ? 'Discarding…' : 'Discard'}
        </button>
      </div>
    </div>
  );
}
