import type { ActivityKind, ActivityLog } from '@fatigue/shared';

export interface ActivityKindMeta {
  label: string;
  badgeText: string;
  symbol: string;
  accent: string;
  soft: string;
}

export const ACTIVITY_KIND_META: Record<ActivityKind, ActivityKindMeta> = {
  draining: {
    label: 'Draining',
    badgeText: '− Draining',
    symbol: '−',
    accent: 'var(--accent-drain)',
    soft: 'var(--accent-drain-soft)',
  },
  restorative: {
    label: 'Restorative',
    badgeText: '+ Restorative',
    symbol: '+',
    accent: 'var(--accent-restore)',
    soft: 'var(--accent-restore-soft)',
  },
  neutral: {
    label: 'Neutral',
    badgeText: '~ Neutral',
    symbol: '~',
    accent: 'var(--accent-neutral)',
    soft: 'var(--accent-neutral-soft)',
  },
};

export function formatActivityFatigueSummary(log: ActivityLog): string | null {
  const startLevel = log.startFatigueEntry?.fatigueLevel ?? null;
  const endLevel = log.endFatigueEntry?.fatigueLevel ?? null;

  if (startLevel !== null && endLevel !== null) {
    const delta = endLevel - startLevel;
    const deltaLabel = delta > 0 ? `+${delta}` : delta < 0 ? `−${Math.abs(delta)}` : '0';
    return `Fatigue ${startLevel} → ${endLevel} (${deltaLabel})`;
  }
  if (endLevel !== null) {
    return `End fatigue: ${endLevel}`;
  }
  if (startLevel !== null) {
    return `Start fatigue: ${startLevel}`;
  }
  return null;
}

export function getFatigueBadgeColors(level: number): { color: string; bg: string } {
  if (level <= 3) {
    return { color: 'var(--fatigue-low)', bg: 'var(--fatigue-low-soft)' };
  }
  if (level <= 6) {
    return { color: 'var(--fatigue-mid)', bg: 'var(--fatigue-mid-soft)' };
  }
  return { color: 'var(--fatigue-high)', bg: 'var(--fatigue-high-soft)' };
}
