-- =====================================================================
-- 035_class_archive_unclaim.sql
-- Adds soft-delete (is_archived) and ownership management (unclaim)
-- for classes. Teachers can archive/restore their own classes and
-- unclaim classes that were mistakenly claimed.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Add is_archived column to classes
-- ---------------------------------------------------------------------
alter table public.classes
  add column if not exists is_archived boolean default false;

-- Index for filtering archived classes efficiently.
create index if not exists classes_archived_idx
  on public.classes (is_archived) where is_archived = true;

-- ---------------------------------------------------------------------
-- 2. Update RLS policies
-- ---------------------------------------------------------------------
-- Students and non-owners cannot see archived classes.
-- Teachers see ALL their own classes including archived (for restore).
-- Teachers also see unclaimed classes (professor_id is null) so they
-- can claim them. Admins see everything.
--
-- IMPORTANT: professor_id is null is ONLY in the SELECT policy so
-- teachers can see unclaimed classes in the list. It is NOT in the
-- write policy - unclaimed classes cannot be directly updated
-- through the client (including setting is_archived). Claiming
-- goes through the claim_class SECURITY DEFINER RPC instead.
drop policy if exists "classes_select" on public.classes;
create policy "classes_select" on public.classes for select to authenticated
  using (
    professor_id = auth.uid()
    or public.is_admin_role()
    or professor_id is null
    or (public.is_class_member(classes.id) and not classes.is_archived)
  );

-- Teachers/admins can update their own classes (archive, restore, unclaim).
-- Unclaimed classes (professor_id is null) are NOT directly updatable
-- through the client. Claiming goes through the claim_class RPC.
drop policy if exists "classes_write_teacher" on public.classes;
create policy "classes_write_teacher" on public.classes
  for all to authenticated
  using (
    public.is_admin_role()
    or professor_id = auth.uid()
  )
  with check (
    public.is_admin_role()
    or professor_id = auth.uid()
  );

-- ---------------------------------------------------------------------
-- 3. SECURITY DEFINER RPCs (bypass RLS so students can't misuse them)
-- ---------------------------------------------------------------------

-- Helper: check if caller is the class owner or an admin.
create or replace function public.is_class_owner_or_admin(p_class_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_professor_id uuid;
begin
  if v_uid is null then return false; end if;
  select c.professor_id into v_professor_id
  from public.classes c where c.id = p_class_id;
  return v_professor_id = v_uid or public.is_admin_role();
end $$;

grant execute on function public.is_class_owner_or_admin(uuid) to authenticated;

-- Claim an unclaimed class. Sets professor_id to the caller's ID.
-- Only works on unclaimed classes (professor_id is null).
create or replace function public.claim_class(p_class_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  -- Only claim if the class exists and has no owner.
  if exists (select 1 from public.classes c where c.id = p_class_id and c.professor_id is not null) then
    raise exception 'CLASS_ALREADY_CLAIMED';
  end if;
  update public.classes set professor_id = v_uid, updated_at = now()
  where id = p_class_id;
  return jsonb_build_object('class_id', p_class_id, 'claimed', true);
end $$;

grant execute on function public.claim_class(uuid) to authenticated;

-- join_class_by_code: Student self-join by code. Must not join archived classes.
-- Override the original (migration 022/028) to add is_archived check.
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
  select id, title, is_archived into v_class
  from public.classes
  where share_code = v_code
  limit 1;
  if not found then
    raise exception 'INVALID_CODE';
  end if;
  if v_class.is_archived then
    raise exception 'CLASS_ARCHIVED';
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

-- Archive a class. Teacher-only: sets is_archived = true.
-- Unclaimed classes cannot be archived (no owner to authorize).
create or replace function public.archive_class(p_class_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if not public.is_class_owner_or_admin(p_class_id) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  update public.classes set is_archived = true, updated_at = now()
  where id = p_class_id;
  return jsonb_build_object('class_id', p_class_id, 'archived', true);
end $$;

grant execute on function public.archive_class(uuid) to authenticated;

-- Restore a class. Teacher-only: sets is_archived = false.
create or replace function public.restore_class(p_class_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if not public.is_class_owner_or_admin(p_class_id) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  update public.classes set is_archived = false, updated_at = now()
  where id = p_class_id;
  return jsonb_build_object('class_id', p_class_id, 'archived', false);
end $$;

grant execute on function public.restore_class(uuid) to authenticated;

-- Unclaim a class. Teacher-only: sets professor_id = null.
-- This releases ownership so another teacher can claim it.
create or replace function public.unclaim_class(p_class_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if not public.is_class_owner_or_admin(p_class_id) then
    raise exception 'NOT_AUTHORIZED';
  end if;
  update public.classes set professor_id = null, updated_at = now()
  where id = p_class_id;
  return jsonb_build_object('class_id', p_class_id, 'claimed', false);
end $$;

grant execute on function public.unclaim_class(uuid) to authenticated;
