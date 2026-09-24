-- 038_teacher_notifications.sql — teacher notification inbox (quiz submissions, collapsed per quiz)
-- Run once in Supabase SQL editor AFTER 037_notifications.sql.

-- Widen the type CHECK to include the teacher-side type.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'new_lesson', 'new_quiz', 'new_program',
  'quiz_deadline', 'quiz_overdue',
  'student_removed', 'class_archived',
  'quiz_submission'
));

-- Fast collapse lookup: teacher's unread row for one quiz.
CREATE INDEX IF NOT EXISTS idx_notifications_teacher_collapse
  ON notifications (user_id, type, link) WHERE read_at IS NULL;
