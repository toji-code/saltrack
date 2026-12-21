import { create } from 'zustand';
import type { DateFormat, NumberLocale, RoundingRule } from '../core/money';
import type { ThemeMode } from '../core/types';
import type { IdleTimeoutOption } from '../hooks/useIdleLock';
import { setLocale, type LanguageCode } from '../lib/i18n';
import {
  DEFAULT_NAV_PREFERENCES,
  getNavItemMeta,
  loadNavPreferences,
  parseRouteFromHash,
  routeToHash,
  saveNavPreferences,
  type NavRoute,
  type PersistedNavPreferences,
} from '../lib/navigation';
import type { HashedSecurityQuestion } from '../security/crypto';
import type { ConflictItem, ConflictStrategy } from '../sync/conflictResolver';
import type { SyncPillStatus } from '../components/SyncStatusBar';

export type { NavRoute };

export const MAX_ROUTE_HISTORY = 50;

export interface RouteHistoryEntry {
  route: NavRoute;
  scrollTop: number;
  innerScrolls: Record<string, number>;
  subTab?: string;
  params?: Record<string, string>;
  lastInteractedId?: string | null;
}

export type FontSizeScale = 'normal' | 'large' | 'xlarge';
export type FontFamilyMode = 'system' | 'rounded' | 'serif';
export type FontWeightMode = 'normal' | 'medium';

export interface ActiveFyOption {
  id: string;
  label: string;
  isCurrent: boolean;
}

export const SAMPLE_FY_OPTIONS: readonly ActiveFyOption[] = [
  { id: 'fy-2026-27', label: 'FY 2026-27', isCurrent: true },
  { id: 'fy-2025-26', label: 'FY 2025-26', isCurrent: false },
];

export function captureScrollSnapshot(): { scrollTop: number; innerScrolls: Record<string, number> } {
  if (typeof document === 'undefined') {
    return { scrollTop: 0, innerScrolls: {} };
  }
  const mainEl = document.querySelector<HTMLElement>('[data-main-scroll="true"]');
  const scrollTop = mainEl ? mainEl.scrollTop : 0;
  const innerScrolls: Record<string, number> = {};
  document.querySelectorAll<HTMLElement>('[data-scroll-key]').forEach((el) => {
    const key = el.getAttribute('data-scroll-key');
    if (key) innerScrolls[key] = el.scrollTop;
  });
  return { scrollTop, innerScrolls };
}

export function restoreScrollSnapshot(
  snapshot: Pick<RouteHistoryEntry, 'scrollTop' | 'innerScrolls'>,
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  let attempts = 0;
  const apply = () => {
    const mainEl = document.querySelector<HTMLElement>('[data-main-scroll="true"]');
    if (mainEl) mainEl.scrollTop = snapshot.scrollTop;
    for (const [key, pos] of Object.entries(snapshot.innerScrolls)) {
      const el = document.querySelector<HTMLElement>(`[data-scroll-key="${key}"]`);
      if (el) el.scrollTop = pos;
    }
    attempts += 1;
    if (attempts < 4 && mainEl && Math.abs(mainEl.scrollTop - snapshot.scrollTop) > 2) {
      window.requestAnimationFrame(apply);
    }
  };
  window.requestAnimationFrame(() => window.requestAnimationFrame(apply));
}

function entryKey(entry: Pick<RouteHistoryEntry, 'route' | 'subTab' | 'params'>): string {
  return `${entry.route}|${entry.subTab ?? ''}|${JSON.stringify(entry.params ?? {})}`;
}

const initialNavPrefs = loadNavPreferences();
const initialRoute: NavRoute =
  typeof window !== 'undefined' ? parseRouteFromHash(window.location.hash) : 'dashboard';

const initialHistoryEntry: RouteHistoryEntry = {
  route: initialRoute,
  scrollTop: 0,
  innerScrolls: {},
};

function persistNav(state: {
  sidebarCollapsed: boolean;
  hiddenRoutes: NavRoute[];
  routeOrder: NavRoute[];
  routeLabelOverrides: Partial<Record<NavRoute, string>>;
  defaultFilters: PersistedNavPreferences['defaultFilters'];
}) {
  saveNavPreferences({
    sidebarCollapsed: state.sidebarCollapsed,
    hiddenRoutes: state.hiddenRoutes,
    routeOrder: state.routeOrder,
    routeLabelOverrides: state.routeLabelOverrides,
    defaultFilters: state.defaultFilters,
  });
}

type BackInterceptor = () => boolean;

