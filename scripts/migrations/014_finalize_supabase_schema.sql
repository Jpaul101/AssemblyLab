-- =====================================================================
-- 014_finalize_supabase_schema.sql
-- Finalizes the Supabase schema after the Firebase migration:
--   1. Adds (idempotently) every column the live app code reads/writes.
--   2. Enables RLS with role-aware policies on the content tables.
--   3. Restricts quiz creation to teachers/professors.
-- Run once in the Supabase SQL editor. Safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helper: role predicates
-- ---------------------------------------------------------------------
create or replace function public.is_teacher_role() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid() and role in ('teacher', 'professor')
  );
$$;

create or replace function public.is_admin_role() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------
-- Column baseline: bring core tables up to the schema the app code
-- expects, regardless of which earlier migrations were applied. The
-- RLS policies further below reference these columns (e.g. lessons.status
-- does not exist in the minimal 006 table and would fail policy creation).
-- ---------------------------------------------------------------------
alter table public.user_profiles
  add column if not exists "profilePhotoDataUrl" text,
  add column if not exists "profilePhotoUrl" text,
  add column if not exists "profilePhotoPath" text;

alter table public.quizzes
  add column if not exists description text,
  add column if not exists type text default 'General',
  add column if not exists difficulty text default 'medium',
  add column if not exists "durationMinutes" int default 60,
  add column if not exists status text default 'draft',
  add column if not exists "createdBy" uuid,
  add column if not exists created_by uuid,
  add column if not exists "createdByEmail" text,
  add column if not exists "createdByName" text,
  add column if not exists questions jsonb default '[]'::jsonb,
  add column if not exists "dueAt" timestamptz,
  add column if not exists "publishDueAt" text,
  add column if not exists share_code text,
  add column if not exists share_link text,
  add column if not exists "createdAt" timestamptz default now(),
  add column if not exists "updatedAt" timestamptz default now();

alter table public.lessons
  add column if not exists description text,
  add column if not exists status text default 'draft',
  add column if not exists is_active boolean default true,
  add column if not exists bloom_taxonomy jsonb default '{}'::jsonb,
  add column if not exists lesson_content jsonb default '[]'::jsonb,
  add column if not exists created_by uuid,
  add column if not exists created_by_email text,
  add column if not exists created_by_name text,
  add column if not exists share_code text,
  add column if not exists updated_at timestamptz default now();

-- ---------------------------------------------------------------------
-- quiz_attempts: camelCase columns the teacher review UI reads/writes
-- ---------------------------------------------------------------------
alter table public.quiz_attempts
  add column if not exists "quizId" uuid,
  add column if not exists "quizTitle" text,
  add column if not exists "quizAuthorUid" uuid,
  add column if not exists "quizAuthorEmail" text,
  add column if not exists "quizAuthorName" text,
  add column if not exists "userId" uuid,
  add column if not exists "userEmail" text,
  add column if not exists "studentName" text,
  add column if not exists "startedAt" timestamptz,
  add column if not exists "submittedAt" timestamptz,
  add column if not exists "durationSeconds" int,
  add column if not exists "totalQuestions" int,
  add column if not exists "answeredCount" int,
  add column if not exists "totalPoints" numeric,
  add column if not exists "autoGradablePoints" numeric,
  add column if not exists "earnedPoints" numeric,
  add column if not exists "percent" int,
  add column if not exists "quizType" text,
  add column if not exists "manualReviewCount" int default 0,
  add column if not exists "manualReviewedAt" timestamptz,
  add column if not exists "manualReviewedByUid" uuid,
  add column if not exists "manualReviewedByEmail" text;

-- Backfill snake_case columns from camelCase for legacy UI paths
update public.quiz_attempts
  set user_id = coalesce(user_id, "userId"),
      quiz_id = coalesce(quiz_id, "quizId"),
      finished_at = coalesce(finished_at, "submittedAt"),
      started_at = coalesce(started_at, "startedAt")
