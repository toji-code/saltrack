import { useState } from 'react';
import {
  Briefcase,
  Building2,
  Check,
  Clock,
  Factory,
  HardHat,
  Layers,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { getOAuthAdapter } from '../auth/oauthAdapter';
import type { Company, FinancialYear, Unit, User } from '../core/types';
import { createDefaultRoleRecords } from '../security/rbac';
import { getStorageAdapter } from '../storage';
import { makeEntityId } from '../storage/queries';

interface OnboardingViewProps {
  onWorkspaceReady: () => Promise<void>;
}

interface PayBasisOption {
  id: string;
  label: string;
  description: string;
  unitCode: string;
  unitName: string;
  category: Unit['category'];
  decimals: number;
  icon: typeof Factory;
}

const PAY_BASIS_OPTIONS: readonly PayBasisOption[] = [
  {
    id: 'piece',
    label: 'Piece-Rate / Manufacturing',
    description: 'Pay per widget, piece, batch, or stitched item',
    unitCode: 'PCS',
    unitName: 'Piece / Unit',
    category: 'piece',
    decimals: 0,
    icon: Factory,
  },
  {
    id: 'output',
    label: 'Industrial / Output (kg, m, sqft)',
    description: 'Pay by measured weight, length, or area',
    unitCode: 'KG',
    unitName: 'Kilogram Output',
    category: 'weight',
    decimals: 3,
    icon: HardHat,
  },
  {
    id: 'attendance',
    label: 'Attendance-Based (Full / Half / Quarter)',
    description: 'Daily shift or presence-based calculation',
    unitCode: 'DAY',
    unitName: 'Attendance Day',
    category: 'shift',
    decimals: 2,
    icon: Building2,
  },
  {
    id: 'hourly',
    label: 'Hourly / Tiered Time',
    description: 'Track regular & overtime hours with rate tiers',
    unitCode: 'HRS',
    unitName: 'Working Hour',
    category: 'time',
    decimals: 2,
    icon: Clock,
  },
  {
    id: 'target',
    label: 'Target / Quota / Milestone',
    description: 'Pay on completed tasks, trips, or target tiers',
    unitCode: 'TASK',
    unitName: 'Task / Milestone',
    category: 'milestone',
    decimals: 0,
    icon: Target,
  },
  {
    id: 'fixed',
    label: 'Fixed Salary / Retainer',
    description: 'Periodic fixed pay with pro-rata join/exit',
    unitCode: 'MO',
    unitName: 'Fixed Cycle Base',
    category: 'shift',
    decimals: 2,
    icon: Briefcase,
  },
  {
    id: 'hybrid',
    label: 'Hybrid (Combined)',
    description: 'Mix fixed base, attendance, items, OT & bonuses',
    unitCode: 'HYB',
    unitName: 'Hybrid Output Unit',
    category: 'piece',
    decimals: 0,
    icon: Layers,
  },
];

/**
 * Clean First-Run Onboarding (Zero Demo Data by Default).
 * Creates a blank company, current FY, Owner RBAC role/user, and only the
 * Pay-Basis Items matching the user's selected payment basis.
 */
export function OnboardingView({ onWorkspaceReady }: OnboardingViewProps) {
  const [companyName, setCompanyName] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [selectedBases, setSelectedBases] = useState<string[]>(['piece', 'attendance']);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleBasis = (id: string) => {
    setSelectedBases((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id],
    );
  };

  const handleOptionalGoogle = async () => {
    setError(null);
    try {
      await getOAuthAdapter().signIn();
      setGoogleConnected(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in skipped or unavailable.');
    }
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = companyName.trim();
    if (!cleanName) {
      setError('Enter your company or workshop name to continue.');
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const adapter = getStorageAdapter();
      await adapter.initialize();

      const now = new Date().toISOString();
      const companyId = makeEntityId('co');
      const fyId = 'fy-2026-27';

      const company: Company = {
        id: companyId,
        name: cleanName,
        industry_template: selectedBases.includes('piece')
          ? 'manufacturing'
          : selectedBases.includes('output')
            ? 'construction'
            : selectedBases.includes('target')
              ? 'freelance'
              : selectedBases.includes('attendance')
                ? 'retail'
                : 'corporate',
        base_currency_code: currency.trim().toUpperCase() || 'INR',
        currency_minor_scale: 2,
        rounding_rule: '0.01',
        number_locale: currency.trim().toUpperCase() === 'INR' ? 'indian' : 'international',
        date_format: 'DD/MM/YYYY',
        default_pay_cycle: 'monthly',
        is_demo_workspace: 0,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      };

      const fy: FinancialYear = {
        id: fyId,
        company_id: companyId,
        label: 'FY 2026-27',
        start_date: '2026-04-01',
        end_date: '2027-03-31',
        is_current: 1,
        rollover_recalc_at: null,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      };

      const roles = createDefaultRoleRecords(companyId, now);
      const ownerRole = roles.find((r) => r.name === 'Owner') ?? roles[0]!;
      const ownerUser: User = {
        id: 'usr-owner',
        company_id: companyId,
        role_id: ownerRole.id,
        display_name: 'Owner',
        email: null,
        pin_hash: null,
        is_active: 1,
        is_deleted: 0,
        created_at: now,
        updated_at: now,
      };

      const units: Unit[] = PAY_BASIS_OPTIONS.filter((opt) => selectedBases.includes(opt.id)).map(
        (opt) => ({
          id: makeEntityId('unit'),
          company_id: companyId,
          code: opt.unitCode,
          name: opt.unitName,
          category: opt.category,
          decimal_places: opt.decimals,
          is_active: 1,
          is_deleted: 0,
          created_at: now,
          updated_at: now,
        }),
      );

      await adapter.withTransaction(
        ['companies', 'financial_years', 'roles_permissions', 'users', 'units', 'audit_log'],
        async () => {
          await adapter.companies.upsert(company);
          await adapter.financialYears.upsert(fy);
          await adapter.rolesPermissions.upsertMany(roles);
          await adapter.users.upsert(ownerUser);
          await adapter.units.upsertMany(units);
          await adapter.auditLog.append({
            id: makeEntityId('aud'),
            company_id: companyId,
            user_id: ownerUser.id,
            timestamp: now,
            entity_type: 'companies',
            entity_id: companyId,
            action: 'create',
            field_name: 'name',
            old_value: null,
            new_value: company.name,
            reason: `Blank company initialized with pay basis: ${selectedBases.join(', ')}`,
            is_past_fy_edit: 0,
            is_deleted: 0,
            created_at: now,
            updated_at: now,
          });
        },
      );

      await onWorkspaceReady();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl py-6">
      <form
        onSubmit={handleCreateCompany}
        className="space-y-6 rounded-2xl border p-6 sm:p-8"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">Create Your SalTrack Workspace</h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Starts completely clean — zero fake demo employees or dummy ledger entries.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOptionalGoogle}
            className="inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold"
            style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
          >
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            {googleConnected ? 'Google Connected' : 'Optional: Connect Google'}
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-xs font-bold">Company / Workshop Name</span>
            <input
              type="text"
              required
              autoFocus
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Saltrix Precision Works"
              className="rounded-lg border px-3.5 py-2.5 text-sm"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-bold">Base Currency</span>
            <input
              type="text"
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              placeholder="INR"
              className="rounded-lg border px-3.5 py-2.5 font-mono text-sm uppercase"
              style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--border-color)' }}
            />
          </label>
        </div>

        <div>
          <h3 className="text-sm font-bold">On what basis do you pay your employees?</h3>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Select one or more. Matching Pay-Basis Items will be created automatically with zero fake staff rows.
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PAY_BASIS_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = selectedBases.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleBasis(opt.id)}
                  className="flex flex-col rounded-xl border p-4 text-left transition-all"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-app)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-color)',
                  }}
                >
                  <div className="flex w-full items-center justify-between">
                    <Icon className="h-5 w-5" style={{ color: 'var(--accent)' }} />
                    {active && <Check className="h-4 w-4" style={{ color: 'var(--accent)' }} />}
                  </div>
                  <div className="mt-2.5 text-xs font-bold">{opt.label}</div>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <p
            className="rounded-lg border px-3 py-2 text-xs font-semibold"
            style={{
              borderColor: 'var(--warning-border)',
              backgroundColor: 'var(--warning-bg)',
              color: 'var(--warning-text)',
            }}
          >
            {error}
          </p>
        )}

        <div className="flex justify-end border-t pt-4" style={{ borderColor: 'var(--border-color)' }}>
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl px-6 py-2.5 text-sm font-bold disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {busy ? 'Creating Workspace...' : 'Create Blank Workspace →'}
          </button>
        </div>
      </form>
    </div>
  );
}
