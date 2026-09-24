-- =====================================================================
-- 041_assigned_item_summaries.sql
-- Lets a student SEE an assigned lesson/topic/quiz/program that is no longer
-- published, while still being unable to open it.
--
-- Why this is needed
--   029_scope_published_content.sql makes the published branch of the content
--   policies require status = 'published'. Unpublishing leaves the assignment
--   row alone but makes the content row unreadable to students, and the
--   student-side resolver in public/js/sections.js filters on
--   status = 'published' as well. The assigned work therefore vanished from the
--   student's class list with no hint that it still exists.
--
--   The product rule is "show it, do not open it", so the list needs the item's
--   TITLE and nothing else. Relaxing the content policies is not an option:
--   that would hand students the lesson_content / quiz questions, i.e. exactly
--   the ability to open it that we must withhold. This function is the narrow
--   alternative — a metadata-only, SECURITY DEFINER read scoped to the caller's
--   own classes.
--
-- Exposure (deliberate, keep it this small)
--   title, description, status, due date, and the item id — for items with an
--   active assignment to a class the caller is enrolled in. No lesson_content,
--   no questions, no settings, no code body, no author identities, and no rows
--   for classes the caller is not in, so this cannot be used to enumerate
--   another teacher's drafts. Status is included so the UI can distinguish
--   "not published yet" from "removed by your teacher".
--
--   Callers are authenticated students (and teachers acting as members); the
--   grant is deliberately not given to anon.
--
-- Behaviour without it
--   The client treats a missing RPC as "no titles available": locked rows still
--   render, with a generic label. Run this migration to get the real titles.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

begin;

create or replace function public.my_assigned_summaries(p_class_id uuid default null)
returns table (
  kind text,
  item_id uuid,
  title text,
  description text,
  status text,
  due_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select cs.class_id
      from public.class_students cs
     where cs.student_id = auth.uid()
       and (p_class_id is null or cs.class_id = p_class_id)
  ),
  la as (
    select a.lesson_id, a.series_id
      from public.lesson_assignments a
      join mine m on m.class_id = a.class_id
     where a.is_archived is false
  ),
  qa as (
    select a.quiz_id
      from public.quiz_assignments a
      join mine m on m.class_id = a.class_id
     where a.is_archived is false
  ),
  pa as (
    select a.program_id
      from public.program_assignments a
      join mine m on m.class_id = a.class_id
  )
  select 'lesson'::text, l.id, l.title, l.description, l.status, null::timestamptz
    from public.lessons l
   where exists (select 1 from la where la.lesson_id = l.id)
  union all
  select 'series'::text, s.id, s.title, s.description, s.status, null::timestamptz
    from public.lesson_series s
   where exists (select 1 from la where la.series_id = s.id)
  union all
  select 'quiz'::text, q.id, q.title, q.description, q.status, q."dueAt"
    from public.quizzes q
   where exists (select 1 from qa where qa.quiz_id = q.id)
  union all
  select 'program'::text, p.id, p.title, p.description, p.status, null::timestamptz
    from public.sample_programs p
   where exists (select 1 from pa where pa.program_id = p.id);
$$;

revoke all on function public.my_assigned_summaries(uuid) from public, anon, authenticated;
grant execute on function public.my_assigned_summaries(uuid) to authenticated;

commit;

-- =====================================================================
-- Verify
--
--   -- 1. The function exists with the expected signature.
--   select proname, pg_get_function_arguments(oid) as args, prosecdef as security_definer
--     from pg_proc where proname = 'my_assigned_summaries';
--
--   -- 2. As a student with an unpublished assigned lesson, the title comes back
--   --    while the lesson row itself is still unreadable:
--   select * from public.my_assigned_summaries(null);
--   select count(*) from public.lessons where status = 'draft';   -- expect 0 for a student
--
--   -- 3. Nothing but metadata is exposed: this must be the whole column list.
--   select pg_get_function_result(oid) from pg_proc where proname = 'my_assigned_summaries';
--
--   -- 4. A signed-in user with no class memberships gets 0 rows.
--   select count(*) from public.my_assigned_summaries(null);     -- expect 0
-- =====================================================================
