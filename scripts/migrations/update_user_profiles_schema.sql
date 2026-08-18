-- update_user_profiles_schema.sql
-- Run this in your Supabase SQL editor to update the user_profiles table for the admin import feature

-- Add missing columns to existing user_profiles table
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS firstname text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS lastname text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS approved boolean DEFAULT true;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS rejected boolean DEFAULT false;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS rejected_at timestamptz;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS "profilePhotoDataUrl" text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS "profilePhotoUrl" text;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS "profilePhotoPath" text;

-- Set default role to 'student' for users without a role
UPDATE user_profiles SET role = 'student' WHERE role IS NULL;

-- Set approved = true for students (they don't need approval)
UPDATE user_profiles SET approved = true WHERE role = 'student' AND approved IS NULL;

-- Set approved = false for professors (they need admin approval)
UPDATE user_profiles SET approved = false WHERE role = 'professor' AND approved IS NULL;

-- Update the trigger function
CREATE OR REPLACE FUNCTION trigger_set_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Drop and recreate the trigger
DROP TRIGGER IF EXISTS set_timestamp ON user_profiles;
CREATE TRIGGER set_timestamp
BEFORE UPDATE ON user_profiles
FOR EACH ROW
EXECUTE FUNCTION trigger_set_timestamp();

-- Add comment to document the table
COMMENT ON TABLE user_profiles IS 'User profiles for AssemblyLab - supports student, professor, and admin roles';