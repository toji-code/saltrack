/**
 * SalTrack Deterministic Rate Resolution & Payroll Calculation Engine
 *
 * Implements (docs/SCOPE.md Pass 5 & Pass 6, docs/ARCHITECTURE.md §3):
 * - STRICTLY uses `src/core/money.ts` (`bigint` minor units) — ZERO raw floats for money.
 * - Rate Precedence: `Employee-Specific Rate > Role/Department Rate > Global Default Unit Rate`,
 *   respecting `effective_from` / `effective_to` dates.
 * - All 7 Work Modes (`unit`, `task`, `target`, `hourly`, `attendance`, `fixed`, `hybrid`)
 *   evaluated in exact deterministic Hybrid order:
 *     1. Fixed Base (pro-rated for mid-cycle joiners/exits)
 *     2. Attendance / Shift adjustment
 *     3. Unit / Piece-Rate & Task/Milestone earnings
 *     4. Overtime (daily or weekly threshold + configurable multiplier)
 *     5. Tiered Target / Quota Bonus
 *     6. Allowances / Additions
 *     7. Deductions in strict priority order:
 *        Statutory/Fixed (1) -> Loan EMI (2) -> Mid-Cycle Advance (3) -> Fine/Rework (4)
 *        (unrecovered balance rolls forward automatically as an opening debit)
 * - Net Payable = Gross Earnings + Bonuses/Allowances - Advances/Deductions + Opening Balance Rollover
 */

import {
  computeNetPayable,
  deserializeMinor,
  divRoundBigInt,
  mulRate,
  roundByRule,
  sumMinor,
  type MinorUnits,
  type RoundingRule,
} from './money';
import type {
  DeductionPriority,
  ISODate,
  RateCard,
  WorkLogApprovalStatus,
  WorkMode,
} from './types';

// --- Rate Resolution ---

function isEffectiveOnDate(card: RateCard, date: ISODate): boolean {
  if (card.is_deleted === 1) return false;
  if (card.effective_from > date) return false;
  if (card.effective_to && card.effective_to < date) return false;
  return true;
}

function scopeRank(card: RateCard): number {
  switch (card.scope_level) {
    case 'employee':
      return 3;
    case 'role':
      return 2;
    case 'global':
      return 1;
  }
}

/**
 * Resolves the active rate card using the strict hierarchy:
 * `Employee-Specific Rate > Role/Department Rate > Global Default Unit Rate`.
 * Among matching cards at the same scope level, the latest `effective_from` wins.
 */
export function resolveEffectiveRate(params: {
  rateCards: readonly RateCard[];
  unitId: string;
  employeeId: string;
  roleId: string;
  asOfDate: ISODate;
}): RateCard | null {
  const { rateCards, unitId, employeeId, roleId, asOfDate } = params;

  const candidates = rateCards.filter((card) => {
    if (card.unit_id !== unitId) return false;
    if (!isEffectiveOnDate(card, asOfDate)) return false;
    if (card.scope_level === 'employee') return card.employee_id === employeeId;
    if (card.scope_level === 'role') return card.role_id === roleId;
    return true;
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const rankDiff = scopeRank(b) - scopeRank(a);
    if (rankDiff !== 0) return rankDiff;
    if (b.effective_from !== a.effective_from) {
      return b.effective_from > a.effective_from ? 1 : -1;
    }
    return b.created_at > a.created_at ? 1 : b.created_at < a.created_at ? -1 : 0;
  });

  return candidates[0] ?? null;
}

// --- Pro-Rata Helper (Pure Calendar Days, Integer Division) ---

