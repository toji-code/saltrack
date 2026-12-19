import { useMemo, useState } from 'react';
import { Download, Printer, Table2, X } from 'lucide-react';
import {
  deserializeMinor,
  formatCurrency,
  formatDate,
  minorToDecimalString,
  sumMinor,
} from '../core/money';
import type { Company, FinancialYear } from '../core/types';
import type { WorkspaceSnapshot } from '../storage/queries';
import { downloadTextFile, escapeHtml, toCsv } from '../utils/export';

export type ReportSource = 'employees' | 'work_logs' | 'ledger_entries' | 'pay_cycles';

interface ReportColumnDef {
  id: string;
  label: string;
  defaultOn: boolean;
}

const REPORT_COLUMNS: Record<ReportSource, readonly ReportColumnDef[]> = {
  employees: [
    { id: 'code', label: 'Code', defaultOn: true },
    { id: 'name', label: 'Name', defaultOn: true },
    { id: 'role', label: 'Role / Dept', defaultOn: true },
    { id: 'work_mode', label: 'Work Mode', defaultOn: true },
    { id: 'status', label: 'Status', defaultOn: true },
    { id: 'base_salary', label: 'Base Salary', defaultOn: true },
    { id: 'joined_on', label: 'Joined On', defaultOn: false },
    { id: 'phone', label: 'Phone', defaultOn: false },
  ],
  work_logs: [
    { id: 'date', label: 'Date', defaultOn: true },
    { id: 'employee', label: 'Employee', defaultOn: true },
    { id: 'unit', label: 'Unit', defaultOn: true },
    { id: 'qty', label: 'Qty', defaultOn: true },
    { id: 'rejected', label: 'Rework/Rej.', defaultOn: true },
    { id: 'status', label: 'Status', defaultOn: true },
    { id: 'gross', label: 'Gross', defaultOn: true },
  ],
  ledger_entries: [
    { id: 'date', label: 'Date', defaultOn: true },
    { id: 'employee', label: 'Employee', defaultOn: true },
    { id: 'kind', label: 'Kind', defaultOn: true },
    { id: 'direction', label: 'Direction', defaultOn: true },
    { id: 'amount', label: 'Amount', defaultOn: true },
    { id: 'reason', label: 'Reason / Notes', defaultOn: false },
  ],
  pay_cycles: [
    { id: 'employee', label: 'Employee', defaultOn: true },
    { id: 'role', label: 'Role / Dept', defaultOn: true },
    { id: 'output_gross', label: 'Output Gross', defaultOn: true },
    { id: 'advances', label: 'Advances / EMIs', defaultOn: true },
    { id: 'paid', label: 'Settled Paid', defaultOn: true },
    { id: 'net_balance', label: 'Net Balance', defaultOn: true },
  ],
};

interface ReportBuilderModalProps {
  open: boolean;
  onClose: () => void;
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
}

