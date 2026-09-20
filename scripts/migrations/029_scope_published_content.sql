-- =====================================================================
-- 029_scope_published_content.sql
-- Scope published quizzes / lessons / series to the sections they were
-- posted to.
--
-- Problem
--   The select policies from 014/016 exposed every row with
--   status='published' to every authenticated user, platform-wide:
--
--       using ((status = 'published' and is_archived is false) or owner or admin)
--
--   Assignment was never part of the predicate. Anonymous "guest"
--   identities are authenticated users (migration 028 gives them an
--   active profile), so a guest - and any student - could read every
--   teacher's published work. The Quiz Center lists exactly that, and a
--   published lesson/quiz could also be opened by guessing its id.
--
-- Fix
--   Keep owner and admin access, and require the published branch to have
--   an *active* (is_archived = false) assignment to a class the caller is
--   enrolled in. Content a user created stays visible to its creator, so
--   teacher libraries and guest sandboxes are unaffected.
--
-- Clip-notes
--   * A lesson posted as part of a series is readable when that series is
--     assigned, because the student opens the topic, not the lone lesson.
--   * Archived assignments grant nothing: unposting must revoke access.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Predicates. SECURITY DEFINER so they can read class_students and the
--    assignment tables without recursing through those tables' own RLS.
-- ---------------------------------------------------------------------
create or replace function public.quiz_posted_to_me(p_quiz_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.quiz_assignments qa
    join public.class_students cs on cs.class_id = qa.class_id
    where qa.quiz_id = p_quiz_id
      and qa.is_archived is false
      and cs.student_id = auth.uid()
  );
$$;

create or replace function public.lesson_posted_to_me(p_lesson_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.lesson_assignments la
    join public.class_students cs on cs.class_id = la.class_id
    where la.is_archived is false
      and cs.student_id = auth.uid()
      and (
        la.lesson_id = p_lesson_id
        or (
          la.series_id is not null
          and la.series_id = (
            select l.series_id from public.lessons l where l.id = p_lesson_id
          )
        )
      )
  );
$$;

