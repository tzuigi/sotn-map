/**
 * Exact reverse-engineered Castlevania: SotN drop rate formula by Fatalis & Megiddo.
 * Returns percentage 0..100 and expected kills fraction (1 / N).
 */
export function computeDropPercentage(
  luck: number,
  arcanaCount: number,
  baseDropRate: number,
  itemDropRate: number
): number {
  if (baseDropRate <= 0 || itemDropRate <= 0) return 0;
  const clampedLuck = Math.max(-10, Math.min(255, Math.floor(luck)));
  const chanceNone = Math.max(
    0,
    (256 - baseDropRate - Math.floor((baseDropRate * clampedLuck) / 128.0)) / 256.0
  );
  let sum = 0;
  for (let i = 0; i < 32; i++) {
    sum += Math.floor(clampedLuck / 20.0 + i / 20.0);
  }
  const chanceDrop =
    (1 - chanceNone) *
    ((itemDropRate * arcanaCount + itemDropRate) / 256.0 + sum / 8192);
  return Math.min(100, Math.max(0, chanceDrop * 100));
}

export function formatDropRate(
  luck: number,
  arcanaCount: number,
  baseDropRate: number,
  itemDropRate: number
): { pctText: string; fractionText: string; pct: number } {
  const pct = computeDropPercentage(luck, arcanaCount, baseDropRate, itemDropRate);
  if (pct <= 0) {
    return { pctText: '0.00%', fractionText: '—', pct: 0 };
  }
  const denom = Math.max(1, Math.round(100 / pct));
  return {
    pctText: `${pct.toFixed(2)}%`,
    fractionText: `1/${denom}`,
    pct,
  };
}
