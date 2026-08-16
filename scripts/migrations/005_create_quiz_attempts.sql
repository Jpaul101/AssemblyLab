-- 005_create_quiz_attempts.sql
CREATE TABLE IF NOT EXISTS quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id),
  quiz_id uuid REFERENCES quizzes(id),
  class_id uuid REFERENCES classes(id),
  started_at timestamptz DEFAULT now(),
  finished_at timestamptz,
  score numeric,
  answers jsonb,
  status text,
  created_at timestamptz DEFAULT now()
);
