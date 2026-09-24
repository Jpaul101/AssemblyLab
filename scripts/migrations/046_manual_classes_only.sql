-- =====================================================================
-- 046_manual_classes_only.sql
-- Manual-only classes: teachers create classes; no auto-creation, no claim.
--
-- 1. Archives legacy auto-created classes that were never claimed
--    (professor_id IS NULL) so teacher lists start clean. Reversible:
--    archived rows stay in the DB with their rosters intact.
-- 2. Tightens classes SELECT policy: teachers see only their own classes
--    (plus members/admins). professor_id IS NULL branch removed.
--
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Archive legacy unclaimed classes (user chose delete-or-archive:
--    archive is the safe default; hard-delete variant below, commented).
-- ---------------------------------------------------------------------
update public.classes
set is_archived = true, updated_at = now()
where professor_id is null
  and (is_archived is null or is_archived = false);

-- Hard-delete variant (irreversible, removes rosters too). Run manually
-- only if you are sure no roster data in unclaimed classes is needed:
-- delete from public.class_students
-- where class_id in (select id from public.classes where professor_id is null);
-- delete from public.classes where professor_id is null;

-- ---------------------------------------------------------------------
-- 2. RLS: teachers see only owned classes (no unclaimed branch).
-- ---------------------------------------------------------------------
drop policy if exists "classes_select" on public.classes;
create policy "classes_select" on public.classes for select to authenticated
  using (
    professor_id = auth.uid()
    or public.is_admin_role()
    or (public.is_class_member(classes.id) and not classes.is_archived)
  );

-- NOTE: claim_class / unclaim_class RPCs from 035 are left in place but
-- unused (frontend no longer calls them). Drop them when no cached client
-- can still call claim:
-- drop function if exists public.claim_class(uuid);
-- drop function if exists public.unclaim_class(uuid);
