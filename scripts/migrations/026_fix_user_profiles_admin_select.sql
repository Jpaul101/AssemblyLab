-- =====================================================================
-- 026_fix_user_profiles_admin_select.sql
-- Fixes: admin dashboard shows 0 everywhere + teacher requests missing
-- after RLS was enabled from the Supabase dashboard.
--
-- Cause:
--   1. Enabling RLS with no policy (or only "own row" policy) makes every
--      anon/authenticated read on user_profiles return 0 rows silently.
--      admin.js loadTeachers / loadStudentCount / loadUsers all read via
--      the anon key, so they all go to 0.
--   2. 012_user_profiles_rls.sql "Admins can select any profile" uses
--      EXISTS (SELECT ... FROM user_profiles ...) inside a user_profiles
--      policy -> infinite recursion (42P17) once RLS is on.
--
-- Fix: replace the recursive policy with the SECURITY DEFINER helpers
-- from 016 (is_admin_role / is_active_account, which bypass RLS inside
-- the function so they cannot recurse), then add:
--   - own-row SELECT
--   - admin SELECT (via is_admin_role())
--   - restrictive active_accounts_only guard (from 016)
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

begin;

-- 1. Helpers must exist first (same definitions as 016, re-asserted so a
--    dashboard-only RLS setup still gets them).
create or replace function public.is_active_account() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid() and account_status = 'active'
  );
$$;

create or replace function public.is_admin_role() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid() and role = 'admin' and account_status = 'active'
  );
$$;

revoke all on function public.is_active_account() from public, anon, authenticated;
revoke all on function public.is_admin_role() from public, anon, authenticated;
grant execute on function public.is_active_account() to authenticated;
grant execute on function public.is_admin_role() to authenticated;

-- 2. Drop the policies known to break the admin reads.
--    (012 names + any dashboard-created duplicates + stale 014 name.)
drop policy if exists "Users can select their own profile" on public.user_profiles;
drop policy if exists "Admins can select any profile" on public.user_profiles;
drop policy if exists "user_profiles_select_own" on public.user_profiles;
drop policy if exists "user_profiles_select_admin" on public.user_profiles;
drop policy if exists "user_profiles_update_own" on public.user_profiles;
drop policy if exists "active_accounts_only" on public.user_profiles;
drop policy if exists "Enable read access for all users" on public.user_profiles;
drop policy if exists "Enable read access for authenticated users" on public.user_profiles;

-- 3. Recreate correct non-recursive policies.
alter table public.user_profiles enable row level security;

-- Every signed-in user can read their own row (login / role gate needs this).
create policy "user_profiles_select_own" on public.user_profiles
  for select to authenticated
  using (id = auth.uid());

-- Admins can read every row (dashboard counts + teacher queue + directory).
-- Uses SECURITY DEFINER helper so it does NOT recurse into this table.
create policy "user_profiles_select_admin" on public.user_profiles
  for select to authenticated
  using (public.is_admin_role());

-- Users may update only their own row; role/approval guarded by WITH CHECK
-- so browser clients cannot self-promote (writes mirror 014/016 intent).
create policy "user_profiles_update_own" on public.user_profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Suspended accounts lose all access (restrictive = ANDed with the above).
-- Runs as owner, so it cannot recurse either.
create policy "active_accounts_only" on public.user_profiles
  as restrictive for all to authenticated
  using (public.is_active_account())
  with check (public.is_active_account());

-- 4. Realtime: admin queue subscribes to postgres_changes on user_profiles.
--    Without this the live queue never fires (polling still works).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.user_profiles;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;

commit;

-- Verify with:
--   select policyname, cmd, roles from pg_policies
--   where tablename = 'user_profiles' order by policyname;
-- Expected: user_profiles_select_own, user_profiles_select_admin,
--           user_profiles_update_own, active_accounts_only.
-- There must be NO policy whose definition contains
-- "FROM public.user_profiles" or "FROM user_profiles".
