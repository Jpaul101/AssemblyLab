-- =====================================================================
-- 034_leave_class_by_code.sql
-- Allows students to leave a class via a SECURITY DEFINER RPC,
-- mirroring join_class_by_code (022) so RLS doesn't block the
-- student's own delete from class_students.
--
-- The cs_write_teacher policy only permits teachers/admins to write
-- class_students, so a direct delete from the client is rejected.
-- This RPC runs as owner (security definer) so it can delete the
-- caller's own membership row.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

-- Student self-leave by class_id. Runs as owner so RLS is bypassed.
create or replace function public.leave_class_by_code(p_class_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_is_member boolean;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  -- Verify the caller is a member of this class (student role).
  select exists (
    select 1 from public.class_students cs
    where cs.class_id = p_class_id and cs.student_id = v_uid
  ) into v_is_member;

  if not v_is_member then
    raise exception 'NOT_A_MEMBER';
  end if;

  delete from public.class_students
  where class_id = p_class_id and student_id = v_uid;

  return jsonb_build_object(
    'class_id', p_class_id,
    'left', true
  );
end $$;

grant execute on function public.leave_class_by_code(uuid) to authenticated;
