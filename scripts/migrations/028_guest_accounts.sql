-- =====================================================================
-- 028_guest_accounts.sql
-- "Continue as guest": real Supabase identities via anonymous auth.
--
-- What it does:
--   1. guest_limits(): one place to tune every guest constant.
--   2. is_anon_user(): JWT-claim predicate (Supabase anonymous sign-ins).
--   3. create_guest_profile(): SECURITY DEFINER RPC called right after
--      signInAnonymously(); inserts the role='guest' profile row.
--   4. Guest profiles are read-only (restrictive policy).
--   5. Hardening: user_profiles_update_own now also enforces "role
--      unchanged" via a definer helper (016 column grants remain the
--      first line of defense).
--   6. quizzes_insert_guest: anonymous users may insert their own quizzes
--      (manual quiz building stays uncapped; AI generation is capped in
--      the API via the quota RPC below).
--   7. Lesson cap: BEFORE INSERT trigger on lessons enforces the
--      1-lesson-per-guest limit at the database level.
--   8. Class privacy: guests cannot join classes (GUESTS_CANNOT_JOIN),
--      guest-owned classes cannot be joined by anyone (CLASS_PRIVATE),
--      and a restrictive class_students policy blocks roster/enroll
--      paths into guest classes.
--   9. guest_ai_usage + consume_guest_ai_quota(): DB-backed daily AI
--      quota (resets at midnight UTC), service-role callable and
--      self-callable by the guest. guest_ai_remaining() lets the client
--      show "N left today" without exposing the table.
--
-- Prerequisite (dashboard, one-time): Authentication -> Sign In / Providers
-- -> enable Anonymous sign-ins.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Limits — edit these numbers to tune the guest sandbox.
-- ---------------------------------------------------------------------
create or replace function public.guest_limits() returns jsonb
language sql stable as $$
  select jsonb_build_object(
    'lessons_total', 1,   -- max lessons a guest may ever create
    'ai_quiz_daily', 1,   -- AI quiz generations per guest per UTC day
    'ai_lesson_daily', 1  -- AI lesson generations per guest per UTC day
  );
$$;

-- ---------------------------------------------------------------------
-- 2. Anonymous-identity predicate. Anonymous Supabase users carry the
--    authenticated role plus is_anonymous=true in the JWT, so policies
--    must branch on the claim, not on the role.
-- ---------------------------------------------------------------------
create or replace function public.is_anon_user() returns boolean
language sql stable as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
$$;

-- ---------------------------------------------------------------------
-- 3. Guest profile bootstrap. Called by the browser immediately after
--    signInAnonymously(). Without this row every authenticated page
--    treats the session as broken (profile lookup + active_accounts_only).
--
--    user_profiles.email is NOT NULL, but an anonymous Supabase user has
--    no address, so guests get a non-routable placeholder in the reserved
--    .invalid TLD. It is derived from the uid, so the unique index
--    user_profiles_email_unique_ci (migration 016) stays satisfied and
--    guest rows remain distinguishable from real accounts.
-- ---------------------------------------------------------------------
create or replace function public.create_guest_profile() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if not public.is_anon_user() then
    raise exception 'NOT_AN_ANONYMOUS_USER';
  end if;
  v_email := 'guest+' || v_uid::text || '@guest.assemblylab.invalid';
  insert into public.user_profiles (id, email, firstname, role, approved, account_status, created_at)
  values (v_uid, v_email, 'Guest', 'guest', true, 'active', now())
  on conflict (id) do nothing;
end $$;

-- ---------------------------------------------------------------------
-- 4. Guest profiles are read-only. Restrictive policies are ANDed with
--    the permissive ones, so this cannot open anything up.
-- ---------------------------------------------------------------------
drop policy if exists "user_profiles_guest_read_only" on public.user_profiles;
create policy "user_profiles_guest_read_only" on public.user_profiles
  as restrictive for update to authenticated
  using (not public.is_anon_user())
  with check (not public.is_anon_user());

-- ---------------------------------------------------------------------
-- 5. Hardening: a signed-in user can never change their own role
--    through the browser client, even if column grants are widened
--    later. approved stays editable only for non-guests (guests are
--    blocked by policy 4 above); role is locked for everyone.
-- ---------------------------------------------------------------------
create or replace function public.stored_profile_role(p_uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.user_profiles where id = p_uid;
$$;

drop policy if exists "user_profiles_update_own" on public.user_profiles;
create policy "user_profiles_update_own" on public.user_profiles
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and coalesce(role, '') = public.stored_profile_role(id)
  );

