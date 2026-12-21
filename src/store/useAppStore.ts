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

export interface ActiveFyOption {
  id: string;
  label: string;
  isCurrent: boolean;
}

export const SAMPLE_FY_OPTIONS: readonly ActiveFyOption[] = [
  { id: 'fy-2026-27', label: 'FY 2026-27', isCurrent: true },
  { id: 'fy-2025-26', label: 'FY 2025-26', isCurrent: false },
];

const initialNavPrefs = loadNavPreferences();
const initialRoute: NavRoute =
  typeof window !== 'undefined' ? parseRouteFromHash(window.location.hash) : 'dashboard';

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

interface AppState {
  activeRoute: NavRoute;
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

  setActiveRoute: (route: NavRoute, options?: { skipHash?: boolean }) => void;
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

export const useAppStore = create<AppState>((set) => ({
  activeRoute: initialRoute,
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

  setActiveRoute: (activeRoute, options) => {
    if (!options?.skipHash && typeof window !== 'undefined') {
      const targetHash = routeToHash(activeRoute);
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
    set({ activeRoute, sidebarOpen: false });
  },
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