interface AppState {
  activeRoute: NavRoute;
  activeSubTab: string | null;
  activeParams: Record<string, string>;
  routeHistory: RouteHistoryEntry[];
  forwardHistory: RouteHistoryEntry[];
  backInterceptor: BackInterceptor | null;
  shortcutsModalOpen: boolean;

  theme: ThemeMode;
  language: LanguageCode;
  activeFyId: string;
  activeUserId: string | null;
  essPreviewEmployeeId: string | null;
  numberLocale: NumberLocale;
  dateFormat: DateFormat;
  roundingRule: RoundingRule;
  sidebarOpen: boolean;

  // Sidebar & workspace personalization (persisted locally)
  sidebarCollapsed: boolean;
  hiddenRoutes: NavRoute[];
  routeOrder: NavRoute[];
  routeLabelOverrides: Partial<Record<NavRoute, string>>;
  defaultFilters: PersistedNavPreferences['defaultFilters'];

  // Age-friendly accessibility & typography settings
  fontSizeScale: FontSizeScale;
  fontFamilyMode: FontFamilyMode;
  fontWeightMode: FontWeightMode;
  customCycleDays: number;

  // Optional App Lock runtime state (disabled by default)
  appLockEnabled: boolean;
  isLocked: boolean;
  idleTimeout: IdleTimeoutOption;
  totpEnabled: boolean;
  totpSecretBase32: string;
  gmailRecoveryVerified: boolean;
  securityQuestions: readonly HashedSecurityQuestion[];

  // Optional V2 Supabase live multi-user sync state
  syncStatus: SyncPillStatus;
  syncPendingCount: number;
  syncConflicts: ConflictItem[];
  syncStrategy: ConflictStrategy;
  lastSyncedAt: string | null;

  // Unified snapshot history navigation
  setActiveRoute: (
    route: NavRoute,
    options?: { skipHash?: boolean; subTab?: string; params?: Record<string, string> },
  ) => void;
  navigateHome: () => void;
  goBack: () => boolean;
  goForward: () => boolean;
  setBackInterceptor: (interceptor: BackInterceptor | null) => void;
  setShortcutsModalOpen: (open: boolean) => void;

  setTheme: (theme: ThemeMode) => void;
  setLanguage: (language: LanguageCode) => void;
  setActiveFyId: (fyId: string) => void;
  setActiveUserId: (userId: string | null) => void;
  setEssPreviewEmployeeId: (employeeId: string | null) => void;
  setNumberLocale: (locale: NumberLocale) => void;
  setDateFormat: (format: DateFormat) => void;
  setRoundingRule: (rule: RoundingRule) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleRouteVisibility: (route: NavRoute) => void;
  moveRouteOrder: (route: NavRoute, direction: 'up' | 'down') => void;
  setRouteLabelOverride: (route: NavRoute, label: string) => void;
  setDefaultFilters: (patch: Partial<PersistedNavPreferences['defaultFilters']>) => void;
  setFontPrefs: (patch: Partial<{ fontSizeScale: FontSizeScale; fontFamilyMode: FontFamilyMode; fontWeightMode: FontWeightMode }>) => void;
  setCustomCycleDays: (days: number) => void;
  resetNavPreferences: () => void;
  setIsLocked: (locked: boolean) => void;
  setSyncStrategy: (strategy: ConflictStrategy) => void;
  setSyncState: (patch: {
    status?: SyncPillStatus;
    pendingCount?: number;
    conflicts?: ConflictItem[];
    lastSyncedAt?: string | null;
  }) => void;
  resolveConflictItem: (conflictId: string) => void;
  configureAppLock: (config: {
    enabled: boolean;
    idleTimeout: IdleTimeoutOption;
    totpEnabled: boolean;
    totpSecretBase32: string;
    gmailRecoveryVerified: boolean;
    securityQuestions: readonly HashedSecurityQuestion[];
  }) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  activeRoute: initialRoute,
  activeSubTab: null,
  activeParams: {},
  routeHistory: [initialHistoryEntry],
  forwardHistory: [],
  backInterceptor: null,
  shortcutsModalOpen: false,

  theme: 'light',
  language: 'en',
  activeFyId: 'fy-2026-27',
  activeUserId: null,
  essPreviewEmployeeId: null,
  numberLocale: 'indian',
  dateFormat: 'DD/MM/YYYY',
  roundingRule: '0.01',
  sidebarOpen: false,

  sidebarCollapsed: initialNavPrefs.sidebarCollapsed,
  hiddenRoutes: initialNavPrefs.hiddenRoutes,
  routeOrder: initialNavPrefs.routeOrder,
  routeLabelOverrides: initialNavPrefs.routeLabelOverrides,
  defaultFilters: initialNavPrefs.defaultFilters,

