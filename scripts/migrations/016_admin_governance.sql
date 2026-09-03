-- =====================================================================
-- 016_admin_governance.sql
-- Account governance, audit history, protected admin roles, and
-- non-destructive content moderation for the AssemblyLab admin portal.
-- Apply in the Supabase SQL editor before deploying the matching UI/API.
-- =====================================================================

begin;

alter table public.user_profiles
  add column if not exists account_status text not null default 'active',
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_by uuid references auth.users(id),
  add column if not exists suspension_reason text,
  add column if not exists decision_note text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_profiles_account_status_check'
      and conrelid = 'public.user_profiles'::regclass
  ) then
    alter table public.user_profiles
      add constraint user_profiles_account_status_check
      check (account_status in ('active', 'suspended'));
  end if;
end $$;

-- These indexes intentionally reject conflicting live data. If creation
-- fails, resolve the reported duplicate before re-running the migration.
create unique index if not exists user_profiles_email_unique_ci
  on public.user_profiles (lower(trim(email)))
  where email is not null and trim(email) <> '';

create unique index if not exists user_profiles_student_id_unique_ci
  on public.user_profiles (lower(trim(student_id)))
  where student_id is not null and trim(student_id) <> '';

alter table public.quizzes
  add column if not exists is_archived boolean not null default false,
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id),
  add column if not exists archive_reason text,
  add column if not exists moderation_previous_status text;

alter table public.lessons
  add column if not exists is_archived boolean not null default false,
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id),
  add column if not exists archive_reason text,
  add column if not exists moderation_previous_status text;

create table if not exists public.admin_audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id),
  actor_email text,
  actor_name text,
  action text not null,
  target_type text not null,
  target_id text,
  target_label text,
  reason text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_events_created_at_idx
  on public.admin_audit_events (created_at desc);
create index if not exists admin_audit_events_target_idx
  on public.admin_audit_events (target_type, target_id);
create index if not exists admin_audit_events_actor_idx
  on public.admin_audit_events (actor_id, created_at desc);

alter table public.admin_audit_events enable row level security;

create or replace function public.is_active_account() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid() and account_status = 'active'
  );
$$;

create or replace function public.is_teacher_role() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid()
      and account_status = 'active'
      and role in ('teacher', 'professor')
      and approved is true
  );
$$;

create or replace function public.is_admin_role() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid() and role = 'admin' and account_status = 'active'
  );
$$;

-- Policy predicates are callable only by signed-in users. They expose one
-- boolean and execute as their owner so user_profiles RLS does not recurse.
revoke all on function public.is_active_account() from public, anon, authenticated;
revoke all on function public.is_teacher_role() from public, anon, authenticated;
revoke all on function public.is_admin_role() from public, anon, authenticated;
grant execute on function public.is_active_account() to authenticated;
grant execute on function public.is_teacher_role() to authenticated;
grant execute on function public.is_admin_role() to authenticated;

drop policy if exists "admins_read_audit_events" on public.admin_audit_events;
create policy "admins_read_audit_events" on public.admin_audit_events
  for select to authenticated
  using (public.is_admin_role());

-- Audit rows are written only by the service-role API or protected RPCs.
revoke insert, update, delete on public.admin_audit_events from anon, authenticated;
grant select on public.admin_audit_events to authenticated;

-- Restrictive policies are ANDed with existing permissive policies. This
-- means an already-issued JWT cannot continue reading/writing app data after
-- the profile is suspended while its Auth ban propagates.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'user_profiles', 'classes', 'class_students', 'quizzes',
    'quiz_questions', 'quiz_attempts', 'lessons', 'lesson_progress',
    'lesson_attempts', 'lesson_feedback', 'assignments'
  ] loop
    if to_regclass('public.' || table_name) is not null then
      execute format('drop policy if exists "active_accounts_only" on public.%I', table_name);
      execute format(
        'create policy "active_accounts_only" on public.%I as restrictive for all to authenticated using (public.is_active_account()) with check (public.is_active_account())',
        table_name
      );
    end if;
  end loop;
end $$;

-- Archived content must not remain visible through the published-content
-- branch of existing policies. Owners and admins retain oversight access.
drop policy if exists "quizzes_select_own_or_published" on public.quizzes;
create policy "quizzes_select_own_or_published" on public.quizzes
  for select to authenticated
  using (
    (status = 'published' and is_archived is false)
    or "createdBy" = auth.uid()
    or created_by = auth.uid()
    or public.is_admin_role()
  );

drop policy if exists "lessons_select_published_or_owner" on public.lessons;
create policy "lessons_select_published_or_owner" on public.lessons
  for select to authenticated
  using (
    (status = 'published' and is_archived is false)
    or created_by = auth.uid()
    or public.is_admin_role()
  );

