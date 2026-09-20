-- =====================================================================
-- 030_quiz_attempts_allowed.sql
-- Per-quiz attempt limit, enforced server-side.
--
-- Problem
--   Whether a student may start a quiz again was decided only in the
--   browser (student-quiz.js checkStartPermission, which allowed a fresh
--   run for any submitted/pending_review attempt). So a student could
--   retake a finished quiz indefinitely, and could bypass the rule
--   entirely by inserting a quiz_attempts row through the REST API.
--   The teacher "Grant Retake" flow existed only for timeouts.
--
-- Fix
--   quizzes.settings jsonb gains `attemptsAllowed`:
--       1   one attempt per student (DEFAULT)
--       0   unlimited attempts
--       n   n attempts
--   A BEFORE INSERT trigger on quiz_attempts refuses a *new* attempt once
--   the student has used their allowance, which makes the rule hold no
--   matter which client writes the row.
--
-- Clip-notes
--   * Only INSERT of a new attempt is gated. Updating an existing
--     in_progress row (the normal submit path) is untouched, so a run in
--     flight always finishes.
--   * A retake grant newer than the student's last attempt lifts the cap
--     for one more run, which is how "Grant Retake" keeps working.
--   * Absent/!numeric settings means the default of 1, so existing
--     quizzes are capped without any backfill.
--
-- Run once in the Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Expose the setting. SECURITY DEFINER so the trigger below can read
--    quizzes (whose RLS is scoped by migration 029) regardless of caller.
-- ---------------------------------------------------------------------
create or replace function public.quiz_attempts_allowed(p_quiz_id uuid) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(
    case
      when jsonb_typeof(q.settings -> 'attemptsAllowed') = 'number'
        then (q.settings ->> 'attemptsAllowed')::int
      when jsonb_typeof(q.settings -> 'attemptsAllowed') = 'string'
        and (q.settings ->> 'attemptsAllowed') ~ '^[0-9]+$'
        then (q.settings ->> 'attemptsAllowed')::int
      else null
    end,
    1
  )
  from public.quizzes q
  where q.id = p_quiz_id;
$$;

-- ---------------------------------------------------------------------
-- 2. Enforce on insert of a NEW attempt.
--    in_progress rows for a run already under way are never blocked: the
--    trigger only counts rows that represent a completed or abandoned
--    run, and requires the row being inserted to be a fresh start.
-- ---------------------------------------------------------------------
create or replace function public.enforce_quiz_attempts_allowed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_allowed integer;
  v_uid uuid := coalesce(new.user_id, auth.uid());
  v_last_started timestamptz;
  v_used integer;
  v_fresh_grant boolean;
begin
  if v_uid is null then
    return new;
  end if;

  v_allowed := public.quiz_attempts_allowed(new.quiz_id);
  if v_allowed = 0 then
    return new;                       -- unlimited
  end if;
  if v_allowed is null then
    v_allowed := 1;
  end if;

  -- A run that is still going is never a new start.
  if new.status = 'in_progress' and exists (
    select 1 from public.quiz_attempts a
    where a.quiz_id = new.quiz_id
      and a.user_id = v_uid
      and a.status = 'in_progress'
  ) then
    return new;
  end if;

  select count(*), max(a.started_at)
    into v_used, v_last_started
    from public.quiz_attempts a
    where a.quiz_id = new.quiz_id
      and a.user_id = v_uid
      and a.status <> 'in_progress';

  -- The row being written counts toward the allowance when it is itself a
  -- fresh (non-updating) attempt row.
  if v_used >= v_allowed then
    select exists (
      select 1 from public.quiz_retakes r
      where r.quiz_id = new.quiz_id
        and r.user_id = v_uid
        and (v_last_started is null or r.granted_at > v_last_started)
    ) into v_fresh_grant;

    if not v_fresh_grant then
      raise exception 'ATTEMPT_LIMIT_REACHED'
        using hint = 'This quiz allows ' || v_allowed || ' attempt(s). Ask your teacher to grant a retake.';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists quiz_attempts_enforce_limit on public.quiz_attempts;
create trigger quiz_attempts_enforce_limit
  before insert on public.quiz_attempts
  for each row execute function public.enforce_quiz_attempts_allowed();

-- ---------------------------------------------------------------------
-- 3. Grants (house pattern: revoke everything, then allow what is needed).
--    The trigger runs as definer; clients do not need to call the helper.
-- ---------------------------------------------------------------------
revoke all on function public.quiz_attempts_allowed(uuid) from public, anon, authenticated;
revoke all on function public.enforce_quiz_attempts_allowed() from public, anon, authenticated;

grant execute on function public.quiz_attempts_allowed(uuid) to authenticated;

commit;

-- =====================================================================
-- Verify
--
--   -- 1. The default resolves to 1 for a quiz with no settings:
--   select public.quiz_attempts_allowed('<quiz-id>');
--
--   -- 2. Setting it per quiz:
--   update public.quizzes set settings =
--     coalesce(settings, '{}'::jsonb) || '{"attemptsAllowed": 0}'::jsonb
--   where id = '<quiz-id>';                  -- 0 = unlimited
--
--   -- 3. The trigger is installed:
--   select tgname, pg_get_triggerdef(oid) from pg_trigger
--   where tgrelid = 'public.quiz_attempts'::regclass and not tgisinternal;
--
--   -- 4. Behavioural check as a student who already finished the quiz:
--   --    this MUST fail with ATTEMPT_LIMIT_REACHED when attemptsAllowed = 1.
--   insert into public.quiz_attempts (user_id, quiz_id, status, started_at)
--   values (auth.uid(), '<quiz-id>', 'in_progress', now());
--
--   Then delete any row you created while testing:
--   delete from public.quiz_attempts where id = '<row-id>';
-- =====================================================================
