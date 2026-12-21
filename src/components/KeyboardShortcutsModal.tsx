import { Keyboard, X } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: readonly { keys: string; description: string }[] = [
  { keys: 'Ctrl + K', description: 'Open global command search' },
  { keys: 'Ctrl + F', description: 'Focus sidebar quick-filter input' },
  { keys: 'Alt + ← / →', description: 'Go Back / Forward in snapshot history' },
  { keys: 'Alt + S', description: 'Jump to Employees (Staff)' },
  { keys: 'Alt + W', description: 'Jump to Work Logs' },
  { keys: 'Alt + P', description: 'Jump to Payroll & Cycles' },
  { keys: '?', description: 'Toggle this Keyboard Shortcuts reference' },
  { keys: 'Escape', description: 'Close topmost modal/drawer, else Go Back' },
  { keys: 'Mouse 4 / 5', description: 'Hardware Back / Forward navigation' },
  { keys: 'Edge Drag / Swipe', description: 'Brave-style frosted Back / Forward gesture' },
];

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border p-5 shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Keyboard className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            Keyboard &amp; Gesture Shortcuts
          </h2>
          <button type="button" onClick={onClose} aria-label="Close shortcuts modal">
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="divide-y text-xs" style={{ borderColor: 'var(--border-color)' }}>
          {SHORTCUTS.map((s) => (
            <li key={s.keys} className="flex items-center justify-between gap-3 py-2">
              <span style={{ color: 'var(--text-secondary)' }}>{s.description}</span>
              <kbd
                className="shrink-0 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}
              >
                {s.keys}
              </kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
