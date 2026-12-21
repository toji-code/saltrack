import { useMemo, useState } from 'react';
import { ArrowRight, Calculator, Plus, Ruler, Tag, Users } from 'lucide-react';
import {
  deserializeMinor,
  formatCurrency,
  minorToDecimalString,
  parseDecimalToMinor,
} from '../core/money';
import { computeItemUsageByEmployee } from '../core/interconnectedBalance';
import { resolveEffectiveRate } from '../core/payrollEngine';
import type {
  Company,
  FinancialYear,
  RateCard,
  RateScopeLevel,
  RolePermissions,
  Unit,
  UnitCategory,
} from '../core/types';
import { hasPermission } from '../security/rbac';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';
import type { NavRoute } from '../store/useAppStore';

interface RatesUnitsViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  activeRole: RolePermissions | null;
  onNavigate: (route: NavRoute) => void;
  onRefresh: () => Promise<void>;
}

const UNIT_CATEGORIES: readonly UnitCategory[] = [
  'piece',
  'weight',
  'length',
  'time',
  'milestone',
  'shift',
];

export function RatesUnitsView({
  workspace,
  company,
  activeFy,
  activeRole,
  onNavigate,
  onRefresh,
}: RatesUnitsViewProps) {
  const canEditRates = hasPermission(activeRole, 'editRates');

  // Unit form
  const [unitCode, setUnitCode] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitCategory, setUnitCategory] = useState<UnitCategory>('piece');
  const [unitDecimals, setUnitDecimals] = useState<number>(0);

  // Rate card form
  const [rcUnitId, setRcUnitId] = useState(workspace.units[0]?.id ?? '');
  const [rcScope, setRcScope] = useState<RateScopeLevel>('global');
  const [rcEmployeeId, setRcEmployeeId] = useState('');
  const [rcRoleId, setRcRoleId] = useState('');
  const [rcRateInput, setRcRateInput] = useState('10.00');
  const [rcEffectiveFrom, setRcEffectiveFrom] = useState(activeFy.start_date);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Live Rate Precedence Tester
  const [testEmpId, setTestEmpId] = useState(workspace.employees[0]?.id ?? '');
  const [testUnitId, setTestUnitId] = useState(workspace.units[0]?.id ?? '');
  const [testDate, setTestDate] = useState(new Date().toISOString().slice(0, 10));

  const roleMap = useMemo(
    () => new Map(workspace.rolesPermissions.map((r) => [r.id, r.name])),
    [workspace.rolesPermissions],
  );
  const unitMap = useMemo(() => new Map(workspace.units.map((u) => [u.id, u])), [workspace.units]);
  const empMap = useMemo(() => new Map(workspace.employees.map((e) => [e.id, e])), [workspace.employees]);

  const fmt = (minor: bigint, currency = company.base_currency_code) =>
    formatCurrency(minor, currency, {
      scale: company.currency_minor_scale,
      locale: company.number_locale,
    });

  const testerResult = useMemo(() => {
    const emp = empMap.get(testEmpId);
    if (!emp || !testUnitId) return null;
    const card = resolveEffectiveRate({
      rateCards: workspace.rateCards,
      unitId: testUnitId,
      employeeId: emp.id,
      roleId: emp.role_id,
      asOfDate: testDate,
    });
    return { employee: emp, card };
  }, [empMap, testEmpId, testUnitId, testDate, workspace.rateCards]);

  const itemUsageRows = useMemo(() => {
    const unitId = testUnitId || workspace.units[0]?.id;
    if (!unitId) return [];
    return computeItemUsageByEmployee(workspace, unitId, activeFy.id);
  }, [workspace, testUnitId, activeFy.id]);
  const selectedUsageUnit = unitMap.get(testUnitId || workspace.units[0]?.id || '');

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!canEditRates) {
      setError('Your role does not have permission to edit units or rates.');
      return;
    }
    const code = unitCode.trim().toUpperCase();
    const name = unitName.trim();
    if (!code || !name) {
      setError('Unit code and name are required.');
      return;
    }
    const now = new Date().toISOString();
    const newUnit: Unit = {
      id: makeEntityId('unit'),
      company_id: company.id,
      code,
      name,
      category: unitCategory,
      decimal_places: unitDecimals,
      is_active: 1,
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    };
    await getStorageAdapter().units.upsert(newUnit);
    setUnitCode('');
    setUnitName('');
    setRcUnitId(newUnit.id);
    setTestUnitId(newUnit.id);
    setFeedback(`Created unit ${newUnit.code} (${newUnit.name}).`);
    await onRefresh();
  };

  const handleCreateRateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!canEditRates) {
      setError('Your role does not have permission to edit rate cards.');
      return;
    }
    if (!rcUnitId) {
      setError('Select a unit first.');
      return;
    }
    if (rcScope === 'employee' && !rcEmployeeId) {
      setError('Select an employee for an employee-specific rate.');
      return;
    }
    if (rcScope === 'role' && !rcRoleId) {
      setError('Select a role/department for a role-level rate.');
      return;
    }
    let rateMinor: bigint;
    try {
      rateMinor = parseDecimalToMinor(rcRateInput, company.currency_minor_scale);
      if (rateMinor < 0n) throw new Error('negative');
    } catch {
      setError('Enter a valid non-negative rate amount.');
      return;
    }

    const now = new Date().toISOString();
    const card: RateCard = {
      id: makeEntityId('rc'),
      company_id: company.id,
      unit_id: rcUnitId,
      scope_level: rcScope,
      employee_id: rcScope === 'employee' ? rcEmployeeId : null,
      role_id: rcScope === 'role' ? rcRoleId : null,
      rate_minor: rateMinor.toString(10),
      currency_code: company.base_currency_code,
      effective_from: rcEffectiveFrom,
      effective_to: null,
      overtime_multiplier_e2: 150,
      bonus_tiers_json: null,
      is_deleted: 0,
      created_by: 'usr-owner',
      created_at: now,
      updated_at: now,
    };
    await getStorageAdapter().rateCards.upsert(card);
    setFeedback(
      `Added ${rcScope} rate (${fmt(rateMinor)}) effective from ${rcEffectiveFrom}. Historical entries stay unchanged.`,
    );
    await onRefresh();
  };

  const sortedRateCards = useMemo(() => {
    return [...workspace.rateCards]
      .filter((r) => r.is_deleted === 0)
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from));
  }, [workspace.rateCards]);

  return (
    <div className="space-y-6">
      {/* Contextual Header & Cross-Page Deep Links */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Manage custom output units, decimal rules, and effective-dated rates. Hierarchy:{' '}
            <strong>Employee &gt; Role &gt; Global Default</strong>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('employees')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Users className="h-3.5 w-3.5" /> Employees
          </button>
          <button
            type="button"
            onClick={() => onNavigate('work-log')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            Log Work <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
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

      {/* Live Rate Precedence Tester */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="mb-3 flex items-center gap-2">
          <Calculator className="h-4 w-4" style={{ color: 'var(--accent)' }} />
          <h2 className="text-sm font-bold">Live Rate Precedence Tester</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <select
            aria-label="Test employee"
            value={testEmpId}
            onChange={(e) => setTestEmpId(e.target.value)}
            className="rounded-lg border px-3 py-2 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            {workspace.employees
              .filter((e) => e.is_deleted === 0)
              .map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.full_name} ({roleMap.get(emp.role_id) ?? 'Role'})
                </option>
              ))}
          </select>
          <select
            aria-label="Test unit"
            value={testUnitId}
            onChange={(e) => setTestUnitId(e.target.value)}
            className="rounded-lg border px-3 py-2 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            {workspace.units
              .filter((u) => u.is_deleted === 0)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code} — {u.name}
                </option>
              ))}
          </select>
          <input
            type="date"
            aria-label="Test effective date"
            value={testDate}
            onChange={(e) => setTestDate(e.target.value)}
            className="rounded-lg border px-3 py-2 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <div
            className="flex flex-col justify-center rounded-lg border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
          >
            {testerResult?.card ? (
              <>
                <span className="font-mono text-sm font-extrabold tabular-nums">
                  {fmt(deserializeMinor(testerResult.card.rate_minor), testerResult.card.currency_code)}
                </span>
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Winner: <strong className="uppercase">{testerResult.card.scope_level}</strong> (from{' '}
                  {testerResult.card.effective_from})
                </span>
              </>
            ) : (
              <span style={{ color: 'var(--text-secondary)' }}>No matching rate card</span>
            )}
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Units Manager */}
        <section
          className="rounded-xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
            <Ruler className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            Custom Units ({workspace.units.filter((u) => u.is_deleted === 0).length})
          </h2>

          <form onSubmit={handleCreateUnit} className="mb-4 grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Code (e.g. PCS, KG, HRS)"
              value={unitCode}
              onChange={(e) => setUnitCode(e.target.value)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
            <input
              type="text"
              placeholder="Unit Name (e.g. Pieces)"
              value={unitName}
              onChange={(e) => setUnitName(e.target.value)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
            <select
              value={unitCategory}
              onChange={(e) => setUnitCategory(e.target.value as UnitCategory)}
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              {UNIT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  Category: {c}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <select
                value={unitDecimals}
                onChange={(e) => setUnitDecimals(Number(e.target.value))}
                className="flex-1 rounded-lg border px-2 py-1.5 text-xs"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <option value={0}>0 decimals (pcs)</option>
                <option value={2}>2 decimals (hrs)</option>
                <option value={3}>3 decimals (kg/m)</option>
              </select>
              <button
                type="submit"
                disabled={!canEditRates}
                className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          </form>

          <ul className="divide-y text-xs" style={{ borderColor: 'var(--border-color)' }}>
            {workspace.units
              .filter((u) => u.is_deleted === 0)
              .map((u) => (
                <li key={u.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-mono font-bold">{u.code}</span> · {u.name}
                  </div>
                  <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    {u.category} · {u.decimal_places}dp
                  </span>
                </li>
              ))}
          </ul>
        </section>

        {/* Rate Card Manager */}
        <section
          className="rounded-xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
            <Tag className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            Add Effective-Dated Rate Card
          </h2>

          <form onSubmit={handleCreateRateCard} className="space-y-2.5 text-xs">
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                value={rcUnitId}
                onChange={(e) => setRcUnitId(e.target.value)}
                className="rounded-lg border px-3 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                {workspace.units
                  .filter((u) => u.is_deleted === 0)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
                  ))}
              </select>
              <select
                value={rcScope}
                onChange={(e) => setRcScope(e.target.value as RateScopeLevel)}
                className="rounded-lg border px-3 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <option value="global">Scope: Global Default</option>
                <option value="role">Scope: Role / Department</option>
                <option value="employee">Scope: Employee-Specific</option>
              </select>
            </div>

            {rcScope === 'employee' && (
              <select
                value={rcEmployeeId}
                onChange={(e) => setRcEmployeeId(e.target.value)}
                className="w-full rounded-lg border px-3 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <option value="">Select Employee...</option>
                {workspace.employees
                  .filter((e) => e.is_deleted === 0)
                  .map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.full_name} ({emp.employee_code})
                    </option>
                  ))}
              </select>
            )}

            {rcScope === 'role' && (
              <select
                value={rcRoleId}
                onChange={(e) => setRcRoleId(e.target.value)}
                className="w-full rounded-lg border px-3 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              >
                <option value="">Select Role / Department...</option>
                {workspace.rolesPermissions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}

            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                inputMode="decimal"
                placeholder={`Rate (${company.base_currency_code})`}
                value={rcRateInput}
                onChange={(e) => setRcRateInput(e.target.value)}
                className="rounded-lg border px-3 py-1.5 font-mono"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              />
              <input
                type="date"
                value={rcEffectiveFrom}
                onChange={(e) => setRcEffectiveFrom(e.target.value)}
                className="rounded-lg border px-3 py-1.5"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              />
            </div>

            <button
              type="submit"
              disabled={!canEditRates}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2 font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              <Plus className="h-3.5 w-3.5" /> Save Effective-Dated Rate
            </button>
          </form>
        </section>
      </div>

      {/* Used By Employees / Item Usage Ledger */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">
            Used By Employees — {selectedUsageUnit ? `${selectedUsageUnit.code} (${selectedUsageUnit.name})` : 'Select Item'}
          </h2>
          <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Synced live from Work Done entries in {activeFy.label}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-3 py-2 font-bold">Employee</th>
                <th className="px-3 py-2 text-right font-bold">Entries</th>
                <th className="px-3 py-2 text-right font-bold">Qty Produced</th>
                <th className="px-3 py-2 text-right font-bold">Approved Value</th>
              </tr>
            </thead>
            <tbody>
              {itemUsageRows.map((row) => (
                <tr key={row.employeeId} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2 font-semibold">
                    {row.employeeName}{' '}
                    <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      ({row.employeeCode})
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{row.logCount}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {minorToDecimalString(row.qtyScaled, selectedUsageUnit?.decimal_places ?? 0)}{' '}
                    {selectedUsageUnit?.code ?? ''}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                    {fmt(row.amountMinor)}
                  </td>
                </tr>
              ))}
              {itemUsageRows.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
                    No Work Done entries recorded for this item in {activeFy.label}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* All Rate Cards History Table */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <h2 className="mb-3 text-sm font-bold">Active &amp; Historical Rate Cards ({sortedRateCards.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-3 py-2 font-bold">Unit</th>
                <th className="px-3 py-2 font-bold">Scope</th>
                <th className="px-3 py-2 font-bold">Applies To</th>
                <th className="px-3 py-2 font-bold">Effective From</th>
                <th className="px-3 py-2 text-right font-bold">Rate</th>
              </tr>
            </thead>
            <tbody>
              {sortedRateCards.map((card) => {
                const unit = unitMap.get(card.unit_id);
                const target =
                  card.scope_level === 'employee'
                    ? empMap.get(card.employee_id ?? '')?.full_name ?? card.employee_id
                    : card.scope_level === 'role'
                      ? roleMap.get(card.role_id ?? '') ?? card.role_id
                      : 'All Staff (Default)';
                return (
                  <tr key={card.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                    <td className="px-3 py-2 font-semibold">{unit ? `${unit.code} (${unit.name})` : card.unit_id}</td>
                    <td className="px-3 py-2">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--text-primary)' }}
                      >
                        {card.scope_level}
                      </span>
                    </td>
                    <td className="px-3 py-2">{target}</td>
                    <td className="px-3 py-2 font-mono">{card.effective_from}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                      {fmt(deserializeMinor(card.rate_minor), card.currency_code)}
                    </td>
                  </tr>
                );
              })}
              {sortedRateCards.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
                    No rate cards configured yet.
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
