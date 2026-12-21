/**
 * Single Source of Truth for Interconnected Billing-Grade Balances.
 *
 * Strictly uses `bigint` minor units (`src/core/money.ts`) — ZERO raw floats.
 * Every mutation refreshes the adapter snapshot and recomputes derived balances
 * cleanly across Dashboard, Employees, Pay Basis Items, Work Done, Payments,
 * and Advances & Loans so cross-page balances never drift or go stale.
 */

import { deserializeMinor, mulRate, sumMinor } from './money';
import type { WorkLog } from './types';
import type { WorkspaceSnapshot } from '../storage/queries';

export interface EmployeeLiveBalance {
  employeeId: string;
  totalWorkDoneMinor: bigint;
  totalPaidMinor: bigint;
  totalAdvancesLoansMinor: bigint;
  totalFinesMinor: bigint;
  totalReversalsMinor: bigint;
  openingBalanceMinor: bigint;
  /** Work Done + Opening - Paid (before advances/loans) */
  remainingBalanceMinor: bigint;
  /** Net Payable = Opening + Work Done + Reversals - Paid - Advances/Loans - Fines */
  netDueMinor: bigint;
}

export interface ItemEmployeeUsageRow {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  qtyScaled: bigint;
  amountMinor: bigint;
  logCount: number;
}

/**
 * Computes net approved minor amount for a WorkLog entry, netting out rejected/rework qty
 * strictly with integer arithmetic. Pending/rejected logs contribute 0n.
 */
export function computeWorkLogNetMinor(log: WorkLog, unitDecimalPlaces: number): bigint {
  if (log.is_deleted === 1) return 0n;
  const status = log.approval_status ?? 'approved';
  if (status === 'pending' || status === 'rejected') return 0n;
  if (!log.rejected_qty_scaled) return deserializeMinor(log.computed_amount_minor);
  const rej = deserializeMinor(log.rejected_qty_scaled);
  if (rej <= 0n) return deserializeMinor(log.computed_amount_minor);
  const gross = deserializeMinor(log.quantity_scaled);
  const netQty = gross > rej ? gross - rej : 0n;
  return mulRate(netQty, unitDecimalPlaces, deserializeMinor(log.applied_rate_minor));
}

export function computeEmployeeLiveBalance(
  workspace: WorkspaceSnapshot,
  employeeId: string,
  activeFyId?: string,
): EmployeeLiveBalance {
  const unitMap = new Map(workspace.units.map((u) => [u.id, u]));

  const logs = workspace.workLogs.filter(
    (w) =>
      w.is_deleted === 0 &&
      w.employee_id === employeeId &&
      (!activeFyId || w.financial_year_id === activeFyId),
  );

  const ledger = workspace.ledgerEntries.filter(
    (l) =>
      l.is_deleted === 0 &&
      l.employee_id === employeeId &&
      (!activeFyId || l.financial_year_id === activeFyId),
  );

  const totalWorkDoneMinor = sumMinor(
    logs.map((w) => computeWorkLogNetMinor(w, unitMap.get(w.unit_id)?.decimal_places ?? 0)),
  );

  const openingBalanceMinor = sumMinor(
    ledger
      .filter((l) => l.entry_kind === 'opening_balance')
      .map((l) =>
        l.direction === 'credit' ? deserializeMinor(l.amount_minor) : -deserializeMinor(l.amount_minor),
      ),
  );

  const totalPaidMinor = sumMinor(
    ledger.filter((l) => l.entry_kind === 'settlement').map((l) => deserializeMinor(l.amount_minor)),
  );

  const totalAdvancesLoansMinor = sumMinor(
    ledger
      .filter((l) => l.entry_kind === 'advance' || l.entry_kind === 'deduction_loan_emi')
      .map((l) => deserializeMinor(l.amount_minor)),
  );

  const totalFinesMinor = sumMinor(
    ledger.filter((l) => l.entry_kind === 'deduction_fine').map((l) => deserializeMinor(l.amount_minor)),
  );

  const totalReversalsMinor = sumMinor(
    ledger.filter((l) => l.entry_kind === 'reversal').map((l) => deserializeMinor(l.amount_minor)),
  );

  const remainingBalanceMinor = openingBalanceMinor + totalWorkDoneMinor - totalPaidMinor;
  const netDueMinor =
    openingBalanceMinor +
    totalWorkDoneMinor +
    totalReversalsMinor -
    totalPaidMinor -
    totalAdvancesLoansMinor -
    totalFinesMinor;

  return {
    employeeId,
    totalWorkDoneMinor,
    totalPaidMinor,
    totalAdvancesLoansMinor,
    totalFinesMinor,
    totalReversalsMinor,
    openingBalanceMinor,
    remainingBalanceMinor,
    netDueMinor,
  };
}

/** Item-first ledger breakdown showing exact quantities and totals per employee. */
export function computeItemUsageByEmployee(
  workspace: WorkspaceSnapshot,
  unitId: string,
  activeFyId?: string,
): ItemEmployeeUsageRow[] {
  const unit = workspace.units.find((u) => u.id === unitId);
  const dec = unit?.decimal_places ?? 0;
  const empMap = new Map(workspace.employees.map((e) => [e.id, e]));
  const agg = new Map<string, ItemEmployeeUsageRow>();

  for (const log of workspace.workLogs) {
    if (log.is_deleted === 1 || log.unit_id !== unitId) continue;
    if (activeFyId && log.financial_year_id !== activeFyId) continue;
    const emp = empMap.get(log.employee_id);
    const prev = agg.get(log.employee_id) ?? {
      employeeId: log.employee_id,
      employeeName: emp?.full_name ?? log.employee_id,
      employeeCode: emp?.employee_code ?? '—',
      qtyScaled: 0n,
      amountMinor: 0n,
      logCount: 0,
    };
    prev.qtyScaled += deserializeMinor(log.quantity_scaled);
    prev.amountMinor += computeWorkLogNetMinor(log, dec);
    prev.logCount += 1;
    agg.set(log.employee_id, prev);
  }

  return Array.from(agg.values()).sort((a, b) =>
    b.amountMinor > a.amountMinor ? 1 : b.amountMinor < a.amountMinor ? -1 : 0,
  );
}

/**
 * In-flight double-submit guard ensuring two rapid clicks never commit
 * duplicate Work Done, Payment, or Advance ledger entries.
 */
export class SubmissionGuard {
  private readonly activeKeys = new Set<string>();

  tryAcquire(key: string): boolean {
    if (this.activeKeys.has(key)) return false;
    this.activeKeys.add(key);
    return true;
  }

  release(key: string): void {
    this.activeKeys.delete(key);
  }
}
