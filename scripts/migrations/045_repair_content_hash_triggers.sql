-- =====================================================================
-- 045_repair_content_hash_triggers.sql
-- Repair: reinstall the server-computed revision triggers and recompute any
-- stale content_hash values.
--
-- Why
--   Migration 042 gives every content row a server-computed content_hash and
--   refreshes it with a BEFORE INSERT OR UPDATE trigger. When a lesson's trigger
--   (trg_lessons_content_hash) is missing, editing a lesson never changes its
--   hash, so the shared posting path (js/sections.js postWork) compares equal
--   hashes, reports "unchanged", and neither refreshes the class assignment nor
--   sends the "Updated lesson" notification — while quizzes, whose trigger is
--   present, keep working. Reinstalling the trigger and recomputing the hashes
--   restores quiz-equal behaviour for lessons and topics.
--
-- Safe to re-run: CREATE OR REPLACE + DROP TRIGGER IF EXISTS; the recompute is
-- deterministic, so running it twice is a no-op. Run in the Supabase SQL editor.
-- =====================================================================

begin;

-- 1. Hash recipes (unchanged from 042). ---------------------------------
create or replace function public.content_hash_lesson(
  p_title text, p_description text, p_lesson_content jsonb
) returns text
language sql immutable as $$
  select md5(
    coalesce(p_title, '')          || E'\n' ||
    coalesce(p_description, '')    || E'\n' ||
    coalesce(p_lesson_content::text, '')
  );
$$;

create or replace function public.content_hash_quiz(
  p_title text, p_description text, p_questions jsonb, p_settings jsonb,
  p_duration int, p_due_at timestamptz
) returns text
language sql immutable as $$
  select md5(
    coalesce(p_title, '')            || E'\n' ||
    coalesce(p_description, '')      || E'\n' ||
    coalesce(p_questions::text, '')  || E'\n' ||
    coalesce(p_settings::text, '')   || E'\n' ||
    coalesce(p_duration::text, '')   || E'\n' ||
    coalesce(p_due_at::text, '')
  );
$$;

create or replace function public.content_hash_program(
  p_title text, p_description text, p_code text
) returns text
language sql immutable as $$
  select md5(
    coalesce(p_title, '')       || E'\n' ||
    coalesce(p_description, '') || E'\n' ||
    coalesce(p_code, '')
  );
$$;

-- 2. Topic composite (unchanged from 042 section 4). --------------------
create or replace function public.series_content_hash(p_series_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select md5(coalesce(
    string_agg(
      l.id::text || ':' || coalesce(l.content_hash, ''),
      '|' order by l.order_index nulls last, l.id
    ), ''))
  from public.lessons l
  where l.series_id = p_series_id;
$$;

-- 3. Per-table dispatcher. ----------------------------------------------
create or replace function public.set_content_hash() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'lessons' then
    new.content_hash := public.content_hash_lesson(new.title, new.description, new.lesson_content);
  elsif tg_table_name = 'quizzes' then
    new.content_hash := public.content_hash_quiz(
      new.title, new.description, new.questions, new.settings,
      new."durationMinutes", new."dueAt");
  elsif tg_table_name = 'sample_programs' then
    new.content_hash := public.content_hash_program(new.title, new.description, new.code);
  end if;
  return new;
end $$;

-- 4. Refresh the topic composite whenever a lesson changes. -------------
create or replace function public.refresh_series_content_hash() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.series_id is not null then
      update public.lesson_series
         set content_hash = public.series_content_hash(old.series_id),
             updated_at = now()
       where id = old.series_id;
    end if;
    return old;
  end if;

  if new.series_id is not null then
    update public.lesson_series
       set content_hash = public.series_content_hash(new.series_id),
           updated_at = now()
     where id = new.series_id;
  end if;

  if tg_op = 'UPDATE'
     and old.series_id is distinct from new.series_id
     and old.series_id is not null then
    update public.lesson_series
       set content_hash = public.series_content_hash(old.series_id),
           updated_at = now()
     where id = old.series_id;
  end if;

  return new;
end $$;

-- 5. (Re)attach every trigger exactly once. -----------------------------
drop trigger if exists trg_lessons_content_hash on public.lessons;
create trigger trg_lessons_content_hash
  before insert or update on public.lessons
  for each row execute function public.set_content_hash();

drop trigger if exists trg_quizzes_content_hash on public.quizzes;
create trigger trg_quizzes_content_hash
  before insert or update on public.quizzes
  for each row execute function public.set_content_hash();

drop trigger if exists trg_sample_programs_content_hash on public.sample_programs;
create trigger trg_sample_programs_content_hash
  before insert or update on public.sample_programs
  for each row execute function public.set_content_hash();

drop trigger if exists trg_lessons_series_hash on public.lessons;
create trigger trg_lessons_series_hash
  after insert or update or delete on public.lessons
  for each row execute function public.refresh_series_content_hash();

-- 6. Recompute stale hashes. No null-guard: a trigger-less past may have left
--    a non-null but stale value, which the null-guarded 042 backfill cannot fix.
update public.lessons
   set content_hash = public.content_hash_lesson(title, description, lesson_content);
update public.quizzes
   set content_hash = public.content_hash_quiz(
         title, description, questions, settings, "durationMinutes", "dueAt");
update public.sample_programs
   set content_hash = public.content_hash_program(title, description, code);
update public.lesson_series ls
   set content_hash = public.series_content_hash(ls.id);

-- 7. Bring never-recorded assignments up to the current revision so they do
--    not all read as "changed"; genuinely stale ones stay stale on purpose.
update public.lesson_assignments la
   set content_hash = case
         when la.series_id is not null then public.series_content_hash(la.series_id)
         else (select l.content_hash from public.lessons l where l.id = la.lesson_id)
       end
 where la.content_hash is null;
update public.quiz_assignments qa
   set content_hash = (select q.content_hash from public.quizzes q where q.id = qa.quiz_id)
 where qa.content_hash is null;
update public.program_assignments pa
   set content_hash = (select p.content_hash from public.sample_programs p where p.id = pa.program_id)
 where pa.content_hash is null;

update public.lesson_assignments
   set content_updated_at = coalesce(content_updated_at, created_at)
 where content_updated_at is null;
update public.quiz_assignments
   set content_updated_at = coalesce(content_updated_at, created_at)
 where content_updated_at is null;
update public.program_assignments
   set content_updated_at = coalesce(content_updated_at, created_at)
 where content_updated_at is null;

-- 8. Notification types (idempotent; matches 042 section 6). ------------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'new_lesson', 'new_quiz', 'new_program',
  'quiz_deadline', 'quiz_overdue',
  'student_removed', 'class_archived',
  'quiz_submission',
  'student_joined', 'quiz_deadline_risk',
  'updated_lesson', 'updated_quiz', 'updated_program'
));

commit;

-- =====================================================================
-- Verify
--   -- Every content trigger is attached exactly once:
--   select event_object_table, trigger_name
--     from information_schema.triggers
--    where trigger_name in ('trg_lessons_content_hash','trg_quizzes_content_hash',
--          'trg_sample_programs_content_hash','trg_lessons_series_hash')
--    order by event_object_table, trigger_name;
--
--   -- An edit must change the lesson hash:
--   select content_hash from public.lessons where id = :lesson_id;
--   update public.lessons set title = title || ' x' where id = :lesson_id;
--   select content_hash from public.lessons where id = :lesson_id;  -- different
-- =====================================================================
