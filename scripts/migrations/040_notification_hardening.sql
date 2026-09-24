-- 040_notification_hardening.sql — stop duplicate digest rows at the database
-- Run once in Supabase SQL editor AFTER 039_teacher_inbox.sql.
--
-- Background: the digest upserts one unread row per (teacher, quiz). Two
-- concurrent page-load runs could both pass the collapse lookup and insert,
-- and every later load then added one more. The client now serializes runs
-- and self-heals duplicates; this migration adds the server-side backstop.
--
-- ORDER MATTERS: dedupe first, then the unique index (it cannot build while
-- duplicates exist).

-- Step 1: one-off cleanup of duplicate digest rows already in the inbox.
-- Keep the oldest unread row per (teacher, quiz); drop the newer copies
-- (id breaks ties when two rows share a timestamp).
DELETE FROM notifications a
USING notifications b
WHERE a.type = 'quiz_deadline_risk'
  AND b.type = 'quiz_deadline_risk'
  AND a.user_id = b.user_id
  AND a.link = b.link
  AND a.read_at IS NULL
  AND b.read_at IS NULL
  AND (a.created_at, a.id) > (b.created_at, b.id);

-- Step 2: one unread digest row per (teacher, quiz link), enforced by the
-- database. Scoped to quiz_deadline_risk only: other types legitimately
-- share (user_id, link) across rows (e.g. per-join or per-quiz alerts).
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_digest_unique
  ON notifications (user_id, link)
  WHERE read_at IS NULL AND type = 'quiz_deadline_risk';

-- Step 3: let users delete their own notifications (duplicate self-heal on
-- the client, plus ordinary inbox management). Read/insert/update policies
-- from 037 are unchanged.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'notifications' AND policyname = 'notif_delete_own'
  ) THEN
    CREATE POLICY "notif_delete_own" ON notifications
      FOR DELETE USING (user_id = auth.uid());
  END IF;
END $$;
