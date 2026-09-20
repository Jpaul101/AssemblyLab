-- ---------------------------------------------------------------------
-- 027_lesson_force_delete.sql
--
-- Permanently delete a lesson together with the student records attached to it.
--
-- Why this is needed: lessons are protected by three child tables whose foreign
-- keys use the default NO ACTION rule (007/008/009):
--
--   lesson_progress.lesson_id  -> lessons(id)
--   lesson_attempts.lesson_id  -> lessons(id)
--   lesson_feedback.lesson_id  -> lessons(id)
--
-- Postgres therefore rejects a browser-side DELETE with 23503 for any lesson
-- students have touched. The app used to keep those lessons archived, which
-- orphaned them once their topic was deleted. These SECURITY DEFINER helpers
-- let the owning teacher (or an admin) see how many records are attached and
-- then remove the lesson plus those rows on explicit confirmation.
-- ---------------------------------------------------------------------

-- How many student rows hang off these lessons (owner/admin only).
create or replace function public.lesson_record_counts(p_lesson_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_progress int := 0;
  v_attempts int := 0;
  v_feedback int := 0;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  if p_lesson_ids is null or array_length(p_lesson_ids, 1) is null then
    return jsonb_build_object('progress', 0, 'attempts', 0, 'feedback', 0);
  end if;

  -- Every requested lesson must be owned by the caller (admins may do any).
  if not public.is_admin_role() and exists (
    select 1
    from unnest(p_lesson_ids) as x(id)
    left join public.lessons l on l.id = x.id
    where l.id is null or l.created_by <> v_uid
  ) then
    raise exception 'NOT_ALLOWED';
  end if;

  select count(*) into v_progress from public.lesson_progress where lesson_id = any(p_lesson_ids);
  select count(*) into v_attempts from public.lesson_attempts where lesson_id = any(p_lesson_ids);
  select count(*) into v_feedback from public.lesson_feedback where lesson_id = any(p_lesson_ids);

  return jsonb_build_object('progress', v_progress, 'attempts', v_attempts, 'feedback', v_feedback);
end $$;

revoke all on function public.lesson_record_counts(uuid[]) from public, anon;
grant execute on function public.lesson_record_counts(uuid[]) to authenticated;

-- Permanently delete one lesson plus its student records. Owner or admin only.
-- Returns the number of student rows removed.
create or replace function public.delete_lesson_force(p_lesson_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_progress int := 0;
  v_attempts int := 0;
  v_feedback int := 0;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select created_by into v_owner from public.lessons where id = p_lesson_id;
  if v_owner is null then
    raise exception 'LESSON_NOT_FOUND';
  end if;
  if v_owner <> v_uid and not public.is_admin_role() then
    raise exception 'NOT_ALLOWED';
  end if;

  delete from public.lesson_progress where lesson_id = p_lesson_id;
  get diagnostics v_progress = row_count;
  delete from public.lesson_attempts where lesson_id = p_lesson_id;
  get diagnostics v_attempts = row_count;
  delete from public.lesson_feedback where lesson_id = p_lesson_id;
  get diagnostics v_feedback = row_count;

  delete from public.lessons where id = p_lesson_id;

  return jsonb_build_object('progress', v_progress, 'attempts', v_attempts, 'feedback', v_feedback);
end $$;

revoke all on function public.delete_lesson_force(uuid) from public, anon;
grant execute on function public.delete_lesson_force(uuid) to authenticated;
