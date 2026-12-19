import { Suspense, lazy, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  ClipboardPlus,
  HandCoins,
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
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<WorkMode | 'all'>('all');
  const [dateFrom, setDateFrom] = useState<string>(activeFy.start_date);
  const [dateTo, setDateTo] = useState<string>(activeFy.end_date);
  const [fxMode, setFxMode] = useState<ConsolidationMode>('consolidated');
  const [profileEmployee, setProfileEmployee] = useState<Employee | null>(null);
  const [reportBuilderOpen, setReportBuilderOpen] = useState(false);

  const fmt = (minor: bigint) =>
    formatCurrency(minor, company.base_currency_code, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const weights = useMemo(() => parseWeights(workspace, company.id), [workspace, company.id]);

  const filteredEmployees = useMemo(() => {
    return workspace.employees.filter((emp) => {
      if (emp.status !== 'active') return false;
      if (roleFilter !== 'all' && emp.role_id !== roleFilter) return false;
      if (modeFilter !== 'all' && emp.work_mode !== modeFilter) return false;
      return true;
    });
  }, [workspace.employees, roleFilter, modeFilter]);

  const employeeIdSet = useMemo(() => new Set(filteredEmployees.map((e) => e.id)), [filteredEmployees]);

  const filteredLogs = useMemo(() => {
    return workspace.workLogs.filter((wl) => {
      if (wl.financial_year_id !== activeFy.id) return false;
      if (!employeeIdSet.has(wl.employee_id)) return false;
      if (dateFrom && wl.work_date < dateFrom) return false;
      if (dateTo && wl.work_date > dateTo) return false;
      return true;
    });
  }, [workspace.workLogs, activeFy.id, employeeIdSet, dateFrom, dateTo]);

  const filteredLedger = useMemo(() => {
    return workspace.ledgerEntries.filter((le) => {
      if (le.financial_year_id !== activeFy.id) return false;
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

    return {
      activeStaff: filteredEmployees.length,
      outputValueMinor,
      totalPaidMinor,
      pendingNetDuesMinor: pendingNetDuesMinor > 0n ? pendingNetDuesMinor : 0n,
      advancesMinor,
    };
  }, [
    fxMode,
    consolidatedLogsReport.totalBaseMinor,
    consolidatedLedgerReport.totalBaseMinor,
    filteredEmployees.length,
    filteredLogs,
    filteredLedger,
  ]);

  // Unit analytics: most produced, highest-earning, fastest/easiest (volume per log)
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
    const fastestUnit =
      [...items].sort((a, b) => {
        const avgA = a.logsCount > 0 ? a.qtyScaled / BigInt(a.logsCount) : 0n;
        const avgB = b.logsCount > 0 ? b.qtyScaled / BigInt(b.logsCount) : 0n;
        return avgB > avgA ? 1 : -1;
      })[0] ?? null;

    return { mostProduced, highestEarning, fastestUnit, allUnits: items };
  }, [filteredLogs, workspace.units]);

  // Chart data: Payroll Trend (grouped by YYYY-MM month) strictly with bigint math
  const trendPoints = useMemo<PayrollTrendPoint[]>(() => {
    const bucket = new Map<string, { grossMinor: bigint; paidMinor: bigint; advancesMinor: bigint }>();
    const ensure = (key: string) => {
      let b = bucket.get(key);
      if (!b) {
        b = { grossMinor: 0n, paidMinor: 0n, advancesMinor: 0n };
        bucket.set(key, b);
      }
      return b;
    };

    for (const log of filteredLogs) {
      if ((log.approval_status ?? 'approved') === 'rejected') continue;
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
      ensure(month).grossMinor += amt;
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
        grossFormatted: formatCurrency(v.grossMinor, company.base_currency_code, {
          scale: company.currency_minor_scale,
          locale: company.number_locale,
        }),
        paidFormatted: formatCurrency(v.paidMinor, company.base_currency_code, {
          scale: company.currency_minor_scale,
          locale: company.number_locale,
        }),
        advancesFormatted: formatCurrency(v.advancesMinor, company.base_currency_code, {
          scale: company.currency_minor_scale,
          locale: company.number_locale,
        }),
      }));
  }, [filteredLogs, filteredLedger, fxMode, company.base_currency_code, company.currency_minor_scale, company.number_locale]);

  const unitBarItems = useMemo<UnitBreakdownBarItem[]>(() => {
    return unitAnalytics.allUnits.map((u) => ({
      unitId: u.unitId,
      label: u.name,
      code: u.code,
      qtyScaled: u.qtyScaled,
      qtyFormatted: minorToDecimalString(u.qtyScaled, u.decimals),
      earnedMinor: u.earnedMinor,
      earnedFormatted: formatCurrency(u.earnedMinor, company.base_currency_code, {
        scale: company.currency_minor_scale,
        locale: company.number_locale,
      }),
    }));
  }, [unitAnalytics.allUnits, company.base_currency_code, company.currency_minor_scale, company.number_locale]);

  const staffMixSlices = useMemo(() => {
    const activeCount = workspace.employees.filter((e) => e.is_deleted === 0 && e.status === 'active').length;
    const inactiveCount = workspace.employees.filter((e) => e.is_deleted === 0 && e.status === 'inactive').length;
    const approvedLogs = filteredLogs.filter((l) => (l.approval_status ?? 'approved') === 'approved').length;
    const pendingLogs = filteredLogs.filter((l) => l.approval_status === 'pending').length;
    const rejectedLogs = filteredLogs.filter((l) => l.approval_status === 'rejected').length;
    return [
      { id: 'active', label: 'Active Staff', count: activeCount, color: '#0f766e' },
      { id: 'inactive', label: 'Inactive', count: inactiveCount, color: '#64748b' },
      { id: 'approved', label: 'Approved Logs', count: approvedLogs, color: '#16a34a' },
      { id: 'pending', label: 'Pending Logs', count: pendingLogs, color: '#d97706' },
      { id: 'rejected', label: 'Rejected Logs', count: rejectedLogs, color: '#dc2626' },
    ];
  }, [workspace.employees, filteredLogs]);

  // Performance Points Rankings (configurable weights; pure integer score out of 100)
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

      // Integer component scores 0..100
      const targetScore =
        maxOutputMinor > 0n ? Number((outputMinor * 100n) / maxOutputMinor) : empLogs.length > 0 ? 70 : 0;
      const attendanceScore = Math.min(100, empLogs.length * 25);
      const advanceScore = advancesMinor === 0n ? 100 : outputMinor > 0n && advancesMinor * 2n <= outputMinor ? 75 : 40;
      const joinYear = Number(emp.joined_on.slice(0, 4)) || 2026;
      const tenureScore = Math.min(100, Math.max(40, (2027 - joinYear) * 50));

      const totalWeighted = Math.round(
        (targetScore * weights.target_hit +
          attendanceScore * weights.attendance_consistency +
          advanceScore * weights.advance_discipline +
          tenureScore * weights.tenure_role_weight) /
          100,
      );

      return {
        employee: emp,
        outputMinor,
        logsCount: empLogs.length,
        score: totalWeighted,
      };
    });

    const sortedDesc = [...scored].sort((a, b) => b.score - a.score);
    return {
      top: sortedDesc.slice(0, 3),
      bottom: [...scored].sort((a, b) => a.score - b.score).slice(0, 3),
    };
  }, [filteredEmployees, filteredLogs, filteredLedger, weights]);

  return (
    <div className="space-y-6">
      {/* Filters & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by department or role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium"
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
            className="rounded-lg border px-3 py-1.5 text-xs font-medium"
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
            className="rounded-lg border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          />
          <input
            type="date"
            aria-label="Filter end date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          />
          <select
            aria-label="Currency reporting mode"
            value={fxMode}
            onChange={(e) => setFxMode(e.target.value as ConsolidationMode)}
            className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <option value="consolidated">Consolidated ({company.base_currency_code})</option>
            <option value="native">Native Amounts</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('employees')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <UserPlus className="h-3.5 w-3.5" /> Add Employee
          </button>
          <button
            type="button"
            onClick={() => onNavigate('worklog')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <ClipboardPlus className="h-3.5 w-3.5" /> Log Work
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ledger')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <HandCoins className="h-3.5 w-3.5" /> Advance / Settle
          </button>
          <button
            type="button"
            onClick={() => setReportBuilderOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              color: 'var(--text-primary)',
            }}
          >
            <Table2 className="h-3.5 w-3.5" /> Report Builder
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { label: 'Active Staff', value: String(kpis.activeStaff), icon: Users },
          { label: 'Total Output Value', value: fmt(kpis.outputValueMinor), icon: TrendingUp },
          { label: 'Total Paid', value: fmt(kpis.totalPaidMinor), icon: Wallet },
          { label: 'Pending Net Dues', value: fmt(kpis.pendingNetDuesMinor), icon: BarChart3 },
          { label: 'Outstanding Advances', value: fmt(kpis.advancesMinor), icon: HandCoins },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border p-4"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            >
              <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                <span>{card.label}</span>
                <Icon className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              </div>
              <div className="mt-2 font-mono text-xl font-bold tabular-nums">{card.value}</div>
            </div>
          );
        })}
      </div>

      {/* Interactive Zero-Dependency SVG Analytics Charts */}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <PayrollTrendChart points={trendPoints} granularityLabel={activeFy.label} />
        <UnitOutputBreakdownChart items={unitBarItems} />
        <AttendanceMixDonut
          title="Workforce & Approval Mix"
          subtitle="Staff status & work log review distribution"
          slices={staffMixSlices}
        />
      </div>

      {/* Unit Analytics */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">Unit Output Analytics ({activeFy.label})</h2>
          <button
            type="button"
            onClick={() => onNavigate('worklog')}
            className="inline-flex items-center gap-1 text-xs font-semibold"
            style={{ color: 'var(--accent)' }}
          >
            View Logs <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border p-4" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Most Produced Unit
            </div>
            <div className="mt-1 text-base font-bold">
              {unitAnalytics.mostProduced ? unitAnalytics.mostProduced.name : 'No logs yet'}
            </div>
            {unitAnalytics.mostProduced && (
              <div className="mt-1 font-mono text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {minorToDecimalString(
                  unitAnalytics.mostProduced.qtyScaled,
                  unitAnalytics.mostProduced.decimals,
                )}{' '}
                {unitAnalytics.mostProduced.code}
              </div>
            )}
          </div>

          <div className="rounded-lg border p-4" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Highest-Earning Unit
            </div>
            <div className="mt-1 text-base font-bold">
              {unitAnalytics.highestEarning ? unitAnalytics.highestEarning.name : 'No logs yet'}
            </div>
            {unitAnalytics.highestEarning && (
              <div className="mt-1 font-mono text-xs font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>
                {fmt(unitAnalytics.highestEarning.earnedMinor)}
              </div>
            )}
          </div>

          <div className="rounded-lg border p-4" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
            <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Fastest / Easiest Unit (Avg per Log)
            </div>
            <div className="mt-1 text-base font-bold">
              {unitAnalytics.fastestUnit ? unitAnalytics.fastestUnit.name : 'No logs yet'}
            </div>
            {unitAnalytics.fastestUnit && (
              <div className="mt-1 font-mono text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {minorToDecimalString(
                  unitAnalytics.fastestUnit.qtyScaled / BigInt(unitAnalytics.fastestUnit.logsCount),
                  unitAnalytics.fastestUnit.decimals,
                )}{' '}
                {unitAnalytics.fastestUnit.code} / entry
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Performance Points Leaderboard */}
      <div className="grid gap-4 md:grid-cols-2">
        {[
          { title: 'Top Performers (Performance Points)', list: rankings.top },
          { title: 'Needs Attention (Lowest Points)', list: rankings.bottom },
        ].map((group) => (
          <section
            key={group.title}
            className="rounded-xl border p-5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Award className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                {group.title}
              </h3>
              <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Weights: {weights.target_hit}/{weights.attendance_consistency}/{weights.advance_discipline}/{weights.tenure_role_weight}
              </span>
            </div>

            {group.list.length === 0 ? (
              <p className="mt-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                No active staff match the selected filters.
              </p>
            ) : (
              <ul className="mt-3 divide-y" style={{ borderColor: 'var(--border-color)' }}>
                {group.list.map((entry) => (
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
              </ul>
            )}
          </section>
        ))}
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
