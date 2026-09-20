-- =====================================================================
-- 025_input_length_limits.sql
-- Flood protection for direct browser-to-Supabase writes: lessons,
-- quizzes, classes, attempts, and profiles are inserted/updated straight
-- from the client, so API validation can never cover them. These CHECK
-- constraints are the real enforcement; maxlength attributes in the UI
-- are the friendly first layer.
--
-- BEFORE running: find rows that already exceed the caps, e.g.
--  select id, title from public.lessons
--   where char_length(title) > 200 or char_length(description) > 2000;
--  select id from public.quizzes
--   where char_length(title) > 200 or pg_column_size(questions) > 524288;
-- Trim or delete offenders first. Constraints that still fail are
-- SKIPPED with a NOTICE (not an error) — fix the data and re-run this
-- file; it is idempotent and picks up where it left off.
--
-- Run once in Supabase SQL editor. Safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Text columns: char_length caps (mirrors the UI maxlength values)
-- ---------------------------------------------------------------------
do $$
declare
  r record;
  cname text;
begin
  for r in
    select * from (values
      ('classes', 'title', 120),
      ('classes', 'program', 120),
      ('classes', 'year_level', 20),
      ('classes', 'share_code', 12),
      ('lesson_series', 'title', 200),
      ('lesson_series', 'description', 2000),
      ('lessons', 'title', 200),
      ('lessons', 'description', 2000),
      ('lessons', 'share_code', 12),
      ('lessons', 'created_by_email', 254),
      ('lessons', 'created_by_name', 120),
      ('quizzes', 'title', 200),
      ('quizzes', 'description', 2000),
      ('quizzes', 'type', 60),
      ('quizzes', 'difficulty', 20),
      ('quizzes', 'share_code', 12),
      ('quizzes', 'share_link', 2000),
      ('quizzes', 'createdByEmail', 254),
      ('quizzes', 'createdByName', 120),
      ('quizzes', 'publishDueAt', 60),
      ('quizzes', 'generated_via', 60),
      ('user_profiles', 'email', 254),
      ('user_profiles', 'firstname', 120),
      ('user_profiles', 'lastname', 120),
      ('user_profiles', 'program', 120),
      ('user_profiles', 'section', 120),
      ('user_profiles', 'student_id', 120),
      ('user_profiles', 'role', 40),
      ('user_profiles', 'decision_note', 1000),
      ('user_profiles', 'suspension_reason', 1000),
      ('quiz_attempts', 'quizTitle', 200),
      ('quiz_attempts', 'studentName', 120),
      ('quiz_attempts', 'userEmail', 254),
      ('quiz_attempts', 'quizAuthorName', 120),
      ('quiz_attempts', 'quizAuthorEmail', 254),
      ('quiz_attempts', 'quizType', 40),
      ('quiz_attempts', 'status', 40),
      ('lesson_attempts', 'lesson_title', 200),
      ('lesson_attempts', 'student_name', 120),
      ('lesson_attempts', 'user_email', 254),
      ('lesson_attempts', 'status', 40),
      ('lesson_attempts', 'reviewedByEmail', 254),
      ('lesson_feedback', 'feedback_text', 2000),
      ('lesson_feedback', 'feedback_type', 40),
      ('lesson_feedback', 'status', 40),
      ('lesson_feedback', 'content_id', 120)
    ) as v(tbl, col, maxlen)
  loop
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public'
                     and table_name = r.tbl
                     and column_name = r.col) then
      continue;
    end if;
    cname := 'chk_' || r.tbl || '_' || r.col || '_len';
    if exists (select 1 from pg_constraint where conname = cname) then
      continue;
    end if;
    begin
      execute format('alter table public.%I add constraint %I check (char_length(%I) <= %s)',
                     r.tbl, cname, r.col, r.maxlen);
    exception when check_violation then
      raise notice '025 skipped % (existing rows exceed % chars) — trim data and re-run', cname, r.maxlen;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- JSON blobs: pg_column_size caps (content, questions, answers)
-- ---------------------------------------------------------------------
do $$
declare
  r record;
  cname text;
begin
  for r in
    select * from (values
      ('lessons', 'content', 524288),
      ('lessons', 'lesson_content', 524288),
      ('lessons', 'bloom_taxonomy', 65536),
      ('lessons', 'metadata', 65536),
      ('quizzes', 'questions', 524288),
      ('quizzes', 'settings', 65536),
      ('quiz_attempts', 'answers', 524288),
      ('lesson_attempts', 'answers', 524288),
      ('lesson_attempts', 'summary', 262144),
      ('lesson_progress', 'progress_data', 262144),
      ('classes', 'metadata', 65536)
    ) as v(tbl, col, maxbytes)
  loop
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public'
                     and table_name = r.tbl
                     and column_name = r.col) then
      continue;
    end if;
    cname := 'chk_' || r.tbl || '_' || r.col || '_size';
    if exists (select 1 from pg_constraint where conname = cname) then
      continue;
    end if;
    begin
      execute format('alter table public.%I add constraint %I check (pg_column_size(%I) <= %s)',
                     r.tbl, cname, r.col, r.maxbytes);
    exception when check_violation then
      raise notice '025 skipped % (existing rows exceed % bytes) — trim data and re-run', cname, r.maxbytes;
    end;
  end loop;
end $$;
