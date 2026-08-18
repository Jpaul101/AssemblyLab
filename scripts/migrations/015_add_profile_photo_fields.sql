-- Profile photos are compressed in the browser and stored on the user's
-- profile. Quoted names preserve the camelCase fields used by the frontend.
alter table public.user_profiles
  add column if not exists "profilePhotoDataUrl" text,
  add column if not exists "profilePhotoUrl" text,
  add column if not exists "profilePhotoPath" text;
