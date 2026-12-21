import {
  Building2,
  Cloud,
  Contrast,
  FileSpreadsheet,
  Lock,
  Settings,
  SlidersHorizontal,
  Type,
  Users,
} from 'lucide-react';
import type { ThemeMode } from '../core/types';

export type SettingsSectionId =
  | 'general'
  | 'companies'
  | 'theme'
  | 'accessibility'
  | 'workflow'
  | 'rbac'
  | 'security'
  | 'sync'
  | 'audit';

export const SETTINGS_SECTIONS: readonly {
  id: SettingsSectionId;
  label: string;
  icon: typeof Settings;
}[] = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'companies', label: 'Companies & Fiscal Years', icon: Building2 },
  { id: 'theme', label: 'Theme', icon: Contrast },
  { id: 'accessibility', label: 'Font & Accessibility', icon: Type },
  { id: 'workflow', label: 'Pay Basis & Workflow', icon: SlidersHorizontal },
  { id: 'rbac', label: 'Users & RBAC', icon: Users },
  { id: 'security', label: 'Security & App Lock', icon: Lock },
  { id: 'sync', label: 'Backup & Sync', icon: Cloud },
  { id: 'audit', label: 'Audit & Exports', icon: FileSpreadsheet },
];

interface SettingsSubNavProps {
  activeSection: SettingsSectionId;
  onSelect: (id: SettingsSectionId) => void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
}

export function SettingsSubNav({
  activeSection,
  onSelect,
  theme,
  onThemeChange,
}: SettingsSubNavProps) {
  return (
    <div className="space-y-4">
      <nav
        aria-label="Settings sections"
        className="flex flex-row gap-1 overflow-x-auto rounded-xl border p-2 lg:w-60 lg:flex-col"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        {SETTINGS_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const active = sec.id === activeSection;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => onSelect(sec.id)}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                active ? 'font-bold shadow-sm' : 'font-medium hover:opacity-80'
              }`}
              style={{
                backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: active ? 'var(--accent)' : undefined }} />
              <span className="truncate">{sec.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Dedicated Theme Switcher Card (moved from top utility bar into Settings -> Theme) */}
      <div
        className="rounded-xl border p-4 text-xs lg:w-60"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="mb-2 flex items-center gap-1.5 font-bold">
          <Contrast className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          Display Theme
        </div>
        <div className="flex flex-col gap-1.5">
          {(
            [
              ['light', 'Light (Enterprise)'],
              ['dark', 'Dark Mode'],
              ['high-contrast', 'High Contrast'],
            ] as [ThemeMode, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onThemeChange(id)}
              className="rounded-lg border px-3 py-1.5 text-left font-semibold"
              style={{
                backgroundColor: theme === id ? 'var(--accent)' : 'var(--bg-app)',
                color: theme === id ? 'var(--accent-contrast)' : 'var(--text-primary)',
                borderColor: theme === id ? 'var(--accent)' : 'var(--border-color)',
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
