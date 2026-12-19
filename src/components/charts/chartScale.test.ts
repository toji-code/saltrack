import { describe, expect, it } from 'vitest';
import { computeDonutSegments, findMaxBigInt, ratioPercent } from './chartScale';

describe('Chart BigInt ratio scaling helpers', () => {
  it('handles zero totals, negative values, and empty lists without NaN/Infinity', () => {
    expect(ratioPercent(0n, 0n)).toBe(0);
    expect(ratioPercent(50n, 0n)).toBe(0);
    expect(ratioPercent(-10n, 100n)).toBe(0);
    expect(ratioPercent(0n, 100n)).toBe(0);
    expect(findMaxBigInt([])).toBe(0n);
    expect(findMaxBigInt([-5n, -1n])).toBe(0n);

    const emptyDonut = computeDonutSegments(
      [
        { id: 'a', label: 'A', count: 0, color: '#000' },
        { id: 'b', label: 'B', count: 0, color: '#fff' },
      ],
      340,
    );
    expect(emptyDonut).toEqual([]);
  });

  it('scales single item and proportional values accurately', () => {
    expect(ratioPercent(250n, 250n)).toBe(100);
    expect(ratioPercent(25n, 100n)).toBe(25);
    expect(ratioPercent(1n, 3n)).toBeCloseTo(33.33, 2);
    expect(ratioPercent(500n, 100n)).toBe(100);

    const single = computeDonutSegments(
      [{ id: 'only', label: 'Only', count: 12, color: '#0f766e' }],
      100,
    );
    expect(single).toHaveLength(1);
    expect(single[0]!.percent).toBe(100);
    expect(single[0]!.dashLength).toBe(100);
    expect(single[0]!.dashOffset).toBeCloseTo(0);
    expect(Number.isFinite(single[0]!.dashLength)).toBe(true);
  });

  it('handles huge bigint values accurately without float overflow', () => {
    const hugeMax = 10n ** 30n;
    const hugeHalf = hugeMax / 2n;
    const hugeQuarter = hugeMax / 4n;

    expect(ratioPercent(hugeHalf, hugeMax)).toBe(50);
    expect(ratioPercent(hugeQuarter, hugeMax)).toBe(25);
    expect(Number.isFinite(ratioPercent(hugeHalf, hugeMax))).toBe(true);
    expect(Number.isNaN(ratioPercent(hugeHalf, hugeMax))).toBe(false);
    expect(findMaxBigInt([hugeQuarter, hugeMax, hugeHalf])).toBe(hugeMax);
  });
});
