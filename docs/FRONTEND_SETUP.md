# Frontend Supabase Integration Setup Guide

## Overview

The frontend has been updated to use Supabase Authentication and database instead of Firebase. Users can now login using their registered email/password from the registrar import.

## Setup Steps

### 1. Get Your Supabase Credentials

1. Go to [https://app.supabase.com](https://app.supabase.com) and sign in
2. Select your project
3. Navigate to **Settings** → **API**
4. You'll see two keys:
   - **Project URL** (copy this)
   - **anon public** (copy this - it's the public/anon key)

Keep these safe — you'll use them in the next steps.

### 2. Update Login Page ([public/login.html](../public/login.html))

Replace the placeholder credentials with your Supabase URL and anon key:

```javascript
const SUPABASE_URL = 'https://YOUR_SUPABASE_URL.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';
```

**Example:**
```javascript
const SUPABASE_URL = 'https://abcdefg123.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...';
```

### 3. Update Register Page ([public/register.html](../public/register.html))

Do the same replacement as login.html:

```javascript
const SUPABASE_URL = 'https://YOUR_SUPABASE_URL.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';
```

### 4. Test Login

1. Use one of your imported registrar users:
   - **Email:** student1@example.edu
   - **Password:** (temp password generated during import, check import_results.csv)

2. Or import more users using:
   ```bash
   cd scripts
   node import_users_to_supabase.js your_registrar.csv
   ```

3. Navigate to [http://127.0.0.1:5500/public/login.html](http://127.0.0.1:5500/public/login.html) and test login

## Important Notes

### Registration is Disabled

Public registration is **disabled** by design. Only users imported via registrar CSV can login. To re-enable registration:

1. In Supabase Console → Authentication → Providers → Email, enable "Allow free sign ups"
2. Uncomment the registration code in [js/auth.js](js/auth.js) (search for `registerUser()` function)

### User Profiles Required

After importing users, they have:
- Supabase Auth user (email/password)
- `user_profiles` table entry with role and approval status

Login flow:
1. Authenticate with Supabase Auth
2. Fetch `user_profiles` record to get role/approval status
3. Redirect to appropriate dashboard

### Session Management

- Sessions are stored in browser `localStorage` by Supabase
- Use `supabase.auth.signOut()` to logout (implemented in `logoutUser()`)
- Check auth state on page load (implemented in auth.js DOMContentLoaded)

### Role-Based Redirects

After login, users are redirected based on role:
- **student** → `student-dashboard.html`
- **professor** (approved) → `professor-dashboard.html`
- **professor** (pending) → `teacher-pending.html`
- **admin** → `admin-dashboard.html`

## Code Changes Summary

### [public/js/auth.js](js/auth.js)
- **Removed:** Firebase auth calls (`firebase.auth()`, `firebase.firestore()`)
- **Added:** Supabase auth calls (`supabase.auth.signInWithPassword()`)
- **New:** `getUserProfile()` function to fetch profile from `user_profiles` table
- **Disabled:** Public registration (shows alert instead)
- **Disabled:** Google Sign-In (temporarily)
- **Added:** `logoutUser()` function
- **Added:** Auth state check on page load

### [public/login.html](../public/login.html)
- **Removed:** Firebase SDK scripts
- **Added:** Supabase JS SDK (via CDN) with inline credentials
- **Changed:** Script references to use auth.js with Supabase

### [public/register.html](../public/register.html)
- **Removed:** Firebase SDK scripts
- **Added:** Supabase JS SDK (via CDN) with inline credentials
- **Note:** Registration page shows disabled message (controlled by auth.js)

## Troubleshooting

### "supabase is not defined"
- Check that credentials are properly set in login.html/register.html
- Verify the script module is loaded before auth.js runs
- Clear browser cache (Ctrl+Shift+R)

### "Invalid login credentials"
- Verify email/password are correct
- Check that the user was properly imported to `user_profiles` table
- Confirm email is in Supabase Auth users

### "User profile not found"
- User exists in auth but not in `user_profiles` table
- Re-run import script to ensure profile is created
- Check SQL: `SELECT * FROM user_profiles;`

### Page redirects to wrong dashboard
- Check `user_profiles.role` and `user_profiles.approved` values
- Role must be exactly "student", "professor", or "admin" (lowercase)
- Approved field should be true for approved users

## Next Steps

After confirming login works:

1. **Update other pages to use Supabase** (student-dashboard.html, etc.)
   - Replace Firebase Firestore queries with Supabase queries
   - Use `supabase.from('table').select()` pattern
   - See [../MIGRATION_GUIDE.md](../docs/MIGRATION_GUIDE.md) for collection-to-table mapping

2. **Implement logout buttons** on dashboards
   - Add buttons that call `logoutUser()` function

3. **Set up password reset** (optional but recommended)
   - Supabase handles this via auth settings

4. **Disable Firebase completely** after all pages migrated
   - Remove Firebase references from other HTML files
   - Delete firebase-config.js

## File Locations

- **Supabase config:** Inline in login.html and register.html (see steps 2-3)
- **Auth logic:** [js/auth.js](js/auth.js)
- **Login page:** [login.html](../public/login.html)
- **Register page:** [register.html](../public/register.html)
- **Firebase config (deprecated):** [firebase-config.js](../public/firebase-config.js) (can be deleted)

## Related Documentation

- [Data Migration Guide](../docs/MIGRATION_GUIDE.md) - Migrate Firebase data to Supabase
- [Firestore to Postgres Mapping](../docs/firestore_to_postgres_mapping.md) - Schema reference
