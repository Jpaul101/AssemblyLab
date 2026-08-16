# Firestore → Supabase Data Migration Guide

This guide explains how to run the data migration from Firestore to Supabase PostgreSQL.

## Prerequisites

1. **Supabase project created** with all migration SQL files applied (tables: `user_profiles`, `classes`, `class_students`, `assignments`, `quizzes`, `quiz_attempts`, `lessons`, `lesson_attempts`)
2. **Firebase service account key** saved locally
3. **Environment variables configured** in `.env` at repo root:
   ```
   SUPABASE_URL=https://[project].supabase.co
   SUPABASE_SERVICE_ROLE_KEY=[secret-key]
   ```

## Step 1: Prepare Firebase Credentials

Set the `GOOGLE_APPLICATION_CREDENTIALS` environment variable to point to your Firebase service account JSON:

**Windows (PowerShell):**
```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\path\to\firebase-service-account.json"
```

**macOS/Linux (Bash):**
```bash
export GOOGLE_APPLICATION_CREDENTIALS="/path/to/firebase-service-account.json"
```

Verify it's set:
```bash
echo $env:GOOGLE_APPLICATION_CREDENTIALS  # PowerShell
echo $GOOGLE_APPLICATION_CREDENTIALS      # Bash
```

## Step 2: Run Migration in Dry-Run Mode

Before committing data, always do a dry-run first to see what would be migrated:

```bash
cd scripts
node migrate_firestore_data.js
```

**Expected output:**
```
======================================================================
FIRESTORE → SUPABASE DATA MIGRATION
======================================================================
Mode: DRY-RUN

[USERS] Starting user migration...
[USERS] Prepared 15 user profiles for migration
[USERS] [DRY-RUN] Would insert 15 rows
[USERS] First row: { id: "...", email: "...", ... }

[CLASSES] Starting classes migration...
...
```

Review the output carefully:
- Check the number of records prepared for each collection
- Look for any error messages
- Review the structure of sample rows

## Step 3: Commit Migration

Once dry-run looks good, run with `--commit` flag to write data to Supabase:

```bash
cd scripts
node migrate_firestore_data.js --commit
```

**Expected output:**
```
======================================================================
FIRESTORE → SUPABASE DATA MIGRATION
======================================================================
Mode: COMMIT

[USERS] Starting user migration...
[USERS] Prepared 15 user profiles for migration
[USERS] ✓ Inserted 15 user profiles into Supabase

[CLASSES] Starting classes migration...
[CLASSES] ✓ Inserted 8 classes
[CLASS_STUDENTS] ✓ Inserted 45 class students
[ASSIGNMENTS] ✓ Inserted 20 assignments
...

======================================================================
MIGRATION SUMMARY
======================================================================
User Profiles: 15
Classes: 8
Class Students: 45
Assignments: 20
Quizzes: 12
Quiz Attempts: 89
Lessons: 5
Lesson Attempts: 18
Errors: 0

✓ Migration COMMITTED to Supabase
======================================================================
```

## Data Transformation Details

### Collections Migrated

| Firestore Collection | Target Table | Notes |
|---|---|---|
| `users` | `user_profiles` | Maps user metadata; assumes auth.users exists |
| `professors/{profId}/classes` | `classes` | Per-professor class instances |
| `professors/{profId}/classes/{classId}/students` | `class_students` | Join table for class membership |
| `professors/{profId}/classes/{classId}/assignments` | `assignments` | Quiz assignments to classes |
| `quizzes` | `quizzes` | Quiz metadata; questions stored as JSONB |
| `quizAttempts` | `quiz_attempts` | Student quiz submissions |
| `lessons` | `lessons` | Lesson content stored as JSONB |
| `lessonAttempts` | `lesson_attempts` | Student lesson progress |

### Field Mapping Examples

**User Profile Transformation:**
```
Firestore: { firstname, lastname, email, role, profilePhotoUrl, ... }
Postgres: { id, email, firstname, lastname, role, profile_photo_url, metadata{...}, created_at, updated_at }
```

