import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { SubmissionGuard, computeEmployeeLiveBalance } from '../core/interconnectedBalance';
import {
  deserializeMinor,
  formatCurrency,
  mulRate,
  parseDecimalToMinor,
  sumMinor,
} from '../core/money';
import { resolveEffectiveRate } from '../core/payrollEngine';
import type {
  Company,
  FinancialYear,
  LedgerEntry,
  PayoutMethod,
  PayoutSplit,
  WorkLog,
  WorkLogApprovalStatus,
} from '../core/types';
import { checkClockSkew, type ClockSkewStatus } from '../security/clockSkew';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';
import { useAppStore } from '../store/useAppStore';

interface CartLine {
  id: string;
  unitId: string;
  qtyInput: string;
  rejectedQtyInput: string;
}

interface WorkDoneCartScreenProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  actorUserId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onClockSkew: (status: ClockSkewStatus) => void;
}

const cartSubmitGuard = new SubmissionGuard();

export function WorkDoneCartScreen({
  workspace,
  company,
  activeFy,
  actorUserId,
  onClose,
  onSaved,
  onClockSkew,
}: WorkDoneCartScreenProps) {
  const activeEmployees = useMemo(
    () => workspace.employees.filter((e) => e.is_deleted === 0 && e.status === 'active'),
    [workspace.employees],
  );
  const activeUnits = useMemo(
    () => workspace.units.filter((u) => u.is_deleted === 0),
    [workspace.units],
  );

  const [employeeId, setEmployeeId] = useState(activeEmployees[0]?.id ?? '');
  const [workDate, setWorkDate] = useState(new Date().toISOString().slice(0, 10));
  const [approvalStatus, setApprovalStatus] = useState<WorkLogApprovalStatus>('approved');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<CartLine[]>(() => [
    {
      id: 'line-1',
      unitId: activeUnits[0]?.id ?? '',
      qtyInput: '1',
      rejectedQtyInput: '0',
    },
  ]);

  // Optional "Payment Done" settlement toggle
  const [paymentDone, setPaymentDone] = useState(false);
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>('cash');
  const [payoutRef, setPayoutRef] = useState('');
  const [payoutAmountInput, setPayoutAmountInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Register Back interceptor so Escape / Alt+Left / side button closes the full-window cart cleanly
  useEffect(() => {
    const store = useAppStore.getState();
    store.setBackInterceptor(() => {
      onClose();
      return true;
    });
    return () => {
      useAppStore.getState().setBackInterceptor(null);
    };
  }, [onClose]);

  const selectedEmp = useMemo(
    () => activeEmployees.find((e) => e.id === employeeId) ?? null,
    [activeEmployees, employeeId],
  );

  const liveBalance = useMemo(
    () => (employeeId ? computeEmployeeLiveBalance(workspace, employeeId, activeFy.id) : null),
    [workspace, employeeId, activeFy.id],
  );

  const fmt = (minor: bigint, currency = company.base_currency_code) =>
    formatCurrency(minor, currency, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const computedLines = useMemo(() => {
    return lines.map((line) => {
      const unit = activeUnits.find((u) => u.id === line.unitId) ?? null;
      const dec = unit?.decimal_places ?? 0;
      const rateCard =
        unit && selectedEmp
          ? resolveEffectiveRate({
              rateCards: workspace.rateCards,
              unitId: unit.id,
              employeeId: selectedEmp.id,
              roleId: selectedEmp.role_id,
              asOfDate: workDate,
            })
          : null;
      const rateMinor = rateCard ? deserializeMinor(rateCard.rate_minor) : 0n;

      let qtyScaled = 0n;
      let rejectedScaled = 0n;
      let valid = true;
      try {
        qtyScaled = parseDecimalToMinor(line.qtyInput || '0', dec);
        rejectedScaled = parseDecimalToMinor(line.rejectedQtyInput || '0', dec);
        if (qtyScaled < 0n || rejectedScaled < 0n) valid = false;
      } catch {
        valid = false;
      }

      const netQty = qtyScaled > rejectedScaled ? qtyScaled - rejectedScaled : 0n;
      const lineTotalMinor = valid ? mulRate(netQty, dec, rateMinor) : 0n;

      return { line, unit, rateCard, rateMinor, qtyScaled, rejectedScaled, lineTotalMinor, valid };
    });
  }, [lines, activeUnits, selectedEmp, workspace.rateCards, workDate]);

  const grandTotalMinor = useMemo(
    () => sumMinor(computedLines.map((c) => c.lineTotalMinor)),
    [computedLines],
  );

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}-${prev.length + 1}`,
        unitId: activeUnits[0]?.id ?? '',
        qtyInput: '1',
        rejectedQtyInput: '0',
      },
    ]);
  };

  const updateLine = (id: string, patch: Partial<CartLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLine = (id: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedEmp) {
      setError('Select an active employee.');
      return;
    }
    if (computedLines.some((c) => !c.valid || !c.unit || c.qtyScaled <= 0n)) {
      setError('Every cart row needs a valid unit and positive quantity.');
      return;
    }

    const submitKey = `cart-${employeeId}-${workDate}`;
    if (!cartSubmitGuard.tryAcquire(submitKey)) {
      return;
    }

    setBusy(true);
    try {
      const adapter = getStorageAdapter();
      const skew = await checkClockSkew(adapter);
      if (skew.isSkewed) {
        onClockSkew(skew);
        return;
      }

      let settlementMinor = 0n;
      if (paymentDone) {
        const rawPay = payoutAmountInput.trim();
        settlementMinor = rawPay
          ? parseDecimalToMinor(rawPay, company.currency_minor_scale)
          : grandTotalMinor;
        if (settlementMinor < 0n) {
          setError('Settlement payment cannot be negative.');
          return;
        }
      }

      const now = new Date().toISOString();
      const payCycleId = workspace.payCycles[0]?.id ?? 'cycle-default';

      const newLogs: WorkLog[] = computedLines.map((c) => ({
        id: makeEntityId('wl'),
        company_id: company.id,
        financial_year_id: activeFy.id,
        pay_cycle_id: payCycleId,
        employee_id: selectedEmp.id,
        unit_id: c.unit!.id,
        work_date: workDate,
        entry_type: c.unit!.category === 'shift' ? 'attendance' : c.unit!.category === 'time' ? 'hourly' : 'unit',
        quantity_scaled: c.qtyScaled.toString(10),
        rejected_qty_scaled: c.rejectedScaled > 0n ? c.rejectedScaled.toString(10) : undefined,
        applied_rate_card_id: c.rateCard?.id ?? 'rc-manual',
        applied_rate_minor: c.rateMinor.toString(10),
        currency_code: selectedEmp.currency_code,
        exchange_rate_e6: '1000000',
        computed_amount_minor: c.lineTotalMinor.toString(10),
        approval_status: approvalStatus,
        is_deleted: 0,
        notes: notes.trim() || `Multi-item cart (${computedLines.length} lines)`,
        created_by: actorUserId,
        created_at: now,
        updated_at: now,
      }));

      await adapter.withTransaction(
        ['work_logs', 'ledger_entries', 'payout_splits', 'audit_log'],
        async () => {
          await adapter.workLogs.upsertMany(newLogs);

          if (paymentDone && settlementMinor > 0n) {
            const settlementEntry: LedgerEntry = {
              id: makeEntityId('led'),
              company_id: company.id,
              financial_year_id: activeFy.id,
              pay_cycle_id: payCycleId,
              employee_id: selectedEmp.id,
              entry_kind: 'settlement',
              deduction_priority: null,
              direction: 'debit',
              amount_minor: settlementMinor.toString(10),
              currency_code: selectedEmp.currency_code,
              exchange_rate_e6: '1000000',
              effective_date: workDate,
              reverses_entry_id: null,
              is_deleted: 0,
              reason: `Instant settlement with Work Done cart (${payoutMethod.toUpperCase()})`,
              created_by: actorUserId,
              created_at: now,
              updated_at: now,
            };
            const split: PayoutSplit = {
              id: makeEntityId('ps'),
              ledger_entry_id: settlementEntry.id,
              method: payoutMethod,
              amount_minor: settlementMinor.toString(10),
              reference_id: payoutRef.trim() || null,
              paid_at: now,
              is_deleted: 0,
              created_at: now,
              updated_at: now,
            };
            await adapter.ledgerEntries.upsert(settlementEntry);
            await adapter.payoutSplits.upsert(split);
          }

          await adapter.auditLog.append({
            id: makeEntityId('aud'),
            company_id: company.id,
            user_id: actorUserId,
            timestamp: now,
            entity_type: 'work_logs',
            entity_id: newLogs[0]!.id,
            action: 'create',
            field_name: 'cart_total_minor',
            old_value: null,
            new_value: grandTotalMinor.toString(10),
            reason: `Saved ${newLogs.length}-item Work Done cart for ${selectedEmp.full_name}${paymentDone && settlementMinor > 0n ? ` + settled ${fmt(settlementMinor, selectedEmp.currency_code)}` : ''}`,
            is_past_fy_edit: activeFy.is_current === 0 ? 1 : 0,
            is_deleted: 0,
            created_at: now,
            updated_at: now,
          });
        },
      );

      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Work Done cart.');
    } finally {
      setBusy(false);
      cartSubmitGuard.release(submitKey);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Work Done multi-item cart"
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      {/* Sticky Full-Window Header */}
      <header
        className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-bold">Add Work Done — Multi-Item Cart</h2>
          </div>
        </div>
        <div className="font-mono text-lg font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>
          Total: {fmt(grandTotalMinor, selectedEmp?.currency_code ?? company.base_currency_code)}
        </div>
      </header>

      <form onSubmit={handleSubmit} className="mx-auto w-full max-w-5xl flex-1 space-y-5 p-5">
        {/* Employee, Date, Status & Live Balance Strip */}
        <section
          className="grid gap-4 rounded-xl border p-5 sm:grid-cols-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <label className="flex flex-col gap-1 text-xs sm:col-span-2">
            <span className="font-bold">Employee</span>
            <select
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name} ({emp.employee_code})
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-bold">Work Date</span>
            <input
              type="date"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-bold">Approval Status</span>
            <select
              value={approvalStatus}
              onChange={(e) => setApprovalStatus(e.target.value as WorkLogApprovalStatus)}
              className="rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="approved">Approved</option>
              <option value="pending">Pending Review</option>
            </select>
          </label>

          {liveBalance && selectedEmp && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-xs sm:col-span-4"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <span>Prior Work Done: <strong className="font-mono">{fmt(liveBalance.totalWorkDoneMinor, selectedEmp.currency_code)}</strong></span>
              <span>Paid: <strong className="font-mono">{fmt(liveBalance.totalPaidMinor, selectedEmp.currency_code)}</strong></span>
              <span>Advances/Loans: <strong className="font-mono">{fmt(liveBalance.totalAdvancesLoansMinor, selectedEmp.currency_code)}</strong></span>
              <span>Current Net Due: <strong className="font-mono" style={{ color: 'var(--accent)' }}>{fmt(liveBalance.netDueMinor, selectedEmp.currency_code)}</strong></span>
            </div>
          )}
        </section>

        {/* Multi-Item Cart Lines */}
        <section
          className="rounded-xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold">Pay-Basis Items ({lines.length})</h3>
            <button
              type="button"
              onClick={addLine}
              className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
            >
              <Plus className="h-3.5 w-3.5" /> Add Item Row
            </button>
          </div>

          <div className="space-y-2.5">
            {computedLines.map(({ line, unit, rateCard, rateMinor, lineTotalMinor }) => (
              <div
                key={line.id}
                className="grid items-center gap-2 rounded-lg border p-3 text-xs sm:grid-cols-12"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <select
                  value={line.unitId}
                  onChange={(e) => updateLine(line.id, { unitId: e.target.value })}
                  className="rounded-md border px-2.5 py-1.5 sm:col-span-4"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
                >
                  {activeUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Quantity"
                  placeholder="Qty"
                  value={line.qtyInput}
                  onChange={(e) => updateLine(line.id, { qtyInput: e.target.value })}
                  className="rounded-md border px-2.5 py-1.5 font-mono sm:col-span-2"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Rework or rejected quantity"
                  placeholder="Rej."
                  value={line.rejectedQtyInput}
                  onChange={(e) => updateLine(line.id, { rejectedQtyInput: e.target.value })}
                  className="rounded-md border px-2.5 py-1.5 font-mono sm:col-span-2"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
                />
                <div className="text-right font-mono sm:col-span-3">
                  <div className="font-bold tabular-nums">{fmt(lineTotalMinor)}</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                    @ {fmt(rateMinor)}/{unit?.code ?? 'unit'} ({rateCard?.scope_level ?? 'none'})
                  </div>
                </div>
                <div className="flex justify-end sm:col-span-1">
                  <button
                    type="button"
                    disabled={lines.length === 1}
                    onClick={() => removeLine(line.id)}
                    aria-label="Remove item row"
                    className="rounded p-1.5 hover:bg-rose-100 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional batch note, job card #, or reference..."
            className="mt-3 w-full rounded-lg border px-3 py-2 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
        </section>

        {/* Optional Instant Settlement ("Payment Done") */}
        <section
          className="rounded-xl border p-5 text-xs"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm font-bold">
              <CheckCircle2 className="h-4 w-4" style={{ color: paymentDone ? '#16a34a' : 'var(--text-secondary)' }} />
              Payment Done (Settle immediately in same atomic transaction)
            </span>
            <input
              type="checkbox"
              checked={paymentDone}
              onChange={(e) => setPaymentDone(e.target.checked)}
              className="h-4 w-4"
            />
          </label>

          {paymentDone && (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Payment Method</span>
                <select
                  value={payoutMethod}
                  onChange={(e) => setPayoutMethod(e.target.value as PayoutMethod)}
                  className="rounded-lg border px-3 py-2"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Amount Paid (blank = full {fmt(grandTotalMinor)})
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={payoutAmountInput}
                  onChange={(e) => setPayoutAmountInput(e.target.value)}
                  placeholder="Full cart total"
                  className="rounded-lg border px-3 py-2 font-mono"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Reference / UTR #</span>
                <input
                  type="text"
                  value={payoutRef}
                  onChange={(e) => setPayoutRef(e.target.value)}
                  placeholder="Optional reference ID"
                  className="rounded-lg border px-3 py-2"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </label>
            </div>
          )}
        </section>

        {error && (
          <div
            className="rounded-lg border px-4 py-2.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'var(--warning-border)', color: 'var(--warning-text)' }}
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3 pb-6">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border px-5 py-2.5 text-sm font-semibold"
            style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !selectedEmp}
            className="rounded-xl px-6 py-2.5 text-sm font-bold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {busy ? 'Saving...' : `Save Work Done (${fmt(grandTotalMinor)})`}
          </button>
        </div>
      </form>
    </div>
  );
}
