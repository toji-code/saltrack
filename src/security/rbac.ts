/**
 * Local Multi-User Role-Based Access Control (RBAC)
 * (docs/SCOPE.md Pass 8 & docs/SECURITY.md §5)
 *
 * Default roles: Owner, Manager, Accountant, Supervisor
 * Permissions: viewSalaries, logWork, editRates, giveAdvances, editPastFy, exportBackup, manageUsers
 */

import type { BoolFlag, RolePermissions } from '../core/types';

export type PermissionKey =
  | 'viewSalaries'
  | 'logWork'
  | 'editRates'
  | 'giveAdvances'
  | 'editPastFy'
  | 'exportBackup'
  | 'manageUsers';

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = [
  'viewSalaries',
  'logWork',
  'editRates',
  'giveAdvances',
  'editPastFy',
  'exportBackup',
  'manageUsers',
] as const;

export const PERMISSION_FIELD_MAP: Record<PermissionKey, keyof RolePermissions> = {
  viewSalaries: 'can_view_salaries',
  logWork: 'can_log_work',
  editRates: 'can_edit_rates',
  giveAdvances: 'can_give_advances',
  editPastFy: 'can_edit_past_fy',
  exportBackup: 'can_export_backup',
  manageUsers: 'can_manage_users',
};

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  viewSalaries: 'View Salaries',
  logWork: 'Log Work',
  editRates: 'Edit Rates',
  giveAdvances: 'Give Advances',
  editPastFy: 'Edit Past FY',
  exportBackup: 'Export / Backup',
  manageUsers: 'Manage Users',
};

export type DefaultRoleName = 'Owner' | 'Manager' | 'Accountant' | 'Supervisor';

export const DEFAULT_ROLE_MATRIX: Record<DefaultRoleName, Record<PermissionKey, boolean>> = {
  Owner: {
    viewSalaries: true,
    logWork: true,
    editRates: true,
    giveAdvances: true,
    editPastFy: true,
    exportBackup: true,
    manageUsers: true,
  },
  Manager: {
    viewSalaries: true,
    logWork: true,
    editRates: true,
    giveAdvances: true,
    editPastFy: false,
    exportBackup: true,
    manageUsers: false,
  },
  Accountant: {
    viewSalaries: true,
    logWork: false,
    editRates: false,
    giveAdvances: true,
    editPastFy: true,
    exportBackup: true,
    manageUsers: false,
  },
  Supervisor: {
    viewSalaries: false,
    logWork: true,
    editRates: false,
    giveAdvances: false,
    editPastFy: false,
    exportBackup: false,
    manageUsers: false,
  },
};

function flag(value: boolean): BoolFlag {
  return value ? 1 : 0;
}

export function hasPermission(
  role: RolePermissions | null | undefined,
  permission: PermissionKey,
): boolean {
  if (!role) return false;
  const field = PERMISSION_FIELD_MAP[permission];
  return role[field] === 1;
}

export class PermissionDeniedError extends Error {
  constructor(
    public readonly permission: PermissionKey,
    roleName?: string,
  ) {
    super(
      `Permission denied: "${PERMISSION_LABELS[permission]}" is not allowed for role "${roleName ?? 'Unknown'}".`,
    );
    this.name = 'PermissionDeniedError';
  }
}

export function assertPermission(
  role: RolePermissions | null | undefined,
  permission: PermissionKey,
): void {
  if (!hasPermission(role, permission)) {
    throw new PermissionDeniedError(permission, role?.name);
  }
}

/** Builds all 4 standard RolePermissions records for a company. */
export function createDefaultRoleRecords(
  companyId: string,
  nowIso: string = new Date().toISOString(),
  idFactory: (name: string) => string = (n) => `role-${n.toLowerCase()}`,
): RolePermissions[] {
  return (Object.keys(DEFAULT_ROLE_MATRIX) as DefaultRoleName[]).map((name) => {
    const perms = DEFAULT_ROLE_MATRIX[name];
    return {
      id: idFactory(name),
      company_id: companyId,
      name,
      can_view_salaries: flag(perms.viewSalaries),
      can_log_work: flag(perms.logWork),
      can_edit_rates: flag(perms.editRates),
      can_give_advances: flag(perms.giveAdvances),
      can_edit_past_fy: flag(perms.editPastFy),
      can_export_backup: flag(perms.exportBackup),
      can_manage_users: flag(perms.manageUsers),
      is_system_role: name === 'Owner' ? 1 : 0,
      is_deleted: 0,
      created_at: nowIso,
      updated_at: nowIso,
    };
  });
}

/** Returns an updated RolePermissions copy with a single permission toggled (Owner stays protected). */
export function toggleRolePermission(
  role: RolePermissions,
  permission: PermissionKey,
  enabled: boolean,
  nowIso: string = new Date().toISOString(),
): RolePermissions {
  if (role.is_system_role === 1 && role.name === 'Owner') {
    return role;
  }
  const field = PERMISSION_FIELD_MAP[permission];
  return {
    ...role,
    [field]: flag(enabled),
    updated_at: nowIso,
  };
}
