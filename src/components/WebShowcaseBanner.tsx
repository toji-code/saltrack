import { useState } from 'react';
import { Download, MonitorSmartphone, X } from 'lucide-react';
import { isTauriRuntime } from '../storage';

const DISMISS_KEY = 'saltrack_web_showcase_banner_dismissed';

/**
 * App-First Positioning Banner.
 * Shown ONLY in Web builds (`!isTauriRuntime()`), keeping https://saltracker.pages.dev/
 * positioned as the showcase, legal, and installer downloads portal while still letting
 * visitors explore the local offline preview bench in their browser.
 */
export function WebShowcaseBanner() {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (isTauriRuntime() || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(DISMISS_KEY, '1');
      }
    } catch {
      // Ignore storage errors gracefully
    }
  };

  return (
    <div
      role="region"
      aria-label="Download native SalTrack app"
      className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs sm:px-6"
      style={{
        backgroundColor: 'var(--accent-soft)',
        borderColor: 'var(--accent)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <MonitorSmartphone className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
        <span>
          <strong>App-First Payroll:</strong> SalTrack is built for native{' '}
          <strong>Windows, macOS, Linux, Android &amp; iOS</strong> (SQLCipher AES-256). This web
          page is the showcase &amp; local browser test bench.
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href="https://github.com/toji-code/saltrack/releases"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-semibold"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
        >
          <Download className="h-3.5 w-3.5" /> Download Installers
        </a>
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">
          Privacy
        </a>
        <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline">
          Terms
        </a>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss download banner"
          className="rounded p-0.5 hover:opacity-75"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
