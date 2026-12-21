import { useEffect, useState } from 'react';
import {
  CalendarPlus,
  Cloud,
  Download,
  Lock,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import {
  GOOGLE_OAUTH_TESTING_NOTICE,
  ensureGoogleGsiLoaded,
  getEnvGoogleClientId,
  getOAuthAdapter,
  getStoredGoogleClientIdOverride,
  setStoredGoogleClientIdOverride,
} from '../auth/oauthAdapter';
import {
  DEFAULT_FORWARD_FX_RATES_E6,
  FORWARD_FX_SETTINGS_KEY,
  type ForwardFxRateMap,
} from '../core/fxReport';
import {
  deserializeMinor,
  minorToDecimalString,
  parseExchangeRateE6,
  type DateFormat,
  type NumberLocale,
  type RoundingRule,
} from '../core/money';
import {
  DEFAULT_PERFORMANCE_POINTS_WEIGHTS,
  type Company,
  type FinancialYear,
  type PerformancePointsWeights,
  type RolePermissions,
  type ThemeMode,
  type User,
} from '../core/types';
import {
  applyStagedBackup,
  exportEncryptedBackup,
  stageAndValidateBackup,
  type StagedRestoreComparison,
} from '../security/backup';
import { checkClockSkew, type ClockSkewStatus } from '../security/clockSkew';
import {
  WebKeyStore,
  buildOtpAuthUri,
  generateRandomDek,
  generateTotpSecret,
  hashSecurityAnswer,
  validateAppLockRecovery,
  wrapDekWithPassphrase,
  type HashedSecurityQuestion,
} from '../security/crypto';
import {
  DEFAULT_RETENTION_COUNT,
  listDriveBackups,
  pruneOldDriveBackups,
  stageRestoreFromDrive,
  uploadEncryptedBackupToDrive,
  type DriveBackupFile,
  type DriveBackupSpace,
} from '../security/driveSync';
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_LABELS,
  createDefaultRoleRecords,
  hasPermission,
  toggleRolePermission,
} from '../security/rbac';
import { AVAILABLE_LOCALES, t, type LanguageCode } from '../lib/i18n';
import { useAppStore } from '../store/useAppStore';
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';
import type { ConflictStrategy } from '../sync/conflictResolver';
import {
  createSupabaseTransportIfConfigured,
  getSupabaseStatus,
} from '../sync/supabaseClient';
import { LocalStorageOutboxStore, pushPendingChanges } from '../sync/syncEngine';
import { downloadTextFile } from '../utils/export';
import { NavigationPreferencesCard } from '../components/NavigationPreferencesCard';
import { AccessibilitySettingsCard } from '../components/AccessibilitySettingsCard';
import { SettingsSubNav, type SettingsSectionId } from '../components/SettingsSubNav';
import {
  estimateTotalPhotoBytes,
  formatBytes,
  shouldDefaultIncludePhotos,
} from '../utils/imageCompressor';

interface SettingsViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  activeRole: RolePermissions | null;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  onSelectFy: (fyId: string) => void;
  onSelectUser: (userId: string) => void;
  onRefresh: () => Promise<void>;
  onClockSkew: (status: ClockSkewStatus) => void;
}