**Quiz Transformation:**
```
Firestore: { title, questions: [...], durationMinutes, dueAt, ... }
Postgres: { id, title, questions: [...], settings: { durationMinutes, dueAt, ... } }
```

**Quiz Attempt Transformation:**
```
Firestore: { userId, quizId, answers, submittedAt, score, ... }
Postgres: { user_id, quiz_id, answers: {...}, finished_at, score, started_at, finished_at }
```

## Troubleshooting

### Error: "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set"
- Check that `.env` file exists in repo root with correct values
- Verify file is not in `.gitignore` (it should be, but file must exist locally)

### Error: "Invalid API key"
- Verify `SUPABASE_SERVICE_ROLE_KEY` is the **service role** key, not the public key
- Get it from: Supabase Dashboard → Settings → API → Service Role Key

### Error: "GOOGLE_APPLICATION_CREDENTIALS file not found"
- Check that path to Firebase service account JSON is correct
- Use absolute path, not relative path

### Error: "Firebase app not initialized"
- Verify `GOOGLE_APPLICATION_CREDENTIALS` environment variable is set
- Restart terminal after setting environment variable

### Error: "Foreign key constraint violation"
- This typically means a quiz/lesson references a user that doesn't exist in `user_profiles`
- Solution: Ensure all users are migrated before quizzes/attempts
- Check `created_by` fields in quiz/lesson documents match UIDs in Firestore users collection

### Some records not inserted
- Check the "Errors" section in migration summary
- Review specific error messages for individual records
- Consider running migration in smaller batches or fixing data quality issues

## Verification Steps

After successful migration, verify data in Supabase:

```sql
-- Check user profiles
SELECT COUNT(*) as user_count FROM user_profiles;

-- Check classes
SELECT COUNT(*) as class_count FROM classes;

-- Check quiz attempts
SELECT COUNT(*) as attempt_count FROM quiz_attempts;

-- Verify referential integrity
SELECT COUNT(*) FROM quiz_attempts WHERE user_id NOT IN (SELECT id FROM user_profiles);
```

If any rows returned from last query, you have orphaned quiz attempts (user IDs that don't exist as profiles).

## Rollback

If migration fails and you need to rollback:

1. **Backup Supabase data first:**
   - Use Supabase backup feature (Dashboard → Backups)
   - Export tables via pgAdmin if needed

2. **Clear migrated data:**
   ```sql
   DELETE FROM quiz_attempts;
   DELETE FROM lesson_attempts;
   DELETE FROM assignments;
   DELETE FROM class_students;
   DELETE FROM quizzes;
   DELETE FROM lessons;
   DELETE FROM classes;
   DELETE FROM user_profiles;
   ```

3. **Fix issues and re-run:**
   - Correct data quality issues in Firestore if needed
   - Adjust transformation logic if schema mismatch
   - Re-run migration

## Next Steps

After successful data migration:

1. **Test frontend with new data:**
   - Login with imported user account
   - Verify quizzes/lessons/classes appear
   - Test quiz/lesson submission

2. **Update frontend to use Supabase** (see `B) Frontend auth update` task):
   - Replace Firebase SDK with Supabase JS client
   - Update auth.js to use Supabase Auth methods
   - Update dashboard queries to use Supabase

3. **Disable Firebase access:**
   - Keep for a while as fallback during testing
   - Eventually delete Firebase project

## Notes

- **UID mapping:** Migration preserves Firestore document IDs as UUID strings in Postgres. If you need to map old Firebase UIDs to new Supabase UUIDs, a mapping table can be created during import.
- **Timestamps:** Firebase Timestamps converted to ISO 8601 strings for Postgres.
- **JSONB storage:** Nested arrays and complex objects stored as JSONB to speed migration; can be normalized later.
- **IDs:** Quiz, lesson, class, and attempt IDs preserved from Firestore; new attempts/attempts get fresh UUIDs.
