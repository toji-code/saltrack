import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpDown, Download, Printer, Search } from 'lucide-react';
import { StatusBadge, resolveApprovalTone } from '../components/StatusBadge';
import { deserializeMinor, formatCurrency, minorToDecimalString, sumMinor } from '../core/money';
import type { Company, FinancialYear } from '../core/types';
import { formatLocalTimestamp } from '../lib/timestamp';
import type { WorkspaceSnapshot } from '../storage/queries';
import { useAppStore } from '../store/useAppStore';
import { downloadTextFile, toCsv } from '../utils/export';

export type AnalyticsModule = 'employees' | 'work-log' | 'payroll' | 'advances';

export type DatePreset =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'half_year'
  | 'this_year'
  | 'this_fy';

export const DATE_PRESETS: readonly { id: DatePreset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'half_year', label: 'Half Year' },
  { id: 'this_year', label: 'This Year' },
  { id: 'this_fy', label: 'This Fiscal Year' },
];

export function resolveDatePresetRange(
  preset: DatePreset,
  fy: Pick<FinancialYear, 'start_date' | 'end_date'>,
  now: Date = new Date(),
): { from: string; to: string } {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();

  switch (preset) {
    case 'today': {
      const t = iso(now);
      return { from: t, to: t };
    }
    case 'this_week': {
      const day = now.getUTCDay() || 7;
      const start = new Date(Date.UTC(y, m, now.getUTCDate() - day + 1));
      const end = new Date(Date.UTC(y, m, now.getUTCDate() - day + 7));
      return { from: iso(start), to: iso(end) };
    }
    case 'this_month':
      return { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(new Date(Date.UTC(y, m + 1, 0))) };
    case 'last_month':
      return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))) };
    case 'this_quarter': {
      const qStart = Math.floor(m / 3) * 3;
      return { from: iso(new Date(Date.UTC(y, qStart, 1))), to: iso(new Date(Date.UTC(y, qStart + 3, 0))) };
    }
    case 'half_year': {
      const hStart = m < 6 ? 0 : 6;
      return { from: iso(new Date(Date.UTC(y, hStart, 1))), to: iso(new Date(Date.UTC(y, hStart + 6, 0))) };
    }
    case 'this_year':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'this_fy':
    default:
      return { from: fy.start_date, to: fy.end_date };
  }
}

export interface AnalyticsRow {
  id: string;
  date: string;
  title: string;
  subtitle: string;
  status: string;
  amountMinor: bigint;
  currencyCode: string;
  qtyDisplay?: string;
}

interface PageAnalyticsViewProps {
  module: AnalyticsModule;
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
}

export function buildAnalyticsRows(params: {
  module: AnalyticsModule;
  workspace: WorkspaceSnapshot;
  activeFyId: string;
  from: string;
  to: string;
  search: string;
}): AnalyticsRow[] {
  const q = params.search.trim().toLowerCase();
  const empMap = new Map(params.workspace.employees.map((e) => [e.id, e]));
  const unitMap = new Map(params.workspace.units.map((u) => [u.id, u]));
  const roleMap = new Map(params.workspace.rolesPermissions.map((r) => [r.id, r.name]));

  const rows: AnalyticsRow[] = [];

  if (params.module === 'employees') {
    for (const emp of params.workspace.employees) {
      if (emp.is_deleted === 1) continue;
      rows.push({
        id: emp.id,
        date: emp.joined_on,
        title: emp.full_name,
        subtitle: `${emp.employee_code} · ${roleMap.get(emp.role_id) ?? 'Staff'} · ${emp.work_mode}`,
        status: emp.status,
        amountMinor: deserializeMinor(emp.base_salary_minor),
        currencyCode: emp.currency_code,
      });
    }
  } else if (params.module === 'work-log') {
    for (const wl of params.workspace.workLogs) {
      if (wl.is_deleted === 1 || wl.financial_year_id !== params.activeFyId) continue;
      if (wl.work_date < params.from || wl.work_date > params.to) continue;
      const emp = empMap.get(wl.employee_id);
      const unit = unitMap.get(wl.unit_id);
      rows.push({
        id: wl.id,
        date: wl.work_date,
        title: emp?.full_name ?? wl.employee_id,
        subtitle: `${unit?.code ?? wl.unit_id} · ${formatLocalTimestamp(wl.updated_at)}`,
        status: wl.approval_status ?? 'approved',
        amountMinor: deserializeMinor(wl.computed_amount_minor),
        currencyCode: wl.currency_code,
        qtyDisplay: minorToDecimalString(deserializeMinor(wl.quantity_scaled), unit?.decimal_places ?? 0),
      });
    }
  } else if (params.module === 'advances') {
    for (const le of params.workspace.ledgerEntries) {
      if (le.is_deleted === 1 || le.financial_year_id !== params.activeFyId) continue;
      if (le.entry_kind !== 'advance' && le.entry_kind !== 'deduction_loan_emi' && le.entry_kind !== 'deduction_fine') continue;
      if (le.effective_date < params.from || le.effective_date > params.to) continue;
      const emp = empMap.get(le.employee_id);
      rows.push({
        id: le.id,
        date: le.effective_date,
        title: emp?.full_name ?? le.employee_id,
        subtitle: `${le.entry_kind} · ${le.reason ?? '—'}`,
        status: le.direction === 'debit' ? 'pending' : 'settled',
        amountMinor: deserializeMinor(le.amount_minor),
        currencyCode: le.currency_code,
      });
    }
  } else {
    for (const le of params.workspace.ledgerEntries) {
      if (le.is_deleted === 1 || le.financial_year_id !== params.activeFyId) continue;
      if (le.effective_date < params.from || le.effective_date > params.to) continue;
      const emp = empMap.get(le.employee_id);
      rows.push({
        id: le.id,
        date: le.effective_date,
        title: emp?.full_name ?? le.employee_id,
        subtitle: `${le.entry_kind} · ${le.reason ?? '—'}`,
        status: le.entry_kind === 'settlement' ? 'settled' : le.direction === 'credit' ? 'approved' : 'pending',
        amountMinor: deserializeMinor(le.amount_minor),
        currencyCode: le.currency_code,
      });
    }
  }

  return rows.filter(
    (r) =>
      !q ||
      r.title.toLowerCase().includes(q) ||
      r.subtitle.toLowerCase().includes(q) ||
      r.status.toLowerCase().includes(q),
  );
}