-- ---------------------------------------------------------------------
-- 6. Guests may insert their own quizzes. quizzes_insert_teachers
--    (is_teacher_role()) stays in place for real teachers; permissive
--    policies are OR'd, so this only adds the guest path.
-- ---------------------------------------------------------------------
drop policy if exists "quizzes_insert_guest" on public.quizzes;
create policy "quizzes_insert_guest" on public.quizzes
  for insert to authenticated
  with check (
    public.is_anon_user()
    and ("createdBy" = auth.uid() or created_by = auth.uid())
  );

-- ---------------------------------------------------------------------
-- 7. One lesson per guest, enforced at the database so no client path
--    can bypass it. Trigger fires before RLS WITH CHECK, so it must
--    rely on auth.uid() (the insert policies elsewhere already require
--    created_by = auth.uid()).
-- ---------------------------------------------------------------------
create or replace function public.enforce_guest_lesson_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_cap int := coalesce((public.guest_limits() ->> 'lessons_total')::int, 1);
  v_count int;
begin
  if public.is_anon_user() and auth.uid() is not null then
    select count(*) into v_count from public.lessons where created_by = auth.uid();
    if v_count >= v_cap then
      raise exception 'GUEST_LESSON_LIMIT';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists guest_lesson_limit on public.lessons;
create trigger guest_lesson_limit
  before insert on public.lessons
  for each row execute function public.enforce_guest_lesson_limit();

-- ---------------------------------------------------------------------
-- 8. Class privacy.
--    a) Guests cannot join any class.
--    b) Nobody can join a guest-owned class (it is the guest's private
--       sandbox), covered both in the join RPC and by a restrictive
--       policy that also blocks the add-roster / enroll-by-email paths.
-- ---------------------------------------------------------------------
create or replace function public.is_guest_class(p_class_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.classes c
    join public.user_profiles up on up.id = c.professor_id
    where c.id = p_class_id and up.role = 'guest'
  );
$$;

