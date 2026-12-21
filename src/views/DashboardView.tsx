import { Suspense, lazy, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  ClipboardPlus,
  HandCoins,
  ShieldCheck,
  Table2,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { AttendanceMixDonut } from '../components/charts/AttendanceMixDonut';
import { PayrollTrendChart, type PayrollTrendPoint } from '../components/charts/PayrollTrendChart';
import {
  UnitOutputBreakdownChart,
  type UnitBreakdownBarItem,
} from '../components/charts/UnitOutputBreakdownChart';
import {
  consolidateLedgerEntries,
  consolidateWorkLogs,
  convertToBaseMinor,
  type ConsolidationMode,
} from '../core/fxReport';
import {
  deserializeMinor,
  formatCurrency,
  minorToDecimalString,
  sumMinor,
} from '../core/money';
import {
  DEFAULT_PERFORMANCE_POINTS_WEIGHTS,
  type Company,
  type Employee,
  type FinancialYear,
  type PerformancePointsWeights,
  type WorkMode,
} from '../core/types';
import type { WorkspaceSnapshot } from '../storage/queries';
import { useAppStore, type NavRoute } from '../store/useAppStore';

const EmployeeProfileDrawer = lazy(() =>
  import('../components/EmployeeProfileDrawer').then((m) => ({ default: m.EmployeeProfileDrawer })),
);
const ReportBuilderModal = lazy(() =>
  import('../components/ReportBuilderModal').then((m) => ({ default: m.ReportBuilderModal })),
);

interface DashboardViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  onNavigate: (route: NavRoute) => void;
}

const WORK_MODES: readonly (WorkMode | 'all')[] = [
  'all',
  'unit',
  'task',
  'target',
  'hourly',
  'attendance',
  'fixed',
  'hybrid',
];

function parseWeights(workspace: WorkspaceSnapshot, companyId: string): PerformancePointsWeights {
  const row = workspace.settings.find(
    (s) => s.company_id === companyId && s.key === 'performance_points_weights',
  );
  if (!row) return DEFAULT_PERFORMANCE_POINTS_WEIGHTS;
  try {
    const parsed = JSON.parse(row.value_json) as Partial<PerformancePointsWeights>;
    return {
      target_hit: parsed.target_hit ?? DEFAULT_PERFORMANCE_POINTS_WEIGHTS.target_hit,
      attendance_consistency:
        parsed.attendance_consistency ?? DEFAULT_PERFORMANCE_POINTS_WEIGHTS.attendance_consistency,
      advance_discipline:
        parsed.advance_discipline ?? DEFAULT_PERFORMANCE_POINTS_WEIGHTS.advance_discipline,
      tenure_role_weight:
        parsed.tenure_role_weight ?? DEFAULT_PERFORMANCE_POINTS_WEIGHTS.tenure_role_weight,
    };
  } catch {
    return DEFAULT_PERFORMANCE_POINTS_WEIGHTS;
  }
}