export function PageAnalyticsView({ module, workspace, company, activeFy }: PageAnalyticsViewProps) {
  const goBack = useAppStore((s) => s.goBack);
  const [preset, setPreset] = useState<DatePreset>('this_month');
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState<'date' | 'title' | 'amount'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const range = useMemo(() => resolveDatePresetRange(preset, activeFy), [preset, activeFy]);

  const rows = useMemo(() => {
    const raw = buildAnalyticsRows({
      module,
      workspace,
      activeFyId: activeFy.id,
      from: range.from,
      to: range.to,
      search,
    });
    return [...raw].sort((a, b) => {
      let cmp = 0;
      if (sortCol === 'date') cmp = a.date.localeCompare(b.date);
      else if (sortCol === 'title') cmp = a.title.localeCompare(b.title);
      else cmp = a.amountMinor > b.amountMinor ? 1 : a.amountMinor < b.amountMinor ? -1 : 0;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [module, workspace, activeFy.id, range.from, range.to, search, sortCol, sortDir]);

  const totalMinor = useMemo(() => sumMinor(rows.map((r) => r.amountMinor)), [rows]);

  const fmt = (minor: bigint, currency = company.base_currency_code) =>
    formatCurrency(minor, currency, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const toggleSort = (col: 'date' | 'title' | 'amount') => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('desc');
    }
  };

  const handleExportCsv = () => {
    const csv = toCsv(
      ['Date', 'Title', 'Details', 'Status', 'Amount'],
      rows.map((r) => [r.date, r.title, r.subtitle, r.status, fmt(r.amountMinor, r.currencyCode)]),
    );
    downloadTextFile(`saltrack-analytics-${module}-${range.from}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
  };

  return (
    <div className="w-full max-w-full min-w-0 space-y-5 overflow-x-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => goBack()}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <div>
            <h2 className="text-base font-bold capitalize">{module.replace('-', ' ')} Analytics</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {range.from} to {range.to} · {rows.length} record(s) · Total:{' '}
              <strong className="font-mono tabular-nums">{fmt(totalMinor)}</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
        </div>
      </div>

      {/* Filter Toolbar with Date Presets */}
      <div
        className="flex flex-wrap items-center gap-2 rounded-xl border p-3 text-xs"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Instant search records..."
            className="w-full rounded-lg border py-1.5 pl-8 pr-3 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {DATE_PRESETS.map((p) => {
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className="rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                  borderColor: active ? 'var(--accent)' : 'var(--border-color)',
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sortable Results Table */}
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <table className="w-full min-w-[580px] text-left text-xs">
          <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <tr>
              <th className="px-3 py-2.5">
                <button type="button" onClick={() => toggleSort('date')} className="inline-flex items-center gap-1 font-bold">
                  Date <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button type="button" onClick={() => toggleSort('title')} className="inline-flex items-center gap-1 font-bold">
                  Record <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-3 py-2.5 font-bold">Status</th>
              <th className="px-3 py-2.5 text-right">
                <button type="button" onClick={() => toggleSort('amount')} className="inline-flex items-center gap-1 font-bold">
                  Amount <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                data-nav-row="true"
                tabIndex={0}
                onClick={() => {
                  if (window.getSelection()?.toString().trim()) return;
                  goBack();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') goBack();
                }}
                className="cursor-pointer border-t transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <td className="px-3 py-2.5 font-mono tabular-nums">{row.date}</td>
                <td className="px-3 py-2.5">
                  <div className="font-semibold">{row.title}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {row.subtitle}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge label={row.status} tone={resolveApprovalTone(row.status)} />
                </td>
                <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                  {fmt(row.amountMinor, row.currencyCode)}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  No records found in {range.from} to {range.to}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