export function SettingsView({
  workspace,
  company,
  activeFy,
  activeRole,
  theme,
  onThemeChange,
  onSelectFy,
  onSelectUser,
  onRefresh,
  onClockSkew,
}: SettingsViewProps) {
  const [activeSettingsSection, setActiveSettingsSection] = useState<SettingsSectionId>('general');
  const canExportBackup = hasPermission(activeRole, 'exportBackup');
  const canManageUsers = hasPermission(activeRole, 'manageUsers');
  const configureAppLock = useAppStore((s) => s.configureAppLock);
  const language = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const syncStrategy = useAppStore((s) => s.syncStrategy);
  const setSyncStrategy = useAppStore((s) => s.setSyncStrategy);
  const setSyncState = useAppStore((s) => s.setSyncState);
  const lastSyncedAt = useAppStore((s) => s.lastSyncedAt);
  const supabaseStatus = getSupabaseStatus();
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [busySync, setBusySync] = useState(false);
  const oauthAdapter = getOAuthAdapter();
  const oauthStatus = oauthAdapter.getStatus();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Company settings
  const [currencyCode, setCurrencyCode] = useState(company.base_currency_code);
  const [roundingRule, setRoundingRule] = useState<RoundingRule>(company.rounding_rule);
  const [numberLocale, setNumberLocale] = useState<NumberLocale>(company.number_locale);
  const [dateFormat, setDateFormat] = useState<DateFormat>(company.date_format);

  // Fiscal Year creator
  const [newFyLabel, setNewFyLabel] = useState('FY 2027-28');
  const [newFyStart, setNewFyStart] = useState('2027-04-01');
  const [newFyEnd, setNewFyEnd] = useState('2028-03-31');

  // Performance Points Weights
  const existingWeightsSetting = workspace.settings.find(
    (s) => s.company_id === company.id && s.key === 'performance_points_weights',
  );
  const initialWeights: PerformancePointsWeights = existingWeightsSetting
    ? (JSON.parse(existingWeightsSetting.value_json) as PerformancePointsWeights)
    : DEFAULT_PERFORMANCE_POINTS_WEIGHTS;
  const [weights, setWeights] = useState<PerformancePointsWeights>(initialWeights);

  // Forward-Only Exchange Rates Table (locked historical rates never shift)
  const existingFxSetting = workspace.settings.find(
    (s) => s.company_id === company.id && s.key === FORWARD_FX_SETTINGS_KEY,
  );
  const initialFxRates: ForwardFxRateMap = existingFxSetting
    ? (JSON.parse(existingFxSetting.value_json) as ForwardFxRateMap)
    : DEFAULT_FORWARD_FX_RATES_E6;
  const [fxDraftMap, setFxDraftMap] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const [code, rateE6] of Object.entries(initialFxRates)) {
      out[code] = minorToDecimalString(deserializeMinor(rateE6), 6);
    }
    return out;
  });
  const [newFxCode, setNewFxCode] = useState('');
  const [newFxRate, setNewFxRate] = useState('1.000000');

  // Optional App Lock (disabled by default; enforced 2-of-3 recovery)
  const [lockPin, setLockPin] = useState('');
  const [idleTimeout, setIdleTimeout] = useState<'5m' | '15m' | '30m' | 'Never'>('15m');
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpSecret] = useState(() => generateTotpSecret());
  const [gmailVerified, setGmailVerified] = useState(false);
  const [secQuestion, setSecQuestion] = useState('What was your first workshop city?');
  const [secAnswer, setSecAnswer] = useState('');
  const [hashedQuestions, setHashedQuestions] = useState<HashedSecurityQuestion[]>([]);
  const [appLockEnabled, setAppLockEnabled] = useState(false);

  // Backup & Restore Staging
  const [backupPassword, setBackupPassword] = useState('');
  const [stagedRestore, setStagedRestore] = useState<StagedRestoreComparison | null>(null);
  const [busyRestore, setBusyRestore] = useState(false);

  // Photo Proof backup toggle & storage quota estimate
  const totalPhotoBytes = estimateTotalPhotoBytes(workspace.workLogs);
  const [includePhotosInBackup, setIncludePhotosInBackup] = useState<boolean>(() =>
    shouldDefaultIncludePhotos(totalPhotoBytes),
  );
  const [quotaInfo, setQuotaInfo] = useState<{ usage: number; quota: number } | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          setQuotaInfo({ usage: est.usage ?? 0, quota: est.quota ?? 0 });
        })
        .catch(() => {
          setQuotaInfo(null);
        });
    }
  }, [workspace.workLogs.length]);

  // Google Drive Sync state
  const [driveSpace, setDriveSpace] = useState<DriveBackupSpace>('appDataFolder');
  const [retentionCount, setRetentionCount] = useState<number>(DEFAULT_RETENTION_COUNT);
  const [driveConnected, setDriveConnected] = useState<boolean>(oauthStatus.authenticated);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [busyDrive, setBusyDrive] = useState(false);
  const [clientIdOverrideInput, setClientIdOverrideInput] = useState<string>(
    () => getStoredGoogleClientIdOverride() ?? '',
  );
  const envClientId = getEnvGoogleClientId();

  // Pre-warm Google Identity Services script on Web when OAuth is configured
  useEffect(() => {
    if (oauthStatus.platform === 'web' && oauthStatus.configured) {
      void ensureGoogleGsiLoaded().catch(() => {
        // Ignore silent prefetch errors; signIn() surfaces the actionable message
      });
    }
  }, [oauthStatus.platform, oauthStatus.configured]);

  const handleSaveClientIdOverride = () => {
    setStoredGoogleClientIdOverride(clientIdOverrideInput);
    setError(null);
    setFeedback(
      clientIdOverrideInput.trim()
        ? 'Saved Google OAuth Client ID override in this browser.'
        : 'Cleared Google OAuth Client ID override.',
    );
  };

  // Local RBAC / Operator Users state
  const [newUserName, setNewUserName] = useState('');
  const [newUserRoleId, setNewUserRoleId] = useState(workspace.rolesPermissions[0]?.id ?? '');

  const deriveBackupKey = async (): Promise<Uint8Array> => {
    const encoded = new TextEncoder().encode(backupPassword.trim());
    const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return new Uint8Array(hashBuf);
  };

  const handleDriveSignIn = async () => {
    setError(null);
    setFeedback(null);
    try {
      await oauthAdapter.signIn();
      setDriveConnected(true);
      setFeedback('Connected to Google Drive via OAuth 2.0.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google OAuth sign-in failed.');
    }
  };

  const handleDriveSignOut = async () => {
    await oauthAdapter.signOut();
    setDriveConnected(false);
    setDriveFiles([]);
    setFeedback('Signed out from Google Drive.');
  };

  const handleDriveUpload = async () => {
    setError(null);
    if (!canExportBackup) {
      setError('RBAC: Export / Backup permission required.');
      return;
    }
    if (backupPassword.trim().length < 4) {
      setError('Enter a backup encryption passphrase (min 4 chars) before uploading.');
      return;
    }
    const token = await oauthAdapter.getAccessToken();
    if (!token) {
      setError('Connect Google Drive first.');
      return;
    }
    setBusyDrive(true);
    try {
      const key = await deriveBackupKey();
      const payload = await exportEncryptedBackup(getStorageAdapter(), key);
      const name = `saltrack-${new Date().toISOString().replace(/[:.]/g, '-')}.saltrack`;
      await uploadEncryptedBackupToDrive(payload, name, { accessToken: token, space: driveSpace });
      await pruneOldDriveBackups({ accessToken: token, space: driveSpace, keepCount: retentionCount });
      const files = await listDriveBackups({ accessToken: token, space: driveSpace });
      setDriveFiles(files);
      setFeedback(`Uploaded encrypted snapshot to ${driveSpace} (retaining last ${retentionCount}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Drive upload failed.');
    } finally {
      setBusyDrive(false);
    }
  };

  const handleDriveRefreshList = async () => {
    setError(null);
    const token = await oauthAdapter.getAccessToken();
    if (!token) {
      setError('Connect Google Drive first.');
      return;
    }
    setBusyDrive(true);
    try {
      const files = await listDriveBackups({ accessToken: token, space: driveSpace });
      setDriveFiles(files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to list Drive backups.');
    } finally {
      setBusyDrive(false);
    }
  };

  const handleDriveStageRestore = async (fileId: string) => {
    setError(null);
    if (backupPassword.trim().length < 4) {
      setError('Enter the backup encryption passphrase to decrypt and stage this snapshot.');
      return;
    }
    const token = await oauthAdapter.getAccessToken();
    if (!token) return;
    setBusyDrive(true);
    try {
      const key = await deriveBackupKey();
      const comparison = await stageRestoreFromDrive({
        fileId,
        accessToken: token,
        encryptionKey: key,
        liveAdapter: getStorageAdapter(),
      });
      setStagedRestore(comparison);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive backup validation failed.');
    } finally {
      setBusyDrive(false);
    }
  };

  const handleEnsureDefaultRoles = async () => {
    setError(null);
    if (!canManageUsers) {
      setError('RBAC: Manage Users permission required.');
      return;
    }
    const defaults = createDefaultRoleRecords(company.id, new Date().toISOString(), (name) =>
      makeEntityId(`role-${name.toLowerCase()}`),
    );
    const existingNames = new Set(workspace.rolesPermissions.map((r) => r.name.toLowerCase()));
    const missing = defaults.filter((r) => !existingNames.has(r.name.toLowerCase()));
    if (missing.length === 0) {
      setFeedback('All 4 default RBAC roles already exist.');
      return;
    }
    await getStorageAdapter().rolesPermissions.upsertMany(missing);
    setFeedback(`Added ${missing.length} default RBAC role(s).`);
    await onRefresh();
  };

  const handleToggleRolePerm = async (role: RolePermissions, key: typeof ALL_PERMISSION_KEYS[number]) => {
    if (!canManageUsers) {
      setError('RBAC: Manage Users permission required.');
      return;
    }
    const current = hasPermission(role, key);
    const updated = toggleRolePermission(role, key, !current);
    await getStorageAdapter().rolesPermissions.upsert(updated);
    await onRefresh();
  };

  const handleAddOperatorUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!canManageUsers) {
      setError('RBAC: Manage Users permission required.');
      return;
    }
    if (!newUserName.trim()) return;
    const now = new Date().toISOString();
    const user: User = {
      id: makeEntityId('usr'),
      company_id: company.id,
      role_id: newUserRoleId || workspace.rolesPermissions[0]?.id || 'role-staff',
      display_name: newUserName.trim(),
      email: null,
      pin_hash: null,
      is_active: 1,
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    };
    await getStorageAdapter().users.upsert(user);
    setNewUserName('');
    setFeedback(`Added operator "${user.display_name}".`);
    await onRefresh();
  };

  const recoveryCheck = validateAppLockRecovery({
    totpEnabled,
    totpSecretBase32: totpSecret,
    gmailRecoveryVerified: gmailVerified,
    securityQuestions: hashedQuestions,
  });

  const handleSaveCompany = async () => {
    setError(null);
    setFeedback(null);
    const now = new Date().toISOString();
    await getStorageAdapter().companies.upsert({
      ...company,
      base_currency_code: currencyCode.trim().toUpperCase() || 'INR',
      rounding_rule: roundingRule,
      number_locale: numberLocale,
      date_format: dateFormat,
      updated_at: now,
    });
    setFeedback('Company currency, rounding, and locale settings saved.');
    await onRefresh();
  };

  const handleCreateFy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newFyStart > newFyEnd) {
      setError('FY start date must be on or before end date.');
      return;
    }
    const now = new Date().toISOString();
    const fy: FinancialYear = {
      id: makeEntityId('fy'),
      company_id: company.id,
      label: newFyLabel.trim(),
      start_date: newFyStart,
      end_date: newFyEnd,
      is_current: 0,
      rollover_recalc_at: null,
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    };
    await getStorageAdapter().financialYears.upsert(fy);
    setFeedback(`Created fiscal year ${fy.label}.`);
    await onRefresh();
  };

  const handleSaveWeights = async () => {
    setError(null);
    const sum =
      weights.target_hit +
      weights.attendance_consistency +
      weights.advance_discipline +
      weights.tenure_role_weight;
    if (sum !== 100) {
      setError(`Performance points weights must sum to 100 (currently ${sum}).`);
      return;
    }
    const now = new Date().toISOString();
    await getStorageAdapter().settings.upsert({
      id: existingWeightsSetting?.id ?? makeEntityId('set'),
      company_id: company.id,
      key: 'performance_points_weights',
      value_json: JSON.stringify(weights),
      is_deleted: 0,
      created_at: existingWeightsSetting?.created_at ?? now,
      updated_at: now,
    });
    setFeedback('Performance points weights saved.');
    await onRefresh();
  };

  const handleSaveForwardFx = async () => {
    setError(null);
    const serialized: ForwardFxRateMap = {};
    for (const [code, raw] of Object.entries(fxDraftMap)) {
      try {
        const parsed = parseExchangeRateE6(raw);
        if (parsed <= 0n) throw new Error('must be > 0');
        serialized[code.toUpperCase()] = parsed.toString(10);
      } catch {
        setError(`Invalid exchange rate for ${code}: "${raw}".`);
        return;
      }
    }
    const now = new Date().toISOString();
    await getStorageAdapter().settings.upsert({
      id: existingFxSetting?.id ?? makeEntityId('set'),
      company_id: company.id,
      key: FORWARD_FX_SETTINGS_KEY,
      value_json: JSON.stringify(serialized),
      is_deleted: 0,
      created_at: existingFxSetting?.created_at ?? now,
      updated_at: now,
    });
    setFeedback('Forward-only exchange rates saved. Locked historical transaction rates are unchanged.');
    await onRefresh();
  };

  const handleAddFxCurrency = () => {
    const code = newFxCode.trim().toUpperCase();
    if (code.length !== 3) {
      setError('Enter a 3-letter ISO currency code (e.g., JPY).');
      return;
    }
    setFxDraftMap((prev) => ({ ...prev, [code]: newFxRate || '1.000000' }));
    setNewFxCode('');
    setNewFxRate('1.000000');
  };

  const handleAddSecurityQuestion = async () => {
    if (!secQuestion.trim() || !secAnswer.trim()) return;
    const hashed = await hashSecurityAnswer(makeEntityId('sq'), secQuestion.trim(), secAnswer);
    setHashedQuestions((prev) => [...prev, hashed]);
    setSecAnswer('');
    setFeedback('Security question answer hashed with salted PBKDF2.');
  };

  const handleEnableAppLock = async () => {
    setError(null);
    const skew = await checkClockSkew(getStorageAdapter());
    if (skew.isSkewed) {
      onClockSkew(skew);
      return;
    }
    if (!recoveryCheck.allowed) {
      setError(recoveryCheck.reason);
      return;
    }
    if (lockPin.trim().length < 4) {
      setError('Enter a PIN or passphrase (at least 4 characters).');
      return;
    }
    const dek = generateRandomDek();
    const envelope = await wrapDekWithPassphrase(dek, lockPin.trim());
    const keyStore = new WebKeyStore();
    await keyStore.setWrappedDek(envelope);
    configureAppLock({
      enabled: true,
      idleTimeout,
      totpEnabled,
      totpSecretBase32: totpSecret,
      gmailRecoveryVerified: gmailVerified,
      securityQuestions: hashedQuestions,
    });
    setAppLockEnabled(true);
    setLockPin('');
    setFeedback(`Optional App Lock enabled (${recoveryCheck.configuredCount}/3 recovery methods configured, idle timeout: ${idleTimeout}).`);
  };

  const handleExportBackup = async () => {
    setError(null);
    setFeedback(null);
    if (backupPassword.trim().length < 4) {
      setError('Enter a backup passphrase (min 4 chars) to AES-GCM encrypt your .saltrack file.');
      return;
    }
    try {
      // Derive a deterministic 32-byte key from backup passphrase via SHA-256 for simple portable export
      const encoded = new TextEncoder().encode(backupPassword.trim());
      const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      const keyBytes = new Uint8Array(hashBuf);
      const payload = await exportEncryptedBackup(getStorageAdapter(), keyBytes, {
        includePhotos: includePhotosInBackup,
      });
      const filename = `saltrack-${new Date().toISOString().slice(0, 10)}.saltrack`;
      downloadTextFile(filename, payload, 'application/json');
      setFeedback(`Downloaded encrypted backup ${filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleStageRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setFeedback(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (backupPassword.trim().length < 4) {
      setError('Enter the backup passphrase before staging restore.');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const encoded = new TextEncoder().encode(backupPassword.trim());
      const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      const keyBytes = new Uint8Array(hashBuf);
      const comparison = await stageAndValidateBackup(text, keyBytes, getStorageAdapter());
      setStagedRestore(comparison);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to validate .saltrack backup.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!stagedRestore) return;
    setBusyRestore(true);
    try {
      await applyStagedBackup(getStorageAdapter(), stagedRestore);
      setStagedRestore(null);
      setFeedback('Backup restored atomically inside a transaction.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusyRestore(false);
    }
  };

  const otpUri = buildOtpAuthUri({
    secretBase32: totpSecret,
    accountName: company.name,
  });

  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
      <div className="lg:sticky lg:top-0">
        <SettingsSubNav
          activeSection={activeSettingsSection}
          onSelect={(sec) => {
            setActiveSettingsSection(sec);
            const el = document.getElementById(`settings-sec-${sec}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          theme={theme}
          onThemeChange={onThemeChange}
        />
      </div>
      <div className="min-w-0 flex-1 space-y-6">
      {feedback && (
        <div
          className="rounded-lg border px-4 py-2 text-xs font-semibold"
          style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
        >
          {feedback}
        </div>
      )}
      {error && (
        <div
          className="rounded-lg border px-4 py-2 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--warning-bg)',
            borderColor: 'var(--warning-border)',
            color: 'var(--warning-text)',
          }}
        >
          {error}
        </div>
      )}

      {/* Company, Currency & Locale */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <h2 className="text-sm font-bold">Company, Currency &amp; Locale</h2>
        <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Active Industry Preset: <strong className="capitalize">{company.industry_template ?? 'custom'}</strong>
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="text-xs font-semibold">Base Currency</label>
            <input
              type="text"
              maxLength={3}
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
              className="mt-1 w-full rounded-md border px-3 py-1.5 font-mono text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
          </div>
          <div>
            <label className="text-xs font-semibold">Rounding Rule</label>
            <select
              value={roundingRule}
              onChange={(e) => setRoundingRule(e.target.value as RoundingRule)}
              className="mt-1 w-full rounded-md border px-2.5 py-1.5 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="0.01">Nearest 0.01</option>
              <option value="0.50">Nearest 0.50</option>
              <option value="1">Nearest 1.00</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold">Number Format</label>
            <select
              value={numberLocale}
              onChange={(e) => setNumberLocale(e.target.value as NumberLocale)}
              className="mt-1 w-full rounded-md border px-2.5 py-1.5 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="indian">Indian (1,00,000.00)</option>
              <option value="international">International (100,000.00)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold">Date Format</label>
            <select
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value as DateFormat)}
              className="mt-1 w-full rounded-md border px-2.5 py-1.5 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="DD/MM/YYYY">DD/MM/YYYY</option>
              <option value="MM/DD/YYYY">MM/DD/YYYY</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold">{t('settings.language')}</label>
            <select
              aria-label="Interface language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="mt-1 w-full rounded-md border px-2.5 py-1.5 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              {AVAILABLE_LOCALES.map((loc) => (
                <option key={loc.code} value={loc.code}>
                  {loc.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold">Display Theme</label>
            <select
              value={theme}
              onChange={(e) => onThemeChange(e.target.value as ThemeMode)}
              className="mt-1 w-full rounded-md border px-2.5 py-1.5 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="high-contrast">High Contrast</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSaveCompany}
          className="mt-4 rounded-lg px-4 py-2 text-xs font-semibold"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
        >
          Save Company Preferences
        </button>
      </section>

      {/* Fiscal Years Manager */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <h2 className="flex items-center gap-2 text-sm font-bold">
          <CalendarPlus className="h-4 w-4" style={{ color: 'var(--accent)' }} /> Fiscal Years (Editable — No Hard Locks)
        </h2>

        <div className="mt-3 flex flex-wrap gap-2">
          {workspace.financialYears.map((fy) => (
            <button
              key={fy.id}
              type="button"
              onClick={() => onSelectFy(fy.id)}
              className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: fy.id === activeFy.id ? 'var(--accent-soft)' : 'var(--bg-app)',
                borderColor: fy.id === activeFy.id ? 'var(--accent)' : 'var(--border-color)',
              }}
            >
              {fy.label} ({fy.start_date} → {fy.end_date}){fy.is_current === 1 ? ' · Current' : ' · Archived'}
            </button>
          ))}
        </div>

        <form onSubmit={handleCreateFy} className="mt-4 grid gap-2 sm:grid-cols-4">
          <input
            type="text"
            value={newFyLabel}
            onChange={(e) => setNewFyLabel(e.target.value)}
            placeholder="FY 2027-28"
            className="rounded-md border px-3 py-1.5 text-sm"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <input
            type="date"
            value={newFyStart}
            onChange={(e) => setNewFyStart(e.target.value)}
            className="rounded-md border px-3 py-1.5 text-sm"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <input
            type="date"
            value={newFyEnd}
            onChange={(e) => setNewFyEnd(e.target.value)}
            className="rounded-md border px-3 py-1.5 text-sm"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <button
            type="submit"
            className="rounded-md px-3 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            + Create Fiscal Year
          </button>
        </form>
      </section>

      {/* Performance Points Weights */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <h2 className="text-sm font-bold">Performance Points Scoring Weights (Must sum to 100%)</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ['target_hit', 'Target Hit'],
              ['attendance_consistency', 'Attendance / Consistency'],
              ['advance_discipline', 'Advance Discipline'],
              ['tenure_role_weight', 'Tenure / Role Weight'],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <div className="flex justify-between text-xs font-semibold">
                <span>{label}</span>
                <span className="font-mono">{weights[key]}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={weights[key]}
                onChange={(e) => setWeights((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                className="mt-1 w-full"
              />
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={handleSaveWeights}
          className="mt-4 rounded-lg px-4 py-2 text-xs font-semibold"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
        >
          Save Weights
        </button>
      </section>

      {/* Forward-Only Exchange Rates Table */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">
            Exchange Rates Table (Base: {company.base_currency_code})
          </h2>
          <span
            className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--accent-soft)' }}
          >
            Forward-Only · Historical Locked Rates Never Shift
          </span>
        </div>
        <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
          1 unit of foreign currency expressed in <strong>{company.base_currency_code}</strong> (6-decimal fixed-point, zero floats). Applies strictly to future entries.
        </p>

        <div className="mt-3 overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
          <table className="w-full text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-3 py-2 font-semibold">Currency</th>
                <th className="px-3 py-2 font-semibold">Rate to {company.base_currency_code}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(fxDraftMap).map(([code, rateStr]) => (
                <tr key={code} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2 font-mono font-bold">{code}</td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      aria-label={`Forward exchange rate for ${code}`}
                      value={rateStr}
                      onChange={(e) =>
                        setFxDraftMap((prev) => ({ ...prev, [code]: e.target.value }))
                      }
                      className="w-40 rounded border px-2 py-1 font-mono text-xs tabular-nums"
                      style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="text"
            maxLength={3}
            value={newFxCode}
            onChange={(e) => setNewFxCode(e.target.value.toUpperCase())}
            placeholder="ISO (e.g. JPY)"
            className="w-28 rounded border px-2.5 py-1.5 font-mono text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <input
            type="text"
            value={newFxRate}
            onChange={(e) => setNewFxRate(e.target.value)}
            placeholder="Rate"
            className="w-32 rounded border px-2.5 py-1.5 font-mono text-xs tabular-nums"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <button
            type="button"
            onClick={handleAddFxCurrency}
            className="rounded border px-3 py-1.5 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            + Add Currency
          </button>
          <button
            type="button"
            onClick={handleSaveForwardFx}
            className="ml-auto rounded-lg px-4 py-1.5 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            Save Forward Rates
          </button>
        </div>
      </section>

      {/* Optional App Lock & 2-of-3 Recovery */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Lock className="h-4 w-4" style={{ color: 'var(--accent)' }} /> Optional App Lock &amp; 2FA Recovery
          </h2>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
            style={{ backgroundColor: appLockEnabled ? 'var(--accent-soft)' : 'var(--bg-subtle)' }}
          >
            {appLockEnabled ? 'Enabled' : 'Disabled by default'} · Recovery {recoveryCheck.configuredCount}/3
          </span>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border p-3 text-xs" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={totpEnabled}
                onChange={(e) => setTotpEnabled(e.target.checked)}
              />
              1. Authenticator TOTP (`otpauth`)
            </label>
            <p className="mt-2 font-mono break-all text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Secret: {totpSecret}
            </p>
            <p className="mt-1 truncate text-[10px]" title={otpUri} style={{ color: 'var(--text-secondary)' }}>
              {otpUri}
            </p>
          </div>

          <div className="rounded-lg border p-3 text-xs" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={gmailVerified}
                onChange={(e) => setGmailVerified(e.target.checked)}
              />
              2. Gmail Recovery Verification
            </label>
            <p className="mt-2" style={{ color: 'var(--text-secondary)' }}>
              Verified OAuth identity will be linked automatically in Phase 1.4.
            </p>
          </div>

          <div className="rounded-lg border p-3 text-xs" style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}>
            <div className="font-semibold">3. Hashed Security Questions ({hashedQuestions.length})</div>
            <input
              type="text"
              value={secQuestion}
              onChange={(e) => setSecQuestion(e.target.value)}
              className="mt-1.5 w-full rounded border px-2 py-1"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            />
            <div className="mt-1.5 flex gap-1.5">
              <input
                type="password"
                value={secAnswer}
                onChange={(e) => setSecAnswer(e.target.value)}
                placeholder="Answer"
                className="w-full rounded border px-2 py-1"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
              />
              <button
                type="button"
                onClick={handleAddSecurityQuestion}
                className="rounded border px-2 py-1 font-semibold"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Hash
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={lockPin}
            onChange={(e) => setLockPin(e.target.value)}
            placeholder="PIN / Passphrase"
            className="rounded-md border px-3 py-1.5 text-sm"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <select
            aria-label="Idle auto-lock timeout"
            value={idleTimeout}
            onChange={(e) => setIdleTimeout(e.target.value as '5m' | '15m' | '30m' | 'Never')}
            className="rounded-md border px-3 py-1.5 text-sm"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <option value="5m">Auto-lock: 5m</option>
            <option value="15m">Auto-lock: 15m</option>
            <option value="30m">Auto-lock: 30m</option>
            <option value="Never">Auto-lock: Never</option>
          </select>
          <button
            type="button"
            onClick={handleEnableAppLock}
            className="rounded-lg px-4 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            Enable App Lock (Requires 2/3 Recovery)
          </button>
        </div>
      </section>

      {/* Encrypted .saltrack Backup & Restore Staging */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <h2 className="flex items-center gap-2 text-sm font-bold">
          <ShieldCheck className="h-4 w-4" style={{ color: 'var(--accent)' }} /> Encrypted `.saltrack` Backup &amp; Restore
        </h2>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={backupPassword}
            onChange={(e) => setBackupPassword(e.target.value)}
            placeholder="Backup encryption passphrase"
            className="rounded-md border px-3 py-1.5 text-sm"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <button
            type="button"
            disabled={!canExportBackup}
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Download className="h-3.5 w-3.5" /> {canExportBackup ? 'Download .saltrack' : 'Locked (RBAC)'}
          </button>
          <label
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <Upload className="h-3.5 w-3.5" /> Stage Restore File
            <input type="file" accept=".saltrack,.json" onChange={handleStageRestoreFile} className="hidden" />
          </label>
        </div>

        {/* Include Photo Proofs Toggle & Storage Quota Monitor */}
        <div
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
          style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
        >
          <label className="inline-flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={includePhotosInBackup}
              onChange={(e) => setIncludePhotosInBackup(e.target.checked)}
            />
            <span>Include Photo Proofs in `.saltrack` Backup</span>
          </label>
          <span className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Photos: {formatBytes(totalPhotoBytes)}
            {quotaInfo && quotaInfo.quota > 0
              ? ` · Browser Storage: ${formatBytes(quotaInfo.usage)} / ${formatBytes(quotaInfo.quota)}`
              : ' · Storage quota estimate unavailable'}
          </span>
        </div>

        {/* Google Drive Encrypted Backup Controls */}
        <div
          className="mt-4 space-y-3 rounded-lg border p-4 text-xs"
          style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <Cloud className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
              <span>Google Drive Encrypted Sync ({oauthStatus.modeDescription})</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Google Drive backup folder space"
                value={driveSpace}
                onChange={(e) => setDriveSpace(e.target.value as DriveBackupSpace)}
                className="rounded border px-2 py-1 text-xs"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
              >
                <option value="appDataFolder">Hidden appDataFolder</option>
                <option value="visibleFolder">Visible SalTrack Backups/</option>
              </select>
              <label className="inline-flex items-center gap-1">
                <span>Keep</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={retentionCount}
                  onChange={(e) => setRetentionCount(Math.max(1, Number(e.target.value) || 10))}
                  className="w-14 rounded border px-1.5 py-1 text-xs font-mono"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
                />
              </label>
              {!driveConnected ? (
                <button
                  type="button"
                  onClick={handleDriveSignIn}
                  className="rounded border px-2.5 py-1 font-semibold"
                  style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                >
                  Connect Google Drive
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busyDrive || !canExportBackup}
                    onClick={handleDriveUpload}
                    className="rounded px-2.5 py-1 font-semibold disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                  >
                    Upload Snapshot
                  </button>
                  <button
                    type="button"
                    disabled={busyDrive}
                    onClick={handleDriveRefreshList}
                    className="rounded border px-2.5 py-1 font-semibold"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    Refresh List
                  </button>
                  <button
                    type="button"
                    onClick={handleDriveSignOut}
                    className="rounded border px-2.5 py-1"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </div>

          {oauthStatus.warning && (
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {oauthStatus.warning}
            </p>
          )}
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {GOOGLE_OAUTH_TESTING_NOTICE}
          </p>

          {oauthStatus.platform === 'web' && !envClientId && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                aria-label="Google OAuth Client ID override"
                placeholder="Optional: paste Google Web Client ID (*.apps.googleusercontent.com)"
                value={clientIdOverrideInput}
                onChange={(e) => setClientIdOverrideInput(e.target.value)}
                className="min-w-[260px] flex-1 rounded border px-2.5 py-1.5 font-mono text-[11px]"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
              />
              <button
                type="button"
                onClick={handleSaveClientIdOverride}
                className="rounded border px-2.5 py-1.5 text-[11px] font-semibold"
                style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
              >
                Save Client ID
              </button>
            </div>
          )}

          {driveFiles.length > 0 && (
            <ul className="divide-y rounded border" style={{ borderColor: 'var(--border-color)' }}>
              {driveFiles.map((f) => (
                <li key={f.id} className="flex items-center justify-between px-3 py-2">
                  <div>
                    <div className="font-mono font-semibold">{f.name}</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      {f.createdTime} · {f.sizeBytes} bytes · {f.space}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDriveStageRestore(f.id)}
                    className="rounded border px-2.5 py-1 font-semibold"
                    style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                  >
                    Stage Restore
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Local Multi-User RBAC & Operator Users */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Users className="h-4 w-4" style={{ color: 'var(--accent)' }} /> Local Users &amp; RBAC Permission Matrix
          </h2>
          <button
            type="button"
            disabled={!canManageUsers}
            onClick={handleEnsureDefaultRoles}
            className="rounded-md border px-3 py-1 text-xs font-semibold disabled:opacity-50"
            style={{ borderColor: 'var(--border-color)' }}
          >
            Ensure 4 Default Roles
          </button>
        </div>

        <div className="mt-3 overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
          <table className="w-full text-left text-xs">
            <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
              <tr>
                <th className="px-3 py-2 font-semibold">Role</th>
                {ALL_PERMISSION_KEYS.map((key) => (
                  <th key={key} className="px-2 py-2 text-center font-semibold">
                    {PERMISSION_LABELS[key]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {workspace.rolesPermissions.map((role) => (
                <tr key={role.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2 font-semibold">
                    {role.name}
                    {role.is_system_role === 1 ? ' (Protected)' : ''}
                  </td>
                  {ALL_PERMISSION_KEYS.map((key) => (
                    <td key={key} className="px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={hasPermission(role, key)}
                        disabled={!canManageUsers || (role.is_system_role === 1 && role.name === 'Owner')}
                        onChange={() => handleToggleRolePerm(role, key)}
                        aria-label={`${role.name} ${PERMISSION_LABELS[key]}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddOperatorUser} className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newUserName}
            onChange={(e) => setNewUserName(e.target.value)}
            placeholder="New operator display name"
            className="rounded-md border px-3 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
          <select
            aria-label="New operator role"
            value={newUserRoleId || workspace.rolesPermissions[0]?.id || ''}
            onChange={(e) => setNewUserRoleId(e.target.value)}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            {workspace.rolesPermissions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!canManageUsers}
            className="rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {canManageUsers ? '+ Add Operator' : 'Locked (RBAC)'}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap gap-2">
          {workspace.users.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => onSelectUser(u.id)}
              className="rounded-full border px-3 py-1 text-xs font-medium"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            >
              Switch to: <strong>{u.display_name}</strong> (
              {workspace.rolesPermissions.find((r) => r.id === u.role_id)?.name ?? 'User'})
            </button>
          ))}
        </div>
      </section>

      {/* Live Team Sync (Supabase — Optional V2) */}
      <section
        className="rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Cloud className="h-4 w-4" style={{ color: 'var(--accent)' }} /> Live Team Sync (Supabase — Optional V2)
          </h2>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
            style={{
              backgroundColor: supabaseStatus.configured ? 'var(--accent-soft)' : 'var(--bg-subtle)',
            }}
          >
            {supabaseStatus.configured ? 'Configured' : 'Offline Only'}
          </span>
        </div>

        <p className="mt-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {supabaseStatus.message} Free tier covers small SMB teams (~500 MB database, 50k monthly active users); local storage always remains the offline source of truth.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            aria-label="Non-financial conflict strategy"
            value={syncStrategy}
            onChange={(e) => setSyncStrategy(e.target.value as ConflictStrategy)}
            className="rounded-md border px-2.5 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          >
            <option value="flag_for_review">Conflict Policy: Flag All for Review</option>
            <option value="last_write_wins">Metadata: Last-Write-Wins (Money always flagged)</option>
          </select>

          <button
            type="button"
            disabled={busySync}
            onClick={async () => {
              setSyncMessage(null);
              const transport = createSupabaseTransportIfConfigured();
              if (!transport) {
                setSyncMessage('Not configured — set VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY in .env.');
                return;
              }
              setBusySync(true);
              try {
                const res = await transport.ping();
                setSyncMessage(res.message);
                setSyncState({ status: res.ok ? 'synced' : 'error' });
              } finally {
                setBusySync(false);
              }
            }}
            className="rounded-md border px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            style={{ borderColor: 'var(--border-color)' }}
          >
            Test Connection
          </button>

          <button
            type="button"
            disabled={busySync}
            onClick={async () => {
              setSyncMessage(null);
              const transport = createSupabaseTransportIfConfigured();
              if (!transport) {
                setSyncMessage('Offline-only mode active. Changes remain safely in local storage.');
                return;
              }
              setBusySync(true);
              try {
                const store = new LocalStorageOutboxStore();
                const pushed = await pushPendingChanges({ store, transport });
                const remainingPending = store.list().filter((i) => i.status === 'pending').length;
                const now = new Date().toISOString();
                setSyncState({
                  status:
                    pushed.conflictCount > 0
                      ? 'conflict'
                      : pushed.failedCount > 0
                        ? 'error'
                        : remainingPending > 0
                          ? 'pending'
                          : 'synced',
                  pendingCount: remainingPending,
                  lastSyncedAt: now,
                });
                setSyncMessage(
                  `Sync finished: ${pushed.syncedCount} pushed, ${pushed.conflictCount} conflicts, ${pushed.retriedCount} queued for retry.`,
                );
              } finally {
                setBusySync(false);
              }
            }}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            Sync Now
          </button>

          {lastSyncedAt && (
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Last sync: {lastSyncedAt.slice(11, 19)} UTC
            </span>
          )}
        </div>

        {syncMessage && (
          <p className="mt-2 text-xs font-medium" style={{ color: 'var(--accent)' }}>
            {syncMessage}
          </p>
        )}
      </section>

      <div id="settings-sec-accessibility">
        <AccessibilitySettingsCard />
      </div>

      <div id="settings-sec-workflow">
        <NavigationPreferencesCard />
      </div>

      {/* Restore Comparison Confirmation Dialog */}
      {stagedRestore && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div
            className="w-full max-w-lg rounded-xl border p-6 shadow-xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--warning-border)' }}
          >
            <h2 className="text-base font-bold">Compare Backup vs. Local Data</h2>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              SHA-256 checksum verified · Schema v{stagedRestore.schemaVersion} · Created {stagedRestore.createdAt}
            </p>
            <table className="mt-4 w-full text-left text-xs">
              <thead style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr>
                  <th className="px-3 py-2 font-semibold">Metric</th>
                  <th className="px-3 py-2 text-right font-semibold">Local</th>
                  <th className="px-3 py-2 text-right font-semibold">Backup</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2">Employees</td>
                  <td className="px-3 py-2 text-right font-mono">{stagedRestore.localCounts.employees}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold">{stagedRestore.backupCounts.employees}</td>
                </tr>
                <tr className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2">Work Logs</td>
                  <td className="px-3 py-2 text-right font-mono">{stagedRestore.localCounts.work_logs}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold">{stagedRestore.backupCounts.work_logs}</td>
                </tr>
                <tr className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2">Ledger Entries</td>
                  <td className="px-3 py-2 text-right font-mono">{stagedRestore.localCounts.ledger_entries}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold">{stagedRestore.backupCounts.ledger_entries}</td>
                </tr>
                <tr className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <td className="px-3 py-2">Latest Timestamp</td>
                  <td className="px-3 py-2 text-right font-mono">{stagedRestore.localLatestAt ?? 'None'}</td>
                  <td className="px-3 py-2 text-right font-mono">{stagedRestore.backupLatestAt ?? 'None'}</td>
                </tr>
              </tbody>
            </table>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStagedRestore(null)}
                className="rounded-lg border px-4 py-2 text-xs font-medium"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyRestore}
                onClick={handleConfirmRestore}
                className="rounded-lg px-4 py-2 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                {busyRestore ? 'Restoring...' : 'Overwrite Local with Backup'}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
