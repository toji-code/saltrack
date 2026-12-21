import { Type } from 'lucide-react';
import {
  useAppStore,
  type FontFamilyMode,
  type FontSizeScale,
  type FontWeightMode,
} from '../store/useAppStore';

export function AccessibilitySettingsCard() {
  const {
    fontSizeScale,
    fontFamilyMode,
    fontWeightMode,
    customCycleDays,
    setFontPrefs,
    setCustomCycleDays,
  } = useAppStore();

  return (
    <section
      className="rounded-xl border p-5"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
    >
      <div className="mb-3 flex items-center gap-2">
        <Type className="h-4 w-4" style={{ color: 'var(--accent)' }} />
        <h2 className="text-sm font-bold">Font, Accessibility &amp; Custom Cycle Days</h2>
      </div>
      <p className="mb-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
        Age-friendly readable scaling across tables, cards, and forms without breaking tabular numeral alignment.
      </p>

      <div className="grid gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <div className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Font Size Scale
          </div>
          <div className="flex gap-1.5">
            {(
              [
                ['normal', 'Normal (16.5px)'],
                ['large', 'Large (18px)'],
                ['xlarge', 'XL (19.5px)'],
              ] as [FontSizeScale, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFontPrefs({ fontSizeScale: id })}
                className="flex-1 rounded-lg border px-2 py-1.5 font-semibold"
                style={{
                  backgroundColor: fontSizeScale === id ? 'var(--accent-soft)' : 'var(--bg-app)',
                  borderColor: fontSizeScale === id ? 'var(--accent)' : 'var(--border-color)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Font Family
          </div>
          <div className="flex gap-1.5">
            {(
              [
                ['system', 'Sans'],
                ['rounded', 'Clean'],
                ['serif', 'Serif'],
              ] as [FontFamilyMode, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFontPrefs({ fontFamilyMode: id })}
                className="flex-1 rounded-lg border px-2 py-1.5 font-semibold"
                style={{
                  backgroundColor: fontFamilyMode === id ? 'var(--accent-soft)' : 'var(--bg-app)',
                  borderColor: fontFamilyMode === id ? 'var(--accent)' : 'var(--border-color)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Text Weight
          </div>
          <div className="flex gap-1.5">
            {(
              [
                ['normal', 'Regular'],
                ['medium', 'Medium'],
              ] as [FontWeightMode, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFontPrefs({ fontWeightMode: id })}
                className="flex-1 rounded-lg border px-2 py-1.5 font-semibold"
                style={{
                  backgroundColor: fontWeightMode === id ? 'var(--accent-soft)' : 'var(--bg-app)',
                  borderColor: fontWeightMode === id ? 'var(--accent)' : 'var(--border-color)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="space-y-1.5">
          <span className="block font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Custom Pay Cycle (Days)
          </span>
          <input
            type="number"
            min={1}
            max={365}
            value={customCycleDays}
            onChange={(e) => setCustomCycleDays(Number(e.target.value) || 30)}
            className="w-full rounded-lg border px-3 py-1.5 font-mono"
            style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
          />
        </label>
      </div>
    </section>
  );
}
