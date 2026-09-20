-- =====================================================================
-- 022_class_join_codes.sql
-- Classroom-style join codes for Sections + roster copy support.
--
-- What it does:
--  1. Unique (partial) index on classes.share_code so codes can't collide.
--  2. Backfills a 6-character code (same alphabet as lesson join codes:
--     no 0/O/1/I) for every class missing one.
--  3. join_class_by_code(p_code): SECURITY DEFINER RPC a student calls to
--     join with a code. Looks the class up bypassing RLS, inserts the
--     membership (idempotent), and returns the class info as jsonb.
--     Raises 'INVALID_CODE' when nothing matches.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

create unique index if not exists classes_share_code_uidx
  on public.classes (share_code) where share_code is not null;

-- Backfill codes for existing classes that lack one.
do $$
declare
  r record;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate text;
  tries int;
begin
  for r in select id from public.classes where share_code is null or share_code = '' loop
    tries := 0;
    loop
      candidate := '';
      for i in 1..6 loop
        candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
      end loop;
      begin
        update public.classes set share_code = candidate where id = r.id;
        exit;
      exception when unique_violation then
        tries := tries + 1;
        if tries > 20 then raise exception 'Could not mint unique class code'; end if;
      end;
    end loop;
  end loop;
end $$;

-- Student self-join by code. Runs as owner so no RLS policy change is
-- needed on classes / class_students for joining.
create or replace function public.join_class_by_code(p_code text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_class record;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  select id, title into v_class
  from public.classes
  where share_code = v_code
  limit 1;
  if not found then
    raise exception 'INVALID_CODE';
  end if;
  insert into public.class_students (class_id, student_id)
  values (v_class.id, v_uid)
  on conflict (class_id, student_id) do nothing;
  return jsonb_build_object(
    'class_id', v_class.id,
    'title', v_class.title,
    'joined', true
  );
end $$;

grant execute on function public.join_class_by_code(text) to authenticated;
