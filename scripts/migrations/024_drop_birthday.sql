-- =====================================================================
-- 024_drop_birthday.sql
-- Data minimization: drop the unused birthday column from user_profiles.
--
-- What it does:
--  1. Drops birthday from public.user_profiles. Nothing in the app reads
--     it for logic (temp passwords are random, feeds run off class
--     memberships); it only ever rendered as a profile/admin display row.
--
-- BEFORE running: export what you need, e.g. in the SQL editor:
--  copy (select id, email, birthday from public.user_profiles)
--  to stdout with csv header;
--
-- Run once in Supabase SQL editor. Safe to re-run (guarded).
-- The app no longer sends birthday on insert/update and tolerates rows
-- that predate this migration.
-- =====================================================================

alter table public.user_profiles
  drop column if exists birthday;
