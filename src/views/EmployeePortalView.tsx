import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileText,
  Printer,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { PayslipPreviewModal } from '../components/PayslipPreviewModal';
import {
  deserializeMinor,
  formatCurrency,
  formatDate,
  minorToDecimalString,
  mulRate,
  sumMinor,
} from '../core/money';
import type { Company, WorkLogApprovalStatus } from '../core/types';
import type { WorkspaceSnapshot } from '../storage/queries';
import {
  DEFAULT_WHATSAPP_TEMPLATE,
  buildEmployeeStatementHtml,
  downloadTextFile,
  type PrintablePayslipData,
} from '../utils/export';

interface EmployeePortalViewProps {
  employeeId: string;
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFyId: string;
  isAdminPreview?: boolean;
  onExitPreview?: () => void;
}

/**
 * Compute net payable minor units for a single work log entry strictly with bigint.
 * Excludes rejected/pending entries from approved gross totals and nets out rejected_qty_scaled.
 */
function computeApprovedNetGrossMinor(
  quantityScaled: string,
  rejectedQtyScaled: string | undefined,
  appliedRateMinor: string,
  unitDecimalPlaces: number,
  computedAmountMinor: string,
): bigint {
  if (!rejectedQtyScaled) {
    return deserializeMinor(computedAmountMinor);
  }
  const grossQty = deserializeMinor(quantityScaled);
  const rejectedQty = deserializeMinor(rejectedQtyScaled);
  if (rejectedQty <= 0n) {
    return deserializeMinor(computedAmountMinor);
  }
  const netQty = grossQty > rejectedQty ? grossQty - rejectedQty : 0n;
  const rateMinor = deserializeMinor(appliedRateMinor);
  return mulRate(netQty, unitDecimalPlaces, rateMinor);
}

