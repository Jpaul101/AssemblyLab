-- 008_create_lesson_attempts.sql
CREATE TABLE IF NOT EXISTS lesson_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id),
  lesson_id uuid REFERENCES lessons(id),
  summary jsonb,
  created_at timestamptz DEFAULT now()
);
