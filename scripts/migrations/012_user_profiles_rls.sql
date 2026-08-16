-- 012_user_profiles_rls.sql
-- Enable Row Level Security for user_profiles and allow users to SELECT their own row

BEGIN;

-- Enable RLS
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

-- Allow authenticated users to select their own profile
CREATE POLICY "Users can select their own profile"
  ON public.user_profiles
  FOR SELECT
  USING ( auth.uid() = id );

-- Optional: allow admins (role stored on user_profiles as 'admin') to select any profile
CREATE POLICY "Admins can select any profile"
  ON public.user_profiles
  FOR SELECT
  USING ( (auth.uid() IS NOT NULL) AND (
    EXISTS (
      SELECT 1 FROM public.user_profiles up WHERE up.id = auth.uid() AND up.role = 'admin'
    )
  ) );

COMMIT;
