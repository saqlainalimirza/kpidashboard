-- Onboarding fields Aaman fills on a Scaletopia deal (mirrors Airtable Deals).
-- Additive and nullable: safe to run before the code ships. Rollback = drop the
-- 5 columns (nothing else reads them).
alter table public.leads
  add column if not exists responsible_account_manager text,
  add column if not exists retainer numeric,
  add column if not exists pilot_amount numeric,
  add column if not exists pilot_kpi_qualified_shows integer,
  add column if not exists proposal_link text;
