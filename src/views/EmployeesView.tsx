import { Suspense, lazy, useMemo, useState } from 'react';
import { Archive, Plus, RefreshCw, Search, Tag, Upload, Users, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

const CsvImportModal = lazy(() =>
  import('../components/CsvImportModal').then((m) => ({ default: m.CsvImportModal })),
);
const EmployeeProfileDrawer = lazy(() =>
  import('../components/EmployeeProfileDrawer').then((m) => ({ default: m.EmployeeProfileDrawer })),
);
import {
  deserializeMinor,
  formatCurrency,
  minorToDecimalString,
  parseDecimalToMinor,
} from '../core/money';
import type {
  Company,
  Employee,
  EmployeeStatus,
  FinancialYear,
  RolePermissions,
  WorkMode,
} from '../core/types';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';

interface EmployeesViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  activeRole: RolePermissions | null;
  actorUserId: string;
  onRefresh: () => Promise<void>;
}

const WORK_MODES: readonly WorkMode[] = [
  'unit',
  'task',
  'target',
  'hourly',
  'attendance',
  'fixed',
  'hybrid',
];

export function EmployeesView({
  workspace,
  company,
  activeFy,
  actorUserId,
  onRefresh,
}: EmployeesViewProps) {
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [profileEmployee, setProfileEmployee] = useState<Employee | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | EmployeeStatus>('active');
  const [modeFilter, setModeFilter] = useState<'all' | WorkMode>('all');

  // Employee modal state
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [empCode, setEmpCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empKyc, setEmpKyc] = useState('');
  const [empNotes, setEmpNotes] = useState('');
  const [empRoleId, setEmpRoleId] = useState(workspace.rolesPermissions[0]?.id ?? '');
  const [empMode, setEmpMode] = useState<WorkMode>('unit');
  const [empBaseSalary, setEmpBaseSalary] = useState('0');
  const [empCurrency, setEmpCurrency] = useState(company.base_currency_code);
  const [empJoinedOn, setEmpJoinedOn] = useState('2026-04-01');
  const [empExitedOn, setEmpExitedOn] = useState('');
  const [empError, setEmpError] = useState<string | null>(null);

  const roleMap = useMemo(
    () => new Map(workspace.rolesPermissions.map((r) => [r.id, r.name])),
    [workspace.rolesPermissions],
  );

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.employees.filter((emp) => {
      if (statusFilter !== 'all' && emp.status !== statusFilter) return false;
      if (modeFilter !== 'all' && emp.work_mode !== modeFilter) return false;
      if (
        q &&
        !emp.full_name.toLowerCase().includes(q) &&
        !emp.employee_code.toLowerCase().includes(q) &&
        !(emp.phone ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [workspace.employees, search, statusFilter, modeFilter]);

  const duplicateWarning = useMemo(() => {
    if (!empModalOpen) return null;
    const code = empCode.trim().toLowerCase();
    const phone = empPhone.trim();
    const dupCode = code
      ? workspace.employees.find(
          (e) => e.id !== editingEmp?.id && e.employee_code.toLowerCase() === code,
        )
      : undefined;
    const dupPhone = phone
      ? workspace.employees.find((e) => e.id !== editingEmp?.id && (e.phone ?? '') === phone)
      : undefined;
    if (dupCode) return `Warning: Employee code "${empCode}" is already used by ${dupCode.full_name}.`;
    if (dupPhone) return `Warning: Phone "${empPhone}" is already used by ${dupPhone.full_name}.`;
    return null;
  }, [empModalOpen, empCode, empPhone, editingEmp, workspace.employees]);

  const openAddEmployee = () => {
    setEditingEmp(null);
    setEmpCode(`EMP-${String(workspace.employees.length + 1).padStart(3, '0')}`);
    setEmpName('');
    setEmpPhone('');
    setEmpKyc('');
    setEmpNotes('');
    setEmpRoleId(workspace.rolesPermissions[1]?.id ?? workspace.rolesPermissions[0]?.id ?? '');
    setEmpMode('unit');
    setEmpBaseSalary('0.00');
    setEmpCurrency(company.base_currency_code);
    setEmpJoinedOn(new Date().toISOString().slice(0, 10));
    setEmpExitedOn('');
    setEmpError(null);
    setEmpModalOpen(true);
  };

  const openEditEmployee = (emp: Employee) => {
    setEditingEmp(emp);
    setEmpCode(emp.employee_code);
    setEmpName(emp.full_name);
    setEmpPhone(emp.phone ?? '');
    setEmpKyc(emp.kyc_id_ref ?? '');
    setEmpNotes(emp.notes ?? '');
    setEmpRoleId(emp.role_id);
    setEmpMode(emp.work_mode);
    setEmpBaseSalary(minorToDecimalString(deserializeMinor(emp.base_salary_minor), company.currency_minor_scale));
    setEmpCurrency(emp.currency_code);
    setEmpJoinedOn(emp.joined_on);
    setEmpExitedOn(emp.exited_on ?? '');
    setEmpError(null);
    setEmpModalOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmpError(null);
    if (!empName.trim() || !empCode.trim()) {
      setEmpError('Employee name and code are required.');
      return;
    }

    let baseMinor = '0';
    try {
      baseMinor = parseDecimalToMinor(empBaseSalary || '0', company.currency_minor_scale).toString(10);
    } catch {
      setEmpError('Base salary must be a valid decimal number.');
      return;
    }

    const now = new Date().toISOString();
    const record: Employee = {
      id: editingEmp?.id ?? makeEntityId('emp'),
      company_id: company.id,
      role_id: empRoleId || workspace.rolesPermissions[0]?.id || 'role-default',
      employee_code: empCode.trim(),
      full_name: empName.trim(),
      phone: empPhone.trim() || null,
      kyc_id_ref: empKyc.trim() || null,
      work_mode: empMode,
      pay_cycle_override: editingEmp?.pay_cycle_override ?? null,
      currency_code: empCurrency.toUpperCase(),
      base_salary_minor: baseMinor,
      joined_on: empJoinedOn,
      exited_on: empExitedOn || null,
      status: editingEmp?.status ?? 'active',
      notes: empNotes.trim() || null,
      is_deleted: 0,
      created_at: editingEmp?.created_at ?? now,
      updated_at: now,
    };

    const adapter = getStorageAdapter();
    await adapter.employees.upsert(record);
    await adapter.auditLog.append({
      id: makeEntityId('aud'),
      company_id: company.id,
      user_id: workspace.users[0]?.id ?? 'usr-owner',
      timestamp: now,
      entity_type: 'employees',
      entity_id: record.id,
      action: editingEmp ? 'update' : 'create',
      field_name: 'employee',
      old_value: editingEmp ? editingEmp.full_name : null,
      new_value: record.full_name,
      reason: null,
      is_past_fy_edit: 0,
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    });

    setEmpModalOpen(false);
    await onRefresh();
  };

  const handleToggleArchive = async (emp: Employee) => {
    const nextStatus: EmployeeStatus = emp.status === 'active' ? 'inactive' : 'active';
    const now = new Date().toISOString();
    const adapter = getStorageAdapter();
    await adapter.employees.upsert({
      ...emp,
      status: nextStatus,
      updated_at: now,
    });
    await adapter.auditLog.append({
      id: makeEntityId('aud'),
      company_id: company.id,
      user_id: workspace.users[0]?.id ?? 'usr-owner',
      timestamp: now,
      entity_type: 'employees',
      entity_id: emp.id,
      action: 'update',
      field_name: 'status',
      old_value: emp.status,
      new_value: nextStatus,
      reason: nextStatus === 'inactive' ? 'Soft-archived employee (history retained)' : 'Reactivated employee',
      is_past_fy_edit: 0,
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    });
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      {/* Contextual Directory Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          <Users className="h-4 w-4" style={{ color: 'var(--accent)' }} />
          <span>{workspace.employees.length} total employee record(s) · Rates live on the dedicated Rates &amp; Units page</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => useAppStore.getState().setActiveRoute('rates')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Tag className="h-3.5 w-3.5" /> Manage Rates →
          </button>
          <button
            type="button"
            onClick={() => setCsvModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <Upload className="h-3.5 w-3.5" /> Import CSV
          </button>
          <button
            type="button"
            onClick={openAddEmployee}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Plus className="h-4 w-4" /> Add Employee
          </button>
        </div>
      </div>

      <section
          className="rounded-xl border"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          {/* Search & Filters */}
          <div className="flex flex-wrap items-center gap-2 border-b p-4" style={{ borderColor: 'var(--border-color)' }}>
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, code, or phone..."
                className="w-full rounded-lg border py-1.5 pl-8 pr-3 text-sm"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              />
            </div>

            <select
              aria-label="Filter status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | EmployeeStatus)}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="active">Active Only</option>
              <option value="inactive">Archived / Inactive</option>
              <option value="all">All Status</option>
            </select>

            <select
              aria-label="Filter work mode"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as 'all' | WorkMode)}
              className="rounded-lg border px-3 py-1.5 text-xs font-medium"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="all">All Work Modes</option>
              {WORK_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => useAppStore.getState().setActiveRoute('rates')}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
            >
              <Tag className="h-3.5 w-3.5" /> Edit Rates →
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr>
                  <th className="px-4 py-2.5 text-xs font-semibold">Code</th>
                  <th className="px-4 py-2.5 text-xs font-semibold">Employee</th>
                  <th className="px-4 py-2.5 text-xs font-semibold">Role / Dept</th>
                  <th className="px-4 py-2.5 text-xs font-semibold">Work Mode</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold">Base Salary</th>
                  <th className="px-4 py-2.5 text-xs font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold">{emp.employee_code}</td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => setProfileEmployee(emp)}
                        className="text-left font-semibold underline-offset-2 hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        {emp.full_name}
                      </button>
                      {emp.phone && (
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {emp.phone}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs">{roleMap.get(emp.role_id) ?? '—'}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-xs font-semibold capitalize"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--text-primary)' }}
                      >
                        {emp.work_mode}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                      {formatCurrency(deserializeMinor(emp.base_salary_minor), emp.currency_code, {
                        scale: company.currency_minor_scale,
                        locale: company.number_locale,
                      })}
                    </td>
                    <td className="px-4 py-2.5 text-xs capitalize">{emp.status}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditEmployee(emp)}
                          className="rounded border px-2 py-1 text-xs font-medium"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleArchive(emp)}
                          title={emp.status === 'active' ? 'Soft-archive employee' : 'Reactivate employee'}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          {emp.status === 'active' ? (
                            <>
                              <Archive className="h-3 w-3" /> Archive
                            </>
                          ) : (
                            <>
                              <RefreshCw className="h-3 w-3" /> Restore
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                      No employees match the current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

      {/* Add / Edit Employee Modal */}
      {empModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handleSaveEmployee}
            className="w-full max-w-xl rounded-xl border p-6 shadow-xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">
                {editingEmp ? 'Edit Employee' : 'Add Employee'}
              </h2>
              <button type="button" onClick={() => setEmpModalOpen(false)} aria-label="Close modal">
                <X className="h-5 w-5" />
              </button>
            </div>

            {duplicateWarning && (
              <p
                className="mt-3 rounded-lg border px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--warning-bg)',
                  borderColor: 'var(--warning-border)',
                  color: 'var(--warning-text)',
                }}
              >
                {duplicateWarning}
              </p>
            )}
            {empError && (
              <p className="mt-3 text-xs font-semibold text-red-500">{empError}</p>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold">Employee Code *</label>
                <input
                  type="text"
                  value={empCode}
                  onChange={(e) => setEmpCode(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Full Name *</label>
                <input
                  type="text"
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Phone (for wa.me slips)</label>
                <input
                  type="text"
                  value={empPhone}
                  onChange={(e) => setEmpPhone(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">KYC / ID Reference</label>
                <input
                  type="text"
                  value={empKyc}
                  onChange={(e) => setEmpKyc(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Role / Department</label>
                <select
                  value={empRoleId}
                  onChange={(e) => setEmpRoleId(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                >
                  {workspace.rolesPermissions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold">Work Mode</label>
                <select
                  value={empMode}
                  onChange={(e) => setEmpMode(e.target.value as WorkMode)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                >
                  {WORK_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold">Base Fixed Salary</label>
                <input
                  type="text"
                  value={empBaseSalary}
                  onChange={(e) => setEmpBaseSalary(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 font-mono text-sm tabular-nums"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Currency</label>
                <input
                  type="text"
                  maxLength={3}
                  value={empCurrency}
                  onChange={(e) => setEmpCurrency(e.target.value.toUpperCase())}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 font-mono text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Join Date</label>
                <input
                  type="date"
                  value={empJoinedOn}
                  onChange={(e) => setEmpJoinedOn(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Exit Date (optional)</label>
                <input
                  type="date"
                  value={empExitedOn}
                  onChange={(e) => setEmpExitedOn(e.target.value)}
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold">Bank / UPI Details &amp; Notes</label>
                <input
                  type="text"
                  value={empNotes}
                  onChange={(e) => setEmpNotes(e.target.value)}
                  placeholder="UPI ID, Bank Account ref, shift preference..."
                  className="mt-1 w-full rounded-md border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEmpModalOpen(false)}
                className="rounded-lg border px-4 py-2 text-sm font-medium"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg px-4 py-2 text-sm font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                {editingEmp ? 'Save Changes' : 'Create Employee'}
              </button>
            </div>
          </form>
        </div>
      )}

      {csvModalOpen && (
        <Suspense fallback={null}>
          <CsvImportModal
            open={csvModalOpen}
            onClose={() => setCsvModalOpen(false)}
            workspace={workspace}
            company={company}
            activeFy={activeFy}
            actorUserId={actorUserId}
            onImported={onRefresh}
          />
        </Suspense>
      )}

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
    </div>
  );
}
