import type { TimeOfDay } from '../enums.js';
import { getNzTimeParts } from './dates.js';

/**
 * Derives the time-of-day bucket from Pacific/Auckland wall-clock time:
 * - morning:   05:00 - 11:59
 * - afternoon: 12:00 - 16:59
 * - evening:   17:00 - 20:59
 * - night:     21:00 - 04:59
 */
export function deriveTimeOfDay(date: Date = new Date()): TimeOfDay {
  const { hour } = getNzTimeParts(date);
  if (hour >= 5 && hour < 12) {
    return 'morning';
  }
  if (hour >= 12 && hour < 17) {
    return 'afternoon';
  }
  if (hour >= 17 && hour < 21) {
    return 'evening';
  }
  return 'night';
}
