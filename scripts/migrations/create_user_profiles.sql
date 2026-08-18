-- create_user_profiles.sql
-- Run this in your Supabase SQL editor or psql connected to the project's database.

-- Add missing columns to existing user_profiles table
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS firstname text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS lastname text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS role text DEFAULT 'student';
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS approved boolean DEFAULT true;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS rejected boolean DEFAULT false;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS rejected_at timestamptz;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS "profilePhotoDataUrl" text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS "profilePhotoUrl" text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS "profilePhotoPath" text;

-- optional trigger to update `updated_at`
CREATE OR REPLACE FUNCTION trigger_set_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_timestamp ON user_profiles;
CREATE TRIGGER set_timestamp
BEFORE UPDATE ON user_profiles
FOR EACH ROW
EXECUTE FUNCTION trigger_set_timestamp();
