-- =====================================================================
-- 031_teacher_reports.sql
-- Teacher Reports page: let class/lesson/quiz owners read the rows they
-- need to grade. READ-ONLY (no write change). Safe to re-run.
-- Tables: lesson_progress, quiz_attempts, lesson_attempts
-- =====================================================================

-- ---------------------------------------------------------------------
-- lesson_progress: class teacher + lesson owner can SELECT
-- (014 only allowed student_id = auth.uid() OR admin, so teachers got 0 rows)
-- ---------------------------------------------------------------------
drop policy if exists "lesson_progress_select_teacher" on public.lesson_progress;
create policy "lesson_progress_select_teacher" on public.lesson_progress
  for select to authenticated
  using (
    student_id = auth.uid()
    or public.is_admin_role()
    or exists (
      select 1 from public.lessons l
      where l.id = lesson_progress.lesson_id and l.created_by = auth.uid()
    )
    or exists (
      select 1 from public.class_students cs
      join public.classes c on c.id = cs.class_id
      where cs.student_id = lesson_progress.student_id
        and c.professor_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------
-- quiz_attempts: quiz owner + class teacher can SELECT (dual columns)
-- ---------------------------------------------------------------------
drop policy if exists "quiz_attempts_select_teacher" on public.quiz_attempts;
create policy "quiz_attempts_select_teacher" on public.quiz_attempts
  for select to authenticated
  using (
    user_id = auth.uid() or "userId" = auth.uid()
    or public.is_admin_role()
    or exists (
      select 1 from public.quizzes q
      where (q.id = quiz_attempts.quiz_id or q.id = quiz_attempts."quizId")
        and (q."createdBy" = auth.uid() or q.created_by = auth.uid())
    )
    or exists (
      select 1 from public.quiz_assignments qa
      join public.classes c on c.id = qa.class_id
      where (qa.quiz_id = quiz_attempts.quiz_id or qa.quiz_id = quiz_attempts."quizId")
        and c.professor_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------
-- lesson_attempts: class teacher can SELECT (owner path already in 014)
-- ---------------------------------------------------------------------
drop policy if exists "lesson_attempts_select_classteacher" on public.lesson_attempts;
create policy "lesson_attempts_select_classteacher" on public.lesson_attempts
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin_role()
    or exists (
      select 1 from public.lessons l
      where l.id = lesson_attempts.lesson_id and l.created_by = auth.uid()
    )
    or exists (
      select 1 from public.lesson_assignments la
      join public.classes c on c.id = la.class_id
      where (la.lesson_id = lesson_attempts.lesson_id
             or la.series_id in (select series_id from public.lessons where id = lesson_attempts.lesson_id))
        and c.professor_id = auth.uid()
    )
  );
