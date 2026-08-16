-- 013_update_quizzes_schema.sql
-- Add missing columns to quizzes table for quiz publishing
-- Run this in your Supabase SQL editor

-- Add camelCase columns used by the application code
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS type text DEFAULT 'General';
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS difficulty text DEFAULT 'medium';
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS "durationMinutes" integer DEFAULT 60;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS status text DEFAULT 'draft';
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS "createdBy" uuid REFERENCES auth.users(id);
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS "createdByEmail" text;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS "createdByName" text;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS questions jsonb DEFAULT '[]'::jsonb;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS "dueAt" timestamptz;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS "publishDueAt" text;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS share_code text;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS share_link text;
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS "createdAt" timestamptz DEFAULT now();
ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now();

-- Add index on createdBy for faster queries
CREATE INDEX IF NOT EXISTS idx_quizzes_createdBy ON quizzes ("createdBy");

-- Enable Row Level Security on quizzes
ALTER TABLE quizzes ENABLE ROW LEVEL SECURITY;

-- Allow authenticated users to insert quizzes they created
CREATE POLICY "Users can insert own quizzes"
  ON public.quizzes
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = "createdBy");

-- Allow users to select their own quizzes or any published quiz
CREATE POLICY "Users can select quizzes"
  ON public.quizzes
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = "createdBy"
    OR status = 'published'
    OR "createdBy" IS NULL
  );

-- Allow users to update only their own quizzes
CREATE POLICY "Users can update own quizzes"
  ON public.quizzes
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = "createdBy")
  WITH CHECK (auth.uid() = "createdBy");

-- Allow users to delete only their own quizzes
CREATE POLICY "Users can delete own quizzes"
  ON public.quizzes
  FOR DELETE
  TO authenticated
  USING (auth.uid() = "createdBy");