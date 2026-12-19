/**
 * Pure BigInt-safe SVG / CSS geometry scaling helpers.
 *
 * STRICT RULE: Never use raw IEEE-754 floats for displayed monetary labels.
 * Use `ratioPercent()` ONLY for SVG bar heights/widths, stroke dash offsets,
 * and CSS percentage widths. Always guard against zero totals, negative values,
 * NaN, and Infinity.
 */

export function ratioPercent(value: bigint, maxValue: bigint): number {
  if (maxValue <= 0n || value <= 0n) return 0;
  if (value >= maxValue) return 100;
  const pct = Number((value * 10000n) / maxValue) / 100;
  if (!Number.isFinite(pct) || Number.isNaN(pct)) return 0;
  return Math.max(0, Math.min(100, pct));
}

export function findMaxBigInt(values: readonly bigint[]): bigint {
  let max = 0n;
  for (const v of values) {
    if (v > max) max = v;
  }
  return max;
}

export interface DonutArcSegment {
  id: string;
  label: string;
  count: number;
  percent: number;
  dashLength: number;
  dashOffset: number;
  color: string;
}

/**
 * Computes exact SVG `stroke-dasharray` / `stroke-dashoffset` geometry for a donut ring.
 * Never returns NaN or Infinity even when total is 0 or there is only 1 segment.
 */
export function computeDonutSegments(
  items: readonly { id: string; label: string; count: number; color: string }[],
  circumference: number,
): DonutArcSegment[] {
  const safeCircumference = Number.isFinite(circumference) && circumference > 0 ? circumference : 0;
  const total = items.reduce((acc, item) => acc + Math.max(0, item.count), 0);
  if (total <= 0 || safeCircumference === 0) return [];

  const totalBig = BigInt(total);
  let cumulativeLength = 0;
  const segments: DonutArcSegment[] = [];

  for (const item of items) {
    const safeCount = Math.max(0, item.count);
    if (safeCount === 0) continue;
    const percent = ratioPercent(BigInt(safeCount), totalBig);
    const dashLength = (percent / 100) * safeCircumference;
    segments.push({
      id: item.id,
      label: item.label,
      count: safeCount,
      percent,
      dashLength,
      dashOffset: -cumulativeLength,
      color: item.color,
    });
    cumulativeLength += dashLength;
  }

  return segments;
}