export function ReportBuilderModal({
  open,
  onClose,
  workspace,
  company,
  activeFy,
}: ReportBuilderModalProps) {
  const [source, setSource] = useState<ReportSource>('work_logs');
  const [dateFrom, setDateFrom] = useState(activeFy.start_date);
  const [dateTo, setDateTo] = useState(activeFy.end_date);
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [enabledCols, setEnabledCols] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const key of Object.keys(REPORT_COLUMNS) as ReportSource[]) {
      for (const col of REPORT_COLUMNS[key]) {
        map[`${key}:${col.id}`] = col.defaultOn;
      }
    }
    return map;
  });

  const activeCols = useMemo(
    () => REPORT_COLUMNS[source].filter((col) => enabledCols[`${source}:${col.id}`]),
    [source, enabledCols],
  );

  const builtRows = useMemo(() => {
    const fmt = (minor: bigint, currency = company.base_currency_code) =>
      formatCurrency(minor, currency, {
        scale: company.currency_minor_scale,
        locale: company.number_locale,
      });

    const roleMap = new Map(workspace.rolesPermissions.map((r) => [r.id, r.name]));
    const empMap = new Map(workspace.employees.map((e) => [e.id, e]));
    const unitMap = new Map(workspace.units.map((u) => [u.id, u]));

    if (source === 'employees') {
      return workspace.employees
        .filter((e) => e.is_deleted === 0)
        .filter((e) => (roleFilter === 'all' ? true : e.role_id === roleFilter))
        .filter((e) => (statusFilter === 'all' ? true : e.status === statusFilter))
        .map((e) => ({
          code: e.employee_code,
          name: e.full_name,
          role: roleMap.get(e.role_id) ?? '—',
          work_mode: e.work_mode,
          status: e.status,
          base_salary: fmt(deserializeMinor(e.base_salary_minor), e.currency_code),
          joined_on: formatDate(e.joined_on, company.date_format),
          phone: e.phone ?? '—',
        })) as Record<string, string>[];
    }

    if (source === 'work_logs') {
      return workspace.workLogs
        .filter((w) => w.is_deleted === 0 && w.financial_year_id === activeFy.id)
        .filter((w) => (!dateFrom || w.work_date >= dateFrom) && (!dateTo || w.work_date <= dateTo))
        .filter((w) => {
          const emp = empMap.get(w.employee_id);
          if (roleFilter !== 'all' && emp?.role_id !== roleFilter) return false;
          const st = w.approval_status ?? 'approved';
          if (statusFilter !== 'all' && st !== statusFilter) return false;
          return true;
        })
        .map((w) => {
          const emp = empMap.get(w.employee_id);
          const unit = unitMap.get(w.unit_id);
          const dec = unit?.decimal_places ?? 0;
          return {
            date: formatDate(w.work_date, company.date_format),
            employee: emp?.full_name ?? w.employee_id,
            unit: unit?.code ?? w.unit_id,
            qty: minorToDecimalString(deserializeMinor(w.quantity_scaled), dec),
            rejected: w.rejected_qty_scaled
              ? minorToDecimalString(deserializeMinor(w.rejected_qty_scaled), dec)
              : '0',
            status: w.approval_status ?? 'approved',
            gross: fmt(deserializeMinor(w.computed_amount_minor), w.currency_code),
          };
        }) as Record<string, string>[];
    }

    if (source === 'ledger_entries') {
      return workspace.ledgerEntries
        .filter((l) => l.is_deleted === 0 && l.financial_year_id === activeFy.id)
        .filter((l) => (!dateFrom || l.effective_date >= dateFrom) && (!dateTo || l.effective_date <= dateTo))
        .filter((l) => {
          const emp = empMap.get(l.employee_id);
          if (roleFilter !== 'all' && emp?.role_id !== roleFilter) return false;
          if (statusFilter !== 'all' && l.entry_kind !== statusFilter) return false;
          return true;
        })
        .map((l) => {
          const emp = empMap.get(l.employee_id);
          return {
            date: formatDate(l.effective_date, company.date_format),
            employee: emp?.full_name ?? l.employee_id,
            kind: l.entry_kind,
            direction: l.direction,
            amount: fmt(deserializeMinor(l.amount_minor), l.currency_code),
            reason: l.reason ?? '—',
          };
        }) as Record<string, string>[];
    }

    // Pay Cycle Summary per employee
    return workspace.employees
      .filter((e) => e.is_deleted === 0)
      .filter((e) => (roleFilter === 'all' ? true : e.role_id === roleFilter))
      .filter((e) => (statusFilter === 'all' ? true : e.status === statusFilter))
      .map((emp) => {
        const logs = workspace.workLogs.filter(
          (w) =>
            w.is_deleted === 0 &&
            w.financial_year_id === activeFy.id &&
            w.employee_id === emp.id &&
            (w.approval_status ?? 'approved') === 'approved' &&
            (!dateFrom || w.work_date >= dateFrom) &&
            (!dateTo || w.work_date <= dateTo),
        );
        const led = workspace.ledgerEntries.filter(
          (l) =>
            l.is_deleted === 0 &&
            l.financial_year_id === activeFy.id &&
            l.employee_id === emp.id &&
            (!dateFrom || l.effective_date >= dateFrom) &&
            (!dateTo || l.effective_date <= dateTo),
        );
        const grossMinor = sumMinor(logs.map((l) => deserializeMinor(l.computed_amount_minor)));
        const advMinor = sumMinor(
          led
            .filter((l) => l.entry_kind === 'advance' || l.entry_kind === 'deduction_loan_emi')
            .map((l) => deserializeMinor(l.amount_minor)),
        );
        const paidMinor = sumMinor(
          led
            .filter((l) => l.entry_kind === 'settlement')
            .map((l) => deserializeMinor(l.amount_minor)),
        );
        const netMinor = grossMinor - advMinor - paidMinor;

        return {
          employee: `${emp.full_name} (${emp.employee_code})`,
          role: roleMap.get(emp.role_id) ?? '—',
          output_gross: fmt(grossMinor, emp.currency_code),
          advances: fmt(advMinor, emp.currency_code),
          paid: fmt(paidMinor, emp.currency_code),
          net_balance: fmt(netMinor, emp.currency_code),
        };
      }) as Record<string, string>[];
  }, [source, workspace, company, activeFy.id, dateFrom, dateTo, roleFilter, statusFilter]);

  if (!open) return null;

  const previewRows = builtRows.slice(0, 20);

  const toggleCol = (colId: string) => {
    const key = `${source}:${colId}`;
    setEnabledCols((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleExportCsv = () => {
    const headers = activeCols.map((c) => c.label);
    const data = builtRows.map((row) => activeCols.map((c) => row[c.id] ?? ''));
    const csv = toCsv(headers, data);
    downloadTextFile(`saltrack-report-${source}-${activeFy.label.replace(/\s+/g, '-')}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handlePrintLandscape = () => {
    const headerHtml = activeCols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
    const bodyHtml = builtRows
      .map(
        (row) =>
          `<tr>${activeCols.map((c) => `<td>${escapeHtml(row[c.id] ?? '')}</td>`).join('')}</tr>`,
      )
      .join('');

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SalTrack Report - ${escapeHtml(source)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 11px; }
    h1 { margin: 0 0 4px; font-size: 16px; }
    .meta { margin-bottom: 10px; color: #475569; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; }
    th { background: #f1f5f9; font-weight: 700; }
    .footer { margin-top: 10px; font-size: 10px; color: #64748b; }
  </style>
</head>
<body>
  <h1>${escapeHtml(company.name)} — ${escapeHtml(source.replace('_', ' ').toUpperCase())} Report</h1>
  <div class="meta">${escapeHtml(activeFy.label)} · Range: ${escapeHtml(dateFrom)} to ${escapeHtml(dateTo)} · Total Rows: ${builtRows.length}</div>
  <table>
    <thead><tr>${headerHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
  <div class="footer">Generated by SalTrack (by Saltrix) · Business recordkeeping tool, not certified statutory/tax filing software.</div>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1100,height=750');
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Custom Report Builder"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center gap-2">
            <Table2 className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-bold">Custom Report Builder</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close report builder">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5 text-xs">
          {/* Controls */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="flex flex-col gap-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Data Source</span>
              <select
                value={source}
                onChange={(e) => {
                  setSource(e.target.value as ReportSource);
                  setStatusFilter('all');
                }}
                className="rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <option value="employees">Employees</option>
                <option value="work_logs">Work Logs</option>
                <option value="ledger_entries">Ledger Entries</option>
                <option value="pay_cycles">Pay Cycle Summary</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Start Date</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>End Date</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Role / Dept</span>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <option value="all">All Roles</option>
                {workspace.rolesPermissions.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>Status / Kind</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <option value="all">All</option>
                {source === 'work_logs' && (
                  <>
                    <option value="approved">Approved</option>
                    <option value="pending">Pending</option>
                    <option value="rejected">Rejected</option>
                  </>
                )}
                {(source === 'employees' || source === 'pay_cycles') && (
                  <>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </>
                )}
                {source === 'ledger_entries' && (
                  <>
                    <option value="advance">Advance</option>
                    <option value="deduction_loan_emi">Loan EMI</option>
                    <option value="settlement">Settlement</option>
                    <option value="allowance">Allowance</option>
                  </>
                )}
              </select>
            </label>
          </div>

          {/* Column toggles */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
            <span className="mr-1 font-bold">Columns:</span>
            {REPORT_COLUMNS[source].map((col) => {
              const checked = Boolean(enabledCols[`${source}:${col.id}`]);
              return (
                <label
                  key={col.id}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1"
                  style={{
                    backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: checked ? 'var(--accent)' : 'var(--border-color)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCol(col.id)}
                  />
                  <span>{col.label}</span>
                </label>
              );
            })}
          </div>

          {/* Preview table */}
          <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
            <table className="w-full min-w-[540px] text-left">
              <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr>
                  {activeCols.map((c) => (
                    <th key={c.id} className="px-3 py-2 font-bold">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, idx) => (
                  <tr key={idx} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                    {activeCols.map((c) => (
                      <td key={c.id} className="px-3 py-2 font-mono tabular-nums">
                        {row[c.id] ?? ''}
                      </td>
                    ))}
                  </tr>
                ))}
                {previewRows.length === 0 && (
                  <tr>
                    <td colSpan={Math.max(1, activeCols.length)} className="py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
                      No rows match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Showing first {previewRows.length} of {builtRows.length} matching row(s).
          </p>
        </div>

        <div
          className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
        >
          <button
            type="button"
            disabled={activeCols.length === 0 || builtRows.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            type="button"
            disabled={activeCols.length === 0 || builtRows.length === 0}
            onClick={handlePrintLandscape}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Printer className="h-3.5 w-3.5" /> Print Report (A4 Landscape)
          </button>
        </div>
      </div>
    </div>
  );
}
