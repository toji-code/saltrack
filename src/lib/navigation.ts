/**
 * Canonical Multi-Page Navigation & Group Configuration
 * Single source of truth for Sidebar IA, Breadcrumbs, Hash Routing, RBAC filtering, and Ctrl+K Search.
 */

import type { RolePermissions } from '../core/types';
import { hasPermission } from '../security/rbac';
import type { TranslationKey } from './i18n';

export type NavRoute =
  | 'dashboard'
  | 'employees'
  | 'rates'
  | 'work-log'
  | 'attendance'
  | 'payroll'
  | 'advances'
  | 'audit'
  | 'settings';

export type NavGroupId =
  | 'overview'
  | 'workforce'
  | 'operations'
  | 'money'
  | 'governance'
  | 'system';

export interface NavGroupMeta {
  id: NavGroupId;
  labelKey: TranslationKey;
}

export interface NavItemMeta {
  id: NavRoute;
  group: NavGroupId;
  labelKey: TranslationKey;
  /** Core safety/workflow routes cannot be hidden in sidebar customization. */
  isCore: boolean;
}

export const NAV_GROUPS: readonly NavGroupMeta[] = [
  { id: 'overview', labelKey: 'navGroup.overview' },
  { id: 'workforce', labelKey: 'navGroup.workforce' },
  { id: 'operations', labelKey: 'navGroup.operations' },
  { id: 'money', labelKey: 'navGroup.money' },
  { id: 'governance', labelKey: 'navGroup.governance' },
  { id: 'system', labelKey: 'navGroup.system' },
];

export const NAV_ITEMS: readonly NavItemMeta[] = [
  { id: 'dashboard', group: 'overview', labelKey: 'nav.dashboard', isCore: true },
  { id: 'employees', group: 'workforce', labelKey: 'nav.employees', isCore: true },
  { id: 'rates', group: 'workforce', labelKey: 'nav.rates', isCore: false },
  { id: 'work-log', group: 'operations', labelKey: 'nav.worklog', isCore: false },
  { id: 'attendance', group: 'operations', labelKey: 'nav.attendance', isCore: false },
  { id: 'payroll', group: 'money', labelKey: 'nav.payroll', isCore: true },
  { id: 'advances', group: 'money', labelKey: 'nav.advances', isCore: false },
  { id: 'audit', group: 'governance', labelKey: 'nav.audit', isCore: true },
  { id: 'settings', group: 'system', labelKey: 'nav.settings', isCore: true },
];

export const DEFAULT_ROUTE_ORDER: readonly NavRoute[] = NAV_ITEMS.map((item) => item.id);

export const VALID_ROUTES = new Set<NavRoute>(DEFAULT_ROUTE_ORDER);

/** Maps legacy route aliases cleanly so old bookmarks/links continue working. */
const ROUTE_ALIASES: Record<string, NavRoute> = {
  worklog: 'work-log',
  ledger: 'payroll',
  'employees-rates': 'employees',
};

export function routeToHash(route: NavRoute): string {
  return `#/${route}`;
}

export function parseRouteFromHash(hash: string): NavRoute {
  const cleaned = hash.replace(/^#\/?/, '').split('?')[0]?.trim().toLowerCase() ?? '';
  if (!cleaned) return 'dashboard';
  if (VALID_ROUTES.has(cleaned as NavRoute)) return cleaned as NavRoute;
  const alias = ROUTE_ALIASES[cleaned];
  return alias ?? 'dashboard';
}

export function getNavItemMeta(route: NavRoute): NavItemMeta {
  return NAV_ITEMS.find((item) => item.id === route) ?? NAV_ITEMS[0]!;
}

export function getNavGroupMeta(groupId: NavGroupId): NavGroupMeta {
  return NAV_GROUPS.find((g) => g.id === groupId) ?? NAV_GROUPS[0]!;
}

/**
 * RBAC visibility filter for sidebar routes.
 * Respects read-only Employee ESS role and restricted Supervisor views.
 */
export function isRouteAllowedForRole(
  route: NavRoute,
  role: RolePermissions | null | undefined,
): boolean {
  // No role loaded yet (e.g., onboarding / initial load) -> show all default routes
  if (!role) return true;

  if (role.name === 'Employee') {
    return route === 'dashboard';
  }

  switch (route) {
    case 'dashboard':
    case 'employees':
    case 'work-log':
    case 'attendance':
    case 'settings':
      return true;
    case 'rates':
      return hasPermission(role, 'editRates') || hasPermission(role, 'viewSalaries') || hasPermission(role, 'logWork');
    case 'payroll':
      return hasPermission(role, 'viewSalaries') || hasPermission(role, 'editPastFy');
    case 'advances':
      return hasPermission(role, 'giveAdvances') || hasPermission(role, 'viewSalaries');
    case 'audit':
      return (
        hasPermission(role, 'viewSalaries') ||
        hasPermission(role, 'editPastFy') ||
        hasPermission(role, 'manageUsers')
      );
    default:
      return true;
  }
}

export interface PersistedNavPreferences {
  sidebarCollapsed: boolean;
  hiddenRoutes: NavRoute[];
  routeOrder: NavRoute[];
  routeLabelOverrides: Partial<Record<NavRoute, string>>;
  defaultFilters: {
    department: string;
    status: string;
    currencyMode: 'consolidated' | 'native';
  };
}

export const DEFAULT_NAV_PREFERENCES: PersistedNavPreferences = {
  sidebarCollapsed: false,
  hiddenRoutes: [],
  routeOrder: [...DEFAULT_ROUTE_ORDER],
  routeLabelOverrides: {},
  defaultFilters: {
    department: 'all',
    status: 'active',
    currencyMode: 'consolidated',
  },
};

export const NAV_PREFS_STORAGE_KEY = 'saltrack_nav_prefs_v1';

export function loadNavPreferences(): PersistedNavPreferences {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_NAV_PREFERENCES };
    const raw = localStorage.getItem(NAV_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NAV_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<PersistedNavPreferences>;
    const validHidden = Array.isArray(parsed.hiddenRoutes)
      ? parsed.hiddenRoutes.filter(
          (r): r is NavRoute => VALID_ROUTES.has(r as NavRoute) && !getNavItemMeta(r as NavRoute).isCore,
        )
      : [];
    const seen = new Set<NavRoute>();
    const validOrder: NavRoute[] = [];
    if (Array.isArray(parsed.routeOrder)) {
      for (const r of parsed.routeOrder) {
        if (VALID_ROUTES.has(r as NavRoute) && !seen.has(r as NavRoute)) {
          seen.add(r as NavRoute);
          validOrder.push(r as NavRoute);
        }
      }
    }
    for (const r of DEFAULT_ROUTE_ORDER) {
      if (!seen.has(r)) validOrder.push(r);
    }
    return {
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      hiddenRoutes: validHidden,
      routeOrder: validOrder,
      routeLabelOverrides: parsed.routeLabelOverrides ?? {},
      defaultFilters: {
        department: parsed.defaultFilters?.department ?? 'all',
        status: parsed.defaultFilters?.status ?? 'active',
        currencyMode:
          parsed.defaultFilters?.currencyMode === 'native' ? 'native' : 'consolidated',
      },
    };
  } catch {
    return { ...DEFAULT_NAV_PREFERENCES };
  }
}

export function saveNavPreferences(prefs: PersistedNavPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(NAV_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota/privacy-mode errors gracefully
  }
}
