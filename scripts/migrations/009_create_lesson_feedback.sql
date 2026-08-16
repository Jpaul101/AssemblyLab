-- 009_create_lesson_feedback.sql
CREATE TABLE IF NOT EXISTS lesson_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id),
  lesson_id uuid REFERENCES lessons(id),
  feedback_text text,
  created_at timestamptz DEFAULT now()
);
