import { TARGET_PERCENT } from '../types';

/**
 * Normalize the visited-room count onto the mod's 211.8% target.
 * The room grid includes connection/transition cells, so this is a
 * proportional tracker rather than a raw in-game percentage.
 */
export function calcCompletionPercent(visitedCount: number, totalCount: number): number {
  if (totalCount <= 0 || visitedCount <= 0) return 0;
  if (visitedCount >= totalCount) return TARGET_PERCENT;
  return Math.min(
    TARGET_PERCENT,
    Math.floor((visitedCount / totalCount) * TARGET_PERCENT * 10) / 10
  );
}
