-- 003_create_quizzes.sql
CREATE TABLE IF NOT EXISTS quizzes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid REFERENCES auth.users(id),
  title text,
  settings jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TRIGGER set_timestamp_quizzes
BEFORE UPDATE ON quizzes
FOR EACH ROW
EXECUTE FUNCTION trigger_set_timestamp();
