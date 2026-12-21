import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Download,
  HandCoins,
  Plus,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {
  deserializeMinor,
  formatCurrency,
  formatDate,
  parseDecimalToMinor,
  sumMinor,
} from '../core/money';
import type {
  Company,
  DeductionPriority,
  FinancialYear,
  LedgerEntry,
  RolePermissions,
} from '../core/types';
import { checkClockSkew, type ClockSkewStatus } from '../security/clockSkew';
import { hasPermission } from '../security/rbac';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';
import type { NavRoute } from '../store/useAppStore';
import { buildAdvanceOutstandingCsv, downloadTextFile } from '../utils/export';

interface AdvancesLoansViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  activeRole: RolePermissions | null;
  actorUserId: string;
  onNavigate: (route: NavRoute) => void;
  onRefresh: () => Promise<void>;
  onClockSkew: (status: ClockSkewStatus) => void;
}

export function AdvancesLoansView({
  workspace,
  company,
  activeFy,
  activeRole,
  actorUserId,
  onNavigate,
  onRefresh,
  onClockSkew,
}: AdvancesLoansViewProps) {
  const canGiveAdvances = hasPermission(activeRole, 'giveAdvances');

  const [empId, setEmpId] = useState(workspace.employees[0]?.id ?? '');
  const [kind, setKind] = useState<'advance' | 'deduction_loan_emi' | 'deduction_fine'>('advance');
  const [amountInput, setAmountInput] = useState('500.00');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);
  const roleMap = useMemo(
    () => new Map(workspace.rolesPermissions.map((r) => [r.id, r.name])),
    [workspace.rolesPermissions],
  );

  const fmt = (minor: bigint, currency = company.base_currency_code) =>
    formatCurrency(minor, currency, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const entries = useMemo(() => {
    return workspace.ledgerEntries
      .filter(
        (l) =>
          l.is_deleted === 0 &&
          l.financial_year_id === activeFy.id &&
          (l.entry_kind === 'advance' ||
            l.entry_kind === 'deduction_loan_emi' ||
            l.entry_kind === 'deduction_fine'),
      )
      .sort((a, b) => b.effective_date.localeCompare(a.effective_date));
  }, [workspace.ledgerEntries, activeFy.id]);

  const kpis = useMemo(() => {
    const advancesMinor = sumMinor(
      entries.filter((e) => e.entry_kind === 'advance').map((e) => deserializeMinor(e.amount_minor)),
    );
    const loanEmisMinor = sumMinor(
      entries
        .filter((e) => e.entry_kind === 'deduction_loan_emi')
        .map((e) => deserializeMinor(e.amount_minor)),
    );
    const finesMinor = sumMinor(
      entries
        .filter((e) => e.entry_kind === 'deduction_fine')
        .map((e) => deserializeMinor(e.amount_minor)),
    );
    const totalMinor = advancesMinor + loanEmisMinor + finesMinor;
    return { advancesMinor, loanEmisMinor, finesMinor, totalMinor };
  }, [entries]);

  const employeeRollovers = useMemo(() => {
    return workspace.employees
      .filter((e) => e.is_deleted === 0)
      .map((emp) => {
        const empEntries = entries.filter((l) => l.employee_id === emp.id);
        const advMinor = sumMinor(
          empEntries.filter((l) => l.entry_kind === 'advance').map((l) => deserializeMinor(l.amount_minor)),
        );
        const emiMinor = sumMinor(
          empEntries
            .filter((l) => l.entry_kind === 'deduction_loan_emi')
            .map((l) => deserializeMinor(l.amount_minor)),
        );
        const recoveredMinor = sumMinor(
          workspace.ledgerEntries
            .filter(
              (l) =>
                l.is_deleted === 0 &&
                l.financial_year_id === activeFy.id &&
                l.employee_id === emp.id &&
                l.entry_kind === 'reversal',
            )
            .map((l) => deserializeMinor(l.amount_minor)),
        );
        const outstandingMinor = advMinor + emiMinor - recoveredMinor;
        return { emp, advMinor, emiMinor, recoveredMinor, outstandingMinor };
      })
      .filter((row) => row.advMinor > 0n || row.emiMinor > 0n);
  }, [workspace.employees, workspace.ledgerEntries, entries, activeFy.id]);

  const handleRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!canGiveAdvances) {
      setError('Your role does not have permission to issue advances or loan EMIs.');
      return;
    }
    const emp = empMap.get(empId);
    if (!emp) {
      setError('Select an employee.');
      return;
    }
    let amountMinor: bigint;
    try {
      amountMinor = parseDecimalToMinor(amountInput, company.currency_minor_scale);
      if (amountMinor <= 0n) throw new Error('must be positive');
    } catch {
      setError('Enter a valid positive amount.');
      return;
    }

    const adapter = getStorageAdapter();
    const skew = await checkClockSkew(adapter);
    if (skew.isSkewed) {
      onClockSkew(skew);
      return;
    }

    const priority: DeductionPriority =
      kind === 'deduction_loan_emi' ? 2 : kind === 'advance' ? 3 : 4;
    const now = new Date().toISOString();
    const entry: LedgerEntry = {
      id: makeEntityId('led'),
      company_id: company.id,
      financial_year_id: activeFy.id,
      pay_cycle_id: workspace.payCycles[0]?.id ?? 'cycle-default',
      employee_id: emp.id,
      entry_kind: kind,
      deduction_priority: priority,
      direction: 'debit',
      amount_minor: amountMinor.toString(10),
      currency_code: emp.currency_code,
      exchange_rate_e6: '1000000',
      effective_date: effectiveDate,
      reverses_entry_id: null,
      is_deleted: 0,
      reason: reason.trim() || `${kind} issued`,
      created_by: actorUserId,
      created_at: now,
      updated_at: now,
    };

    await adapter.ledgerEntries.upsert(entry);
    setReason('');
    setFeedback(`Recorded ${kind} of ${fmt(amountMinor, emp.currency_code)} for ${emp.full_name}.`);
    await onRefresh();
  };

  const handleReverse = async (original: LedgerEntry) => {
    if (!canGiveAdvances) return;
    const adapter = getStorageAdapter();
    const skew = await checkClockSkew(adapter);
    if (skew.isSkewed) {
      onClockSkew(skew);
      return;
    }
    const now = new Date().toISOString();
    const reversal: LedgerEntry = {
      id: makeEntityId('led'),
      company_id: company.id,
      financial_year_id: original.financial_year_id,
      pay_cycle_id: original.pay_cycle_id,
      employee_id: original.employee_id,
      entry_kind: 'reversal',
      deduction_priority: null,
      direction: 'credit',
      amount_minor: original.amount_minor,
      currency_code: original.currency_code,
      exchange_rate_e6: original.exchange_rate_e6,
      effective_date: new Date().toISOString().slice(0, 10),
      reverses_entry_id: original.id,
      is_deleted: 0,
      reason: `Reversal of ${original.entry_kind} (${original.id})`,
      created_by: actorUserId,
      created_at: now,
      updated_at: now,
    };
    await adapter.ledgerEntries.upsert(reversal);
    setFeedback(`Created linked reversal entry for ${fmt(deserializeMinor(original.amount_minor), original.currency_code)}.`);
    await onRefresh();
  };

  const handleExportCsv = () => {
    const csv = buildAdvanceOutstandingCsv({
      rows: employeeRollovers.map((r) => ({
        employeeCode: r.emp.employee_code,
        employeeName: r.emp.full_name,
        department: roleMap.get(r.emp.role_id) ?? 'Staff',
        advancesFormatted: fmt(r.advMinor, r.emp.currency_code),
        loanEmisFormatted: fmt(r.emiMinor, r.emp.currency_code),
        recoveredFormatted: fmt(r.recoveredMinor, r.emp.currency_code),
        outstandingFormatted: fmt(r.outstandingMinor, r.emp.currency_code),
      })),
      includeDisclaimer: true,
    });
    downloadTextFile(`saltrack-advances-loans-${activeFy.label.replace(/\s+/g, '-')}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-6">
      {/* Contextual Header & Deep Link */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Zero hard-deletes on money: use linked reversals to adjust historical advances or EMIs.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Download className="h-3.5 w-3.5" /> Export Outstanding CSV
          </button>
          <button
            type="button"
            onClick={() => onNavigate('payroll')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            Settle in Payroll <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Deduction Priority Banner */}
      <div
        className="flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs"
        style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
        <div>
          <strong>Strict Deduction Priority Order:</strong> 1. Statutory/Fixed → 2. Loan EMI → 3. Mid-Cycle
          Advance → 4. Fine/Adjustment. Any unrecovered balance automatically rolls forward as an opening
          debit in the next cycle.
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Advances Issued', value: fmt(kpis.advancesMinor) },
          { label: 'Loan EMIs', value: fmt(kpis.loanEmisMinor) },
          { label: 'Fines / Adjustments', value: fmt(kpis.finesMinor) },
          { label: 'Total Recoverable', value: fmt(kpis.totalMinor) },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              {card.label}
            </div>
            <div className="mt-1.5 font-mono text-xl font-bold tabular-nums">{card.value}</div>
          </div>
        ))}
      </div>

      {(feedback || error) && (
        <div
          className="rounded-lg border px-4 py-2.5 text-xs font-semibold"
          style={{
            backgroundColor: error ? 'var(--warning-bg)' : 'var(--accent-soft)',
            borderColor: error ? 'var(--warning-border)' : 'var(--accent)',
            color: error ? 'var(--warning-text)' : 'var(--text-primary)',
          }}
        >
          {error ?? feedback}
        </div>
      )}

      {/* Record Advance / Loan EMI Form */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
          <HandCoins className="h-4 w-4" style={{ color: 'var(--accent)' }} />
          Record Advance / Loan EMI / Fine
        </h2>
        <form onSubmit={handleRecord} className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={empId}
            onChange={(e) => setEmpId(e.target.value)}
            className="rounded-lg border px-3 py-2"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            {workspace.employees
              .filter((e) => e.is_deleted === 0)
              .map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name} ({emp.employee_code})
                </option>
              ))}
          </select>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as 'advance' | 'deduction_loan_emi' | 'deduction_fine')}
            className="rounded-lg border px-3 py-2"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <option value="advance">Mid-Cycle Advance (P3)</option>
            <option value="deduction_loan_emi">Loan EMI (P2)</option>
            <option value="deduction_fine">Fine / Adjustment (P4)</option>
          </select>
          <input
            type="text"
            inputMode="decimal"
            placeholder="Amount"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="rounded-lg border px-3 py-2 font-mono"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <input
            type="date"
            value={effectiveDate}
            onChange={(e) => setEffectiveDate(e.target.value)}
            className="rounded-lg border px-3 py-2"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <button
            type="submit"
            disabled={!canGiveAdvances}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Plus className="h-3.5 w-3.5" /> Record Entry
          </button>
          <input
            type="text"
            placeholder="Reason / note (e.g. Festival cash advance, installment 2/6)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="rounded-lg border px-3 py-2 sm:col-span-2 lg:col-span-5"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
        </form>
      </section>

      {/* History Table with Linked Reversal */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <h2 className="mb-3 text-sm font-bold">Advance &amp; Loan History ({entries.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-3 py-2 font-bold">Date</th>
                <th className="px-3 py-2 font-bold">Employee</th>
                <th className="px-3 py-2 font-bold">Type</th>
                <th className="px-3 py-2 font-bold">Reason</th>
                <th className="px-3 py-2 text-right font-bold">Amount</th>
                <th className="px-3 py-2 text-right font-bold">Action</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const emp = empMap.get(entry.employee_id);
                return (
                  <tr key={entry.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                    <td className="px-3 py-2 font-mono">{formatDate(entry.effective_date, company.date_format)}</td>
                    <td className="px-3 py-2 font-semibold">{emp?.full_name ?? entry.employee_id}</td>
                    <td className="px-3 py-2">
                      {entry.entry_kind} (P{entry.deduction_priority ?? '-'})
                    </td>
                    <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>
                      {entry.reason ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                      {fmt(deserializeMinor(entry.amount_minor), entry.currency_code)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={!canGiveAdvances}
                        onClick={() => handleReverse(entry)}
                        className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold disabled:opacity-40"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        <RotateCcw className="h-3 w-3" /> Reverse
                      </button>
                    </td>
                  </tr>
                );
              })}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
                    No advances, loan EMIs, or fines recorded in {activeFy.label}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
