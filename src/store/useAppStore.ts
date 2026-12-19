import { create } from 'zustand';
import type { DateFormat, NumberLocale, RoundingRule } from '../core/money';
import type { ThemeMode } from '../core/types';
import type { IdleTimeoutOption } from '../hooks/useIdleLock';
import { setLocale, type LanguageCode } from '../lib/i18n';
import type { HashedSecurityQuestion } from '../security/crypto';
import type { ConflictItem, ConflictStrategy } from '../sync/conflictResolver';
import type { SyncPillStatus } from '../components/SyncStatusBar';

export type NavRoute = 'dashboard' | 'employees' | 'worklog' | 'ledger' | 'audit' | 'settings';

export interface ActiveFyOption {
  id: string;
  label: string;
  isCurrent: boolean;
}

export const SAMPLE_FY_OPTIONS: readonly ActiveFyOption[] = [
  { id: 'fy-2026-27', label: 'FY 2026-27', isCurrent: true },
  { id: 'fy-2025-26', label: 'FY 2025-26', isCurrent: false },
];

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

  setActiveRoute: (route: NavRoute) => void;
  setTheme: (theme: ThemeMode) => void;
  setLanguage: (language: LanguageCode) => void;
  setActiveFyId: (fyId: string) => void;
  setActiveUserId: (userId: string | null) => void;
  setEssPreviewEmployeeId: (employeeId: string | null) => void;
  setNumberLocale: (locale: NumberLocale) => void;
  setDateFormat: (format: DateFormat) => void;
  setRoundingRule: (rule: RoundingRule) => void;
  setSidebarOpen: (open: boolean) => void;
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
  activeRoute: 'dashboard',
  theme: 'light',
  language: 'en',
  activeFyId: 'fy-2026-27',
  activeUserId: null,
  essPreviewEmployeeId: null,
  numberLocale: 'indian',
  dateFormat: 'DD/MM/YYYY',
  roundingRule: '0.01',
  sidebarOpen: false,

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

  setActiveRoute: (activeRoute) => set({ activeRoute, sidebarOpen: false }),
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
