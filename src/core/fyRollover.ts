/**
 * SalTrack Fiscal Year (FY) Rollover Preview Diff Engine
 *
 * Implements (docs/SCOPE.md Pass 3):
 * - No hard lock on past FYs; employers can inspect and edit any prior FY.
 * - BEFORE committing any edit affecting a prior FY or settled pay cycle, compute an exact
 *   Preview Impact Diff showing `oldOpeningBalance -> newOpeningBalance` for every impacted
 *   employee across subsequent FYs/cycles.
 */

import type { MinorUnits } from './money';

export interface EmployeeRolloverSnapshot {
  employeeId: string;
  employeeName: string;
  /** Current opening balance carried into the next FY (minor units). */
  currentOpeningBalanceMinor: MinorUnits;
  /** Current closing balance of the edited past FY (minor units). */
  currentPastFyClosingMinor: MinorUnits;
}

export interface ProposedPastFyDelta {
  employeeId: string;
  /** Signed change in minor units (+ increases payable/credit, - increases debit/advance). */
  deltaMinor: MinorUnits;
  reason: string;
}

export interface EmployeeRolloverDiffItem {
  employeeId: string;
  employeeName: string;
  oldPastFyClosingMinor: MinorUnits;
  newPastFyClosingMinor: MinorUnits;
  oldOpeningBalanceMinor: MinorUnits;
  newOpeningBalanceMinor: MinorUnits;
  deltaMinor: MinorUnits;
  reason: string;
}

export interface FyRolloverPreviewDiff {
  editedFiscalYearLabel: string;
  targetNextFiscalYearLabel: string;
  impactedEmployees: EmployeeRolloverDiffItem[];
  totalDeltaMinor: MinorUnits;
  hasImpact: boolean;
}

/**
 * Computes an exact side-by-side Preview Impact Diff for a proposed past-FY edit.
 * Pure function — never mutates inputs or live storage.
 */
export function computeFyRolloverPreviewDiff(params: {
  editedFiscalYearLabel: string;
  targetNextFiscalYearLabel: string;
  snapshots: readonly EmployeeRolloverSnapshot[];
  proposedDeltas: readonly ProposedPastFyDelta[];
}): FyRolloverPreviewDiff {
  const snapshotMap = new Map<string, EmployeeRolloverSnapshot>();
  for (const snap of params.snapshots) {
    snapshotMap.set(snap.employeeId, snap);
  }

  // Aggregate multiple deltas targeting the same employee in order.
  const aggregated = new Map<string, { deltaMinor: MinorUnits; reasons: string[] }>();
  for (const d of params.proposedDeltas) {
    if (d.deltaMinor === 0n) continue;
    const prev = aggregated.get(d.employeeId);
    if (prev) {
      prev.deltaMinor += d.deltaMinor;
      if (d.reason.trim()) prev.reasons.push(d.reason.trim());
    } else {
      aggregated.set(d.employeeId, {
        deltaMinor: d.deltaMinor,
        reasons: d.reason.trim() ? [d.reason.trim()] : [],
      });
    }
  }

  const impactedEmployees: EmployeeRolloverDiffItem[] = [];
  let totalDeltaMinor = 0n;

  for (const [employeeId, agg] of aggregated.entries()) {
    if (agg.deltaMinor === 0n) continue;
    const snap = snapshotMap.get(employeeId);
    if (!snap) continue;

    const oldPastFyClosingMinor = snap.currentPastFyClosingMinor;
    const newPastFyClosingMinor = oldPastFyClosingMinor + agg.deltaMinor;
    const oldOpeningBalanceMinor = snap.currentOpeningBalanceMinor;
    const newOpeningBalanceMinor = oldOpeningBalanceMinor + agg.deltaMinor;

    impactedEmployees.push({
      employeeId,
      employeeName: snap.employeeName,
      oldPastFyClosingMinor,
      newPastFyClosingMinor,
      oldOpeningBalanceMinor,
      newOpeningBalanceMinor,
      deltaMinor: agg.deltaMinor,
      reason: agg.reasons.join('; '),
    });
    totalDeltaMinor += agg.deltaMinor;
  }

  return {
    editedFiscalYearLabel: params.editedFiscalYearLabel,
    targetNextFiscalYearLabel: params.targetNextFiscalYearLabel,
    impactedEmployees,
    totalDeltaMinor,
    hasImpact: impactedEmployees.length > 0,
  };
}
