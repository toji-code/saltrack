import { describe, expect, it } from 'vitest';
import { createDefaultRoleRecords } from '../security/rbac';
import {
  DEFAULT_ROUTE_ORDER,
  isRouteAllowedForRole,
  parseRouteFromHash,
  routeToHash,
} from './navigation';

describe('Navigation & hash routing helpers', () => {
  it('parses canonical routes, legacy aliases, and falls back safely to dashboard', () => {
    for (const route of DEFAULT_ROUTE_ORDER) {
      expect(parseRouteFromHash(routeToHash(route))).toBe(route);
    }
    expect(parseRouteFromHash('#/worklog')).toBe('work-log');
    expect(parseRouteFromHash('#/ledger')).toBe('payroll');
    expect(parseRouteFromHash('#/unknown-page')).toBe('dashboard');
    expect(parseRouteFromHash('')).toBe('dashboard');
  });

  it('filters sidebar route visibility strictly by RBAC role', () => {
    const roles = createDefaultRoleRecords('co-1', '2026-04-01T00:00:00Z');
    const owner = roles.find((r) => r.name === 'Owner')!;
    const supervisor = roles.find((r) => r.name === 'Supervisor')!;
    const employee = roles.find((r) => r.name === 'Employee')!;

    for (const route of DEFAULT_ROUTE_ORDER) {
      expect(isRouteAllowedForRole(route, owner)).toBe(true);
    }

    expect(isRouteAllowedForRole('audit', supervisor)).toBe(false);
    expect(isRouteAllowedForRole('payroll', supervisor)).toBe(false);
    expect(isRouteAllowedForRole('advances', supervisor)).toBe(false);
    expect(isRouteAllowedForRole('work-log', supervisor)).toBe(true);
    expect(isRouteAllowedForRole('attendance', supervisor)).toBe(true);

    expect(isRouteAllowedForRole('dashboard', employee)).toBe(true);
    expect(isRouteAllowedForRole('payroll', employee)).toBe(false);
    expect(isRouteAllowedForRole('audit', employee)).toBe(false);
  });
});