export function DashboardView({
  workspace,
  company,
  activeFy,
  onNavigate,
}: DashboardViewProps) {
  const activeUserId = useAppStore((s) => s.activeUserId);
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<WorkMode | 'all'>('all');
  const [dateFrom, setDateFrom] = useState<string>(activeFy.start_date);
  const [dateTo, setDateTo] = useState<string>(activeFy.end_date);
  const [fxMode, setFxMode] = useState<ConsolidationMode>('consolidated');
  const [profileEmployee, setProfileEmployee] = useState<Employee | null>(null);
  const [reportBuilderOpen, setReportBuilderOpen] = useState(false);

  const operatorName =
    workspace.users.find((u) => u.id === activeUserId)?.display_name ??
    workspace.users[0]?.display_name ??
    'Owner';

  const fmt = useMemo(
    () => (minor: bigint) =>
      formatCurrency(minor, company.base_currency_code, {
        scale: company.currency_minor_scale,
        locale: company.number_locale,
      }),
    [company.base_currency_code, company.currency_minor_scale, company.number_locale],
  );

  const weights = useMemo(() => parseWeights(workspace, company.id), [workspace, company.id]);

  const filteredEmployees = useMemo(() => {
    return workspace.employees.filter((emp) => {
      if (emp.is_deleted === 1 || emp.status !== 'active') return false;
      if (roleFilter !== 'all' && emp.role_id !== roleFilter) return false;
      if (modeFilter !== 'all' && emp.work_mode !== modeFilter) return false;
      return true;
    });
  }, [workspace.employees, roleFilter, modeFilter]);

  const inactiveCount = useMemo(
    () => workspace.employees.filter((e) => e.is_deleted === 0 && e.status === 'inactive').length,
    [workspace.employees],
  );

  const employeeIdSet = useMemo(() => new Set(filteredEmployees.map((e) => e.id)), [filteredEmployees]);

  const filteredLogs = useMemo(() => {
    return workspace.workLogs.filter((wl) => {
      if (wl.is_deleted === 1 || wl.financial_year_id !== activeFy.id) return false;
      if (!employeeIdSet.has(wl.employee_id)) return false;
      if (dateFrom && wl.work_date < dateFrom) return false;
      if (dateTo && wl.work_date > dateTo) return false;
      return true;
    });
  }, [workspace.workLogs, activeFy.id, employeeIdSet, dateFrom, dateTo]);

  const filteredLedger = useMemo(() => {
    return workspace.ledgerEntries.filter((le) => {
      if (le.is_deleted === 1 || le.financial_year_id !== activeFy.id) return false;
      if (!employeeIdSet.has(le.employee_id)) return false;
      if (dateFrom && le.effective_date < dateFrom) return false;
      if (dateTo && le.effective_date > dateTo) return false;
      return true;
    });
  }, [workspace.ledgerEntries, activeFy.id, employeeIdSet, dateFrom, dateTo]);

  const consolidatedLogsReport = useMemo(
    () => consolidateWorkLogs(filteredLogs, company.base_currency_code),
    [filteredLogs, company.base_currency_code],
  );
  const consolidatedLedgerReport = useMemo(
    () => consolidateLedgerEntries(filteredLedger, company.base_currency_code),
    [filteredLedger, company.base_currency_code],
  );

  const kpis = useMemo(() => {
    const outputValueMinor =
      fxMode === 'consolidated'
        ? consolidatedLogsReport.totalBaseMinor
        : sumMinor(filteredLogs.map((l) => deserializeMinor(l.computed_amount_minor)));
    const totalPaidMinor = sumMinor(
      filteredLedger
        .filter((l) => l.entry_kind === 'settlement')
        .map((l) => deserializeMinor(l.amount_minor)),
    );
    const advancesMinor = sumMinor(
      filteredLedger
        .filter((l) => l.entry_kind === 'advance' || l.entry_kind === 'deduction_loan_emi')
        .map((l) => deserializeMinor(l.amount_minor)),
    );
    const finesMinor = sumMinor(
      filteredLedger
        .filter((l) => l.entry_kind === 'deduction_fine')
        .map((l) => deserializeMinor(l.amount_minor)),
    );
    const netLedgerMinor = consolidatedLedgerReport.totalBaseMinor;
    const creditsMinor = sumMinor(
      filteredLedger
        .filter((l) => l.direction === 'credit')
        .map((l) => deserializeMinor(l.amount_minor)),
    );
    const debitsMinor = sumMinor(
      filteredLedger
        .filter((l) => l.direction === 'debit')
        .map((l) => deserializeMinor(l.amount_minor)),
    );
    const pendingNetDuesMinor =
      fxMode === 'consolidated'
        ? outputValueMinor + netLedgerMinor
        : outputValueMinor + creditsMinor - debitsMinor;

    const pendingApprovals = filteredLogs.filter((l) => l.approval_status === 'pending').length;
    const rejectedCount = filteredLogs.filter((l) => l.approval_status === 'rejected').length;

    return {
      activeStaff: filteredEmployees.length,
      outputValueMinor,
      totalPaidMinor,
      pendingNetDuesMinor: pendingNetDuesMinor > 0n ? pendingNetDuesMinor : 0n,
      advancesMinor,
      finesMinor,
      pendingApprovals,
      rejectedCount,
    };
  }, [
    fxMode,
    consolidatedLogsReport.totalBaseMinor,
    consolidatedLedgerReport.totalBaseMinor,
    filteredEmployees.length,
    filteredLogs,
    filteredLedger,
  ]);

  // Unit analytics
  const unitAnalytics = useMemo(() => {
    const unitMap = new Map(workspace.units.map((u) => [u.id, u]));
    const agg = new Map<
      string,
      { unitId: string; code: string; name: string; decimals: number; qtyScaled: bigint; earnedMinor: bigint; logsCount: number }
    >();

    for (const log of filteredLogs) {
      const unit = unitMap.get(log.unit_id);
      if (!unit) continue;
      const existing = agg.get(unit.id) ?? {
        unitId: unit.id,
        code: unit.code,
        name: unit.name,
        decimals: unit.decimal_places,
        qtyScaled: 0n,
        earnedMinor: 0n,
        logsCount: 0,
      };
      existing.qtyScaled += deserializeMinor(log.quantity_scaled);
      existing.earnedMinor += deserializeMinor(log.computed_amount_minor);
      existing.logsCount += 1;
      agg.set(unit.id, existing);
    }

    const items = Array.from(agg.values());
    const mostProduced = [...items].sort((a, b) => (b.qtyScaled > a.qtyScaled ? 1 : -1))[0] ?? null;
    const highestEarning =
      [...items].sort((a, b) => (b.earnedMinor > a.earnedMinor ? 1 : -1))[0] ?? null;
    return { mostProduced, highestEarning, allUnits: items };
  }, [filteredLogs, workspace.units]);

  // Stacked Cost & Output Trend (grouped by YYYY-MM month) strictly with bigint math
  const trendPoints = useMemo<PayrollTrendPoint[]>(() => {
    const bucket = new Map<string, { grossMinor: bigint; paidMinor: bigint; advancesMinor: bigint; pendingMinor: bigint }>();
    const ensure = (key: string) => {
      let b = bucket.get(key);
      if (!b) {
        b = { grossMinor: 0n, paidMinor: 0n, advancesMinor: 0n, pendingMinor: 0n };
        bucket.set(key, b);
      }
      return b;
    };

    for (const log of filteredLogs) {
      if (log.approval_status === 'rejected') continue;
      const month = log.work_date.slice(0, 7);
      const raw = deserializeMinor(log.computed_amount_minor);
      const amt =
        fxMode === 'consolidated'
          ? convertToBaseMinor({
              amountMinor: raw,
              currencyCode: log.currency_code,
              baseCurrencyCode: company.base_currency_code,
              lockedExchangeRateE6: log.exchange_rate_e6,
            })
          : raw;
      if (log.approval_status === 'pending') {
        ensure(month).pendingMinor += amt;
      } else {
        ensure(month).grossMinor += amt;
      }
    }

    for (const entry of filteredLedger) {
      const month = entry.effective_date.slice(0, 7);
      const raw = deserializeMinor(entry.amount_minor);
      const amt =
        fxMode === 'consolidated'
          ? convertToBaseMinor({
              amountMinor: raw,
              currencyCode: entry.currency_code,
              baseCurrencyCode: company.base_currency_code,
              lockedExchangeRateE6: entry.exchange_rate_e6,
            })
          : raw;
      if (entry.entry_kind === 'settlement') {
        ensure(month).paidMinor += amt;
      } else if (entry.entry_kind === 'advance' || entry.entry_kind === 'deduction_loan_emi') {
        ensure(month).advancesMinor += amt;
      }
    }

    return Array.from(bucket.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({
        label: month,
        grossMinor: v.grossMinor,
        paidMinor: v.paidMinor,
        advancesMinor: v.advancesMinor,
        pendingMinor: v.pendingMinor,
        grossFormatted: fmt(v.grossMinor),
        paidFormatted: fmt(v.paidMinor),
        advancesFormatted: fmt(v.advancesMinor),
        pendingFormatted: fmt(v.pendingMinor),
      }));
  }, [filteredLogs, filteredLedger, fxMode, company.base_currency_code, fmt]);

  const unitBarItems = useMemo<UnitBreakdownBarItem[]>(() => {
    return unitAnalytics.allUnits.map((u) => ({
      unitId: u.unitId,
      label: u.name,
      code: u.code,
      qtyScaled: u.qtyScaled,
      qtyFormatted: minorToDecimalString(u.qtyScaled, u.decimals),
      earnedMinor: u.earnedMinor,
      earnedFormatted: fmt(u.earnedMinor),
    }));
  }, [unitAnalytics.allUnits, fmt]);

  const staffMixSlices = useMemo(() => {
    const approvedLogs = filteredLogs.filter((l) => (l.approval_status ?? 'approved') === 'approved').length;
    return [
      { id: 'active', label: 'Active Staff', count: kpis.activeStaff, color: '#0d9488' },
      { id: 'inactive', label: 'Inactive', count: inactiveCount, color: '#64748b' },
      { id: 'approved', label: 'Approved Logs', count: approvedLogs, color: '#16a34a' },
      { id: 'pending', label: 'Pending Logs', count: kpis.pendingApprovals, color: '#d97706' },
      { id: 'rejected', label: 'Rejected Logs', count: kpis.rejectedCount, color: '#dc2626' },
    ];
  }, [kpis.activeStaff, inactiveCount, filteredLogs, kpis.pendingApprovals, kpis.rejectedCount]);

  // Performance Points Rankings
  const rankings = useMemo(() => {
    const maxOutputMinor = filteredEmployees.reduce((max, emp) => {
      const sum = sumMinor(
        filteredLogs
          .filter((l) => l.employee_id === emp.id)
          .map((l) => deserializeMinor(l.computed_amount_minor)),
      );
      return sum > max ? sum : max;
    }, 0n);

    const scored = filteredEmployees.map((emp) => {
      const empLogs = filteredLogs.filter((l) => l.employee_id === emp.id);
      const outputMinor = sumMinor(empLogs.map((l) => deserializeMinor(l.computed_amount_minor)));
      const advancesMinor = sumMinor(
        filteredLedger
          .filter((l) => l.employee_id === emp.id && l.entry_kind === 'advance')
          .map((l) => deserializeMinor(l.amount_minor)),
      );
      const targetScore =
        maxOutputMinor > 0n ? Number((outputMinor * 100n) / maxOutputMinor) : empLogs.length > 0 ? 70 : 0;
      const attendanceScore = Math.min(100, empLogs.length * 25);
      const advanceScore = advancesMinor === 0n ? 100 : outputMinor > 0n && advancesMinor * 2n <= outputMinor ? 75 : 40;
      const joinYear = Number(emp.joined_on.slice(0, 4)) || 2026;
      const tenureScore = Math.min(100, Math.max(40, (2027 - joinYear) * 50));

      const score = Math.round(
        (targetScore * weights.target_hit +
          attendanceScore * weights.attendance_consistency +
          advanceScore * weights.advance_discipline +
          tenureScore * weights.tenure_role_weight) /
          100,
      );
      return { employee: emp, outputMinor, logsCount: empLogs.length, score };
    });

    return {
      top: [...scored].sort((a, b) => b.score - a.score).slice(0, 4),
    };
  }, [filteredEmployees, filteredLogs, filteredLedger, weights]);

  return (
    <div className="space-y-5">
      {/* Header Greeting & Controls Row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">
            Welcome, {operatorName}!
          </h1>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {company.name} · {company.industry_template ? `Preset: ${company.industry_template}` : 'Custom Payroll Workspace'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Currency reporting mode"
            value={fxMode}
            onChange={(e) => setFxMode(e.target.value as ConsolidationMode)}
            className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <option value="consolidated">Consolidated ({company.base_currency_code})</option>
            <option value="native">Native Amounts</option>
          </select>
          <button
            type="button"
            onClick={() => onNavigate('employees')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <UserPlus className="h-3.5 w-3.5" /> + Employee
          </button>
          <button
            type="button"
            onClick={() => setReportBuilderOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Table2 className="h-3.5 w-3.5" /> Report Builder
          </button>
          <button
            type="button"
            onClick={() => onNavigate('work-log')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <ClipboardPlus className="h-3.5 w-3.5" /> + Log Work
          </button>
        </div>
      </div>

      {/* Compact Filter Strip */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select
          aria-label="Filter by department or role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-lg border px-2.5 py-1.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <option value="all">All Roles / Depts</option>
          {workspace.rolesPermissions.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by work mode"
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as WorkMode | 'all')}
          className="rounded-lg border px-2.5 py-1.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          {WORK_MODES.map((m) => (
            <option key={m} value={m}>
              {m === 'all' ? 'All Work Modes' : `Mode: ${m}`}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Filter start date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-lg border px-2.5 py-1.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        />
        <input
          type="date"
          aria-label="Filter end date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="rounded-lg border px-2.5 py-1.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        />
      </div>

      {/* Main 2-Column Enterprise Layout (~70% Main / ~30% Right To-Do Rail) */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left Main Column */}
        <div className="min-w-0 space-y-5">
          {/* Hero Pay Run / Cycle Card */}
          <section
            className="rounded-2xl border p-5 sm:p-6"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-base font-bold">
                  Process Pay Run for {activeFy.label}
                </h2>
                <span
                  className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{
                    backgroundColor: activeFy.is_current === 1 ? '#fef3c7' : '#e2e8f0',
                    color: activeFy.is_current === 1 ? '#92400e' : '#334155',
                  }}
                >
                  {activeFy.is_current === 1 ? 'ACTIVE' : 'ARCHIVED FY'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('payroll')}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
                style={{ backgroundColor: '#0f172a', color: '#ffffff' }}
              >
                View Details <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div
              className="mt-5 grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4 lg:divide-x"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <div className="lg:pr-4">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Employees&apos; Net Pay
                </div>
                <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums">
                  {fmt(kpis.pendingNetDuesMinor)}
                </div>
              </div>
              <div className="lg:px-4">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Total Paid
                </div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums" style={{ color: 'var(--accent)' }}>
                  {fmt(kpis.totalPaidMinor)}
                </div>
              </div>
              <div className="lg:px-4">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Cycle Window
                </div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums">
                  {activeFy.start_date}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  to {activeFy.end_date}
                </div>
              </div>
              <div className="lg:pl-4">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Pending Approvals
                </div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums">
                  {kpis.pendingApprovals}
                </div>
              </div>
            </div>

            <div
              className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs"
              style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
            >
              <span>All amounts use exact bigint minor units. Historical FX rates stay locked.</span>
              <button
                type="button"
                onClick={() => onNavigate('payroll')}
                className="font-semibold underline underline-offset-2"
                style={{ color: 'var(--accent)' }}
              >
                Settle Cycle →
              </button>
            </div>
          </section>

          {/* Middle Summary Row (2-Card Grid) */}
          <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            {/* Output & Deductions Summary */}
            <section
              className="rounded-xl border p-5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            >
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-bold">Output &amp; Deductions Summary</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('rates')}
                  className="text-xs font-semibold"
                  style={{ color: 'var(--accent)' }}
                >
                  Edit Rates →
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
                  <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--accent-soft)' }}>
                    <TrendingUp className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  </div>
                  <div className="mt-2.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Total Output Value
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-extrabold tabular-nums">
                    {fmt(kpis.outputValueMinor)}
                  </div>
                </div>

                <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
                  <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100">
                    <HandCoins className="h-4 w-4 text-amber-700" />
                  </div>
                  <div className="mt-2.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Advances &amp; Loans
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-extrabold tabular-nums">
                    {fmt(kpis.advancesMinor)}
                  </div>
                </div>

                <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
                  <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-200">
                    <Wallet className="h-4 w-4 text-slate-700" />
                  </div>
                  <div className="mt-2.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Fines / Adjustments
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-extrabold tabular-nums">
                    {fmt(kpis.finesMinor)}
                  </div>
                </div>
              </div>
            </section>

            {/* Employee Summary */}
            <section
              className="flex flex-col justify-between rounded-xl border p-5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">Employee Summary</h3>
                  <Users className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                </div>
                <div className="mt-4 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Active Staff
                </div>
                <div className="mt-1 font-mono text-4xl font-extrabold tabular-nums">
                  {kpis.activeStaff}
                </div>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {inactiveCount} archived / inactive
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('employees')}
                className="mt-4 inline-flex items-center gap-1 text-xs font-semibold"
                style={{ color: 'var(--accent)' }}
              >
                View Employees <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </section>
          </div>

          {/* Stacked Cost & Output Trend Chart */}
          <PayrollTrendChart points={trendPoints} granularityLabel={activeFy.label} />

          {/* Secondary Analytics Row */}
          <div className="grid gap-5 lg:grid-cols-2">
            <UnitOutputBreakdownChart items={unitBarItems} />
            <AttendanceMixDonut
              title="Workforce & Approval Mix"
              subtitle="Staff status & work log review distribution"
              slices={staffMixSlices}
            />
          </div>

          {/* Performance Points Leaderboard */}
          <section
            className="rounded-xl border p-5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Award className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                Top Performers (Performance Points)
              </h3>
              <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Weights: {weights.target_hit}/{weights.attendance_consistency}/{weights.advance_discipline}/{weights.tenure_role_weight}
              </span>
            </div>
            <ul className="mt-3 divide-y" style={{ borderColor: 'var(--border-color)' }}>
              {rankings.top.map((entry) => (
                <li key={entry.employee.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <button
                      type="button"
                      onClick={() => setProfileEmployee(entry.employee)}
                      className="text-left font-semibold underline-offset-2 hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      {entry.employee.full_name}
                    </button>
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {entry.employee.employee_code} · {entry.logsCount} log(s) · {fmt(entry.outputMinor)}
                    </div>
                  </div>
                  <span
                    className="rounded-full px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--text-primary)' }}
                  >
                    {entry.score} pts
                  </span>
                </li>
              ))}
              {rankings.top.length === 0 && (
                <li className="py-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  No active staff match the selected filters.
                </li>
              )}
            </ul>
          </section>
        </div>

        {/* Right Rail: To Do Tasks Approval Queue */}
        <aside className="space-y-4">
          <section
            className="rounded-2xl border p-5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-bold">To Do Tasks</h2>
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                Live
              </span>
            </div>

            <div className="space-y-3 text-xs">
              {/* Task 1: Pending Work Log Approvals */}
              <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
                <div className="flex items-start gap-2.5">
                  <ClipboardCheck
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: kpis.pendingApprovals > 0 ? '#d97706' : '#16a34a' }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">Work Log Approvals</div>
                    <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {kpis.pendingApprovals > 0
                        ? `${kpis.pendingApprovals} entry/entries awaiting supervisor review.`
                        : 'All logged output entries are reviewed.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigate('work-log')}
                      className="mt-2 font-semibold underline-offset-2 hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      {kpis.pendingApprovals > 0 ? 'Review Queue →' : 'Open Work Logs →'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Task 2: Advances & Loans */}
              <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
                <div className="flex items-start gap-2.5">
                  <HandCoins className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">Advances &amp; Loan EMIs</div>
                    <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {fmt(kpis.advancesMinor)} recorded in {activeFy.label}.
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigate('advances')}
                      className="mt-2 font-semibold underline-offset-2 hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      Review Advances →
                    </button>
                  </div>
                </div>
              </div>

              {/* Task 3: FY Status */}
              <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
                <div className="flex items-start gap-2.5">
                  {activeFy.is_current === 0 ? (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">Encrypted Backup &amp; FY</div>
                    <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {activeFy.is_current === 0
                        ? `Viewing archived ${activeFy.label}. Edits trigger impact previews.`
                        : `Active fiscal year ${activeFy.label}. Keep regular .saltrack backups.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => onNavigate('settings')}
                      className="mt-2 font-semibold underline-offset-2 hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      Open Settings →
                    </button>
                  </div>
                </div>
              </div>

              {/* Task 4: Governance / Audit */}
              <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">Audit &amp; Attendance</div>
                    <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {workspace.auditLog.length} immutable audit event(s) logged.
                    </p>
                    <div className="mt-2 flex gap-3">
                      <button
                        type="button"
                        onClick={() => onNavigate('attendance')}
                        className="font-semibold underline-offset-2 hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        Muster →
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('audit')}
                        className="font-semibold underline-offset-2 hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        Audit →
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </aside>
      </div>

      {profileEmployee && (
        <Suspense fallback={null}>
          <EmployeeProfileDrawer
            employee={profileEmployee}
            workspace={workspace}
            company={company}
            onClose={() => setProfileEmployee(null)}
            onPreviewAsEmployee={(emp) => {
              setProfileEmployee(null);
              useAppStore.getState().setEssPreviewEmployeeId(emp.id);
            }}
          />
        </Suspense>
      )}

      {reportBuilderOpen && (
        <Suspense fallback={null}>
          <ReportBuilderModal
            open={reportBuilderOpen}
            onClose={() => setReportBuilderOpen(false)}
            workspace={workspace}
            company={company}
            activeFy={activeFy}
          />
        </Suspense>
      )}
    </div>
  );
}