-- Atomic role safeguard. The service endpoint calls this RPC; direct profile
-- role writes are never exposed to the browser.
create or replace function public.set_admin_role_guarded(
  p_actor_id uuid,
  p_target_id uuid,
  p_make_admin boolean,
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  actor_profile public.user_profiles%rowtype;
  target_profile public.user_profiles%rowtype;
  active_admin_count integer;
  next_role text;
begin
  -- Serialize administrator-count changes so two concurrent requests cannot
  -- both pass the "final administrator" check.
  perform pg_advisory_xact_lock(hashtext('assemblylab.active_admin_governance'));

  select * into actor_profile
  from public.user_profiles
  where id = p_actor_id
  for update;

  if not found or actor_profile.role <> 'admin' or actor_profile.account_status <> 'active' then
    raise exception 'Active administrator access required';
  end if;

  select * into target_profile
  from public.user_profiles
  where id = p_target_id
  for update;

  if not found then raise exception 'Target account not found'; end if;
  if target_profile.account_status <> 'active' then raise exception 'Suspended accounts cannot change role'; end if;

  if p_make_admin then
    if target_profile.role in ('teacher_pending', 'teacher', 'professor') then
      raise exception 'Teacher roles must be managed through the approval workflow';
    end if;
    if target_profile.role = 'admin' then
      return jsonb_build_object('changed', false, 'role', 'admin');
    end if;
    next_role := 'admin';
  else
    if p_actor_id = p_target_id then raise exception 'You cannot remove your own administrator role'; end if;
    if target_profile.role <> 'admin' then
      return jsonb_build_object('changed', false, 'role', target_profile.role);
    end if;
    select count(*) into active_admin_count
    from public.user_profiles
    where role = 'admin' and account_status = 'active';
    if active_admin_count <= 1 then raise exception 'The final administrator cannot be demoted'; end if;
    next_role := 'student';
  end if;

  update public.user_profiles
  set role = next_role,
      approved = true,
      rejected = false,
      updated_at = now()
  where id = p_target_id;

  insert into public.admin_audit_events (
    actor_id, actor_email, actor_name, action, target_type, target_id,
    target_label, reason, details
  ) values (
    p_actor_id,
    actor_profile.email,
    trim(concat_ws(' ', actor_profile.firstname, actor_profile.lastname)),
    case when p_make_admin then 'account.admin_promoted' else 'account.admin_demoted' end,
    'user', p_target_id::text,
    coalesce(nullif(trim(concat_ws(' ', target_profile.firstname, target_profile.lastname)), ''), target_profile.email),
    nullif(trim(p_reason), ''),
    jsonb_build_object('previous_role', target_profile.role, 'new_role', next_role)
  );

  return jsonb_build_object('changed', true, 'role', next_role);
end;
$$;

revoke all on function public.set_admin_role_guarded(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.set_admin_role_guarded(uuid, uuid, boolean, text) to service_role;

-- Account status and its audit event are changed in one database transaction.
-- The API coordinates the separate Supabase Auth ban and compensates if this
-- RPC fails.
create or replace function public.set_account_status_guarded(
  p_actor_id uuid,
  p_target_id uuid,
  p_status text,
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  actor_profile public.user_profiles%rowtype;
  target_profile public.user_profiles%rowtype;
  active_admin_count integer;
begin
  if p_status not in ('active', 'suspended') then
    raise exception 'Status must be active or suspended';
  end if;
  if p_status = 'suspended' and nullif(trim(p_reason), '') is null then
    raise exception 'A suspension reason is required';
  end if;

  perform pg_advisory_xact_lock(hashtext('assemblylab.active_admin_governance'));

  select * into actor_profile
  from public.user_profiles
  where id = p_actor_id
  for update;

  if not found or actor_profile.role <> 'admin' or actor_profile.account_status <> 'active' then
    raise exception 'Active administrator access required';
  end if;

  select * into target_profile
  from public.user_profiles
  where id = p_target_id
  for update;

  if not found then raise exception 'Target account not found'; end if;
  if p_actor_id = p_target_id and p_status = 'suspended' then
    raise exception 'You cannot suspend your own account';
  end if;
  if target_profile.account_status = p_status then
    return jsonb_build_object('changed', false, 'status', p_status);
  end if;

  if p_status = 'suspended' and target_profile.role = 'admin' then
    select count(*) into active_admin_count
    from public.user_profiles
    where role = 'admin' and account_status = 'active';
    if active_admin_count <= 1 then
      raise exception 'The final active administrator cannot be suspended';
    end if;
  end if;

  update public.user_profiles
  set account_status = p_status,
      suspended_at = case when p_status = 'suspended' then now() else null end,
      suspended_by = case when p_status = 'suspended' then p_actor_id else null end,
      suspension_reason = case when p_status = 'suspended' then nullif(trim(p_reason), '') else null end,
      updated_at = now()
  where id = p_target_id;

  insert into public.admin_audit_events (
    actor_id, actor_email, actor_name, action, target_type, target_id,
    target_label, reason, details
  ) values (
    p_actor_id,
    actor_profile.email,
    trim(concat_ws(' ', actor_profile.firstname, actor_profile.lastname)),
    case when p_status = 'suspended' then 'account.suspended' else 'account.reactivated' end,
    'user', p_target_id::text,
    coalesce(nullif(trim(concat_ws(' ', target_profile.firstname, target_profile.lastname)), ''), target_profile.email),
    nullif(trim(p_reason), ''),
    jsonb_build_object('previous_status', target_profile.account_status, 'new_status', p_status)
  );

  return jsonb_build_object('changed', true, 'status', p_status);
end;
$$;

revoke all on function public.set_account_status_guarded(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_account_status_guarded(uuid, uuid, text, text) to service_role;

-- Browser clients may edit only display-profile fields. Role, approval,
-- account status, student identity, and moderation fields remain service-only.
revoke update on table public.user_profiles from authenticated;
grant update (firstname, lastname, "profilePhotoDataUrl", "profilePhotoUrl", "profilePhotoPath")
  on public.user_profiles to authenticated;

commit;