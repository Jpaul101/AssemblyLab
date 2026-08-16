-- 001_create_classes.sql
CREATE TABLE IF NOT EXISTS classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professor_id uuid REFERENCES auth.users(id),
  title text,
  share_code text,
  metadata jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TRIGGER set_timestamp_classes
BEFORE UPDATE ON classes
FOR EACH ROW
EXECUTE FUNCTION trigger_set_timestamp();