where "userId" is not null or "quizId" is not null or "submittedAt" is not null or "startedAt" is not null;

-- ---------------------------------------------------------------------
-- lesson_attempts: columns the take flow writes and teachers read
-- ---------------------------------------------------------------------
alter table public.lesson_attempts
  add column if not exists user_id uuid,
  add column if not exists lesson_id uuid,
  add column if not exists lesson_title text,
  add column if not exists student_name text,
  add column if not exists user_email text,
  add column if not exists created_by_uid uuid,
  add column if not exists status text default 'in_progress',
  add column if not exists started_at timestamptz default now(),
  add column if not exists completed_at timestamptz,
  add column if not exists retake_started_at timestamptz,
  add column if not exists answers jsonb default '{}'::jsonb,
  add column if not exists "earnedPoints" numeric default 0,
  add column if not exists "percent" int default 0,
  add column if not exists "reviewedAt" timestamptz,
  add column if not exists "reviewedByUid" uuid,
  add column if not exists "reviewedByEmail" text;

-- ---------------------------------------------------------------------
-- lesson_progress: columns the student hub reads
-- ---------------------------------------------------------------------
alter table public.lesson_progress
  add column if not exists student_id uuid,
  add column if not exists lesson_id uuid,
  add column if not exists lesson_title text,
  add column if not exists progress_percent int default 0,
  add column if not exists completed boolean default false,
  add column if not exists last_accessed_at timestamptz default now(),
  add column if not exists progress_data jsonb default '{}'::jsonb;

-- One progress row per (student, lesson)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'uq_lesson_progress_student_lesson'
      and conrelid = 'public.lesson_progress'::regclass
  ) then
    alter table public.lesson_progress
      add constraint uq_lesson_progress_student_lesson unique (student_id, lesson_id);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- lesson_feedback: extra columns used by the reflection flow
-- ---------------------------------------------------------------------
alter table public.lesson_feedback
  add column if not exists user_id uuid,
  add column if not exists lesson_id uuid,
  add column if not exists content_id text,
  add column if not exists feedback_type text default 'reflection',
  add column if not exists status text default 'submitted';

-- =====================================================================
-- Row Level Security
-- =====================================================================

-- ---------------------------- quizzes --------------------------------
alter table public.quizzes enable row level security;

drop policy if exists "quizzes_select_own_or_published" on public.quizzes;
create policy "quizzes_select_own_or_published" on public.quizzes
  for select to authenticated
  using (
    status = 'published'
    or "createdBy" = auth.uid()
    or created_by = auth.uid()
    or public.is_admin_role()
  );

drop policy if exists "quizzes_insert_teachers" on public.quizzes;
create policy "quizzes_insert_teachers" on public.quizzes
  for insert to authenticated
  with check (
    public.is_teacher_role()
    and ("createdBy" = auth.uid() or created_by = auth.uid() or ("createdBy" is null and created_by is null))
  );

drop policy if exists "quizzes_update_owner" on public.quizzes;
create policy "quizzes_update_owner" on public.quizzes
  for update to authenticated
  using ("createdBy" = auth.uid() or created_by = auth.uid() or public.is_admin_role());

drop policy if exists "quizzes_delete_owner" on public.quizzes;
create policy "quizzes_delete_owner" on public.quizzes
  for delete to authenticated
  using ("createdBy" = auth.uid() or created_by = auth.uid() or public.is_admin_role());

-- -------------------------- quiz_attempts -----------------------------
alter table public.quiz_attempts enable row level security;

drop policy if exists "quiz_attempts_insert_own" on public.quiz_attempts;
create policy "quiz_attempts_insert_own" on public.quiz_attempts
  for insert to authenticated
  with check (user_id = auth.uid() or "userId" = auth.uid());

