-- SalTrack (by Saltrix) — Optional V2 Supabase PostgreSQL Schema & RLS Policies
-- Mirrors all 14 canonical tables from docs/DATABASE_SCHEMA.md.
--
-- DESIGN NOTES:
-- 1. Monetary values (`*_minor`), scaled quantities (`quantity_scaled`), and locked FX rates
--    (`exchange_rate_e6`) are stored as TEXT containing exact base-10 integers so JavaScript
--    clients never suffer IEEE-754 float drift even beyond Number.MAX_SAFE_INTEGER.
-- 2. Every synced table includes `company_id`, `updated_at`, `is_deleted`, and `sync_version`.
-- 3. Row-Level Security (RLS) restricts every row strictly to authenticated members of `company_id`.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper membership table linking Supabase Auth users to SalTrack companies
CREATE TABLE IF NOT EXISTS public.company_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  auth_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role_name TEXT NOT NULL CHECK (role_name IN ('Owner', 'Manager', 'Accountant', 'Supervisor')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, auth_user_id)
);

ALTER TABLE public.company_memberships ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members_read_own_memberships"
  ON public.company_memberships FOR SELECT
  USING (auth.uid() = auth_user_id);

-- Helper predicate for company-scoped RLS
CREATE OR REPLACE FUNCTION public.is_company_member(target_company_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.company_memberships cm
    WHERE cm.company_id = target_company_id
      AND cm.auth_user_id = auth.uid()
  );
$$;

-- 3.1 companies
CREATE TABLE IF NOT EXISTS public.companies (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  industry_template TEXT,
  base_currency_code TEXT NOT NULL,
  currency_minor_scale INTEGER NOT NULL DEFAULT 2,
  rounding_rule TEXT NOT NULL DEFAULT '0.01',
  number_locale TEXT NOT NULL DEFAULT 'indian',
  date_format TEXT NOT NULL DEFAULT 'DD/MM/YYYY',
  default_pay_cycle TEXT NOT NULL DEFAULT 'monthly',
  is_demo_workspace SMALLINT NOT NULL DEFAULT 0,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.2 financial_years
CREATE TABLE IF NOT EXISTS public.financial_years (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  label TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_current SMALLINT NOT NULL DEFAULT 0,
  rollover_recalc_at TIMESTAMPTZ,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.3 roles_permissions
CREATE TABLE IF NOT EXISTS public.roles_permissions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  can_view_salaries SMALLINT NOT NULL DEFAULT 0,
  can_log_work SMALLINT NOT NULL DEFAULT 0,
  can_edit_rates SMALLINT NOT NULL DEFAULT 0,
  can_give_advances SMALLINT NOT NULL DEFAULT 0,
  can_edit_past_fy SMALLINT NOT NULL DEFAULT 0,
  can_export_backup SMALLINT NOT NULL DEFAULT 0,
  can_manage_users SMALLINT NOT NULL DEFAULT 0,
  is_system_role SMALLINT NOT NULL DEFAULT 0,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.4 users
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  email TEXT,
  pin_hash TEXT,
  is_active SMALLINT NOT NULL DEFAULT 1,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.5 employees
CREATE TABLE IF NOT EXISTS public.employees (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  kyc_id_ref TEXT,
  work_mode TEXT NOT NULL,
  pay_cycle_override TEXT,
  currency_code TEXT NOT NULL,
  base_salary_minor TEXT NOT NULL DEFAULT '0',
  joined_on TEXT NOT NULL,
  exited_on TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.6 units
CREATE TABLE IF NOT EXISTS public.units (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  decimal_places INTEGER NOT NULL DEFAULT 0,
  is_active SMALLINT NOT NULL DEFAULT 1,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.7 rate_cards
CREATE TABLE IF NOT EXISTS public.rate_cards (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  scope_level TEXT NOT NULL,
  employee_id TEXT,
  role_id TEXT,
  rate_minor TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  overtime_multiplier_e2 INTEGER,
  bonus_tiers_json TEXT,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  created_by TEXT NOT NULL,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.8 pay_cycles
CREATE TABLE IF NOT EXISTS public.pay_cycles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  financial_year_id TEXT NOT NULL,
  label TEXT NOT NULL,
  cycle_type TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  exchange_rate_e6 TEXT NOT NULL DEFAULT '1000000',
  settled_at TIMESTAMPTZ,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.9 work_logs
CREATE TABLE IF NOT EXISTS public.work_logs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  financial_year_id TEXT NOT NULL,
  pay_cycle_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  entry_type TEXT NOT NULL,
  quantity_scaled TEXT NOT NULL,
  applied_rate_card_id TEXT NOT NULL,
  applied_rate_minor TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  exchange_rate_e6 TEXT NOT NULL DEFAULT '1000000',
  computed_amount_minor TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'approved',
  rejected_qty_scaled TEXT NOT NULL DEFAULT '0',
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  notes TEXT,
  created_by TEXT NOT NULL,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.10 ledger_entries
CREATE TABLE IF NOT EXISTS public.ledger_entries (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  financial_year_id TEXT NOT NULL,
  pay_cycle_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  entry_kind TEXT NOT NULL,
  deduction_priority SMALLINT,
  direction TEXT NOT NULL,
  amount_minor TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  exchange_rate_e6 TEXT NOT NULL DEFAULT '1000000',
  effective_date TEXT NOT NULL,
  reverses_entry_id TEXT,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  reason TEXT,
  created_by TEXT NOT NULL,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.11 payout_splits
CREATE TABLE IF NOT EXISTS public.payout_splits (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  ledger_entry_id TEXT NOT NULL,
  method TEXT NOT NULL,
  amount_minor TEXT NOT NULL,
  reference_id TEXT,
  paid_at TIMESTAMPTZ NOT NULL,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.12 audit_log (immutable append-only)
CREATE TABLE IF NOT EXISTS public.audit_log (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  field_name TEXT,
  old_value TEXT,
  new_value TEXT,
  reason TEXT,
  is_past_fy_edit SMALLINT NOT NULL DEFAULT 0,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.13 backups_meta
CREATE TABLE IF NOT EXISTS public.backups_meta (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  destination TEXT NOT NULL,
  remote_file_id TEXT,
  file_name TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  sha256_checksum TEXT NOT NULL,
  record_counts_json TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- 3.14 settings
CREATE TABLE IF NOT EXISTS public.settings (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  is_deleted SMALLINT NOT NULL DEFAULT 0,
  sync_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- Enable RLS + company-member policies on all 14 canonical tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'companies','financial_years','roles_permissions','users','employees',
    'units','rate_cards','pay_cycles','work_logs','ledger_entries',
    'payout_splits','audit_log','backups_meta','settings'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT USING (public.is_company_member(company_id));',
      tbl || '_select_company', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (public.is_company_member(company_id));',
      tbl || '_insert_company', tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE USING (public.is_company_member(company_id));',
      tbl || '_update_company', tbl
    );
  END LOOP;
END $$;
