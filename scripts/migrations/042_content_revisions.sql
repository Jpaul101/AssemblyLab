-- =====================================================================
-- 042_content_revisions.sql
-- Content revisions: tell "already posted" apart from "already posted, and the
-- copy the class holds has changed".
--
-- Why this is needed
--   A posted assignment references the live content row, so a teacher's edit
--   reaches the class in place. But nothing told the teacher *that*, and the
--   posting guard refused every re-post with the same "already posted" line
--   whether or not anything had changed — which reads as a bug and is what
--   prompted this work. This migration gives both sides a comparison value:
--
--     * every content row carries a server-computed content_hash (md5 over the
--       fields that define the work), and
--     * every assignment carries the content_hash it was posted with, plus
--       content_updated_at.
--
--   Staleness is then a data comparison: assignment.content_hash <>
--   content.content_hash means "update available"; equal means "nothing
--   changed since". A topic snapshots a composite of its ordered lessons, so
--   adding, editing or reordering any lesson marks the topic's post stale.
--
-- What this migration deliberately does NOT do
--   * It never touches a SELECT policy, so 029_scope_published_content.sql
--     keeps its grip: students still cannot read drafts. "See it, do not open
--     it" is served by 041_assigned_item_summaries.sql, not by relaxing RLS.
--   * It never deletes student work. lesson_progress / quiz_attempts are
--     untouched; the revision a completion was earned against is stamped by
--     the app (js/student-lesson.js), not here.
--
-- Run once in Supabase SQL editor AFTER 041. Safe to re-run (idempotent).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Revision columns.
--    content_hash on the content tables; the assignment snapshot columns on
--    the three assignment tables. lesson_series.content_hash holds the
--    composite for its ordered lessons (section 4).
-- ---------------------------------------------------------------------
alter table public.lessons         add column if not exists content_hash text;
alter table public.quizzes         add column if not exists content_hash text;
alter table public.sample_programs add column if not exists content_hash text;
alter table public.lesson_series   add column if not exists content_hash text;

alter table public.lesson_assignments  add column if not exists content_hash text;
alter table public.lesson_assignments  add column if not exists content_updated_at timestamptz;
alter table public.quiz_assignments    add column if not exists content_hash text;
alter table public.quiz_assignments    add column if not exists content_updated_at timestamptz;
alter table public.program_assignments add column if not exists content_hash text;
alter table public.program_assignments add column if not exists content_updated_at timestamptz;

-- lesson_progress records the revision a completion was earned against. Nothing
-- here ever clears `completed`: an update keeps the progress and annotates the
-- revision, and only an explicit, teacher-initiated reset may clear it.
alter table public.lesson_progress add column if not exists content_hash text;

-- ---------------------------------------------------------------------
-- 2. The hash recipe, one function per content shape.
--    Fixed field order, coalesce every field, and a separator that cannot be
--    produced by the fields themselves so two different field splits cannot
--    collide into the same text. jsonb has no stable key order in general, but
--    Postgres stores it normalised, so ::text is deterministic for equal values.
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 3. BEFORE INSERT OR UPDATE trigger per content table. One dispatcher keyed
--    on TG_TABLE_NAME keeps the recipe in one place; section 2 holds the
--    actual field lists so they can be exercised directly.
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 4. Topic composite hash.
--    md5 over the ordered (lesson_id, lesson.content_hash) list. Adding,
--    editing, reordering or removing any lesson changes it, so a posted topic
--    notices. Reordering is why order_index leads the sort and id breaks ties.
--    SECURITY DEFINER so the trigger and the backfill can read every lesson in
--    the series regardless of the caller's own select scope.
-- ---------------------------------------------------------------------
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

-- Refresh the composite whenever a lesson is inserted, changed or removed.
-- AFTER so the lesson's own content_hash is already final from section 3, and
-- so a re-parented lesson refreshes both its former and its new series.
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

drop trigger if exists trg_lessons_series_hash on public.lessons;
create trigger trg_lessons_series_hash
  after insert or update or delete on public.lessons
  for each row execute function public.refresh_series_content_hash();

-- ---------------------------------------------------------------------
-- 5. Backfill so the day this lands nothing looks like a pending update.
--    Content rows first (existing rows never saw the trigger), then each
--    assignment from its referenced content row / composite, then the composite
--    on lesson_series itself. Every statement is guarded on the column being
--    null, which is what makes a second run a no-op.
-- ---------------------------------------------------------------------
update public.lessons
   set content_hash = public.content_hash_lesson(title, description, lesson_content)
 where content_hash is null;

update public.quizzes
   set content_hash = public.content_hash_quiz(
         title, description, questions, settings, "durationMinutes", "dueAt")
 where content_hash is null;

update public.sample_programs
   set content_hash = public.content_hash_program(title, description, code)
 where content_hash is null;

update public.lesson_series ls
   set content_hash = public.series_content_hash(ls.id)
 where ls.content_hash is null;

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

-- ---------------------------------------------------------------------
-- 6. Notification types. A re-post of changed work is an update, not a new
--    assignment; the inbox should say so. Rebuilt from 039's list plus the
--    three updated_* values (the DROP is required: an existing CHECK cannot be
--    altered in place).
-- ---------------------------------------------------------------------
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
--
--   -- 1. The columns exist.
--   select table_name, column_name from information_schema.columns
--    where table_schema = 'public'
--      and column_name in ('content_hash','content_updated_at')
--    order by table_name, column_name;
--
--   -- 2. Every published content row is hashed, and every existing assignment
--   --    starts in sync (posting it again must read "nothing changed").
--   select count(*) from public.lessons         where content_hash is null;  -- expect 0
--   select count(*) from public.quizzes         where content_hash is null;  -- expect 0
--   select count(*) from public.sample_programs where content_hash is null;  -- expect 0
--   select count(*) from public.lesson_assignments
--    where content_hash is distinct from case
--      when series_id is not null then public.series_content_hash(series_id)
--      else (select l.content_hash from public.lessons l where l.id = lesson_id) end;  -- expect 0
--
--   -- 3. An intentional edit changes the lesson hash and its topic composite:
--   --    capture before, edit the lesson body, re-read.
--   select content_hash from public.lessons where id = :lesson_id;
--   select content_hash from public.lesson_series where id = :series_id;
--   update public.lessons set lesson_content = lesson_content where id = :lesson_id;  -- touch = same
--   update public.lessons set title = title || ' (rev)' where id = :lesson_id;        -- real edit = new hash
--   select content_hash from public.lessons where id = :lesson_id;
--   select content_hash from public.lesson_series where id = :series_id;
--
--   -- 4. The trigger set is attached exactly once per content table.
--   select event_object_table, trigger_name
--     from information_schema.triggers
--    where trigger_name in ('trg_lessons_content_hash','trg_quizzes_content_hash',
--          'trg_sample_programs_content_hash','trg_lessons_series_hash')
--    order by event_object_table, trigger_name;
--
--   -- 5. The notification CHECK accepts the new types.
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_type_check';
--
--   -- 6. No SELECT policy was touched. This list must be identical to the one
--   --    029's verify query prints.
--   select tablename, policyname, permissive, cmd, qual
--     from pg_policies
--    where schemaname = 'public'
--      and tablename in ('quizzes','lessons','lesson_series','sample_programs')
--    order by tablename, cmd, policyname;
-- =====================================================================
