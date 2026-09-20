-- 036_program_library.sql — run once in Supabase SQL editor. Safe to re-run.
create table if not exists public.sample_programs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text default '',
  code text not null,
  difficulty text default 'beginner',
  created_by uuid,
  created_by_name text default '',
  status text default 'published',
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists public.program_assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  program_id uuid not null references public.sample_programs(id) on delete cascade,
  created_by uuid,
  created_at timestamptz default now(),
  constraint uq_program_assign unique (class_id, program_id)
);
create index if not exists idx_program_assign_class on public.program_assignments(class_id);
create index if not exists idx_program_assign_program on public.program_assignments(program_id);
create index if not exists idx_sample_programs_creator on public.sample_programs(created_by);
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'set_timestamp_sample_programs') then
    create trigger set_timestamp_sample_programs before update on public.sample_programs
    for each row execute function trigger_set_timestamp();
  end if;
exception when others then null; end $$;
alter table public.sample_programs enable row level security;
alter table public.program_assignments enable row level security;
drop policy if exists "sp_select" on public.sample_programs;
create policy "sp_select" on public.sample_programs for select to authenticated
  using (
    created_by = auth.uid()
    or public.is_admin_role()
    or (status = 'published' and exists (
      select 1 from public.program_assignments pa
      join public.class_students cs on cs.class_id = pa.class_id and cs.student_id = auth.uid()
      where pa.program_id = sample_programs.id
    ))
  );
drop policy if exists "sp_write_teacher" on public.sample_programs;
create policy "sp_write_teacher" on public.sample_programs for all to authenticated
  using (created_by = auth.uid() or public.is_admin_role())
  with check (created_by = auth.uid() or public.is_admin_role());
drop policy if exists "pa_select" on public.program_assignments;
create policy "pa_select" on public.program_assignments for select to authenticated
  using (public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = program_assignments.class_id and c.professor_id = auth.uid())
    or exists (select 1 from public.class_students cs where cs.class_id = program_assignments.class_id and cs.student_id = auth.uid()));
drop policy if exists "pa_write_teacher" on public.program_assignments;
create policy "pa_write_teacher" on public.program_assignments for all to authenticated
  using (public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = program_assignments.class_id and c.professor_id = auth.uid()))
  with check (public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = program_assignments.class_id and c.professor_id = auth.uid()));
