# Firestore → Postgres Mapping (high-level)

This document maps the Firestore collections used in the app to the recommended Postgres schema and provides notes for data transformation during migration.

Collections and target tables

- `users` → `auth.users` + `user_profiles`
  - Firestore stores user metadata in `/users/{uid}`. Keep auth in Supabase `auth.users` and user metadata in `user_profiles` (id = auth.users.id).
  - Fields: displayName, email, approved, rejected, profilePhotoUrl, profilePhotoPath, etc. Map flexible fields to `jsonb` if needed.

- `professors/{profId}/classes` → `classes`
  - Each class document becomes a row in `classes` with `professor_id` = auth.users.id.
  - Subcollections under a class (`students`, `assignments`, `attempts`) map to join or child tables.

- `professors/{profId}/classes/{classId}/students` → `class_students`
  - Link students (auth.users) to classes. Use `class_students` with `class_id`, `student_id`, role, joined_at.

- `professors/{profId}/classes/{classId}/assignments` → `assignments`
  - Each assignment may reference a quiz: store `quiz_id`, `title`, `description`, `due_date`, `metadata`.

- `quizzes` → `quizzes` and `quiz_questions`
  - Quiz-level fields map to `quizzes`. If questions are embedded arrays, store them in `quiz_questions` or keep as `jsonb` in `quizzes.settings` initially.

- `quizAttempts` and per-class `attempts` → `quiz_attempts`
  - Store attempt metadata, `user_id`, `quiz_id`, `class_id` (nullable), `answers` as `jsonb`, times, score, status.

- `lessons` → `lessons`
  - Map lesson content to `lessons.content` as `jsonb` for rich content. Use `share_code` and metadata similarly.

- `lessonProgress` → `lesson_progress`
- `lessonAttempts` → `lesson_attempts`
- `lessonFeedback` → `lesson_feedback`
  - These become normalized tables linked to `lessons` and `auth.users`.

Storage
- Firebase Storage → Supabase Storage. Store file paths/URLs in relevant tables (e.g., `user_profiles.profile_photo_path`) and move files to Supabase Storage buckets.

Migration notes
- Export Firestore collection documents to JSON (or use the `firebase-admin` SDK to stream documents).
- For each top-level collection, write a small Node script to transform document shape into rows for Postgres, handling nested arrays:
  - If nested arrays are small and rarely queried, consider `jsonb` to speed the migration.
  - If nested data needs relational queries (e.g., students per class), normalize into separate tables.
- Preserve IDs where helpful: where possible, use Firestore document IDs as UUIDs in Postgres or store Firebase IDs in a mapping table. If using Supabase `auth.users`, created users will have new UUIDs — map old UIDs to new UUIDs in a `uid_map` table during import.

Auth and user mapping
- If migrating users from Firebase Auth, consider keeping Firebase Auth for some time, or import users into Supabase Auth via service role key. The importer script we added uses `supabase.auth.admin.createUser()` and inserts `user_profiles`.
- Maintain a mapping `firebase_uid -> supabase_user_id` when migrating historical data referencing Firebase UIDs.

Indexes & performance
- Add indexes on foreign keys and common query fields: `user_id`, `quiz_id`, `class_id`, `email`, `created_at`.

Rollback strategy
- Always run migrations in a transaction where possible (DDL may not be fully transactional). Export current data before destructive operations.

Next practical steps
1. Run the migration SQL files in Supabase SQL editor (we added migration files under `scripts/migrations/`).
2. Create small transform scripts to read Firestore JSON exports and insert into Postgres using `supabase-js` or `pg`.
3. Migrate files to Supabase Storage and update file paths in DB.
