-- =====================================================================
-- 023_assignment_archive.sql
-- Archive (soft-remove) for posted class work.
--
-- What it does:
--  1. Adds is_archived (default false) to lesson_assignments and
--     quiz_assignments so "removing" a post hides it instead of deleting.
--  2. Existing rows default to false (stay visible). No data touched.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- The app treats a missing column as "nothing archived" and tells the
-- teacher to run this file if an archive/restore write fails.
-- =====================================================================

alter table public.lesson_assignments
  add column if not exists is_archived boolean not null default false;

alter table public.quiz_assignments
  add column if not exists is_archived boolean not null default false;

create index if not exists idx_lesson_assign_archived
  on public.lesson_assignments (class_id, is_archived);

create index if not exists idx_quiz_assign_archived
  on public.quiz_assignments (class_id, is_archived);
