-- =====================================================================
-- 020_series_sections_assignments.sql
-- Series map + Sectioning (reuse classes/class_students) + quiz/lesson assignments
-- + code-output support needs no DDL (stored in questions jsonb).
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

-- ---------------------------------------------------------------------
-- lesson_series: Coddy-style ordered grouping of byte-size lessons
-- ---------------------------------------------------------------------
create table if not exists public.lesson_series (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text default '',
  created_by uuid,
  created_by_email text default '',
  created_by_name text default '',
  status text default 'draft',
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- lessons: link to series + ordering (nullable so old lessons keep working)
alter table public.lessons
  add column if not exists series_id uuid references public.lesson_series(id) on delete set null,
  add column if not exists order_index int default 0;

create index if not exists idx_lessons_series_id on public.lessons(series_id);

-- quizzes: provenance for Generate-from-lesson (all nullable, no break)
alter table public.quizzes
  add column if not exists source_series_id uuid references public.lesson_series(id) on delete set null,
  add column if not exists source_lesson_ids uuid[] default '{}',
  add column if not exists generated_via text default 'manual';

-- ---------------------------------------------------------------------
-- Reuse classes as Sections: add display fields if missing
-- classes(id, professor_id, title, share_code, metadata) already exists
-- ---------------------------------------------------------------------
alter table public.classes
  add column if not exists program text default '',
  add column if not exists year_level text default '',
  add column if not exists updated_at timestamptz default now();

-- class_students already exists (class_id, student_id). Ensure index.
create index if not exists idx_class_students_class_id on public.class_students(class_id);
create index if not exists idx_class_students_student_id on public.class_students(student_id);

-- ---------------------------------------------------------------------
-- Assignments: post Series/Lesson/Quiz to a Section (class)
-- ---------------------------------------------------------------------
create table if not exists public.lesson_assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  series_id uuid references public.lesson_series(id) on delete cascade,
  lesson_id uuid references public.lessons(id) on delete cascade,
  created_by uuid,
  created_at timestamptz default now(),
  constraint lesson_assign_target check (series_id is not null or lesson_id is not null)
);

create table if not exists public.quiz_assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  created_by uuid,
  created_at timestamptz default now(),
  constraint uq_quiz_assign unique (class_id, quiz_id)
);

create index if not exists idx_lesson_assign_class on public.lesson_assignments(class_id);
create index if not exists idx_lesson_assign_series on public.lesson_assignments(series_id);
create index if not exists idx_quiz_assign_class on public.quiz_assignments(class_id);

-- timestamps trigger (best-effort, ignore if fn missing)
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'set_timestamp_lesson_series') then
    create trigger set_timestamp_lesson_series before update on public.lesson_series
    for each row execute function trigger_set_timestamp();
  end if;
exception when others then null;
end $$;

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.lesson_series enable row level security;
alter table public.lesson_assignments enable row level security;
alter table public.quiz_assignments enable row level security;
alter table public.classes enable row level security;
alter table public.class_students enable row level security;

-- series: published visible to all auth, drafts to owner/admin
drop policy if exists "series_select" on public.lesson_series;
create policy "series_select" on public.lesson_series for select to authenticated
  using (status = 'published' or created_by = auth.uid() or public.is_admin_role());

drop policy if exists "series_write_teacher" on public.lesson_series;
create policy "series_write_teacher" on public.lesson_series for all to authenticated
  using (created_by = auth.uid() or public.is_admin_role())
  with check (created_by = auth.uid() or public.is_admin_role());

-- classes: members + owner + admin can read; teachers create own
drop policy if exists "classes_select" on public.classes;
create policy "classes_select" on public.classes for select to authenticated
  using (
    professor_id = auth.uid()
    or public.is_admin_role()
    or exists (select 1 from public.class_students cs where cs.class_id = classes.id and cs.student_id = auth.uid())
  );

drop policy if exists "classes_write_teacher" on public.classes;
create policy "classes_write_teacher" on public.classes for all to authenticated
  using (professor_id = auth.uid() or professor_id is null or public.is_admin_role())
  with check (professor_id = auth.uid() or public.is_admin_role());

-- class_students: teacher of class + admin write; members read own
drop policy if exists "cs_select" on public.class_students;
create policy "cs_select" on public.class_students for select to authenticated
  using (
    student_id = auth.uid()
    or public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = class_students.class_id and c.professor_id = auth.uid())
  );

drop policy if exists "cs_write_teacher" on public.class_students;
create policy "cs_write_teacher" on public.class_students for all to authenticated
  using (
    public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = class_students.class_id and c.professor_id = auth.uid())
  )
  with check (
    public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = class_students.class_id and c.professor_id = auth.uid())
  );

-- assignments: class teacher + admin write; assigned students read
drop policy if exists "la_select" on public.lesson_assignments;
create policy "la_select" on public.lesson_assignments for select to authenticated
  using (
    public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = lesson_assignments.class_id and c.professor_id = auth.uid())
    or exists (select 1 from public.class_students cs where cs.class_id = lesson_assignments.class_id and cs.student_id = auth.uid())
  );

drop policy if exists "la_write_teacher" on public.lesson_assignments;
create policy "la_write_teacher" on public.lesson_assignments for all to authenticated
  using (
    public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = lesson_assignments.class_id and c.professor_id = auth.uid())
  )
  with check (
    public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = lesson_assignments.class_id and c.professor_id = auth.uid())
  );

drop policy if exists "qa_select" on public.quiz_assignments;
create policy "qa_select" on public.quiz_assignments for select to authenticated
  using (
    public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = quiz_assignments.class_id and c.professor_id = auth.uid())
    or exists (select 1 from public.class_students cs where cs.class_id = quiz_assignments.class_id and cs.student_id = auth.uid())
  );

drop policy if exists "qa_write_teacher" on public.quiz_assignments;
create policy "qa_write_teacher" on public.quiz_assignments for all to authenticated
  using (
    public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = quiz_assignments.class_id and c.professor_id = auth.uid())
  )
  with check (
    public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = quiz_assignments.class_id and c.professor_id = auth.uid())
  );
