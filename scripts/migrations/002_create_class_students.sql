-- 002_create_class_students.sql
CREATE TABLE IF NOT EXISTS class_students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid REFERENCES classes(id) ON DELETE CASCADE,
  student_id uuid REFERENCES auth.users(id),
  role text,
  joined_at timestamptz DEFAULT now(),
  CONSTRAINT class_student_unique UNIQUE (class_id, student_id)
);
