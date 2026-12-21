import { describe, expect, it } from 'vitest';
import type { WorkspaceSnapshot } from '../storage/queries';
import {
  SubmissionGuard,
  computeEmployeeLiveBalance,
  computeItemUsageByEmployee,
} from './interconnectedBalance';

function makeSnapshot(): WorkspaceSnapshot {
  const now = '2026-12-21T00:00:00Z';
  return {
    companies: [],
    financialYears: [],
    rolesPermissions: [],
    users: [],
    employees: [
      {
        id: 'emp-1',
        company_id: 'co-1',
        role_id: 'role-1',
        employee_code: 'E-01',
        full_name: 'Aarav Patel',
        phone: null,
        kyc_id_ref: null,
        work_mode: 'unit',
        pay_cycle_override: null,
        base_salary_minor: '0',
        currency_code: 'INR',
        joined_on: '2026-04-01',
        exited_on: null,
        status: 'active',
        notes: null,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      },
    ],
    units: [
      {
        id: 'unit-pcs',
        company_id: 'co-1',
        code: 'PCS',
        name: 'Widget A',
        category: 'piece',
        decimal_places: 0,
        is_active: 1,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      },
    ],
    rateCards: [],
    payCycles: [],
    workLogs: [
      // Approved: 100 pcs @ ₹50.00 = ₹5,000.00, minus 10 rejected pcs = 90 pcs = ₹4,500.00
      {
        id: 'wl-1',
        company_id: 'co-1',
        financial_year_id: 'fy-1',
        pay_cycle_id: 'pc-1',
        employee_id: 'emp-1',
        unit_id: 'unit-pcs',
        work_date: '2026-12-20',
        entry_type: 'unit',
        quantity_scaled: '100',
        rejected_qty_scaled: '10',
        applied_rate_card_id: 'rc-1',
        applied_rate_minor: '5000',
        currency_code: 'INR',
        exchange_rate_e6: '1000000',
        computed_amount_minor: '500000',
        approval_status: 'approved',
        is_deleted: 0,
        notes: null,
        created_by: 'usr-1',
        created_at: now,
        updated_at: now,
      },
      // Pending: excluded from net payable until approved
      {
        id: 'wl-2',
        company_id: 'co-1',
        financial_year_id: 'fy-1',
        pay_cycle_id: 'pc-1',
        employee_id: 'emp-1',
        unit_id: 'unit-pcs',
        work_date: '2026-12-21',
        entry_type: 'unit',
        quantity_scaled: '20',
        applied_rate_card_id: 'rc-1',
        applied_rate_minor: '5000',
        currency_code: 'INR',
        exchange_rate_e6: '1000000',
        computed_amount_minor: '100000',
        approval_status: 'pending',
        is_deleted: 0,
        notes: null,
        created_by: 'usr-1',
        created_at: now,
        updated_at: now,
      },
    ],
    ledgerEntries: [
      {
        id: 'led-open',
        company_id: 'co-1',
        financial_year_id: 'fy-1',
        pay_cycle_id: 'pc-1',
        employee_id: 'emp-1',
        entry_kind: 'opening_balance',
        deduction_priority: null,
        direction: 'credit',
        amount_minor: '50000', // ₹500.00
        currency_code: 'INR',
        exchange_rate_e6: '1000000',
        effective_date: '2026-04-01',
        reverses_entry_id: null,
        is_deleted: 0,
        reason: null,
        created_by: 'usr-1',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'led-adv',
        company_id: 'co-1',
        financial_year_id: 'fy-1',
        pay_cycle_id: 'pc-1',
        employee_id: 'emp-1',
        entry_kind: 'advance',
        deduction_priority: 3,
        direction: 'debit',
        amount_minor: '100000', // ₹1,000.00
        currency_code: 'INR',
        exchange_rate_e6: '1000000',
        effective_date: '2026-12-10',
        reverses_entry_id: null,
        is_deleted: 0,
        reason: 'Mid-cycle cash',
        created_by: 'usr-1',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'led-pay',
        company_id: 'co-1',
        financial_year_id: 'fy-1',
        pay_cycle_id: 'pc-1',
        employee_id: 'emp-1',
        entry_kind: 'settlement',
        deduction_priority: null,
        direction: 'debit',
        amount_minor: '150000', // ₹1,500.00
        currency_code: 'INR',
        exchange_rate_e6: '1000000',
        effective_date: '2026-12-15',
        reverses_entry_id: null,
        is_deleted: 0,
        reason: 'Partial UPI',
        created_by: 'usr-1',
        created_at: now,
        updated_at: now,
      },
    ],
    payoutSplits: [],
    auditLog: [],
    backupsMeta: [],
    settings: [],
    latestTimestamp: now,
  };
}

describe('Interconnected billing-grade balance engine & SubmissionGuard', () => {
  it('computes exact bigint employee balance netting rework and excluding pending logs', () => {
    const snap = makeSnapshot();
    const bal = computeEmployeeLiveBalance(snap, 'emp-1', 'fy-1');

    expect(bal.totalWorkDoneMinor).toBe(450000n); // ₹4,500.00 (90 * ₹50)
    expect(bal.openingBalanceMinor).toBe(50000n); // ₹500.00
    expect(bal.totalPaidMinor).toBe(150000n); // ₹1,500.00
    expect(bal.totalAdvancesLoansMinor).toBe(100000n); // ₹1,000.00
    expect(bal.remainingBalanceMinor).toBe(350000n); // ₹3,500.00
    expect(bal.netDueMinor).toBe(250000n); // ₹2,500.00
  });

  it('aggregates item usage per employee accurately', () => {
    const snap = makeSnapshot();
    const usage = computeItemUsageByEmployee(snap, 'unit-pcs', 'fy-1');
    expect(usage).toHaveLength(1);
    expect(usage[0]!.employeeName).toBe('Aarav Patel');
    expect(usage[0]!.amountMinor).toBe(450000n);
    expect(usage[0]!.logCount).toBe(2);
  });

  it('blocks duplicate concurrent submissions with SubmissionGuard', () => {
    const guard = new SubmissionGuard();
    expect(guard.tryAcquire('save-wl-1')).toBe(true);
    expect(guard.tryAcquire('save-wl-1')).toBe(false);
    guard.release('save-wl-1');
    expect(guard.tryAcquire('save-wl-1')).toBe(true);
  });
});
