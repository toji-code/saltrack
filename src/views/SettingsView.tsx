import { useState } from 'react';
import {
  CalendarPlus,
  Cloud,
  Download,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { DateFormat, NumberLocale, RoundingRule } from '../core/money';
import {
  DEFAULT_PERFORMANCE_POINTS_WEIGHTS,
  type Company,
  type FinancialYear,
  type PerformancePointsWeights,
  type ThemeMode,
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
import { getStorageAdapter } from '../storage';
import { makeEntityId, type WorkspaceSnapshot } from '../storage/queries';
import { downloadTextFile } from '../utils/export';

interface SettingsViewProps {
  workspace: WorkspaceSnapshot;
  company: Company;
  activeFy: FinancialYear;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  onSelectFy: (fyId: string) => void;
  onRefresh: () => Promise<void>;
  onClockSkew: (status: ClockSkewStatus) => void;
}

export function SettingsView({
  workspace,
  company,
  activeFy,
  theme,
  onThemeChange,
  onSelectFy,
  onRefresh,
  onClockSkew,
}: SettingsViewProps) {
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
      const payload = await exportEncryptedBackup(getStorageAdapter(), keyBytes);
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
    <div className="space-y-6">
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
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Download className="h-3.5 w-3.5" /> Download `.saltrack`
          </button>
          <label
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <Upload className="h-3.5 w-3.5" /> Stage Restore File
            <input type="file" accept=".saltrack,.json" onChange={handleStageRestoreFile} className="hidden" />
          </label>
        </div>

        {/* Google Drive placeholder (Phase 1.4) */}
        <div
          className="mt-4 flex items-center gap-3 rounded-lg border p-3 text-xs"
          style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
        >
          <Cloud className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <div>
            <strong>Google Drive Sync (`appDataFolder` + `SalTrack Backups/`):</strong> Connecting in Phase 1.4 via dual OAuth 2.0 adapter (loopback for Tauri desktop, HTTPS redirect for Web).
          </div>
        </div>
      </section>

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
  );
}