  fontSizeScale: 'normal',
  fontFamilyMode: 'system',
  fontWeightMode: 'normal',
  customCycleDays: 30,

  appLockEnabled: false,
  isLocked: false,
  idleTimeout: '15m',
  totpEnabled: false,
  totpSecretBase32: '',
  gmailRecoveryVerified: false,
  securityQuestions: [],

  syncStatus: 'offline',
  syncPendingCount: 0,
  syncConflicts: [],
  syncStrategy: 'flag_for_review',
  lastSyncedAt: null,

  setActiveRoute: (nextRoute, options) => {
    const state = get();
    const scrollSnap = captureScrollSnapshot();
    const nextEntry: RouteHistoryEntry = {
      route: nextRoute,
      scrollTop: 0,
      innerScrolls: {},
      subTab: options?.subTab,
      params: options?.params,
    };

    // Update current top snapshot scroll before pushing
    const historyCopy = [...state.routeHistory];
    if (historyCopy.length > 0) {
      historyCopy[historyCopy.length - 1] = {
        ...historyCopy[historyCopy.length - 1]!,
        scrollTop: scrollSnap.scrollTop,
        innerScrolls: scrollSnap.innerScrolls,
      };
    }

    const top = historyCopy[historyCopy.length - 1];
    // Consecutive Duplicate Guard
    if (top && entryKey(top) === entryKey(nextEntry)) {
      set({ sidebarOpen: false });
      return;
    }

    const updatedHistory = [...historyCopy, nextEntry].slice(-MAX_ROUTE_HISTORY);

    if (!options?.skipHash && typeof window !== 'undefined') {
      const targetHash = routeToHash(nextRoute);
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }

    set({
      activeRoute: nextRoute,
      activeSubTab: options?.subTab ?? null,
      activeParams: options?.params ?? {},
      routeHistory: updatedHistory,
      forwardHistory: [],
      sidebarOpen: false,
    });
    restoreScrollSnapshot(nextEntry);
  },

  navigateHome: () => {
    get().setActiveRoute('dashboard');
  },

  goBack: () => {
    const state = get();
    // Inline editor / drawer interceptor runs first
    if (state.backInterceptor && state.backInterceptor()) {
      return true;
    }
    // Root safety: strict no-op when at root
    if (state.routeHistory.length <= 1) {
      return false;
    }

    const scrollSnap = captureScrollSnapshot();
    const outgoing: RouteHistoryEntry = {
      ...state.routeHistory[state.routeHistory.length - 1]!,
      scrollTop: scrollSnap.scrollTop,
      innerScrolls: scrollSnap.innerScrolls,
    };
    const nextHistory = state.routeHistory.slice(0, -1);
    const target = nextHistory[nextHistory.length - 1]!;
    const nextForward = [outgoing, ...state.forwardHistory].slice(0, MAX_ROUTE_HISTORY);

    if (typeof window !== 'undefined') {
      const targetHash = routeToHash(target.route);
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }

    set({
      activeRoute: target.route,
      activeSubTab: target.subTab ?? null,
      activeParams: target.params ?? {},
      routeHistory: nextHistory,
      forwardHistory: nextForward,
      sidebarOpen: false,
    });
    restoreScrollSnapshot(target);
    return true;
  },

  goForward: () => {
    const state = get();
    if (state.forwardHistory.length === 0) return false;

    const scrollSnap = captureScrollSnapshot();
    const historyCopy = [...state.routeHistory];
    if (historyCopy.length > 0) {
      historyCopy[historyCopy.length - 1] = {
        ...historyCopy[historyCopy.length - 1]!,
        scrollTop: scrollSnap.scrollTop,
        innerScrolls: scrollSnap.innerScrolls,
      };
    }

    const target = state.forwardHistory[0]!;
    const nextForward = state.forwardHistory.slice(1);
    const nextHistory = [...historyCopy, target].slice(-MAX_ROUTE_HISTORY);

    if (typeof window !== 'undefined') {
      const targetHash = routeToHash(target.route);
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }

    set({
      activeRoute: target.route,
      activeSubTab: target.subTab ?? null,
      activeParams: target.params ?? {},
      routeHistory: nextHistory,
      forwardHistory: nextForward,
      sidebarOpen: false,
    });
    restoreScrollSnapshot(target);
    return true;
  },

  setBackInterceptor: (backInterceptor) => set({ backInterceptor }),
  setShortcutsModalOpen: (shortcutsModalOpen) => set({ shortcutsModalOpen }),

