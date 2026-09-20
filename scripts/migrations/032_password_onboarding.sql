-- 032_password_onboarding.sql
-- First sign-in password setup.
--
-- Admin-issued student accounts are created with a temporary password. This
-- migration adds the flag that forces the student to choose their own password
-- the first time they sign in, plus a SECURITY DEFINER RPC the browser can call
-- once the password has actually been changed (migration 016 revokes direct
-- updates on user_profiles, so the flag cannot be cleared from the client).

alter table public.user_profiles
  add column if not exists must_change_password boolean not null default false;

alter table public.user_profiles
  add column if not exists password_changed_at timestamptz;

-- Backfill: every student provisioned with a temporary password has never
-- changed it, so flag them until they choose their own. Guarded by
-- password_changed_at so re-running this migration never re-flags a student
-- who already completed setup.
update public.user_profiles
   set must_change_password = true
 where role = 'student'
   and coalesce(account_status, 'active') = 'active'
   and password_changed_at is null
   and must_change_password = false;

-- Clears the flag for the signed-in user after Supabase Auth has accepted the
-- new password. Callers must run it only after a successful
-- supabase.auth.updateUser({ password }).
create or replace function public.complete_password_setup()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  update public.user_profiles
     set must_change_password = false,
         password_changed_at = now()
   where id = auth.uid();
end;
$$;

revoke all on function public.complete_password_setup() from public;
grant execute on function public.complete_password_setup() to authenticated;