export function EmployeePortalView({
  employeeId,
  workspace,
  company,
  activeFyId,
  isAdminPreview = false,
  onExitPreview,
}: EmployeePortalViewProps) {
  const [payslipOpen, setPayslipOpen] = useState(false);

  // Strictly scoped to this single employee_id — zero company totals or other employee data exposed.
  const employee = useMemo(
    () => workspace.employees.find((e) => e.id === employeeId) ?? null,
    [workspace.employees, employeeId],
  );

  const roleName = useMemo(() => {
    if (!employee) return '';
    return workspace.rolesPermissions.find((r) => r.id === employee.role_id)?.name ?? 'Staff';
  }, [employee, workspace.rolesPermissions]);

  const activeFy = useMemo(
    () => workspace.financialYears.find((fy) => fy.id === activeFyId) ?? null,
    [workspace.financialYears, activeFyId],
  );

  const unitMap = useMemo(() => new Map(workspace.units.map((u) => [u.id, u])), [workspace.units]);

  const splitMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of workspace.payoutSplits) {
      if (s.is_deleted === 1) continue;
      const list = map.get(s.ledger_entry_id) ?? [];
      list.push(
        `${s.method.toUpperCase()}${s.reference_id ? ` (${s.reference_id})` : ''}`,
      );
      map.set(s.ledger_entry_id, list);
    }
    return map;
  }, [workspace.payoutSplits]);

  const myLogs = useMemo(() => {
    return workspace.workLogs
      .filter((w) => w.is_deleted === 0 && w.employee_id === employeeId)
      .sort((a, b) => b.work_date.localeCompare(a.work_date));
  }, [workspace.workLogs, employeeId]);

  const myLedger = useMemo(() => {
    return workspace.ledgerEntries
      .filter((l) => l.is_deleted === 0 && l.employee_id === employeeId)
      .sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  }, [workspace.ledgerEntries, employeeId]);

  const summary = useMemo(() => {
    const approvedAmounts: bigint[] = [];
    let pendingCount = 0;

    for (const log of myLogs) {
      const status: WorkLogApprovalStatus = log.approval_status ?? 'approved';
      if (status === 'pending') {
        pendingCount += 1;
        continue;
      }
      if (status === 'rejected') {
        continue;
      }
      const unit = unitMap.get(log.unit_id);
      approvedAmounts.push(
        computeApprovedNetGrossMinor(
          log.quantity_scaled,
          log.rejected_qty_scaled,
          log.applied_rate_minor,
          unit?.decimal_places ?? 0,
          log.computed_amount_minor,
        ),
      );
    }

    const approvedGrossMinor = sumMinor(approvedAmounts);

    const openingBalanceMinor = sumMinor(
      myLedger
        .filter((e) => e.entry_kind === 'opening_balance')
        .map((e) =>
          e.direction === 'credit'
            ? deserializeMinor(e.amount_minor)
            : -deserializeMinor(e.amount_minor),
        ),
    );

    const advancesDeductionsMinor = sumMinor(
      myLedger
        .filter(
          (e) =>
            e.entry_kind === 'advance' ||
            e.entry_kind === 'deduction_loan_emi' ||
            e.entry_kind === 'deduction_statutory' ||
            e.entry_kind === 'deduction_fine',
        )
        .map((e) => deserializeMinor(e.amount_minor)),
    );

    const settledMinor = sumMinor(
      myLedger
        .filter((e) => e.entry_kind === 'settlement')
        .map((e) => deserializeMinor(e.amount_minor)),
    );

    const netPayableMinor =
      openingBalanceMinor + approvedGrossMinor - advancesDeductionsMinor - settledMinor;

    // Running balance history
    let running = openingBalanceMinor + approvedGrossMinor;
    const ledgerRows = myLedger
      .filter((e) => e.entry_kind !== 'opening_balance')
      .map((entry) => {
        const amt = deserializeMinor(entry.amount_minor);
        running = entry.direction === 'credit' ? running + amt : running - amt;
        const modes = splitMap.get(entry.id) ?? [];
        return {
          entry,
          amountMinor: amt,
          runningBalanceMinor: running,
          modeAndRef: modes.length > 0 ? modes.join(', ') : entry.reason ?? '—',
        };
      })
      .reverse();

    return {
      approvedGrossMinor,
      pendingCount,
      advancesDeductionsMinor,
      openingBalanceMinor,
      settledMinor,
      netPayableMinor,
      ledgerRows,
    };
  }, [myLogs, myLedger, unitMap, splitMap]);

  if (!employee) {
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center p-6 text-center"
        style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
      >
        <p className="text-base font-bold">Employee record not found.</p>
        {onExitPreview && (
          <button
            type="button"
            onClick={onExitPreview}
            className="mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <ArrowLeft className="h-4 w-4" /> Back to Workspace
          </button>
        )}
      </div>
    );
  }

  const fmt = (minor: bigint, currency = employee.currency_code) =>
    formatCurrency(minor, currency, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const cycleLabel = activeFy?.label ?? 'Current Cycle';
  const fyLabel = activeFy?.label ?? 'Active FY';
  const generatedAt = formatDate(new Date().toISOString(), company.date_format);

  const waTemplateRow = workspace.settings.find(
    (s) => s.company_id === company.id && s.key === 'whatsapp_template',
  );
  const waTemplate = waTemplateRow
    ? (JSON.parse(waTemplateRow.value_json) as string)
    : DEFAULT_WHATSAPP_TEMPLATE;

  const payslipData: PrintablePayslipData = {
    companyName: company.name,
    employeeCode: employee.employee_code,
    employeeName: employee.full_name,
    roleName,
    cycleLabel,
    fiscalYearLabel: fyLabel,
    generatedAt,
    lines: [
      { label: 'Approved Output Earnings', amount: fmt(summary.approvedGrossMinor), kind: 'earning' },
      { label: 'Opening Balance', amount: fmt(summary.openingBalanceMinor), kind: 'earning' },
      {
        label: 'Advances & Deductions',
        amount: `-${fmt(summary.advancesDeductionsMinor)}`,
        kind: 'deduction',
      },
      {
        label: 'Settlements Paid',
        amount: `-${fmt(summary.settledMinor)}`,
        kind: 'summary',
      },
    ],
    netPayable: fmt(summary.netPayableMinor > 0n ? summary.netPayableMinor : 0n),
    carryForward: fmt(summary.netPayableMinor),
  };

  const handleDownloadOfflineHtml = () => {
    const html = buildEmployeeStatementHtml({
      companyName: company.name,
      employeeCode: employee.employee_code,
      employeeName: employee.full_name,
      roleName,
      cycleLabel,
      fiscalYearLabel: fyLabel,
      generatedAt,
      approvedGrossFormatted: fmt(summary.approvedGrossMinor),
      pendingCount: summary.pendingCount,
      advancesDeductionsFormatted: fmt(summary.advancesDeductionsMinor),
      openingBalanceFormatted: fmt(summary.openingBalanceMinor),
      netPayableFormatted: fmt(summary.netPayableMinor),
      workLogs: myLogs.map((log) => {
        const unit = unitMap.get(log.unit_id);
        const dec = unit?.decimal_places ?? 0;
        const status: WorkLogApprovalStatus = log.approval_status ?? 'approved';
        const netGrossMinor =
          status === 'approved'
            ? computeApprovedNetGrossMinor(
                log.quantity_scaled,
                log.rejected_qty_scaled,
                log.applied_rate_minor,
                dec,
                log.computed_amount_minor,
              )
            : deserializeMinor(log.computed_amount_minor);
        return {
          date: formatDate(log.work_date, company.date_format),
          unitLabel: unit ? `${unit.code} (${unit.name})` : log.unit_id,
          qty: minorToDecimalString(deserializeMinor(log.quantity_scaled), dec),
          rejectedQty: log.rejected_qty_scaled
            ? minorToDecimalString(deserializeMinor(log.rejected_qty_scaled), dec)
            : '0',
          status,
          grossFormatted: fmt(netGrossMinor, log.currency_code),
        };
      }),
      ledgerEntries: summary.ledgerRows.map(({ entry, amountMinor, runningBalanceMinor, modeAndRef }) => ({
        date: formatDate(entry.effective_date, company.date_format),
        kind: entry.entry_kind,
        modeAndRef,
        direction: entry.direction,
        amountFormatted: fmt(amountMinor, entry.currency_code),
        runningBalanceFormatted: fmt(runningBalanceMinor),
      })),
    });

    const safeCode = employee.employee_code.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadTextFile(`saltrack-statement-${safeCode}.html`, html, 'text/html;charset=utf-8');
  };

  return (
    <div
      className="min-h-screen px-4 py-5 sm:px-6"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      <div className="mx-auto max-w-3xl space-y-5">
        {/* Preview Banner */}
        {isAdminPreview && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-semibold"
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              color: 'var(--text-primary)',
            }}
          >
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" style={{ color: 'var(--accent)' }} />
              ESS Read-Only Preview — Viewing strictly as {employee.full_name}
            </span>
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <ArrowLeft className="h-4 w-4" /> Exit Preview
              </button>
            )}
          </div>
        )}

        {/* Mobile-First Header */}
        <header
          className="rounded-2xl border p-5 shadow-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                {company.name} · My Pay Portal
              </p>
              <h1 className="mt-1 text-2xl font-extrabold">{employee.full_name}</h1>
              <p className="mt-0.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
                {employee.employee_code} · {roleName} · {fyLabel}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadOfflineHtml}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <Download className="h-4 w-4" /> Offline Statement (.html)
              </button>
              <button
                type="button"
                onClick={() => setPayslipOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Printer className="h-4 w-4" /> My Payslip
              </button>
            </div>
          </div>
        </header>

        {/* Current Cycle Card */}
        <section
          aria-label="Current cycle summary"
          className="rounded-2xl border p-5 shadow-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="mb-3 flex items-center gap-2">
            <FileText className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-bold">Current Cycle Summary</h2>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div
              className="rounded-xl border p-3.5"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Estimated Gross (Approved)
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold tabular-nums">
                {fmt(summary.approvedGrossMinor)}
              </div>
            </div>
            <div
              className="rounded-xl border p-3.5"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Pending Approval
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold tabular-nums">
                {summary.pendingCount}
              </div>
            </div>
            <div
              className="rounded-xl border p-3.5"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Advances / Deductions
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold tabular-nums">
                {fmt(summary.advancesDeductionsMinor)}
              </div>
            </div>
            <div
              className="rounded-xl border p-3.5"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Opening Balance
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold tabular-nums">
                {fmt(summary.openingBalanceMinor)}
              </div>
            </div>
            <div
              className="col-span-2 rounded-xl border-2 p-3.5 sm:col-span-2"
              style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
            >
              <div className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--accent)' }}>
                Net Payable
              </div>
              <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums">
                {fmt(summary.netPayableMinor)}
              </div>
            </div>
          </div>
        </section>

        {/* My Work Logs */}
        <section
          aria-label="My work logs"
          className="rounded-2xl border p-5 shadow-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="mb-3 flex items-center gap-2">
            <ClipboardList className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-bold">My Work Logs ({myLogs.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr>
                  <th className="px-3 py-2.5 text-xs font-bold">Date</th>
                  <th className="px-3 py-2.5 text-xs font-bold">Unit</th>
                  <th className="px-3 py-2.5 text-right text-xs font-bold">Qty</th>
                  <th className="px-3 py-2.5 text-right text-xs font-bold">Rework/Rej.</th>
                  <th className="px-3 py-2.5 text-xs font-bold">Status</th>
                  <th className="px-3 py-2.5 text-right text-xs font-bold">Gross</th>
                </tr>
              </thead>
              <tbody>
                {myLogs.map((log) => {
                  const unit = unitMap.get(log.unit_id);
                  const dec = unit?.decimal_places ?? 0;
                  const status: WorkLogApprovalStatus = log.approval_status ?? 'approved';
                  const netGross =
                    status === 'approved'
                      ? computeApprovedNetGrossMinor(
                          log.quantity_scaled,
                          log.rejected_qty_scaled,
                          log.applied_rate_minor,
                          dec,
                          log.computed_amount_minor,
                        )
                      : deserializeMinor(log.computed_amount_minor);

                  return (
                    <tr key={log.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                      <td className="px-3 py-3 font-mono text-xs">{formatDate(log.work_date, company.date_format)}</td>
                      <td className="px-3 py-3 text-xs font-semibold">{unit?.name ?? log.unit_id}</td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                        {minorToDecimalString(deserializeMinor(log.quantity_scaled), dec)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                        {log.rejected_qty_scaled
                          ? minorToDecimalString(deserializeMinor(log.rejected_qty_scaled), dec)
                          : '0'}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase"
                          style={{
                            backgroundColor:
                              status === 'approved'
                                ? '#dcfce7'
                                : status === 'rejected'
                                  ? '#fee2e2'
                                  : '#fef3c7',
                            color:
                              status === 'approved'
                                ? '#166534'
                                : status === 'rejected'
                                  ? '#991b1b'
                                  : '#92400e',
                          }}
                        >
                          {status === 'approved' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : status === 'rejected' ? (
                            <XCircle className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs font-bold tabular-nums">
                        {fmt(netGross, log.currency_code)}
                      </td>
                    </tr>
                  );
                })}
                {myLogs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
                      No work logs recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* My Ledger & Advances */}
        <section
          aria-label="My ledger and advances"
          className="rounded-2xl border p-5 shadow-sm"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="mb-3 flex items-center gap-2">
            <Wallet className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-bold">My Ledger &amp; Advances ({summary.ledgerRows.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr>
                  <th className="px-3 py-2.5 text-xs font-bold">Date</th>
                  <th className="px-3 py-2.5 text-xs font-bold">Type</th>
                  <th className="px-3 py-2.5 text-xs font-bold">Mode / Ref</th>
                  <th className="px-3 py-2.5 text-right text-xs font-bold">Amount</th>
                  <th className="px-3 py-2.5 text-right text-xs font-bold">Running</th>
                </tr>
              </thead>
              <tbody>
                {summary.ledgerRows.map(({ entry, amountMinor, runningBalanceMinor, modeAndRef }) => (
                  <tr key={entry.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                    <td className="px-3 py-3 font-mono text-xs">{formatDate(entry.effective_date, company.date_format)}</td>
                    <td className="px-3 py-3 text-xs font-semibold">{entry.entry_kind}</td>
                    <td className="px-3 py-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {modeAndRef}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                      {entry.direction === 'debit' ? '-' : '+'}
                      {fmt(amountMinor, entry.currency_code)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-bold tabular-nums">
                      {fmt(runningBalanceMinor)}
                    </td>
                  </tr>
                ))}
                {summary.ledgerRows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
                      No advances or settlements recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="pb-4 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          Read-only Employee Self-Service view · SalTrack (by Saltrix). Business recordkeeping tool, not certified statutory/tax filing software.
        </footer>
      </div>

      <PayslipPreviewModal
        open={payslipOpen}
        onClose={() => setPayslipOpen(false)}
        data={payslipData}
        phone={employee.phone}
        initialLayout="a4"
        waTemplate={waTemplate}
        waVars={{
          name: employee.full_name,
          cycle: cycleLabel,
          gross: fmt(summary.approvedGrossMinor),
          advances: fmt(summary.advancesDeductionsMinor),
          net_due: fmt(summary.netPayableMinor > 0n ? summary.netPayableMinor : 0n),
          balance: fmt(summary.netPayableMinor),
        }}
      />
    </div>
  );
}