  setTheme: (theme) => set({ theme }),
  setLanguage: (language) => {
    setLocale(language);
    set({ language });
  },
  setActiveFyId: (activeFyId) => set({ activeFyId }),
  setActiveUserId: (activeUserId) => set({ activeUserId }),
  setEssPreviewEmployeeId: (essPreviewEmployeeId) => set({ essPreviewEmployeeId }),
  setNumberLocale: (numberLocale) => set({ numberLocale }),
  setDateFormat: (dateFormat) => set({ dateFormat }),
  setRoundingRule: (roundingRule) => set({ roundingRule }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSidebarCollapsed: (sidebarCollapsed) =>
    set((state) => {
      const next = { ...state, sidebarCollapsed };
      persistNav(next);
      return { sidebarCollapsed };
    }),
  toggleRouteVisibility: (route) =>
    set((state) => {
      if (getNavItemMeta(route).isCore) return state;
      const hiddenRoutes = state.hiddenRoutes.includes(route)
        ? state.hiddenRoutes.filter((r) => r !== route)
        : [...state.hiddenRoutes, route];
      persistNav({ ...state, hiddenRoutes });
      return { hiddenRoutes };
    }),
  moveRouteOrder: (route, direction) =>
    set((state) => {
      const idx = state.routeOrder.indexOf(route);
      if (idx === -1) return state;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= state.routeOrder.length) return state;
      const routeOrder = [...state.routeOrder];
      const temp = routeOrder[idx]!;
      routeOrder[idx] = routeOrder[swapIdx]!;
      routeOrder[swapIdx] = temp;
      persistNav({ ...state, routeOrder });
      return { routeOrder };
    }),
  setRouteLabelOverride: (route, label) =>
    set((state) => {
      const trimmed = label.trim();
      const routeLabelOverrides = { ...state.routeLabelOverrides };
      if (!trimmed) {
        delete routeLabelOverrides[route];
      } else {
        routeLabelOverrides[route] = trimmed;
      }
      persistNav({ ...state, routeLabelOverrides });
      return { routeLabelOverrides };
    }),
  setDefaultFilters: (patch) =>
    set((state) => {
      const defaultFilters = { ...state.defaultFilters, ...patch };
      persistNav({ ...state, defaultFilters });
      return { defaultFilters };
    }),
  setFontPrefs: (patch) =>
    set((state) => ({
      fontSizeScale: patch.fontSizeScale ?? state.fontSizeScale,
      fontFamilyMode: patch.fontFamilyMode ?? state.fontFamilyMode,
      fontWeightMode: patch.fontWeightMode ?? state.fontWeightMode,
    })),
  setCustomCycleDays: (days) =>
    set({ customCycleDays: Math.max(1, Math.min(365, Math.floor(days))) }),
  resetNavPreferences: () =>
    set(() => {
      saveNavPreferences(DEFAULT_NAV_PREFERENCES);
      return {
        sidebarCollapsed: DEFAULT_NAV_PREFERENCES.sidebarCollapsed,
        hiddenRoutes: [...DEFAULT_NAV_PREFERENCES.hiddenRoutes],
        routeOrder: [...DEFAULT_NAV_PREFERENCES.routeOrder],
        routeLabelOverrides: {},
        defaultFilters: { ...DEFAULT_NAV_PREFERENCES.defaultFilters },
      };
    }),
  setIsLocked: (isLocked) => set({ isLocked }),
  setSyncStrategy: (syncStrategy) => set({ syncStrategy }),
  setSyncState: (patch) =>
    set((state) => ({
      syncStatus: patch.status ?? state.syncStatus,
      syncPendingCount: patch.pendingCount ?? state.syncPendingCount,
      syncConflicts: patch.conflicts ?? state.syncConflicts,
      lastSyncedAt: patch.lastSyncedAt !== undefined ? patch.lastSyncedAt : state.lastSyncedAt,
    })),
  resolveConflictItem: (conflictId) =>
    set((state) => {
      const remaining = state.syncConflicts.filter((c) => c.id !== conflictId);
      return {
        syncConflicts: remaining,
        syncStatus: remaining.length > 0 ? 'conflict' : state.syncPendingCount > 0 ? 'pending' : 'synced',
      };
    }),
  configureAppLock: (config) =>
    set({
      appLockEnabled: config.enabled,
      idleTimeout: config.idleTimeout,
      totpEnabled: config.totpEnabled,
      totpSecretBase32: config.totpSecretBase32,
      gmailRecoveryVerified: config.gmailRecoveryVerified,
      securityQuestions: config.securityQuestions,
    }),
}));
