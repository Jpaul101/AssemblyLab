-- =====================================================================
-- 021_fix_classes_rls_recursion.sql
-- Fixes: "infinite recursion detected in policy for relation classes"
--
-- Cause: classes_select looks into class_students, while cs_select looks
-- back into classes. Any SELECT on either table (e.g. listing sections
-- right after creating one) ping-pongs between the two policies until
-- Postgres aborts. lesson/quiz assignment policies fan out into the same
-- cycle.
--
-- Fix: evaluate the cross-table membership checks inside SECURITY DEFINER
-- helpers (RLS is bypassed inside them, same pattern as is_admin_role()),
-- so the policies no longer recurse into each other.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

-- Membership check that bypasses RLS (breaks the classes <-> class_students cycle)
create or replace function public.is_class_member(p_class_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.class_students cs
    where cs.class_id = p_class_id and cs.student_id = auth.uid()
  );
$$;

-- Ownership check that bypasses RLS (breaks the classes <-> class_students cycle)
create or replace function public.is_class_teacher(p_class_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class_id and c.professor_id = auth.uid()
  );
$$;

grant execute on function public.is_class_member(uuid) to authenticated;
grant execute on function public.is_class_teacher(uuid) to authenticated;

-- classes: members + owner + admin can read; teachers create own
drop policy if exists "classes_select" on public.classes;
create policy "classes_select" on public.classes for select to authenticated
  using (
    professor_id = auth.uid()
    or public.is_admin_role()
    or public.is_class_member(classes.id)
  );

-- class_students: members read own row, class teacher + admin read all
drop policy if exists "cs_select" on public.class_students;
create policy "cs_select" on public.class_students for select to authenticated
  using (
    student_id = auth.uid()
    or public.is_admin_role()
    or public.is_class_teacher(class_students.class_id)
  );

drop policy if exists "cs_write_teacher" on public.class_students;
create policy "cs_write_teacher" on public.class_students for all to authenticated
  using (
    public.is_admin_role()
    or public.is_class_teacher(class_students.class_id)
  )
  with check (
    public.is_admin_role()
    or public.is_class_teacher(class_students.class_id)
  );

-- assignments: class teacher + admin write; assigned students read
drop policy if exists "la_select" on public.lesson_assignments;
create policy "la_select" on public.lesson_assignments for select to authenticated
  using (
    public.is_admin_role()
    or public.is_class_teacher(lesson_assignments.class_id)
    or public.is_class_member(lesson_assignments.class_id)
  );

drop policy if exists "la_write_teacher" on public.lesson_assignments;
create policy "la_write_teacher" on public.lesson_assignments for all to authenticated
  using (
    public.is_admin_role()
    or public.is_class_teacher(lesson_assignments.class_id)
  )
  with check (
    public.is_admin_role()
    or public.is_class_teacher(lesson_assignments.class_id)
  );

drop policy if exists "qa_select" on public.quiz_assignments;
create policy "qa_select" on public.quiz_assignments for select to authenticated
  using (
    public.is_admin_role()
    or public.is_class_teacher(quiz_assignments.class_id)
    or public.is_class_member(quiz_assignments.class_id)
  );

drop policy if exists "qa_write_teacher" on public.quiz_assignments;
create policy "qa_write_teacher" on public.quiz_assignments for all to authenticated
  using (
    public.is_admin_role()
    or public.is_class_teacher(quiz_assignments.class_id)
  )
  with check (
    public.is_admin_role()
    or public.is_class_teacher(quiz_assignments.class_id)
  );