create or replace function public.series_posted_to_me(p_series_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.lesson_assignments la
    join public.class_students cs on cs.class_id = la.class_id
    where la.series_id = p_series_id
      and la.is_archived is false
      and cs.student_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------
-- 2. Clear the decks: drop EVERY select policy on the three content
--    tables, whatever it is called.
--
--    Deliberately name-agnostic. Per GRANT semantics a single surviving
--    permissive policy is enough to expose the whole table, and such a
--    policy can come from an earlier migration, the dashboard, or an
--    ad-hoc snippet - not just from the names shipped in this repo. Only
--    SELECT (cmd='SELECT') policies are dropped, so insert/update/delete
--    grants are untouched. Policies that cover SELECT by being declared
--    FOR ALL are left alone and instead neutralised by the restrictive
--    guards in section 5.
-- ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('quizzes', 'lessons', 'lesson_series')
      and cmd = 'SELECT'
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. Recreate the scoped select policies. Adding a new name? The section
--    2 sweep already removed any previous copy, so this stays re-runnable.
-- ---------------------------------------------------------------------
create policy "quizzes_select_scoped" on public.quizzes
  for select to authenticated
  using (
    "createdBy" = auth.uid()
    or created_by = auth.uid()
    or public.is_admin_role()
    or (
      status = 'published'
      and is_archived is false
      and public.quiz_posted_to_me(id)
    )
  );

create policy "lessons_select_scoped" on public.lessons
  for select to authenticated
  using (
    created_by = auth.uid()
    or public.is_admin_role()
    or (
      status = 'published'
      and is_archived is false
      and public.lesson_posted_to_me(id)
    )
  );

create policy "series_select_scoped" on public.lesson_series
  for select to authenticated
  using (
    created_by = auth.uid()
    or public.is_admin_role()
    or (
      status = 'published'
      and public.series_posted_to_me(id)
    )
  );

-- ---------------------------------------------------------------------
-- 4. Restrictive scope guards.
--
--    This is the load-bearing part. Postgres ORs permissive policies
--    together, so a single surviving or dashboard-created policy such as
--    "published is readable by any authenticated user" would silently
--    re-open the table and the scoped policies above would look correct
--    while still leaking. Restrictive policies are ANDed instead, so the
--    scope holds no matter what else is granted. (Same pattern as the
--    active_accounts_only guards in 016.)
--
--    Creators and admins stay inside the guard so libraries are untouched.
-- ---------------------------------------------------------------------
drop policy if exists "quizzes_scope_guard" on public.quizzes;
create policy "quizzes_scope_guard" on public.quizzes
  as restrictive for select to authenticated
  using (
    "createdBy" = auth.uid()
    or created_by = auth.uid()
    or public.is_admin_role()
    or public.quiz_posted_to_me(id)
  );

drop policy if exists "lessons_scope_guard" on public.lessons;
create policy "lessons_scope_guard" on public.lessons
  as restrictive for select to authenticated
  using (
    created_by = auth.uid()
    or public.is_admin_role()
    or public.lesson_posted_to_me(id)
  );

drop policy if exists "series_scope_guard" on public.lesson_series;
create policy "series_scope_guard" on public.lesson_series
  as restrictive for select to authenticated
  using (
    created_by = auth.uid()
    or public.is_admin_role()
    or public.series_posted_to_me(id)
  );

-- ---------------------------------------------------------------------
-- 5. Grants (house pattern from 016/026/028: revoke everything, then
--    allow exactly the callers the policies need).
-- ---------------------------------------------------------------------
revoke all on function public.quiz_posted_to_me(uuid) from public, anon, authenticated;
revoke all on function public.lesson_posted_to_me(uuid) from public, anon, authenticated;
revoke all on function public.series_posted_to_me(uuid) from public, anon, authenticated;

grant execute on function public.quiz_posted_to_me(uuid) to authenticated;
grant execute on function public.lesson_posted_to_me(uuid) to authenticated;
grant execute on function public.series_posted_to_me(uuid) to authenticated;

commit;

-- =====================================================================
-- Verify
--
--   -- 1. EVERY policy on the three tables, all commands, with the USING
--   --    expression. Do NOT filter on cmd='SELECT' here: a policy declared
--   --    FOR ALL also governs SELECT and would be hidden by that filter.
--   --
--   --    Read the `qual` column. What is allowed:
--   --      *_select_scoped  PERMISSIVE / SELECT    scoped grant
--   --      *_scope_guard    RESTRICTIVE / SELECT   the ANDed fenceline
--   --      lessons_write_teacher, series_write_teacher  ALL, but scoped to
--   --        created_by = auth.uid() or admin, so they expose nothing new
--   --    Anything else - especially qual mentioning only status = 'published'
--   --    with no *_posted_to_me() call - is a leftover that must be dropped.
--   select tablename, policyname, permissive, cmd, roles, qual
--   from pg_policies
--   where schemaname = 'public'
--     and tablename in ('quizzes', 'lessons', 'lesson_series')
--   order by tablename, cmd, policyname;
--
--   -- 2. Confirm the guard helpers behave: these must be false for a guest
--   --    or any non-admin, otherwise the guards would open instead of close.
--   select public.is_admin_role() as caller_is_admin;   -- expect false
--
--   -- 3. Behavioural proof, as a user enrolled in nothing: this must be 0.
--   --    Run while impersonating that user (SQL editor role switch or the
--   --    browser network tab for GET /rest/v1/quizzes?status=eq.published,
--   --    which must come back []).
--   select count(*) from public.quizzes where status = 'published';
--
--   -- 4. The creator must still see their own drafts:
--   select count(*) from public.quizzes where created_by = auth.uid();
-- =====================================================================
