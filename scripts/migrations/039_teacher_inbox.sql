-- 039_teacher_inbox.sql — teacher inbox v1: joins + deadline digest
-- Run once in Supabase SQL editor AFTER 038_teacher_notifications.sql.
-- (038's quiz_submission type stays in the CHECK harmlessly; nothing writes it.)

-- Widen the type CHECK with the two teacher-inbox types.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'new_lesson', 'new_quiz', 'new_program',
  'quiz_deadline', 'quiz_overdue',
  'student_removed', 'class_archived',
  'quiz_submission',
  'student_joined', 'quiz_deadline_risk'
));

-- Fast digest upsert lookup: teacher's unread row for one quiz.
-- (Covered by idx_notifications_teacher_collapse from 038; kept here as a
-- no-op guard so 039 applies cleanly even if 038's index was skipped.)
CREATE INDEX IF NOT EXISTS idx_notifications_teacher_digest
  ON notifications (user_id, type, link) WHERE read_at IS NULL;
