import { useMemo, useState } from 'react';
import {
  Award,
  ClipboardList,
  Eye,
  MessageCircle,
  Printer,
  Tag,
  User,
  Wallet,
  X,
} from 'lucide-react';
import {
  deserializeMinor,
  formatCurrency,
  formatDate,
  minorToDecimalString,
  sumMinor,
} from '../core/money';
import { resolveEffectiveRate } from '../core/payrollEngine';
import {
  DEFAULT_PERFORMANCE_POINTS_WEIGHTS,
  type Company,
  type Employee,
  type PerformancePointsWeights,
} from '../core/types';
import type { WorkspaceSnapshot } from '../storage/queries';
import {
  DEFAULT_WHATSAPP_TEMPLATE,
  buildWhatsAppUrl,
  openPrintPayslip,
} from '../utils/export';

interface EmployeeProfileDrawerProps {
  employee: Employee | null;
  workspace: WorkspaceSnapshot;
  company: Company;
  onClose: () => void;
  onPreviewAsEmployee?: (employee: Employee) => void;
}

type DrawerTab = 'overview' | 'rates' | 'work' | 'ledger' | 'points';

export function EmployeeProfileDrawer({
  employee,
  workspace,
  company,
  onClose,
  onPreviewAsEmployee,
}: EmployeeProfileDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>('overview');

  const roleName = useMemo(() => {
    if (!employee) return '';
    return workspace.rolesPermissions.find((r) => r.id === employee.role_id)?.name ?? 'Staff';
  }, [employee, workspace.rolesPermissions]);

  const unitMap = useMemo(() => new Map(workspace.units.map((u) => [u.id, u])), [workspace.units]);

  const empLogs = useMemo(() => {
    if (!employee) return [];
    return workspace.workLogs
      .filter((w) => w.employee_id === employee.id)
      .sort((a, b) => b.work_date.localeCompare(a.work_date));
  }, [employee, workspace.workLogs]);

  const empLedger = useMemo(() => {
    if (!employee) return [];
    return workspace.ledgerEntries
      .filter((l) => l.employee_id === employee.id)
      .sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  }, [employee, workspace.ledgerEntries]);

  const activeRates = useMemo(() => {
    if (!employee) return [];
    const today = new Date().toISOString().slice(0, 10);
    return workspace.units.map((unit) => ({
      unit,
      rateCard: resolveEffectiveRate({
        rateCards: workspace.rateCards,
        unitId: unit.id,
        employeeId: employee.id,
        roleId: employee.role_id,
        asOfDate: today,
      }),
    }));
  }, [employee, workspace.units, workspace.rateCards]);

  // Running balance ledger computed strictly with bigint minor units
  const ledgerWithRunning = useMemo(() => {
    let running = sumMinor(empLogs.map((l) => deserializeMinor(l.computed_amount_minor)));
    const totalOutputMinor = running;
    const rows = empLedger.map((entry) => {
      const amt = deserializeMinor(entry.amount_minor);
      running = entry.direction === 'credit' ? running + amt : running - amt;
      return { entry, amountMinor: amt, runningBalanceMinor: running };
    });
    const advancesMinor = sumMinor(
      empLedger
        .filter((e) => e.entry_kind === 'advance' || e.entry_kind === 'deduction_loan_emi')
        .map((e) => deserializeMinor(e.amount_minor)),
    );
    const totalSettledMinor = sumMinor(
      empLedger
        .filter((e) => e.entry_kind === 'settlement')
        .map((e) => deserializeMinor(e.amount_minor)),
    );
    return { rows: [...rows].reverse(), totalOutputMinor, advancesMinor, totalSettledMinor, closingBalanceMinor: running };
  }, [empLogs, empLedger]);

  // Performance Points Breakdown using configured workspace weights
  const pointsBreakdown = useMemo(() => {
    if (!employee) return null;
    const weightsRow = workspace.settings.find(
      (s) => s.company_id === company.id && s.key === 'performance_points_weights',
    );
    const weights: PerformancePointsWeights = weightsRow
      ? (JSON.parse(weightsRow.value_json) as PerformancePointsWeights)
      : DEFAULT_PERFORMANCE_POINTS_WEIGHTS;

    const targetScore = empLogs.length > 0 ? Math.min(100, empLogs.length * 30) : 0;
    const attendanceScore = Math.min(100, empLogs.length * 25);
    const advanceScore =
      ledgerWithRunning.advancesMinor === 0n
        ? 100
        : ledgerWithRunning.totalOutputMinor > 0n &&
            ledgerWithRunning.advancesMinor * 2n <= ledgerWithRunning.totalOutputMinor
          ? 75
          : 40;
    const joinYear = Number(employee.joined_on.slice(0, 4)) || 2026;
    const tenureScore = Math.min(100, Math.max(40, (2027 - joinYear) * 50));

    const total = Math.round(
      (targetScore * weights.target_hit +
        attendanceScore * weights.attendance_consistency +
        advanceScore * weights.advance_discipline +
        tenureScore * weights.tenure_role_weight) /
        100,
    );

    return {
      total,
      weights,
      components: [
        { label: 'Target Hit', score: targetScore, weight: weights.target_hit },
        { label: 'Attendance / Consistency', score: attendanceScore, weight: weights.attendance_consistency },
        { label: 'Advance Discipline', score: advanceScore, weight: weights.advance_discipline },
        { label: 'Tenure / Role Weight', score: tenureScore, weight: weights.tenure_role_weight },
      ],
    };
  }, [employee, workspace.settings, company.id, empLogs.length, ledgerWithRunning]);

  if (!employee) return null;

  const fmt = (minor: bigint, currency = employee.currency_code) =>
    formatCurrency(minor, currency, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const waTemplateRow = workspace.settings.find(
    (s) => s.company_id === company.id && s.key === 'whatsapp_template',
  );
  const waTemplate = waTemplateRow
    ? (JSON.parse(waTemplateRow.value_json) as string)
    : DEFAULT_WHATSAPP_TEMPLATE;

  const waUrl = buildWhatsAppUrl(employee.phone, waTemplate, {
    name: employee.full_name,
    cycle: 'Lifetime Statement',
    gross: fmt(ledgerWithRunning.totalOutputMinor),
    advances: fmt(ledgerWithRunning.advancesMinor),
    net_due: fmt(ledgerWithRunning.closingBalanceMinor > 0n ? ledgerWithRunning.closingBalanceMinor : 0n),
    balance: fmt(ledgerWithRunning.closingBalanceMinor),
  });

  const handlePrintStatement = (layout: 'a4' | 'thermal-80mm') => {
    openPrintPayslip(
      {
        companyName: company.name,
        employeeCode: employee.employee_code,
        employeeName: employee.full_name,
        roleName,
        cycleLabel: 'Lifetime Individual Statement',
        fiscalYearLabel: 'All Recorded FYs',
        generatedAt: formatDate(new Date().toISOString(), company.date_format),
        lines: [
          { label: 'Total Lifetime Output Earnings', amount: fmt(ledgerWithRunning.totalOutputMinor), kind: 'earning' },
          { label: 'Advances & Loan EMIs', amount: `-${fmt(ledgerWithRunning.advancesMinor)}`, kind: 'deduction' },
          { label: 'Total Settlements Paid', amount: `-${fmt(ledgerWithRunning.totalSettledMinor)}`, kind: 'summary' },
        ],
        netPayable: fmt(ledgerWithRunning.closingBalanceMinor > 0n ? ledgerWithRunning.closingBalanceMinor : 0n),
        carryForward: fmt(ledgerWithRunning.closingBalanceMinor),
      },
      layout,
    );
  };

  const tabs: { id: DrawerTab; label: string; icon: typeof User }[] = [
    { id: 'overview', label: 'Overview & KYC', icon: User },
    { id: 'rates', label: 'Active Rate Card', icon: Tag },
    { id: 'work', label: `Work History (${empLogs.length})`, icon: ClipboardList },
    { id: 'ledger', label: `Ledger (${empLedger.length})`, icon: Wallet },
    { id: 'points', label: 'Points', icon: Award },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Employee profile: ${employee.full_name}`}
      className="fixed inset-0 z-50 flex justify-end bg-black/50"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div>
            <h2 className="text-lg font-bold">{employee.full_name}</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {employee.employee_code} · {roleName} ·{' '}
              <span className="capitalize">{employee.work_mode}</span> ·{' '}
              <span className="capitalize">{employee.status}</span>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close drawer">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div
          className="flex flex-wrap gap-1 border-b px-4 py-2"
          style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent-contrast)' : 'var(--text-primary)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 text-sm">
          {activeTab === 'overview' && (
            <dl className="grid gap-3 sm:grid-cols-2">
              {[
                ['Employee Code', employee.employee_code],
                ['Role / Department', roleName],
                ['Work Mode', employee.work_mode],
                ['Status', employee.status],
                ['Phone', employee.phone ?? '—'],
                ['KYC / ID Ref', employee.kyc_id_ref ?? '—'],
                ['Joined On', formatDate(employee.joined_on, company.date_format)],
                ['Exited On', employee.exited_on ? formatDate(employee.exited_on, company.date_format) : '—'],
                ['Base Fixed Salary', fmt(deserializeMinor(employee.base_salary_minor))],
                ['Lifetime Closing Balance', fmt(ledgerWithRunning.closingBalanceMinor)],
              ].map(([label, val]) => (
                <div
                  key={label}
                  className="rounded-lg border p-3"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                >
                  <dt className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    {label}
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold">{val}</dd>
                </div>
              ))}
              <div
                className="rounded-lg border p-3 sm:col-span-2"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <dt className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Bank / UPI Details &amp; Notes
                </dt>
                <dd className="mt-0.5 text-xs">{employee.notes ?? 'No bank/UPI details recorded yet.'}</dd>
              </div>
            </dl>
          )}

          {activeTab === 'rates' && (
            <div className="space-y-2">
              {activeRates.map(({ unit, rateCard }) => (
                <div
                  key={unit.id}
                  className="flex items-center justify-between rounded-lg border p-3 text-xs"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                >
                  <div>
                    <div className="font-semibold">
                      {unit.code} — {unit.name}
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      {rateCard
                        ? `Precedence: ${rateCard.scope_level} · Effective from ${rateCard.effective_from}`
                        : 'No active rate card'}
                    </div>
                  </div>
                  <div className="font-mono font-bold tabular-nums">
                    {rateCard ? fmt(deserializeMinor(rateCard.rate_minor), rateCard.currency_code) : '—'}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'work' && (
            <table className="w-full text-left text-xs">
              <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Unit</th>
                  <th className="px-2 py-2 text-right">Qty</th>
                  <th className="px-2 py-2 text-right">Gross</th>
                </tr>
              </thead>
              <tbody>
                {empLogs.map((log) => {
                  const unit = unitMap.get(log.unit_id);
                  return (
                    <tr key={log.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                      <td className="px-2 py-2 font-mono">{formatDate(log.work_date, company.date_format)}</td>
                      <td className="px-2 py-2">{unit?.code ?? log.unit_id}</td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {minorToDecimalString(deserializeMinor(log.quantity_scaled), unit?.decimal_places ?? 0)}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold tabular-nums">
                        {fmt(deserializeMinor(log.computed_amount_minor), log.currency_code)}
                      </td>
                    </tr>
                  );
                })}
                {empLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
                      No work logs recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'ledger' && (
            <div className="space-y-3">
              <div
                className="flex flex-wrap justify-between gap-2 rounded-lg border p-3 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
              >
                <span>Lifetime Output: {fmt(ledgerWithRunning.totalOutputMinor)}</span>
                <span>Advances/EMIs: {fmt(ledgerWithRunning.advancesMinor)}</span>
                <span>Balance: {fmt(ledgerWithRunning.closingBalanceMinor)}</span>
              </div>
              <table className="w-full text-left text-xs">
                <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <tr>
                    <th className="px-2 py-2">Date</th>
                    <th className="px-2 py-2">Kind</th>
                    <th className="px-2 py-2 text-right">Amount</th>
                    <th className="px-2 py-2 text-right">Running</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerWithRunning.rows.map(({ entry, amountMinor, runningBalanceMinor }) => (
                    <tr key={entry.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                      <td className="px-2 py-2 font-mono">{formatDate(entry.effective_date, company.date_format)}</td>
                      <td className="px-2 py-2">{entry.entry_kind}</td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {entry.direction === 'debit' ? '-' : '+'}
                        {fmt(amountMinor, entry.currency_code)}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold tabular-nums">
                        {fmt(runningBalanceMinor)}
                      </td>
                    </tr>
                  ))}
                  {ledgerWithRunning.rows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
                        No ledger transactions recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'points' && pointsBreakdown && (
            <div className="space-y-4">
              <div
                className="flex items-center justify-between rounded-lg border p-4"
                style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
              >
                <span className="text-sm font-bold">Total Weighted Score</span>
                <span className="font-mono text-2xl font-extrabold tabular-nums">
                  {pointsBreakdown.total} / 100
                </span>
              </div>
              <div className="space-y-2">
                {pointsBreakdown.components.map((c) => (
                  <div
                    key={c.label}
                    className="rounded-lg border p-3 text-xs"
                    style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                  >
                    <div className="flex justify-between font-semibold">
                      <span>{c.label} (Weight: {c.weight}%)</span>
                      <span className="font-mono">{c.score} / 100</span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full"
                        style={{ width: `${c.score}%`, backgroundColor: 'var(--accent)' }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer 1-Click Statement & WhatsApp Actions */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
        >
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handlePrintStatement('a4')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Printer className="h-3.5 w-3.5" /> Statement (A4)
            </button>
            <button
              type="button"
              onClick={() => handlePrintStatement('thermal-80mm')}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            >
              <Printer className="h-3.5 w-3.5" /> 80mm Receipt
            </button>
            {onPreviewAsEmployee && (
              <button
                type="button"
                onClick={() => onPreviewAsEmployee(employee)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--accent)',
                  color: 'var(--text-primary)',
                }}
              >
                <Eye className="h-3.5 w-3.5" /> Preview as Employee (ESS)
              </button>
            )}
          </div>
          <a
            href={waUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: '#16a34a', color: '#ffffff' }}
          >
            <MessageCircle className="h-3.5 w-3.5" /> Send Balance via WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
}