drop policy if exists "quiz_attempts_select_own_or_teacher" on public.quiz_attempts;
create policy "quiz_attempts_select_own_or_teacher" on public.quiz_attempts
  for select to authenticated
  using (
    user_id = auth.uid()
    or "userId" = auth.uid()
    or public.is_admin_role()
    or exists (
      select 1 from public.quizzes q
      where (q.id = quiz_attempts.quiz_id or q.id = quiz_attempts."quizId")
        and (q."createdBy" = auth.uid() or q.created_by = auth.uid())
    )
  );

-- Only the owning teacher can grade (manual review updates)
drop policy if exists "quiz_attempts_update_teacher" on public.quiz_attempts;
create policy "quiz_attempts_update_teacher" on public.quiz_attempts
  for update to authenticated
  using (
    public.is_admin_role()
    or exists (
      select 1 from public.quizzes q
      where (q.id = quiz_attempts.quiz_id or q.id = quiz_attempts."quizId")
        and (q."createdBy" = auth.uid() or q.created_by = auth.uid())
    )
  );

-- ----------------------------- lessons --------------------------------
alter table public.lessons enable row level security;

drop policy if exists "lessons_select_published_or_owner" on public.lessons;
create policy "lessons_select_published_or_owner" on public.lessons
  for select to authenticated
  using (
    status = 'published'
    or created_by = auth.uid()
    or public.is_admin_role()
  );

drop policy if exists "lessons_write_teacher" on public.lessons;
create policy "lessons_write_teacher" on public.lessons
  for all to authenticated
  using (created_by = auth.uid() or public.is_admin_role())
  with check (created_by = auth.uid() or public.is_admin_role());

-- -------------------------- lesson_attempts ---------------------------
alter table public.lesson_attempts enable row level security;

drop policy if exists "lesson_attempts_insert_own" on public.lesson_attempts;
create policy "lesson_attempts_insert_own" on public.lesson_attempts
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "lesson_attempts_select_own_or_teacher" on public.lesson_attempts;
create policy "lesson_attempts_select_own_or_teacher" on public.lesson_attempts
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin_role()
    or exists (
      select 1 from public.lessons l
      where l.id = lesson_attempts.lesson_id and l.created_by = auth.uid()
    )
  );

drop policy if exists "lesson_attempts_update_own_or_teacher" on public.lesson_attempts;
create policy "lesson_attempts_update_own_or_teacher" on public.lesson_attempts
  for update to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin_role()
    or exists (
      select 1 from public.lessons l
      where l.id = lesson_attempts.lesson_id and l.created_by = auth.uid()
    )
  );

-- -------------------------- lesson_progress ---------------------------
alter table public.lesson_progress enable row level security;

drop policy if exists "lesson_progress_own" on public.lesson_progress;
create policy "lesson_progress_own" on public.lesson_progress
  for all to authenticated
  using (student_id = auth.uid() or public.is_admin_role())
  with check (student_id = auth.uid() or public.is_admin_role());

-- -------------------------- lesson_feedback ---------------------------
alter table public.lesson_feedback enable row level security;

drop policy if exists "lesson_feedback_insert_own" on public.lesson_feedback;
create policy "lesson_feedback_insert_own" on public.lesson_feedback
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "lesson_feedback_select_own_or_teacher" on public.lesson_feedback;
create policy "lesson_feedback_select_own_or_teacher" on public.lesson_feedback
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin_role()
    or exists (
      select 1 from public.lessons l
      where l.id = lesson_feedback.lesson_id and l.created_by = auth.uid()
    )
  );

-- -------------------------- user_profiles -----------------------------
-- Students may update only their own row's display fields; role changes
-- are blocked here (admin approval goes through the backend service key).
drop policy if exists "user_profiles_update_own" on public.user_profiles;
create policy "user_profiles_update_own" on public.user_profiles
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.user_profiles p where p.id = auth.uid())
    and approved = (select p.approved from public.user_profiles p where p.id = auth.uid())
  );
