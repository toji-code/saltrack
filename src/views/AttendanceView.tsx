import { useMemo, useState } from 'react';
import { ArrowRight, CalendarCheck2, CheckCheck, Download } from 'lucide-react';
import { resolveEffectiveRate } from '../core/payrollEngine';
import type {
  Company,
  FinancialYear,
  RolePermissions,
  WorkLog,
} from '../core/types';
import { hasPermission } from '../security/rbac';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';
import type { NavRoute } from '../store/useAppStore';
import {
  buildMusterRollCsv,
  downloadTextFile,
  type MusterStatus,
} from '../utils/export';

interface AttendanceViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  activeRole: RolePermissions | null;
  actorUserId: string;
  onNavigate: (route: NavRoute) => void;
  onRefresh: () => Promise<void>;
}

const CYCLE_ORDER: MusterStatus[] = ['P', '½', '¼', 'HRS', 'OT', 'A'];

function getDatesInRange(startIso: string, endIso: string, maxDays = 14): string[] {
  const result: string[] = [];
  const start = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return [new Date().toISOString().slice(0, 10)];
  }
  const cur = new Date(start);
  while (cur <= end && result.length < maxDays) {
    result.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return result;
}

export function AttendanceView({
  workspace,
  company,
  activeFy,
  activeRole,
  actorUserId,
  onNavigate,
  onRefresh,
}: AttendanceViewProps) {
  const canLogWork = hasPermission(activeRole, 'logWork');

  const todayIso = new Date().toISOString().slice(0, 10);
  const defaultStart = (() => {
    const d = new Date(`${todayIso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 6);
    return d.toISOString().slice(0, 10);
  })();

  const [dateFrom, setDateFrom] = useState(defaultStart);
  const [dateTo, setDateTo] = useState(todayIso);
  const [roleFilter, setRoleFilter] = useState('all');
  const [bulkDate, setBulkDate] = useState(todayIso);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dates = useMemo(() => getDatesInRange(dateFrom, dateTo, 14), [dateFrom, dateTo]);

  const roleMap = useMemo(
    () => new Map(workspace.rolesPermissions.map((r) => [r.id, r.name])),
    [workspace.rolesPermissions],
  );

  const activeEmployees = useMemo(() => {
    return workspace.employees.filter((e) => {
      if (e.is_deleted === 1 || e.status !== 'active') return false;
      if (roleFilter !== 'all' && e.role_id !== roleFilter) return false;
      return true;
    });
  }, [workspace.employees, roleFilter]);

  const attendanceUnitId = useMemo(() => {
    return (
      workspace.units.find((u) => u.is_deleted === 0 && u.category === 'shift')?.id ??
      workspace.units.find((u) => u.is_deleted === 0)?.id ??
      'unit-shift'
    );
  }, [workspace.units]);

  // Build Employee x Date matrix from real work_logs
  const matrix = useMemo(() => {
    const map = new Map<string, MusterStatus>();
    for (const log of workspace.workLogs) {
      if (log.is_deleted === 1 || log.financial_year_id !== activeFy.id) continue;
      const key = `${log.employee_id}:${log.work_date}`;
      const existing = map.get(key);
      if (log.entry_type === 'overtime') {
        map.set(key, 'OT');
      } else if (log.entry_type === 'hourly') {
        if (existing !== 'OT') map.set(key, 'HRS');
      } else if (log.entry_type === 'attendance' && log.quantity_scaled === '25') {
        if (existing !== 'OT' && existing !== 'HRS') map.set(key, '¼');
      } else if (log.entry_type === 'attendance' && log.quantity_scaled === '50') {
        if (existing !== 'OT' && existing !== 'HRS') map.set(key, '½');
      } else if (log.entry_type === 'attendance' && log.quantity_scaled === '0') {
        if (!existing) map.set(key, 'A');
      } else {
        if (!existing || existing === 'A') map.set(key, 'P');
      }
    }
    return map;
  }, [workspace.workLogs, activeFy.id]);

  const writeAttendanceMark = async (employeeId: string, workDate: string, nextStatus: MusterStatus) => {
    const emp = workspace.employees.find((e) => e.id === employeeId);
    if (!emp) return;
    const adapter = getStorageAdapter();
    const rateCard = resolveEffectiveRate({
      rateCards: workspace.rateCards,
      unitId: attendanceUnitId,
      employeeId: emp.id,
      roleId: emp.role_id,
      asOfDate: workDate,
    });
    const now = new Date().toISOString();
    const qty =
      nextStatus === 'P'
        ? '100'
        : nextStatus === '½'
          ? '50'
          : nextStatus === '¼'
            ? '25'
            : nextStatus === 'HRS'
              ? '800'
              : nextStatus === 'OT'
                ? '150'
                : '0';
    const entryType: WorkLog['entry_type'] =
      nextStatus === 'OT' ? 'overtime' : nextStatus === 'HRS' ? 'hourly' : 'attendance';
    const existingLog = workspace.workLogs.find(
      (w) =>
        w.is_deleted === 0 &&
        w.employee_id === employeeId &&
        w.work_date === workDate &&
        (w.entry_type === 'attendance' || w.entry_type === 'overtime'),
    );
    const record: WorkLog = {
      id: existingLog?.id ?? makeEntityId('wl'),
      company_id: company.id,
      financial_year_id: activeFy.id,
      pay_cycle_id: existingLog?.pay_cycle_id ?? workspace.payCycles[0]?.id ?? 'cycle-default',
      employee_id: emp.id,
      unit_id: existingLog?.unit_id ?? attendanceUnitId,
      work_date: workDate,
      entry_type: entryType,
      quantity_scaled: qty,
      applied_rate_card_id: rateCard?.id ?? 'rc-manual',
      applied_rate_minor: rateCard?.rate_minor ?? '0',
      currency_code: emp.currency_code,
      exchange_rate_e6: '1000000',
      computed_amount_minor: existingLog?.computed_amount_minor ?? '0',
      approval_status: 'approved',
      is_deleted: 0,
      notes: `Marked ${nextStatus} via Attendance & Shifts`,
      created_by: actorUserId,
      created_at: existingLog?.created_at ?? now,
      updated_at: now,
    };
    await adapter.workLogs.upsert(record);
  };

  const handleCellClick = async (employeeId: string, workDate: string) => {
    if (!canLogWork || busy) return;
    const current = matrix.get(`${employeeId}:${workDate}`) ?? 'A';
    const next = CYCLE_ORDER[(CYCLE_ORDER.indexOf(current) + 1) % CYCLE_ORDER.length]!;
    setBusy(true);
    try {
      await writeAttendanceMark(employeeId, workDate, next);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleBulkMark = async (status: MusterStatus) => {
    if (!canLogWork || activeEmployees.length === 0 || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      for (const emp of activeEmployees) {
        await writeAttendanceMark(emp.id, bulkDate, status);
      }
      setFeedback(`Marked ${activeEmployees.length} employee(s) as ${status} for ${bulkDate}.`);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleExportMuster = () => {
    const csv = buildMusterRollCsv({
      dates,
      employees: activeEmployees.map((emp) => {
        const days: Record<string, MusterStatus> = {};
        for (const d of dates) {
          days[d] = matrix.get(`${emp.id}:${d}`) ?? 'A';
        }
        return {
          employeeCode: emp.employee_code,
          employeeName: emp.full_name,
          department: roleMap.get(emp.role_id) ?? 'Staff',
          days,
        };
      }),
      includeDisclaimer: true,
    });
    downloadTextFile(`saltrack-muster-${dateFrom}-to-${dateTo}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
  };

  const badgeStyle = (status: MusterStatus) => {
    if (status === 'P') return { backgroundColor: '#dcfce7', color: '#166534' };
    if (status === '½') return { backgroundColor: '#fef3c7', color: '#92400e' };
    if (status === '¼') return { backgroundColor: '#ffedd5', color: '#9a3412' };
    if (status === 'HRS') return { backgroundColor: '#e0e7ff', color: '#3730a3' };
    if (status === 'OT') return { backgroundColor: '#dbeafe', color: '#1e40af' };
    return { backgroundColor: '#fee2e2', color: '#991b1b' };
  };

  return (
    <div className="space-y-5">
      {/* Contextual Header & Deep Links */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Click any cell to cycle <strong>P → ½ → ¼ → HRS → OT → A</strong>. Showing up to 14 days per view.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportMuster}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Download className="h-3.5 w-3.5" /> Export Muster CSV
          </button>
          <button
            type="button"
            onClick={() => onNavigate('payroll')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            Payroll &amp; Cycles <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Filters & Quick Bulk Mark Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Muster start date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg border px-2.5 py-1.5"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <span>to</span>
          <input
            type="date"
            aria-label="Muster end date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border px-2.5 py-1.5"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <select
            aria-label="Filter by department"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-lg border px-2.5 py-1.5"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <option value="all">All Roles / Depts</option>
            {workspace.rolesPermissions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CalendarCheck2 className="h-4 w-4" style={{ color: 'var(--accent)' }} />
          <input
            type="date"
            aria-label="Bulk mark date"
            value={bulkDate}
            onChange={(e) => setBulkDate(e.target.value)}
            className="rounded-lg border px-2 py-1"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          {(['P', '½', '¼', 'HRS', 'A'] as MusterStatus[]).map((st) => (
            <button
              key={st}
              type="button"
              disabled={!canLogWork || busy}
              onClick={() => handleBulkMark(st)}
              className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-bold disabled:opacity-50"
              style={badgeStyle(st)}
            >
              <CheckCheck className="h-3 w-3" /> All {st}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className="rounded-lg border px-4 py-2 text-xs font-semibold"
          style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
        >
          {feedback}
        </div>
      )}

      {/* Muster Matrix */}
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <tr>
              <th className="sticky left-0 z-10 px-3 py-2.5 font-bold" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                Employee
              </th>
              {dates.map((d) => (
                <th key={d} className="px-2 py-2.5 text-center font-mono font-semibold">
                  {d.slice(5)}
                </th>
              ))}
              <th className="px-2 py-2.5 text-center font-bold">P</th>
              <th className="px-2 py-2.5 text-center font-bold">OT</th>
            </tr>
          </thead>
          <tbody>
            {activeEmployees.map((emp) => {
              let pCount = 0;
              let otCount = 0;
              return (
                <tr key={emp.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td
                    className="sticky left-0 z-10 px-3 py-2 font-semibold"
                    style={{ backgroundColor: 'var(--bg-surface)' }}
                  >
                    <div>{emp.full_name}</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      {emp.employee_code} · {roleMap.get(emp.role_id) ?? 'Staff'}
                    </div>
                  </td>
                  {dates.map((d) => {
                    const st = matrix.get(`${emp.id}:${d}`) ?? 'A';
                    if (st === 'P') pCount += 1;
                    if (st === 'OT') otCount += 1;
                    return (
                      <td key={d} className="px-1 py-1.5 text-center">
                        <button
                          type="button"
                          disabled={!canLogWork || busy}
                          onClick={() => handleCellClick(emp.id, d)}
                          title={`${emp.full_name} on ${d}: ${st} (click to cycle)`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md font-bold transition-opacity hover:opacity-80 disabled:cursor-default"
                          style={badgeStyle(st)}
                        >
                          {st}
                        </button>
                      </td>
                    );
                  })}
                  <td className="px-2 py-2 text-center font-mono font-bold tabular-nums">{pCount}</td>
                  <td className="px-2 py-2 text-center font-mono font-bold tabular-nums">{otCount}</td>
                </tr>
              );
            })}
            {activeEmployees.length === 0 && (
              <tr>
                <td colSpan={dates.length + 3} className="py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  No active employees match the current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
