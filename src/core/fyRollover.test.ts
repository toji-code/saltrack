import { describe, expect, it } from 'vitest';
import { computeFyRolloverPreviewDiff } from './fyRollover';

describe('FY Rollover Preview Impact Diff Engine', () => {
  it('computes exact old -> new opening balances for impacted employees only', () => {
    const diff = computeFyRolloverPreviewDiff({
      editedFiscalYearLabel: 'FY 2025-26',
      targetNextFiscalYearLabel: 'FY 2026-27',
      snapshots: [
        {
          employeeId: 'emp-1',
          employeeName: 'Aarav Sharma',
          currentPastFyClosingMinor: 150_000n,
          currentOpeningBalanceMinor: 150_000n,
        },
        {
          employeeId: 'emp-2',
          employeeName: 'Priya Nair',
          currentPastFyClosingMinor: -50_000n,
          currentOpeningBalanceMinor: -50_000n,
        },
        {
          employeeId: 'emp-3',
          employeeName: 'Rohan Mehta',
          currentPastFyClosingMinor: 20_000n,
          currentOpeningBalanceMinor: 20_000n,
        },
      ],
      proposedDeltas: [
        { employeeId: 'emp-1', deltaMinor: 25_000n, reason: 'Missed piece-rate bonus' },
        { employeeId: 'emp-1', deltaMinor: -5_000n, reason: 'Cash advance adjustment' },
        { employeeId: 'emp-2', deltaMinor: -10_000n, reason: 'Late advance entry' },
      ],
    });

    expect(diff.hasImpact).toBe(true);
    expect(diff.impactedEmployees).toHaveLength(2);
    expect(diff.totalDeltaMinor).toBe(10_000n);

    const aarav = diff.impactedEmployees.find((e) => e.employeeId === 'emp-1')!;
    expect(aarav.oldOpeningBalanceMinor).toBe(150_000n);
    expect(aarav.newOpeningBalanceMinor).toBe(170_000n);
    expect(aarav.deltaMinor).toBe(20_000n);

    const priya = diff.impactedEmployees.find((e) => e.employeeId === 'emp-2')!;
    expect(priya.oldOpeningBalanceMinor).toBe(-50_000n);
    expect(priya.newOpeningBalanceMinor).toBe(-60_000n);
  });

  it('reports zero impact when proposed deltas net to zero', () => {
    const diff = computeFyRolloverPreviewDiff({
      editedFiscalYearLabel: 'FY 2025-26',
      targetNextFiscalYearLabel: 'FY 2026-27',
      snapshots: [
        {
          employeeId: 'emp-1',
          employeeName: 'Aarav Sharma',
          currentPastFyClosingMinor: 100_000n,
          currentOpeningBalanceMinor: 100_000n,
        },
      ],
      proposedDeltas: [
        { employeeId: 'emp-1', deltaMinor: 10_000n, reason: 'Add' },
        { employeeId: 'emp-1', deltaMinor: -10_000n, reason: 'Reverse' },
      ],
    });

    expect(diff.hasImpact).toBe(false);
    expect(diff.impactedEmployees).toHaveLength(0);
    expect(diff.totalDeltaMinor).toBe(0n);
  });
});
