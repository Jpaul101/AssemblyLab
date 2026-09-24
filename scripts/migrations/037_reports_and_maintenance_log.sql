-- =====================================================================
-- 037_reports_and_maintenance_log.sql
-- Admin reporting history + account maintenance trail.
--
-- What it does:
--   1. generated_reports — one row per "Generate report" run in the admin
--      portal. Keeps the filter set that was used, a snapshot payload, the
--      row count and who ran it, so the dashboard can list / re-download
--      past runs and the trail can answer "who exported what, when".
--   2. account_maintenance_log — append-only trail for account upkeep work
--      (bulk student edits, suspensions, administrator role changes, guest
--      purges). It complements admin_audit_events (016) instead of
--      replacing it: 016 stays the per-request governance log, this table
--      is the maintenance history the portal shows beside it.
--   3. Indexes for the read patterns both tables use (newest first, by
--      actor, by target, by action).
--   4. RLS enabled + service-role-only writes, same shape as
--      admin_audit_events in 016.
--
-- Safety:
--   * ADDITIVE ONLY. No existing table, column, policy, function or API
--     route is touched, so the deployed site behaves identically with or
--     without this migration applied.
--   * Idempotent: safe to re-run (create ... if not exists, drop policy
--     before create, guarded trigger creation).
--   * Rollback is a clean drop (nothing here is referenced elsewhere yet):
--       drop table if exists public.generated_reports;
--       drop table if exists public.account_maintenance_log;
--
-- Prerequisite: migrations 000 (trigger_set_timestamp), 016/026
--   (is_admin_role) are already applied — they are on the live database.
--
-- Design notes:
--   * report_type / action are deliberately NOT enumerated in a CHECK
--     constraint. New report types and maintenance actions are additive
--     values and must not require a schema migration; the only guard is a
--     non-empty length check.
--   * account_maintenance_log is append-only: no updated_at and no
--     timestamp trigger, matching admin_audit_events (016). Only
--     generated_reports is mutable (status / row_count / payload while a
--     run completes), so it gets updated_at + trigger_set_timestamp().
--   * generated_by / actor_id / target_id use "on delete set null" so
--     removing a staff or student account never erases history.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. generated_reports — history of admin report runs.
--    Column shape follows admin_audit_events (016): uuid actor + name /
--    email snapshot, text label, jsonb details. `filters` mirrors the
--    query params accepted by /api/admin-analytics (days, limit) plus any
--    future scoping (program, section, class).
-- ---------------------------------------------------------------------
create table if not exists public.generated_reports (
  id uuid primary key default gen_random_uuid(),
  report_type text not null,
  report_title text default '',
  format text not null default 'json',
  filters jsonb not null default '{}'::jsonb,
  status text not null default 'completed',
  row_count integer not null default 0,
  payload jsonb,
  error_message text,
  generated_by uuid references auth.users(id) on delete set null,
  generated_by_name text default '',
  generated_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint generated_reports_type_check
    check (length(btrim(report_type)) between 2 and 60),
  constraint generated_reports_format_check
    check (length(btrim(format)) between 2 and 12),
  constraint generated_reports_status_check
    check (status in ('pending', 'completed', 'failed')),
  constraint generated_reports_row_count_check
    check (row_count >= 0)
);

-- ---------------------------------------------------------------------
-- 2. account_maintenance_log — append-only account upkeep trail.
--    target_id is a real account id (uuid) so the row is cleaned up when
--    the Auth user is deleted; non-account targets (batches, purges) leave
--    it null and describe themselves in target_label / details.
-- ---------------------------------------------------------------------
create table if not exists public.account_maintenance_log (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text,
  actor_name text,
  target_type text not null default 'user',
  target_id uuid references auth.users(id) on delete set null,
  target_label text,
  reason text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint account_maintenance_log_action_check
    check (length(btrim(action)) between 2 and 80)
);

-- ---------------------------------------------------------------------
-- 3. Indexes for the reads both tables serve.
--    generated_reports grows one row per Generate click, so the newest-
--    first index is the one that keeps the history list cheap; plan a
--    retention purge before this table gets large.
-- ---------------------------------------------------------------------
create index if not exists generated_reports_created_at_idx
  on public.generated_reports (created_at desc);
create index if not exists generated_reports_generated_by_idx
  on public.generated_reports (generated_by, created_at desc);
create index if not exists generated_reports_type_idx
  on public.generated_reports (report_type, created_at desc);

create index if not exists account_maintenance_log_created_at_idx
  on public.account_maintenance_log (created_at desc);
create index if not exists account_maintenance_log_target_idx
  on public.account_maintenance_log (target_id, created_at desc);
create index if not exists account_maintenance_log_action_idx
  on public.account_maintenance_log (action, created_at desc);

-- ---------------------------------------------------------------------
-- 4. Keep generated_reports.updated_at honest (trigger_set_timestamp from
--    000). Guarded exactly like 036:26-31 so a re-run, or a database where
--    000 was never applied, never fails the migration.
-- ---------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'set_timestamp_generated_reports') then
    create trigger set_timestamp_generated_reports before update on public.generated_reports
    for each row execute function trigger_set_timestamp();
  end if;
exception when others then null; end $$;

-- ---------------------------------------------------------------------
-- 5. RLS + access control (house pattern: 016:75-120 / 036:32-59).
--    anon gets nothing; signed-in admins may read; every write goes
--    through the service-role API or a protected RPC.
-- ---------------------------------------------------------------------
alter table public.generated_reports enable row level security;
alter table public.account_maintenance_log enable row level security;

drop policy if exists "admins_read_generated_reports" on public.generated_reports;
create policy "admins_read_generated_reports" on public.generated_reports
  for select to authenticated
  using (public.is_admin_role());

drop policy if exists "admins_read_maintenance_log" on public.account_maintenance_log;
create policy "admins_read_maintenance_log" on public.account_maintenance_log
  for select to authenticated
  using (public.is_admin_role());

revoke insert, update, delete on public.generated_reports from anon, authenticated;
revoke insert, update, delete on public.account_maintenance_log from anon, authenticated;
grant select on public.generated_reports to authenticated;
grant select on public.account_maintenance_log to authenticated;

commit;

-- Verify with:
--   select tablename, rowsecurity from pg_tables
--     where schemaname = 'public'
--       and tablename in ('generated_reports', 'account_maintenance_log');
--     -- both rows must report rowsecurity = true
--   select policyname, cmd, roles from pg_policies
--     where tablename in ('generated_reports', 'account_maintenance_log');
--     -- expect admins_read_generated_reports and admins_read_maintenance_log
--   select indexname from pg_indexes
--     where schemaname = 'public'
--       and tablename in ('generated_reports', 'account_maintenance_log');
--   select tgname from pg_trigger
--     where tgname = 'set_timestamp_generated_reports';