create or replace function public.join_class_by_code(p_code text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_class_id uuid;
  v_class_title text;
  v_owner_role text;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if public.is_anon_user() then
    raise exception 'GUESTS_CANNOT_JOIN';
  end if;
  select c.id, c.title, coalesce(up.role, '')
    into v_class_id, v_class_title, v_owner_role
  from public.classes c
  left join public.user_profiles up on up.id = c.professor_id
  where c.share_code = v_code
  limit 1;
  if v_class_id is null then
    raise exception 'INVALID_CODE';
  end if;
  if v_owner_role = 'guest' then
    raise exception 'CLASS_PRIVATE';
  end if;
  insert into public.class_students (class_id, student_id)
  values (v_class_id, v_uid)
  on conflict (class_id, student_id) do nothing;
  return jsonb_build_object(
    'class_id', v_class_id,
    'title', v_class_title,
    'joined', true
  );
end $$;

drop policy if exists "cs_no_guest_classes" on public.class_students;
create policy "cs_no_guest_classes" on public.class_students
  as restrictive for all to authenticated
  using (not public.is_guest_class(class_students.class_id))
  with check (not public.is_guest_class(class_students.class_id));

-- ---------------------------------------------------------------------
-- 9. Guest AI daily quota. DB-backed so it survives serverless
--    restarts (unlike in-memory rate limits) and resets each UTC day.
--    The table itself is service-role only; guests touch it through
--    the RPCs. consume_guest_ai_quota is called by the AI endpoints
--    (user JWT or service key) before any provider call and raises
--    GUEST_QUOTA_EXCEEDED at the limit.
-- ---------------------------------------------------------------------
create table if not exists public.guest_ai_usage (
  user_id uuid primary key references auth.users(id) on delete cascade,
  usage_date date not null default current_date,
  quiz_used int not null default 0,
  lesson_used int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.guest_ai_usage enable row level security;
revoke all on table public.guest_ai_usage from anon, authenticated;

create or replace function public.consume_guest_ai_quota(p_uid uuid, p_kind text)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_limits jsonb := public.guest_limits();
  v_is_service boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
  v_uid uuid;
  v_row public.guest_ai_usage%rowtype;
  v_cap int;
begin
  if p_kind not in ('quiz', 'lesson') then
    raise exception 'INVALID_KIND';
  end if;
  if v_is_service then
    v_uid := p_uid;
  else
    v_uid := auth.uid();
    if v_uid is null or v_uid <> p_uid then
      raise exception 'FORBIDDEN';
    end if;
    if not public.is_anon_user() then
      raise exception 'NOT_A_GUEST';
    end if;
  end if;

  -- Upsert with same-day reset: a stale row from a previous UTC day
  -- zeroes its counters before the new day is counted.
  insert into public.guest_ai_usage (user_id, usage_date, quiz_used, lesson_used)
  values (v_uid, current_date, 0, 0)
  on conflict (user_id) do update
    set usage_date  = excluded.usage_date,
        quiz_used   = case when public.guest_ai_usage.usage_date = excluded.usage_date
                           then public.guest_ai_usage.quiz_used else 0 end,
        lesson_used = case when public.guest_ai_usage.usage_date = excluded.usage_date
                           then public.guest_ai_usage.lesson_used else 0 end,
        updated_at  = now()
  returning * into v_row;

  if p_kind = 'quiz' then
    v_cap := coalesce((v_limits ->> 'ai_quiz_daily')::int, 1);
    if v_row.quiz_used >= v_cap then
      raise exception 'GUEST_QUOTA_EXCEEDED';
    end if;
    update public.guest_ai_usage set quiz_used = quiz_used + 1, updated_at = now()
    where user_id = v_uid;
    return v_cap - (v_row.quiz_used + 1);
  else
    v_cap := coalesce((v_limits ->> 'ai_lesson_daily')::int, 1);
    if v_row.lesson_used >= v_cap then
      raise exception 'GUEST_QUOTA_EXCEEDED';
    end if;
    update public.guest_ai_usage set lesson_used = lesson_used + 1, updated_at = now()
    where user_id = v_uid;
    return v_cap - (v_row.lesson_used + 1);
  end if;
end $$;

-- Read-only view for the client hint ("1 AI generation left today").
create or replace function public.guest_ai_remaining() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_limits jsonb := public.guest_limits();
  v_row public.guest_ai_usage%rowtype;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  select * into v_row from public.guest_ai_usage where user_id = auth.uid();
  if v_row is null or v_row.usage_date <> current_date then
    return jsonb_build_object(
      'quiz_left', coalesce((v_limits ->> 'ai_quiz_daily')::int, 1),
      'lesson_left', coalesce((v_limits ->> 'ai_lesson_daily')::int, 1)
    );
  end if;
  return jsonb_build_object(
    'quiz_left', greatest(coalesce((v_limits ->> 'ai_quiz_daily')::int, 1) - v_row.quiz_used, 0),
    'lesson_left', greatest(coalesce((v_limits ->> 'ai_lesson_daily')::int, 1) - v_row.lesson_used, 0)
  );
end $$;

-- ---------------------------------------------------------------------
-- Grants (house pattern from 016/026: revoke everything, then allow
-- exactly the callers each function needs).
-- ---------------------------------------------------------------------
revoke all on function public.guest_limits() from public, anon, authenticated;
revoke all on function public.is_anon_user() from public, anon, authenticated;
revoke all on function public.create_guest_profile() from public, anon, authenticated;
revoke all on function public.stored_profile_role(uuid) from public, anon, authenticated;
revoke all on function public.enforce_guest_lesson_limit() from public, anon, authenticated;
revoke all on function public.is_guest_class(uuid) from public, anon, authenticated;
revoke all on function public.join_class_by_code(text) from public, anon, authenticated;
revoke all on function public.consume_guest_ai_quota(uuid, text) from public, anon, authenticated;
revoke all on function public.guest_ai_remaining() from public, anon, authenticated;

grant execute on function public.guest_limits() to authenticated;
grant execute on function public.is_anon_user() to authenticated;
grant execute on function public.create_guest_profile() to authenticated;
grant execute on function public.stored_profile_role(uuid) to authenticated;
grant execute on function public.enforce_guest_lesson_limit() to authenticated;
grant execute on function public.is_guest_class(uuid) to authenticated;
grant execute on function public.join_class_by_code(text) to authenticated;
grant execute on function public.consume_guest_ai_quota(uuid, text) to authenticated, service_role;
grant execute on function public.guest_ai_remaining() to authenticated;

commit;

-- Verify with:
--   select proname from pg_proc where proname in
--     ('guest_limits','is_anon_user','create_guest_profile','stored_profile_role',
--      'enforce_guest_lesson_limit','is_guest_class','consume_guest_ai_quota','guest_ai_remaining');
--   select policyname, cmd, roles from pg_policies
--     where tablename in ('user_profiles','quizzes','class_students')
--       and policyname in ('user_profiles_guest_read_only','user_profiles_update_own',
--                          'quizzes_insert_guest','cs_no_guest_classes');
