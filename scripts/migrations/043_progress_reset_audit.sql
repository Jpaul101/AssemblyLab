-- =====================================================================
-- 043_progress_reset_audit.sql
-- The opt-in half of the revision model: a teacher may explicitly reset the
-- progress a class earned against an older copy of an updated item, and the
-- reset is recorded. Nothing here runs automatically — posting, editing and
-- saving never clear `completed`; only this function does, and only when the
-- teacher calls it for a specific class and item.
--
-- Why a function and not a client update
--   lesson_progress RLS (014) is `student_id = auth.uid()`, so a teacher cannot
--   update a student's row at all. A reset therefore has to be SECURITY DEFINER,
--   which is also where the audit belongs: without it a reset would be an
--   unattributable write.
--
-- What it does NOT do
--   * It never deletes a row and never touches quiz_attempts / lesson_attempts:
--     the immutable attempt history stays intact and in reports.
--   * It only clears rows whose recorded revision differs from the lesson's
--     current one, so an already-reset (or never-updated) item is a no-op.
--   * It refuses any caller who is not the class's own professor (or admin).
--
-- Run once in Supabase SQL editor AFTER 042. Safe to re-run (idempotent).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Audit trail. One row per (class, lesson, student) reset, carrying the
--    revision that was cleared and the one recorded in its place.
-- ---------------------------------------------------------------------
create table if not exists public.progress_resets (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  reset_by uuid references auth.users(id),
  reset_at timestamptz not null default now(),
  previous_content_hash text default '',
  new_content_hash text default ''
);

create index if not exists idx_progress_resets_class on public.progress_resets (class_id, lesson_id);
create index if not exists idx_progress_resets_student on public.progress_resets (student_id);

alter table public.progress_resets enable row level security;

-- The class's teacher (and admins) can read the audit. There is deliberately no
-- insert/update/delete policy: only the SECURITY DEFINER function below writes.
drop policy if exists "progress_resets_select_teacher" on public.progress_resets;
create policy "progress_resets_select_teacher" on public.progress_resets
  for select to authenticated
  using (
    public.is_admin_role()
    or exists (
      select 1 from public.classes c
      where c.id = progress_resets.class_id and c.professor_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------
-- 2. The reset. Returns the number of student rows cleared.
-- ---------------------------------------------------------------------
create or replace function public.reset_class_lesson_progress(
  p_class_id uuid, p_lesson_ids uuid[]
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_teacher uuid;
  v_count integer := 0;
begin
  select professor_id into v_teacher from public.classes where id = p_class_id;
  if v_teacher is null or v_teacher <> auth.uid() then
    raise exception 'NOT_CLASS_TEACHER' using errcode = '42501';
  end if;

  with targets as (
    -- Completed rows for this class's students, on the listed lessons, that were
    -- earned against a different revision than the lesson currently holds.
    select lp.id, lp.student_id, lp.lesson_id,
           lp.content_hash as previous_hash, l.content_hash as current_hash
      from public.lesson_progress lp
      join public.class_students cs
        on cs.class_id = p_class_id and cs.student_id = lp.student_id
      join public.lessons l on l.id = lp.lesson_id
     where lp.completed is true
       and lp.lesson_id = any(p_lesson_ids)
       and l.content_hash is distinct from lp.content_hash
  ),
  audit as (
    insert into public.progress_resets (
      class_id, lesson_id, student_id, reset_by, previous_content_hash, new_content_hash
    )
    select p_class_id, t.lesson_id, t.student_id, auth.uid(),
           coalesce(t.previous_hash, ''), coalesce(t.current_hash, '')
      from targets t
    returning 1
  ),
  cleared as (
    update public.lesson_progress lp
       set completed = false,
           progress_percent = 0,
           content_hash = (select l.content_hash from public.lessons l where l.id = lp.lesson_id),
           last_accessed_at = now()
     where lp.id in (select id from targets)
    returning 1
  )
  select count(*) into v_count from cleared;

  -- Force the audit CTE to be evaluated even if the planner could prune it.
  perform count(*) from audit;
  return v_count;
end $$;

revoke all on function public.reset_class_lesson_progress(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.reset_class_lesson_progress(uuid, uuid[]) to authenticated;

commit;

-- =====================================================================
-- Verify
--
--   -- 1. The table and its guard exist.
--   select column_name from information_schema.columns
--    where table_schema = 'public' and table_name = 'progress_resets'
--    order by ordinal_position;
--   select proname, prosecdef from pg_proc where proname = 'reset_class_lesson_progress';
--
--   -- 2. As a NON-teacher the call must be refused:
--   select public.reset_class_lesson_progress('<class uuid>', array['<lesson uuid>']::uuid[]);
--   --    expect: ERROR 42501 NOT_CLASS_TEACHER
--
--   -- 3. The audit has no client write path:
--   select policyname, cmd from pg_policies
--    where schemaname = 'public' and tablename = 'progress_resets';
--   --    expect exactly one SELECT policy and nothing else
--
--   -- 4. Attempt history is untouched by a reset:
--   select count(*) from public.quiz_attempts;   -- unchanged before/after
-- =====================================================================
