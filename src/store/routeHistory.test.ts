import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from './useAppStore';

describe('Unified Snapshot Route History Stack', () => {
  beforeEach(() => {
    useAppStore.setState({
      activeRoute: 'dashboard',
      activeSubTab: null,
      activeParams: {},
      routeHistory: [{ route: 'dashboard', scrollTop: 0, innerScrolls: {} }],
      forwardHistory: [],
      backInterceptor: null,
    });
  });

  it('prevents consecutive duplicate history pushes', () => {
    const store = useAppStore.getState();
    store.setActiveRoute('employees');
    store.setActiveRoute('employees');
    expect(useAppStore.getState().routeHistory.map((h) => h.route)).toEqual([
      'dashboard',
      'employees',
    ]);
  });

  it('keeps Home non-destructive so Back returns to previous route', () => {
    const store = useAppStore.getState();
    store.setActiveRoute('employees');
    store.setActiveRoute('rates');
    store.navigateHome();

    expect(useAppStore.getState().activeRoute).toBe('dashboard');
    expect(useAppStore.getState().routeHistory.map((h) => h.route)).toEqual([
      'dashboard',
      'employees',
      'rates',
      'dashboard',
    ]);

    expect(useAppStore.getState().goBack()).toBe(true);
    expect(useAppStore.getState().activeRoute).toBe('rates');
  });

  it('is a strict no-op at root and supports goForward after goBack', () => {
    expect(useAppStore.getState().goBack()).toBe(false);
    expect(useAppStore.getState().activeRoute).toBe('dashboard');

    useAppStore.getState().setActiveRoute('payroll');
    expect(useAppStore.getState().goBack()).toBe(true);
    expect(useAppStore.getState().activeRoute).toBe('dashboard');
    expect(useAppStore.getState().goForward()).toBe(true);
    expect(useAppStore.getState().activeRoute).toBe('payroll');
  });

  it('invokes inline backInterceptor before popping route history', () => {
    useAppStore.getState().setActiveRoute('employees');
    const interceptor = vi.fn(() => true);
    useAppStore.getState().setBackInterceptor(interceptor);

    expect(useAppStore.getState().goBack()).toBe(true);
    expect(interceptor).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().activeRoute).toBe('employees');

    useAppStore.getState().setBackInterceptor(null);
    expect(useAppStore.getState().goBack()).toBe(true);
    expect(useAppStore.getState().activeRoute).toBe('dashboard');
  });
});
