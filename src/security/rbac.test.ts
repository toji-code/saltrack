import { describe, expect, it } from 'vitest';
import {
  PermissionDeniedError,
  assertPermission,
  createDefaultRoleRecords,
  hasPermission,
  toggleRolePermission,
} from './rbac';

describe('Local Multi-User RBAC', () => {
  const roles = createDefaultRoleRecords('co-1', '2026-04-01T00:00:00Z');
  const owner = roles.find((r) => r.name === 'Owner')!;
  const manager = roles.find((r) => r.name === 'Manager')!;
  const accountant = roles.find((r) => r.name === 'Accountant')!;
  const supervisor = roles.find((r) => r.name === 'Supervisor')!;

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
});
