import { useState } from 'react';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { t } from '../lib/i18n';
import { checkClockSkew, type ClockSkewStatus } from '../security/clockSkew';
import {
  WebKeyStore,
  generateRandomDek,
  unwrapDekWithPassphrase,
  verifySecurityAnswer,
  verifyTotpCode,
  wrapDekWithPassphrase,
  type HashedSecurityQuestion,
} from '../security/crypto';
import { getStorageAdapter } from '../storage';

interface AppLockOverlayProps {
  isLocked: boolean;
  totpEnabled: boolean;
  totpSecretBase32: string;
  gmailRecoveryVerified: boolean;
  securityQuestions: readonly HashedSecurityQuestion[];
  onUnlock: () => void;
  onClockSkew: (status: ClockSkewStatus) => void;
}

export function AppLockOverlay({
  isLocked,
  totpEnabled,
  totpSecretBase32,
  gmailRecoveryVerified,
  securityQuestions,
  onUnlock,
  onClockSkew,
}: AppLockOverlayProps) {
  const [pinInput, setPinInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Recovery mode
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [gmailConfirmed, setGmailConfirmed] = useState(false);
  const [secAnswer, setSecAnswer] = useState('');
  const [newPin, setNewPin] = useState('');

  if (!isLocked) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!pinInput.trim()) {
      setError('Enter your PIN or passphrase.');
      return;
    }
    setBusy(true);
    try {
      const store = new WebKeyStore();
      const wrapped = await store.getWrappedDek();
      if (!wrapped) {
        onUnlock();
        return;
      }
      await unwrapDekWithPassphrase(wrapped, pinInput.trim());
      setPinInput('');
      onUnlock();
    } catch {
      setError('Incorrect PIN or passphrase. Please try again or use 2FA Recovery.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPin.trim().length < 4) {
      setError('New PIN / passphrase must be at least 4 characters.');
      return;
    }

    setBusy(true);
    try {
      const skew = await checkClockSkew(getStorageAdapter());
      if (skew.isSkewed) {
        onClockSkew(skew);
        return;
      }

      let passedCount = 0;

      if (totpEnabled && totpCode.trim()) {
        const ok = await verifyTotpCode(totpSecretBase32, totpCode.trim());
        if (ok) passedCount += 1;
      }

      if (gmailRecoveryVerified && gmailConfirmed) {
        passedCount += 1;
      }

      if (securityQuestions.length > 0 && secAnswer.trim()) {
        const ok = await verifySecurityAnswer(securityQuestions[0]!, secAnswer.trim());
        if (ok) passedCount += 1;
      }

      if (passedCount < 2) {
        setError(
          `Recovery requires passing at least 2 of 3 configured methods (verified ${passedCount}/2).`,
        );
        return;
      }

      const store = new WebKeyStore();
      const newDek = generateRandomDek();
      const newEnvelope = await wrapDekWithPassphrase(newDek, newPin.trim());
      await store.setWrappedDek(newEnvelope);
      setRecoveryMode(false);
      setTotpCode('');
      setGmailConfirmed(false);
      setSecAnswer('');
      setNewPin('');
      onUnlock();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SalTrack App Lock"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div
        className="w-full max-w-md rounded-xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
      >
        <div className="flex items-center gap-3">
          <div
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {recoveryMode ? <KeyRound className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </div>
          <div>
            <h2 className="text-base font-bold">
              {recoveryMode ? t('lock.recoveryTitle') : t('lock.title')}
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {recoveryMode
                ? 'Verify at least 2 of 3 recovery methods to set a new PIN.'
                : 'Enter your PIN or passphrase to unwrap the workspace key.'}
            </p>
          </div>
        </div>

        {error && (
          <p
            className="mt-3 rounded-lg border px-3 py-2 text-xs font-medium"
            style={{
              backgroundColor: 'var(--warning-bg)',
              borderColor: 'var(--warning-border)',
              color: 'var(--warning-text)',
            }}
          >
            {error}
          </p>
        )}

        {!recoveryMode ? (
          <form onSubmit={handleUnlock} className="mt-4 space-y-3">
            <input
              autoFocus
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="PIN / Passphrase"
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
            >
              {busy ? 'Unlocking...' : 'Unlock Workspace'}
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setRecoveryMode(true);
              }}
              className="w-full text-center text-xs font-semibold"
              style={{ color: 'var(--accent)' }}
            >
              Forgot PIN? Use 2-of-3 Recovery
            </button>
          </form>
        ) : (
          <form onSubmit={handleRecoveryReset} className="mt-4 space-y-3 text-xs">
            {totpEnabled && (
              <div>
                <label className="font-semibold">1. Authenticator TOTP Code (6 digits)</label>
                <input
                  type="text"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  className="mt-1 w-full rounded border px-3 py-1.5 font-mono text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
            )}

            {gmailRecoveryVerified && (
              <label
                className="flex items-center gap-2 rounded border p-2.5 font-semibold"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <input
                  type="checkbox"
                  checked={gmailConfirmed}
                  onChange={(e) => setGmailConfirmed(e.target.checked)}
                />
                <span>2. Confirm verified Gmail recovery identity</span>
              </label>
            )}

            {securityQuestions.length > 0 && (
              <div>
                <label className="font-semibold">3. {securityQuestions[0]!.question}</label>
                <input
                  type="password"
                  value={secAnswer}
                  onChange={(e) => setSecAnswer(e.target.value)}
                  placeholder="Security answer"
                  className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                  style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
                />
              </div>
            )}

            <div>
              <label className="font-semibold">New PIN / Passphrase</label>
              <input
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="Min 4 characters"
                className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setRecoveryMode(false);
                }}
                className="flex-1 rounded-lg border px-3 py-2 font-medium"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                <ShieldCheck className="h-4 w-4" />
                Reset &amp; Unlock
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
