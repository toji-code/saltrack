import { describe, expect, it } from 'vitest';
import { parseDecimalToMinor, parseScaledQuantity } from './money';
import {
  calculatePayroll,
  calculateProRataFixedBase,
  computePayableQuantityScaled,
  resolveEffectiveRate,
} from './payrollEngine';
import type { RateCard } from './types';

function makeRateCard(overrides: Partial<RateCard>): RateCard {
  return {
    id: overrides.id ?? 'rc-1',
    company_id: 'co-1',
    unit_id: 'u-pcs',
    scope_level: 'global',
    employee_id: null,
    role_id: null,
    rate_minor: '1000',
    currency_code: 'INR',
    overtime_multiplier_e2: 150,
    bonus_tiers_json: null,
    effective_from: '2026-04-01',
    effective_to: null,
    created_by: 'usr-1',
    is_deleted: 0,
    created_at: '2026-04-01T00:00:00Z',
    updated_at: '2026-04-01T00:00:00Z',
    ...overrides,
  };
}

describe('Deterministic Rate Precedence & Payroll Engine', () => {
  it('resolves strict rate hierarchy: Employee > Role > Global respecting effective dates', () => {
    const cards: RateCard[] = [
      makeRateCard({ id: 'global-old', scope_level: 'global', rate_minor: '1000', effective_from: '2026-01-01' }),
      makeRateCard({ id: 'global-new', scope_level: 'global', rate_minor: '1200', effective_from: '2026-04-01' }),
      makeRateCard({ id: 'role-card', scope_level: 'role', role_id: 'r-op', rate_minor: '1500', effective_from: '2026-04-01' }),
      makeRateCard({
        id: 'emp-card',
        scope_level: 'employee',
        employee_id: 'emp-1',
        rate_minor: '1850',
        effective_from: '2026-05-01',
      }),
    ];

    // Before May 1 -> Role beats Global for emp-1
    expect(
      resolveEffectiveRate({
        rateCards: cards,
        unitId: 'u-pcs',
        employeeId: 'emp-1',
        roleId: 'r-op',
        asOfDate: '2026-04-15',
      })?.id,
    ).toBe('role-card');

    // On/After May 1 -> Employee beats Role for emp-1
    expect(
      resolveEffectiveRate({
        rateCards: cards,
        unitId: 'u-pcs',
        employeeId: 'emp-1',
        roleId: 'r-op',
        asOfDate: '2026-05-01',
      })?.id,
    ).toBe('emp-card');

    // Other employee with different role falls back to latest effective global
    expect(
      resolveEffectiveRate({
        rateCards: cards,
        unitId: 'u-pcs',
        employeeId: 'emp-2',
        roleId: 'r-other',
        asOfDate: '2026-04-15',
      })?.id,
    ).toBe('global-new');
  });

  it('calculates exact pro-rata fixed base for mid-cycle joiners and exits', () => {
    const res = calculateProRataFixedBase({
      baseSalaryMinor: parseDecimalToMinor('30000.00', 2),
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-30',
      joinedOn: '2026-04-16',
      exitedOn: null,
    });
    expect(res.totalCycleDays).toBe(30);
    expect(res.activeDays).toBe(15);
    expect(res.amountMinor).toBe(1_500_000n);
  });

  it('supports Unit/Piece-Rate, Task/Milestone, Target Bonus, Hourly/OT, Attendance, and Fixed modes', () => {
    // 1. Unit / Piece-Rate
    const unitRes = calculatePayroll({
      workMode: 'unit',
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-30',
      joinedOn: '2025-01-01',
      exitedOn: null,
      unitAndTaskLines: [{ quantityScaled: 120n, quantityDecimals: 0, rateMinor: 1850n }],
    });
    expect(unitRes.unitAndTaskEarningsMinor).toBe(222_000n);
    expect(unitRes.netPayableMinor).toBe(222_000n);

    // 2. Task / Milestone
    const taskRes = calculatePayroll({
      workMode: 'task',
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-30',
      joinedOn: '2025-01-01',
      exitedOn: null,
      unitAndTaskLines: [{ quantityScaled: 3n, quantityDecimals: 0, rateMinor: 250_000n }],
    });
    expect(taskRes.netPayableMinor).toBe(750_000n);

    // 3. Target / Tiered Bonus
    const targetRes = calculatePayroll({
      workMode: 'target',
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-30',
      joinedOn: '2025-01-01',
      exitedOn: null,
      unitAndTaskLines: [{ quantityScaled: 520n, quantityDecimals: 0, rateMinor: 1000n }],
      achievedTargetQtyScaled: 520n,
      bonusTiers: [
        { thresholdQtyScaled: 300n, bonusMinor: 50_000n },
        { thresholdQtyScaled: 500n, bonusMinor: 120_000n },
        { thresholdQtyScaled: 700n, bonusMinor: 250_000n },
      ],
    });
    expect(targetRes.targetBonusMinor).toBe(120_000n);
    expect(targetRes.netPayableMinor).toBe(640_000n);

    // 4. Hourly + Overtime (40h regular @ ₹100 + 5.50h OT @ 1.5x = ₹4,000 + ₹825 = ₹4,825)
    const hourlyRes = calculatePayroll({
      workMode: 'hourly',
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-07',
      joinedOn: '2025-01-01',
      exitedOn: null,
      overtime: {
        totalHoursScaled: parseScaledQuantity('45.50', 2),
        thresholdHoursScaled: parseScaledQuantity('40.00', 2),
        hourlyRateMinor: parseDecimalToMinor('100.00', 2),
        multiplierE2: 150n,
      },
    });
    expect(hourlyRes.regularHourlyMinor).toBe(400_000n);
    expect(hourlyRes.overtimeEarningsMinor).toBe(82_500n);
    expect(hourlyRes.netPayableMinor).toBe(482_500n);

    // 5. Attendance / Shift
    const attRes = calculatePayroll({
      workMode: 'attendance',
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-30',
      joinedOn: '2025-01-01',
      exitedOn: null,
      attendanceAdjustmentMinor: 1_100_000n,
    });
    expect(attRes.netPayableMinor).toBe(1_100_000n);

    // 6. Fixed Salary
    const fixedRes = calculatePayroll({
      workMode: 'fixed',
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-30',
      joinedOn: '2025-01-01',
      exitedOn: null,
      baseSalaryMinor: 2_500_000n,
      allowancesMinor: [200_000n],
    });
    expect(fixedRes.netPayableMinor).toBe(2_700_000n);
  });

  it('executes Hybrid mode deterministically and carries unrecovered deductions forward by strict priority', () => {
    // Available = Fixed (10,000) + Attendance (500) + Units (2,000) + Reg/OT (1,300) + Bonus (700) + Allowance (500) = 15,000
    // Deductions requested: Fine (p4: 2,000), Advance (p3: 6,000), Loan EMI (p2: 5,000), Statutory (p1: 4,000) -> Total 17,000
    // Priority recovery order: p1 (4,000) -> p2 (5,000) -> p3 (6,000) => 15,000 recovered; p4 Fine (2,000) carries forward!
    const hybrid = calculatePayroll({
      workMode: 'hybrid',
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-30',
      joinedOn: '2025-01-01',
      exitedOn: null,
      baseSalaryMinor: 1_000_000n,
      attendanceAdjustmentMinor: 50_000n,
      unitAndTaskLines: [{ quantityScaled: 100n, quantityDecimals: 0, rateMinor: 2000n }],
      overtime: {
        totalHoursScaled: 1200n, // 10 reg + 2 OT
        thresholdHoursScaled: 1000n,
        hourlyRateMinor: 10_000n, // ₹100/hr -> ₹1,000 reg + ₹300 OT (1.5x)
        multiplierE2: 150n,
      },
      achievedTargetQtyScaled: 100n,
      bonusTiers: [{ thresholdQtyScaled: 100n, bonusMinor: 70_000n }],
      allowancesMinor: [50_000n],
      deductions: [
        { id: 'd4', label: 'Fine', priority: 4, amountMinor: 200_000n },
        { id: 'd3', label: 'Advance', priority: 3, amountMinor: 600_000n },
        { id: 'd2', label: 'Loan EMI', priority: 2, amountMinor: 500_000n },
        { id: 'd1', label: 'Statutory', priority: 1, amountMinor: 400_000n },
      ],
    });

    expect(hybrid.grossEarningsMinor).toBe(1_380_000n);
    expect(hybrid.bonusesAndAllowancesMinor).toBe(120_000n);
    expect(hybrid.availableBeforeDeductionsMinor).toBe(1_500_000n);
    expect(hybrid.totalRequestedDeductionsMinor).toBe(1_700_000n);
    expect(hybrid.totalRecoveredDeductionsMinor).toBe(1_500_000n);
    expect(hybrid.unrecoveredCarryForwardMinor).toBe(200_000n);
    expect(hybrid.netPayableMinor).toBe(0n);
    expect(hybrid.nextOpeningBalanceRolloverMinor).toBe(-200_000n);
    expect(hybrid.deductionBreakdown.map((d) => d.priority)).toEqual([1, 2, 3, 4]);
    expect(hybrid.deductionBreakdown[3]?.unrecoveredMinor).toBe(200_000n);
  });

  it('excludes pending and rejected logs and nets out rework/rejected quantities via bigint', () => {
    expect(
      computePayableQuantityScaled({ quantityScaled: 100n, approvalStatus: 'pending' }),
    ).toBe(0n);
    expect(
      computePayableQuantityScaled({ quantityScaled: 100n, approvalStatus: 'rejected' }),
    ).toBe(0n);
    expect(
      computePayableQuantityScaled({
        quantityScaled: 100n,
        rejectedQtyScaled: 15n,
        approvalStatus: 'approved',
      }),
    ).toBe(85n);
    // Clamped safely at 0n when rejected >= logged
    expect(
      computePayableQuantityScaled({
        quantityScaled: 20n,
        rejectedQtyScaled: 50n,
        approvalStatus: 'approved',
      }),
    ).toBe(0n);

    const res = calculatePayroll({
      workMode: 'unit',
      cycleStartDate: '2026-04-01',
      cycleEndDate: '2026-04-30',
      joinedOn: '2025-01-01',
      exitedOn: null,
      unitAndTaskLines: [
        // Legacy log (omitted approvalStatus -> approved): 10 pcs @ ₹100 = ₹1,000
        { quantityScaled: 10n, quantityDecimals: 0, rateMinor: 10_000n },
        // Approved with rework: 20 pcs - 5 rejected = 15 pcs @ ₹100 = ₹1,500
        {
          quantityScaled: 20n,
          quantityDecimals: 0,
          rateMinor: 10_000n,
          approvalStatus: 'approved',
          rejectedQtyScaled: 5n,
        },
        // Pending -> excluded (₹0)
        {
          quantityScaled: 50n,
          quantityDecimals: 0,
          rateMinor: 10_000n,
          approvalStatus: 'pending',
        },
        // Rejected -> excluded (₹0)
        {
          quantityScaled: 30n,
          quantityDecimals: 0,
          rateMinor: 10_000n,
          approvalStatus: 'rejected',
        },
      ],
    });
    expect(res.unitAndTaskEarningsMinor).toBe(250_000n);
    expect(res.netPayableMinor).toBe(250_000n);
  });
});
