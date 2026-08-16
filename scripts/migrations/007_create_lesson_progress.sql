-- 007_create_lesson_progress.sql
CREATE TABLE IF NOT EXISTS lesson_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id),
  lesson_id uuid REFERENCES lessons(id),
  progress_data jsonb,
  updated_at timestamptz DEFAULT now()
);
