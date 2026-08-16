# AssemblyLab Scripts

## Fix User Role

If a user's profile shows "Student User" in their dashboard when they should be a teacher, you need to update their profile in the database OR clear the browser cache.

### Quick Fix: Clear Browser Cache

If you're already a professor/teacher in the database but see "Student User":

1. Open DevTools (F12) → Application → Local Storage
2. Delete these keys:
   - `cachedSharedSidebar` - Contains cached sidebar HTML
   - `dashboardProfileCache_<your-user-id>` - Contains cached profile data
   - `userRole` - Role cache

3. Refresh the page

### Permanent Fix: Update Profile in Supabase

Update your profile in Supabase to include your firstname/lastname:

**Via Supabase Dashboard:**
1. Go to Supabase → Table Editor → user_profiles
2. Find your row (email: `paulsantos202q@gmail.com`)
3. Update:
   - `role`: `"professor"` (or `"teacher"`)
   - `approved`: `true` (if you should have access)
   - `firstname`: Your first name (e.g., `"Paul"`)
   - `lastname`: Your last name (e.g., `"Santos"`)
4. Log out and log back in

**Via Script:**
```powershell
cd scripts
node fix_user_role.js your-email@example.com --role professor --approved true --firstname FirstName --lastname LastName
```

---

## Student Import

This feature allows administrators to bulk-import students from Excel/CSV files provided by the registrar.

### CSV Format

Create a CSV file with the following columns:

```csv
email,firstname,lastname,program,section,year_level,birthday,student_id
john@example.edu,John,Doe,Computer Science,CS1,1,2005-08-15,STU001
jane@example.edu,Jane,Smith,Information Tech,IT2,2,2004-05-20,STU002
```

### Database Setup

First, run the SQL migration in your Supabase SQL editor:

```sql
-- Run this in Supabase SQL editor
-- File: scripts/migrations/update_user_profiles_schema.sql
```

This adds the required columns (`firstname`, `lastname`, `role`, `approved`, etc.) to your existing `user_profiles` table.

### Using the Admin Dashboard

1. Navigate to the Admin Dashboard (`admin-dashboard.html`)
2. Sign in with admin credentials
3. Use the "Student Import" section to upload your Excel (.xlsx) or CSV file
4. Each student will receive a temporary password (shown in results)
5. Students can log in with the temporary password and change it later

### Required Columns

| Column | Required | Description |
|--------|----------|-------------|
| email | Yes | Student's email address (used for login) |
| firstname | Yes | First name |
| lastname | Yes | Last name |
| program | No | Academic program (e.g., "Computer Science") |
| section | No | Section (e.g., "CS1") |
| year_level | No | Year level (1-4) |
| birthday | No | Birthday (YYYY-MM-DD or MM-DD-YYYY format) |
| student_id | No | Student ID number |

### Command Line Import (Alternative)

For bulk imports via command line:

```powershell
cd scripts
node import_users_to_supabase.js registrar_users.csv
```

This will output `import_results.csv` with each student's email, user ID, and temporary password.

---

## Backfill Quiz Author Names

This script updates old `quizAttempts` records so author labels use teacher names.

File: `backfill-quiz-authors.js`

### What It Updates

- `quizAuthorName`
- `createdByName`
- `quizAuthorUid` (if resolvable)
- `quizAuthorEmail` (if resolvable)

### Data Sources

- `quizAttempts/{attemptId}`
- `quizzes/{quizId}`
- `users/{teacherUid}`

### Safety

- Default mode is **dry-run** (no writes).
- Use `--commit` to actually write updates.

### Setup

1. Install dependencies:

```powershell
cd scripts
npm install
```

2. Set credentials environment variable:

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS="C:\path\to\service-account.json"
```

### Run

Dry-run:

```powershell
cd scripts
npm run backfill:quiz-authors
```

Commit writes:

```powershell
cd scripts
npm run backfill:quiz-authors -- --commit
```

Optional limits:

```powershell
cd scripts
npm run backfill:quiz-authors -- --page-size=200 --max-docs=1000