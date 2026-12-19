import { useState } from 'react';
import { Briefcase, Building2, Factory, HardHat, ShoppingBag, Sparkles } from 'lucide-react';
import { INDUSTRY_PRESETS, seedSampleWorkspace } from '../core/templates';
import type { IndustryTemplate } from '../core/types';
import { getStorageAdapter } from '../storage';

interface OnboardingViewProps {
  onWorkspaceReady: () => Promise<void>;
}

const PRESET_ICONS: Record<Exclude<IndustryTemplate, 'custom'>, typeof Factory> = {
  manufacturing: Factory,
  construction: HardHat,
  freelance: Briefcase,
  retail: ShoppingBag,
  corporate: Building2,
};

export function OnboardingView({ onWorkspaceReady }: OnboardingViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSeed = async (presetId: Exclude<IndustryTemplate, 'custom'>) => {
    setError(null);
    setBusyId(presetId);
    try {
      const adapter = getStorageAdapter();
      await adapter.initialize();
      await seedSampleWorkspace(adapter, presetId);
      await onWorkspaceReady();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize workspace.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-4">
      <section
        className="rounded-xl border p-6"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Welcome to SalTrack (by Saltrix)</h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Choose an industry preset to initialize your offline-first payroll workspace, or launch
              immediately with sample data.
            </p>
          </div>
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => handleSeed('manufacturing')}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold shadow-sm"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            <Sparkles className="h-4 w-4" />
            {busyId === 'manufacturing' ? 'Creating...' : 'Try with Sample Data'}
          </button>
        </div>

        {error && (
          <p className="mt-3 rounded-lg border px-3 py-2 text-xs font-medium" style={{ borderColor: 'var(--warning-border)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning-text)' }}>
            {error}
          </p>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {INDUSTRY_PRESETS.map((preset) => {
          const Icon = PRESET_ICONS[preset.id];
          const isBusy = busyId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={busyId !== null}
              onClick={() => handleSeed(preset.id)}
              className="flex flex-col rounded-xl border p-5 text-left transition-all hover:shadow-md"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
            >
              <div
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-sm font-bold">{preset.name}</h3>
              <p className="mt-1 flex-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {preset.description}
              </p>
              <div className="mt-4 flex items-center justify-between text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                <span>Default: {preset.defaultWorkMode} / {preset.defaultPayCycle}</span>
                <span>{isBusy ? 'Seeding...' : 'Start →'}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
