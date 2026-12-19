import { ShieldCheck, X } from 'lucide-react';
import { t } from '../lib/i18n';

interface PrivacyPolicyModalProps {
  open: boolean;
  onClose: () => void;
}

export function PrivacyPolicyModal({ open, onClose }: PrivacyPolicyModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border p-6 shadow-xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-color)' }}>
          <h2 id="privacy-modal-title" className="flex items-center gap-2 text-base font-bold">
            <ShieldCheck className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            {t('privacy.title')}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close privacy policy">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 max-h-96 space-y-3 overflow-y-auto text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          <div>
            <h3 className="font-bold" style={{ color: 'var(--text-primary)' }}>
              1. Local-First &amp; Zero-Knowledge Architecture
            </h3>
            <p className="mt-1">
              SalTrack (by Saltrix) stores all employee records, work logs, rates, and payroll ledgers
              locally on your device (SQLite + SQLCipher on desktop/mobile; IndexedDB + Web Crypto on
              Web/PWA). Saltrix operates no central database holding your payroll data.
            </p>
          </div>
          <div>
            <h3 className="font-bold" style={{ color: 'var(--text-primary)' }}>
              2. Optional Google Drive Backup
            </h3>
            <p className="mt-1">
              When you explicitly connect Google Drive, SalTrack requests limited scopes
              (<code>drive.appdata</code> and <code>drive.file</code>) solely to upload, list, and
              restore your AES-256 encrypted <code>.saltrack</code> backup snapshots. No plaintext
              payroll data is ever uploaded or shared with third parties.
            </p>
          </div>
          <div>
            <h3 className="font-bold" style={{ color: 'var(--text-primary)' }}>
              3. Optional App Lock &amp; 2FA Recovery
            </h3>
            <p className="mt-1">
              App Lock is disabled by default. When enabled, security question answers are hashed
              with salted PBKDF2 and TOTP verification executes strictly client-side.
            </p>
          </div>
          <div>
            <h3 className="font-bold" style={{ color: 'var(--text-primary)' }}>
              4. Legal Disclaimer
            </h3>
            <p className="mt-1">{t('legal.disclaimer')}</p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-xs">
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
              style={{ color: 'var(--accent)' }}
            >
              Public Privacy Page
            </a>
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
              style={{ color: 'var(--accent)' }}
            >
              Terms of Service
            </a>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
