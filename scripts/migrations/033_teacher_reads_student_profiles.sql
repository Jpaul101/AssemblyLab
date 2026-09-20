-- =====================================================================
-- 033_teacher_reads_student_profiles.sql
-- Fixes: teacher quiz/lesson drawers, reports and class activity list every
-- enrolled student as the literal name "Student".
--
-- Cause:
--   026_fix_user_profiles_admin_select.sql reduced the SELECT policies on
--   user_profiles to two:
--     user_profiles_select_own    -> id = auth.uid()
--     user_profiles_select_admin  -> is_admin_role()
--   Nothing lets a TEACHER read the profiles of the students enrolled in
--   their own classes. RLS filters rows silently (no error), so the
--   client-side lookups
--     public/js/teacher-quiz-home.js:1116   (submissions drawer)
--     public/js/teacher-lesson-home.js:1149 (roster drawer)
--     public/js/teacher-reports.js:310
--     public/js/class-activity.js:210
--     public/js/professor-sections.js:710
--   get back only the teacher's own row, and every other student falls
--   through to the fallback string ("Student") in the name helpers.
--   class_students already has the matching teacher policy (021), which is
--   why the roster, statuses and scores load correctly — only names were
--   blank.
--
-- Fix: one SECURITY DEFINER helper (RLS is bypassed inside it, so the
--   cross-table check cannot recurse into the classes <-> class_students
--   cycle — same pattern as is_class_teacher() in 021 and is_guest_class()
--   in 028), plus a permissive SELECT policy that grants a teacher the
--   profile rows of students enrolled in a class they own.
--
-- Scope: a teacher sees ONLY students who are currently enrolled in one of
--   their classes. Admins keep the existing is_admin_role() path; students
--   still reach only their own row, so this cannot be used to enumerate the
--   directory.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

begin;

-- Does the caller teach a class this student is enrolled in?
-- SECURITY DEFINER: the read of class_students/classes inside the function
-- must bypass RLS, otherwise evaluating this from a user_profiles policy
-- would bounce off cs_select -> is_class_teacher -> classes and recurse.
create or replace function public.teaches_student(p_student_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.class_students cs
    join public.classes c on c.id = cs.class_id
    where cs.student_id = p_student_id
      and c.professor_id = auth.uid()
  );
$$;

revoke all on function public.teaches_student(uuid) from public, anon, authenticated;
grant execute on function public.teaches_student(uuid) to authenticated;

-- Teachers may read the roster profiles of their own students. Permissive,
-- so it ORs with user_profiles_select_own / _select_admin; the restrictive
-- active_accounts_only policy (026) still applies on top.
drop policy if exists "user_profiles_select_class_teacher" on public.user_profiles;
create policy "user_profiles_select_class_teacher" on public.user_profiles
  for select to authenticated
  using (public.teaches_student(id));

commit;

-- Verify with:
--   select policyname, cmd, roles from pg_policies
--   where tablename = 'user_profiles' order by policyname;
-- Expected to include: user_profiles_select_class_teacher (plus the 026
-- policies user_profiles_select_own / user_profiles_select_admin /
-- user_profiles_update_own / active_accounts_only).
--
--   select proname from pg_proc where proname = 'teaches_student';
--
-- Then, signed in as a teacher who owns a class, the roster/queries resolve:
--   select id, firstname, lastname, email from public.user_profiles
--   where id in (select student_id from public.class_students limit 5);
