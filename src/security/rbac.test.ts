import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSION_KEYS,
  PermissionDeniedError,
  assertPermission,
  canViewEmployeeRecord,
  canViewOwnRecords,
  createDefaultRoleRecords,
  hasPermission,
  isEmployeeSelfServiceRole,
  toggleRolePermission,
} from './rbac';

describe('Local Multi-User RBAC', () => {
  const roles = createDefaultRoleRecords('co-1', '2026-04-01T00:00:00Z');
  const owner = roles.find((r) => r.name === 'Owner')!;
  const manager = roles.find((r) => r.name === 'Manager')!;
  const accountant = roles.find((r) => r.name === 'Accountant')!;
  const supervisor = roles.find((r) => r.name === 'Supervisor')!;
  const employee = roles.find((r) => r.name === 'Employee')!;

  it('assigns exact default permissions for Owner, Manager, Accountant, and Supervisor', () => {
    expect(hasPermission(owner, 'manageUsers')).toBe(true);
    expect(hasPermission(owner, 'editPastFy')).toBe(true);

    expect(hasPermission(manager, 'editRates')).toBe(true);
    expect(hasPermission(manager, 'editPastFy')).toBe(false);
    expect(hasPermission(manager, 'manageUsers')).toBe(false);

    expect(hasPermission(accountant, 'viewSalaries')).toBe(true);
    expect(hasPermission(accountant, 'editPastFy')).toBe(true);
    expect(hasPermission(accountant, 'logWork')).toBe(false);

    expect(hasPermission(supervisor, 'logWork')).toBe(true);
    expect(hasPermission(supervisor, 'viewSalaries')).toBe(false);
    expect(hasPermission(supervisor, 'editRates')).toBe(false);
    expect(hasPermission(supervisor, 'exportBackup')).toBe(false);
  });

  it('throws PermissionDeniedError on denied permissions', () => {
    expect(() => assertPermission(supervisor, 'editRates')).toThrow(PermissionDeniedError);
    expect(() => assertPermission(manager, 'editPastFy')).toThrow(PermissionDeniedError);
    expect(() => assertPermission(owner, 'manageUsers')).not.toThrow();
  });

  it('allows toggling non-system roles while keeping Owner protected', () => {
    const lockedOwner = toggleRolePermission(owner, 'manageUsers', false);
    expect(hasPermission(lockedOwner, 'manageUsers')).toBe(true);

    const updatedSupervisor = toggleRolePermission(supervisor, 'giveAdvances', true);
    expect(hasPermission(updatedSupervisor, 'giveAdvances')).toBe(true);
  });

  it('locks the Employee ESS role strictly to viewOwnRecords and blocks admin/other-employee access', () => {
    expect(isEmployeeSelfServiceRole(employee)).toBe(true);
    expect(canViewOwnRecords(employee)).toBe(true);

    for (const perm of ALL_PERMISSION_KEYS) {
      expect(hasPermission(employee, perm)).toBe(false);
      expect(() => assertPermission(employee, perm)).toThrow(PermissionDeniedError);
    }

    // Can view strictly own employee_id
    expect(canViewEmployeeRecord(employee, 'emp-1', 'emp-1')).toBe(true);
    // Cannot view another employee's record or missing viewerEmployeeId
    expect(canViewEmployeeRecord(employee, 'emp-1', 'emp-2')).toBe(false);
    expect(canViewEmployeeRecord(employee, null, 'emp-1')).toBe(false);

    // Owner/Manager with viewSalaries can view any employee
    expect(canViewEmployeeRecord(owner, null, 'emp-2')).toBe(true);
    expect(canViewEmployeeRecord(manager, null, 'emp-2')).toBe(true);
  });
});