function parseUtcDayNumber(isoDate: ISODate): number {
  const parts = isoDate.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

/**
 * Calculates exact integer pro-rated Fixed Base earnings for mid-cycle joiners/exits.
 * `activeDays / totalCycleDays * baseSalaryMinor` (HALF_UP integer division).
 */
export function calculateProRataFixedBase(params: {
  baseSalaryMinor: MinorUnits;
  cycleStartDate: ISODate;
  cycleEndDate: ISODate;
  joinedOn: ISODate;
  exitedOn: ISODate | null;
}): { amountMinor: MinorUnits; activeDays: number; totalCycleDays: number } {
  const cycleStart = parseUtcDayNumber(params.cycleStartDate);
  const cycleEnd = parseUtcDayNumber(params.cycleEndDate);
  const totalCycleDays = Math.max(1, cycleEnd - cycleStart + 1);

  const effectiveStart = Math.max(cycleStart, parseUtcDayNumber(params.joinedOn));
  const effectiveEnd = params.exitedOn
    ? Math.min(cycleEnd, parseUtcDayNumber(params.exitedOn))
    : cycleEnd;

  if (effectiveEnd < effectiveStart) {
    return { amountMinor: 0n, activeDays: 0, totalCycleDays };
  }

  const activeDays = effectiveEnd - effectiveStart + 1;
  if (activeDays === totalCycleDays) {
    return { amountMinor: params.baseSalaryMinor, activeDays, totalCycleDays };
  }

  const prorated = divRoundBigInt(
    params.baseSalaryMinor * BigInt(activeDays),
    BigInt(totalCycleDays),
    'HALF_UP',
  );
  return { amountMinor: prorated, activeDays, totalCycleDays };
}

// --- Work Mode & Hybrid Calculation Types ---

export interface PieceOrTaskLine {
  quantityScaled: bigint;
  quantityDecimals: number;
  rateMinor: MinorUnits;
  /** Defaults to `'approved'` for backward compatibility; `'pending'` and `'rejected'` pay 0n. */
  approvalStatus?: WorkLogApprovalStatus;
  /** Rejected/rework quantity subtracted from `quantityScaled` before multiplying by rate (clamped >= 0n). */
  rejectedQtyScaled?: bigint;
}

/**
 * Computes net payable scaled quantity after approval filtering and rework/scrap deduction.
 * Pure bigint arithmetic — never returns negative quantity.
 */
export function computePayableQuantityScaled(params: {
  quantityScaled: bigint;
  rejectedQtyScaled?: bigint;
  approvalStatus?: WorkLogApprovalStatus;
}): bigint {
  const status = params.approvalStatus ?? 'approved';
  if (status !== 'approved') return 0n;
  const rejected =
    params.rejectedQtyScaled && params.rejectedQtyScaled > 0n ? params.rejectedQtyScaled : 0n;
  const net = params.quantityScaled - rejected;
  return net > 0n ? net : 0n;
}

export interface OvertimeInput {
  /** Total hours worked (scaled by 2 decimals, e.g., "45.50" -> 4550n). */
  totalHoursScaled: bigint;
  /** Threshold hours (daily or weekly, scaled by 2 decimals, e.g., "40.00" -> 4000n). */
  thresholdHoursScaled: bigint;
  /** Regular hourly rate in minor units. */
  hourlyRateMinor: MinorUnits;
  /** Overtime multiplier scaled ×100 (e.g., 150 = 1.50x, 200 = 2.00x). */
  multiplierE2: bigint;
}

export interface BonusTier {
  thresholdQtyScaled: bigint;
  bonusMinor: MinorUnits;
}

export interface DeductionItem {
  id: string;
  label: string;
  /** 1=Statutory/Fixed, 2=Loan EMI, 3=Mid-Cycle Advance, 4=Fine/Rework */
  priority: DeductionPriority;
  amountMinor: MinorUnits;
}

export interface AppliedDeductionItem extends DeductionItem {
  recoveredMinor: MinorUnits;
  unrecoveredMinor: MinorUnits;
}

export interface PayrollCalculationInput {
  workMode: WorkMode;
  cycleStartDate: ISODate;
  cycleEndDate: ISODate;
  joinedOn: ISODate;
  exitedOn: ISODate | null;
  /** Opening balance rollover from prior cycle (positive = owed to staff, negative = opening debit). */
  openingBalanceRolloverMinor?: MinorUnits;
  /** Fixed base salary in minor units (used in `fixed` and `hybrid`). */
  baseSalaryMinor?: MinorUnits;
  /** Shift / attendance adjustments in minor units (e.g., paid shifts or unpaid absence deductions). */
  attendanceAdjustmentMinor?: MinorUnits;
  /** Piece-rate and/or task/milestone earnings lines. */
  unitAndTaskLines?: readonly PieceOrTaskLine[];
  /** Hourly / overtime calculation parameters. */
  overtime?: OvertimeInput;
  /** Total achieved quantity for quota/target bonus evaluation. */
  achievedTargetQtyScaled?: bigint;
  /** Available target bonus tiers (highest achieved tier applies). */
  bonusTiers?: readonly BonusTier[];
  /** Additional allowances or manual additions. */
  allowancesMinor?: readonly MinorUnits[];
  /** Deductions sorted and recovered strictly by priority 1 -> 2 -> 3 -> 4. */
  deductions?: readonly DeductionItem[];
  /** Optional company/currency rounding rule applied to final net payable. */
  roundingRule?: RoundingRule;
  currencyMinorScale?: number;
}

export interface PayrollCalculationResult {
  workMode: WorkMode;
  fixedBaseMinor: MinorUnits;
  activeDays: number;
  totalCycleDays: number;
  attendanceAdjustmentMinor: MinorUnits;
  unitAndTaskEarningsMinor: MinorUnits;
  regularHourlyMinor: MinorUnits;
  overtimeEarningsMinor: MinorUnits;
  targetBonusMinor: MinorUnits;
  allowancesTotalMinor: MinorUnits;
  /** Gross = Fixed Base + Attendance Adj + Unit/Task + Regular Hourly + Overtime */
  grossEarningsMinor: MinorUnits;
  /** Bonuses + Allowances */
  bonusesAndAllowancesMinor: MinorUnits;
  openingBalanceRolloverMinor: MinorUnits;
  /** Total available funds before deductions (`Gross + Bonuses/Allowances + Opening Rollover`) */
  availableBeforeDeductionsMinor: MinorUnits;
  totalRequestedDeductionsMinor: MinorUnits;
  totalRecoveredDeductionsMinor: MinorUnits;
  /** Unrecovered deductions rolling forward as an opening debit (`>= 0n`) into the next cycle. */
  unrecoveredCarryForwardMinor: MinorUnits;
  deductionBreakdown: AppliedDeductionItem[];
  /** Final Net Payable (`>= 0n` when capped by available earnings; negative opening debit carries forward). */
  netPayableMinor: MinorUnits;
  /** Next cycle opening balance rollover (`-unrecoveredCarryForwardMinor`). */
  nextOpeningBalanceRolloverMinor: MinorUnits;
}

function evaluateTargetBonus(
  achievedQtyScaled: bigint,
  tiers: readonly BonusTier[],
): MinorUnits {
  if (tiers.length === 0) return 0n;
  let bestBonus = 0n;
  let bestThreshold = -1n;

  for (const tier of tiers) {
    if (achievedQtyScaled >= tier.thresholdQtyScaled && tier.thresholdQtyScaled > bestThreshold) {
      bestThreshold = tier.thresholdQtyScaled;
      bestBonus = tier.bonusMinor;
    }
  }
  return bestBonus;
}

function applyDeductionsByPriority(
  availableMinor: MinorUnits,
  deductions: readonly DeductionItem[],
): {
  recoveredTotal: MinorUnits;
  unrecoveredTotal: MinorUnits;
  breakdown: AppliedDeductionItem[];
} {
  // Strict deterministic priority order: 1 (Statutory) -> 2 (Loan EMI) -> 3 (Advance) -> 4 (Fine)
  const ordered = [...deductions].sort((a, b) => a.priority - b.priority);
  let remaining = availableMinor > 0n ? availableMinor : 0n;
  let recoveredTotal = 0n;
  let unrecoveredTotal = 0n;
  const breakdown: AppliedDeductionItem[] = [];

  for (const item of ordered) {
    const requested = item.amountMinor > 0n ? item.amountMinor : 0n;
    const recovered = requested <= remaining ? requested : remaining;
    const unrecovered = requested - recovered;
    remaining -= recovered;
    recoveredTotal += recovered;
    unrecoveredTotal += unrecovered;
    breakdown.push({
      ...item,
      recoveredMinor: recovered,
      unrecoveredMinor: unrecovered,
    });
  }

  return { recoveredTotal, unrecoveredTotal, breakdown };
}

/**
 * Computes deterministic payroll across all 7 work modes using exact `bigint` minor units.
 */
export function calculatePayroll(input: PayrollCalculationInput): PayrollCalculationResult {
  const mode = input.workMode;
  const allowFixed = mode === 'fixed' || mode === 'hybrid';
  const allowAttendance = mode === 'attendance' || mode === 'fixed' || mode === 'hybrid';
  const allowUnits = mode === 'unit' || mode === 'task' || mode === 'target' || mode === 'hybrid';
  const allowHourly = mode === 'hourly' || mode === 'hybrid';
  const allowTargetBonus = mode === 'target' || mode === 'hybrid';

  // 1. Fixed Base (pro-rated for mid-cycle joiners/exits)
  const proRata =
    allowFixed && input.baseSalaryMinor
      ? calculateProRataFixedBase({
          baseSalaryMinor: input.baseSalaryMinor,
          cycleStartDate: input.cycleStartDate,
          cycleEndDate: input.cycleEndDate,
          joinedOn: input.joinedOn,
          exitedOn: input.exitedOn,
        })
      : { amountMinor: 0n, activeDays: 0, totalCycleDays: 1 };
  const fixedBaseMinor = proRata.amountMinor;

  // 2. Attendance / Shift adjustment
  const attendanceAdjustmentMinor = allowAttendance
    ? (input.attendanceAdjustmentMinor ?? 0n)
    : 0n;

  // 3. Unit / Piece-Rate & Task/Milestone earnings (only approved logs; nets out rejected/rework qty)
  const unitAndTaskEarningsMinor =
    allowUnits && input.unitAndTaskLines
      ? sumMinor(
          input.unitAndTaskLines.map((line) => {
            const payableQty = computePayableQuantityScaled({
              quantityScaled: line.quantityScaled,
              rejectedQtyScaled: line.rejectedQtyScaled,
              approvalStatus: line.approvalStatus,
            });
            if (payableQty === 0n) return 0n;
            return mulRate(payableQty, line.quantityDecimals, line.rateMinor);
          }),
        )
      : 0n;

  // 4. Hourly & Overtime (regular hours up to threshold + overtime hours * multiplier)
  let regularHourlyMinor = 0n;
  let overtimeEarningsMinor = 0n;
  if (allowHourly && input.overtime) {
    const ot = input.overtime;
    const regularHours =
      ot.totalHoursScaled <= ot.thresholdHoursScaled
        ? ot.totalHoursScaled
        : ot.thresholdHoursScaled;
    const otHours =
      ot.totalHoursScaled > ot.thresholdHoursScaled
        ? ot.totalHoursScaled - ot.thresholdHoursScaled
        : 0n;

    regularHourlyMinor = mulRate(regularHours, 2, ot.hourlyRateMinor);
    // Exact integer OT: (otHours * rate * multiplierE2) / (100 * 100)
    overtimeEarningsMinor = divRoundBigInt(
      otHours * ot.hourlyRateMinor * ot.multiplierE2,
      10_000n,
      'HALF_UP',
    );
  }

  // 5. Tiered Target / Quota Bonus
  const targetBonusMinor =
    allowTargetBonus && input.bonusTiers && input.achievedTargetQtyScaled !== undefined
      ? evaluateTargetBonus(input.achievedTargetQtyScaled, input.bonusTiers)
      : 0n;

  // 6. Allowances / Additions
  const allowancesTotalMinor = input.allowancesMinor ? sumMinor(input.allowancesMinor) : 0n;

  const grossEarningsMinor =
    fixedBaseMinor +
    attendanceAdjustmentMinor +
    unitAndTaskEarningsMinor +
    regularHourlyMinor +
    overtimeEarningsMinor;

  const bonusesAndAllowancesMinor = targetBonusMinor + allowancesTotalMinor;
  const openingBalanceRolloverMinor = input.openingBalanceRolloverMinor ?? 0n;

  const availableBeforeDeductionsMinor =
    grossEarningsMinor + bonusesAndAllowancesMinor + openingBalanceRolloverMinor;

  // 7. Deductions in strict priority order (1 -> 2 -> 3 -> 4)
  const requestedDeductions = input.deductions ?? [];
  const totalRequestedDeductionsMinor = sumMinor(requestedDeductions.map((d) => d.amountMinor));
  const { recoveredTotal, unrecoveredTotal, breakdown } = applyDeductionsByPriority(
    availableBeforeDeductionsMinor,
    requestedDeductions,
  );

  // If opening balance itself pushed available below 0, preserve that unrecovered debit too.
  const openingDeficit =
    availableBeforeDeductionsMinor < 0n ? -availableBeforeDeductionsMinor : 0n;
  const totalCarryForward = unrecoveredTotal + openingDeficit;

  let netPayableMinor = computeNetPayable({
    grossEarningsMinor,
    bonusesAndAllowancesMinor,
    advancesAndDeductionsMinor: recoveredTotal,
    openingBalanceRolloverMinor,
  });

  if (netPayableMinor < 0n) {
    netPayableMinor = 0n;
  }

  if (input.roundingRule) {
    netPayableMinor = roundByRule(
      netPayableMinor,
      input.roundingRule,
      input.currencyMinorScale ?? 2,
    );
  }

  return {
    workMode: mode,
    fixedBaseMinor,
    activeDays: proRata.activeDays,
    totalCycleDays: proRata.totalCycleDays,
    attendanceAdjustmentMinor,
    unitAndTaskEarningsMinor,
    regularHourlyMinor,
    overtimeEarningsMinor,
    targetBonusMinor,
    allowancesTotalMinor,
    grossEarningsMinor,
    bonusesAndAllowancesMinor,
    openingBalanceRolloverMinor,
    availableBeforeDeductionsMinor,
    totalRequestedDeductionsMinor,
    totalRecoveredDeductionsMinor: recoveredTotal,
    unrecoveredCarryForwardMinor: totalCarryForward,
    deductionBreakdown: breakdown,
    netPayableMinor,
    nextOpeningBalanceRolloverMinor: -totalCarryForward,
  };
}

/** Helper to parse bonus tiers from a `RateCard.bonus_tiers_json` field safely. */
export function parseBonusTiersJson(json: string | null): BonusTier[] {
  if (!json) return [];
  const parsed = JSON.parse(json) as { threshold_qty_scaled: string; bonus_minor: string }[];
  return parsed.map((tier) => ({
    thresholdQtyScaled: deserializeMinor(tier.threshold_qty_scaled),
    bonusMinor: deserializeMinor(tier.bonus_minor),
  }));
}
