-- 019_quiz_live_sessions.sql
--
-- Live exam sessions: disconnect/rejoin, lazy auto-expiry, teacher retake grants.
--
-- Design notes (read before applying):
--  * Students can already INSERT their own quiz_attempts rows
--    ("quiz_attempts_insert_own") and submit by inserting a final row, so every
--    client code path in this feature treats INSERT as the baseline and UPDATE
--    as a best-effort enhancement. Nothing breaks if this migration has not
--    been applied yet; heartbeats, lazy auto-finalize, and retake grants
--    simply degrade with a console warning.
--  * A retake grant is valid when granted_at is NEWER than the start of the
--    student's latest blocking (expired / auto_submitted) session, so grants
--    never need to be mutated or "consumed" — no update policy required.
--  * Statuses used by the app (all free-form text, no CHECK constraint):
--      in_progress    - session row written when a quiz run starts
--      submitted      - auto-graded final row
--      pending_review - final row awaiting manual grading
--      auto_submitted - finalized by timer expiry instead of the student

-- ----------------------------------------------------------------------
-- 1. Let students maintain their OWN in-progress session rows
--    (answer heartbeats + lazy auto-finalize on expiry).
-- ----------------------------------------------------------------------
drop policy if exists "quiz_attempts_update_own" on public.quiz_attempts;
create policy "quiz_attempts_update_own" on public.quiz_attempts
  for update to authenticated
  using (user_id = auth.uid() or "userId" = auth.uid())
  with check (user_id = auth.uid() or "userId" = auth.uid());

-- ----------------------------------------------------------------------
-- 2. Retake grants: teacher allows one more run after a timeout.
-- ----------------------------------------------------------------------
create table if not exists public.quiz_retakes (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid references public.quizzes(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id),
  granted_by_email text default '',
  note text default '',
  granted_at timestamptz default now(),
  created_at timestamptz default now()
);

create index if not exists quiz_retakes_quiz_user_idx
  on public.quiz_retakes (quiz_id, user_id);
create index if not exists quiz_retakes_granted_at_idx
  on public.quiz_retakes (granted_at desc);

alter table public.quiz_retakes enable row level security;

-- Teachers (quiz owners) and admins manage grants for their quizzes.
drop policy if exists "quiz_retakes_insert_teacher" on public.quiz_retakes;
create policy "quiz_retakes_insert_teacher" on public.quiz_retakes
  for insert to authenticated
  with check (
    public.is_admin_role()
    or exists (
      select 1 from public.quizzes q
      where q.id = quiz_retakes.quiz_id
        and (q."createdBy" = auth.uid() or q.created_by = auth.uid())
    )
  );

drop policy if exists "quiz_retakes_select_teacher_or_own" on public.quiz_retakes;
create policy "quiz_retakes_select_teacher_or_own" on public.quiz_retakes
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin_role()
    or exists (
      select 1 from public.quizzes q
      where q.id = quiz_retakes.quiz_id
        and (q."createdBy" = auth.uid() or q.created_by = auth.uid())
    )
  );

-- ----------------------------------------------------------------------
-- 3. Optional server-side expiry sweeper.
--
-- The app enforces expiry lazily (clients finalize on detection), so this is
-- NOT required. If you run pg_cron, uncomment the schedule below to flip
-- long-dead in_progress rows to auto_submitted nightly:
--
--   select cron.schedule(
--     'quiz-auto-expire-nightly',
--     '15 3 * * *',
--     $$ update public.quiz_attempts
--        set status = 'auto_submitted', finished_at = coalesce(finished_at, now())
--        where status = 'in_progress' and started_at < now() - interval '12 hours' $$
--   );
-- ----------------------------------------------------------------------
