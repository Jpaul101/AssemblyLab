# Guest Access ("Continue as guest")

Guests get a **real Supabase identity** via anonymous auth plus a `user_profiles` row with `role='guest'`. They can explore the teacher tools (create a class, build 1 lesson, draft AI quizzes/lessons, use the emulator) through the same RLS that keys off `auth.uid()`, while every limit is enforced **server-side** so it cannot be bypassed from the browser.

## One-time setup

1. **Enable anonymous sign-ins** — Supabase dashboard → Authentication → Sign In / Providers → enable **Anonymous**.
2. **Run the migration** — paste `scripts/migrations/028_guest_accounts.sql` into the SQL editor and run it. It is idempotent.
3. **Scope published content** — run `scripts/migrations/029_scope_published_content.sql` as well. Until it is applied, every signed-in user (guests included) can read every published quiz/lesson platform-wide; see below.

Without step 1 the "Continue as guest" buttons show a clear error; without step 2 guest sign-in rolls itself back (the profile RPC fails safely).

## What guests can and cannot do

| Capability | Limit | Enforced where |
| --- | --- | --- |
| Create lessons | **1 lesson total** | `guest_lesson_limit` trigger on `lessons` (migration 028) |
| AI quiz generation (`mode: quiz`) | **1 per UTC day** | `consume_guest_ai_quota` RPC, charged in `api/ai-lesson.js` |
| AI lesson/questions/testcases generation | **1 per UTC day** | same RPC (`lesson` counter) |
| Manual quiz building | unlimited | — |
| Create classes | unlimited (private sandbox) | — |
| Join a class | never | `join_class_by_code` raises `GUESTS_CANNOT_JOIN` |
| See other teachers' published quizzes/lessons | never | `*_posted_to_me` policies (migration 029) |
| Others joining a guest's class | never | `CLASS_PRIVATE` + `cs_no_guest_classes` policy |
| Edit own profile | read-only | `user_profiles_guest_read_only` policy |
| Request teacher role | blocked | 403 in `api/request-teacher-role.js` (+ backend copy) |
| Emulator & public pages | unchanged | — |

Quotas are stored in `guest_ai_usage` (service-role only) and reset at **midnight UTC**, so they survive serverless restarts.

## Tuning the limits

All constants live in one place — `public.guest_limits()` at the top of `scripts/migrations/028_guest_accounts.sql`:

```sql
select jsonb_build_object(
  'lessons_total', 1,   -- max lessons a guest may ever create
  'ai_quiz_daily', 1,   -- AI quiz generations per guest per UTC day
  'ai_lesson_daily', 1  -- AI lesson generations per guest per UTC day
);
```

Edit the numbers and re-run just that `create or replace function` statement in the SQL editor.

## How the pieces fit

- `assets-src/supabase-config.js` → `AssemblyLabAuth.continueAsGuest()`: `signInAnonymously()` → `create_guest_profile` RPC → caches `userRole=guest`, sets the one-time welcome flag. A guest holds a real (anonymous) session, so the shared presence tracker at the bottom of the same file still joins `online-users` with the anonymous `auth.uid()` and the guest shows up in the admin roster as `role='guest'`. Rebuild the minified copy with `npm run minify:config` after editing.
- `public/js/guest.js` (`window.AssemblyLabGuest`): the sign-in gate modal, the one-per-session welcome modal, `startSession()` for the entry buttons, `aiRemaining()` hints, and `friendlyError()`/`handleLimitError()` which map `GUEST_LESSON_LIMIT` / `guest_daily_quota` / `GUESTS_CANNOT_JOIN` / `CLASS_PRIVATE` to plain text plus a sign-in CTA. It is injected automatically by `shared-sidebar.js` on every page with the shared sidebar, and loaded directly on `login.html` / `index.html`.
- Entry points: hero link on `index.html`, secondary button on `login.html`.
- Routing: `redirectUser` in `public/js/auth.js` sends `guest` to `student-home.html` and honors a safe `?next=<page>.html` so sign-ins return to the gated page. Guests reach the teacher workspace through the sidebar switch (`dashboard.js` treats `guest` like an approved teacher for workspace purposes only).
- `api/ai-lesson.js` accepts `role='guest'` and charges the quota **after** each mode's input validation but **before** the provider call, returning `429 { code: 'guest_daily_quota' }` at the limit. `public/js/ai-client.js` propagates that code and `describeFailure()` renders it.

## Verification checklist

- Guest entry from landing + login → welcome modal appears once per session.
- Create a class → its code cannot be joined from another browser (`CLASS_PRIVATE`); the invite strip is hidden with a sign-in note.
- Build a second lesson → save is blocked with the friendly limit message + sign-in modal (`GUEST_LESSON_LIMIT`).
- AI quiz twice → second call returns 429; the UI shows the offline fallback reason and the sign-in modal.
- Profile edit → read-only fields + guest banner; teacher-role request → 403 message.
- Real sign-in from a gate (`login.html?reason=guest-mode&next=...`) → returns to the gated page with the real role.
- `npm run minify:config` after any `assets-src/supabase-config.js` change.

## Notes

- Guests have no email address, but `user_profiles.email` is `NOT NULL`, so `create_guest_profile` stores a non-routable placeholder (`guest+<uid>@guest.assemblylab.invalid`). It is unique per guest, so the `user_profiles_email_unique_ci` index (migration 016) still holds, and guest rows are easy to spot in admin lists. Filter on that domain to find or purge guests.
- Guest content stays in the guest sandbox when the user later signs in for real — nothing is migrated.
- Guest accounts show in admin lists as `role='guest'`; filter there if they get noisy.
- Guest sessions appear in Supabase Auth as anonymous users. They are **not** excluded from the `online-users` presence list: the presence key is the anonymous `auth.uid()`, which is backed by a real `user_profiles` row, so the admin roster counts them in the guest bucket. They leave the list when the tab closes and the realtime socket drops their presence.
- The AI Tutor transcript is stored per account (`8086_tutor_chat_v1:<uid>`) and the departing account's copy is removed on sign-out, so a shared browser never restores one account's conversation for the next. The legacy unscoped key is purged on load.

## Content visibility (migration 029)

A guest is an authenticated user with an active profile, so before 029 the `status = 'published'` branch of the content policies leaked **every** published quiz, lesson and topic to every signed-in account. `029_scope_published_content.sql` does two things:

1. **Replaces the permissive select policies** so the published branch also requires an active (not archived) assignment to a class the caller is enrolled in:
   - `quizzes` → `quizzes_select_scoped` (`quiz_posted_to_me`)
   - `lessons` → `lessons_select_scoped` (`lesson_posted_to_me`; a lesson posted through its series is readable because the student opens the topic)
   - `lesson_series` → `series_select_scoped` (`series_posted_to_me`)
2. **Adds restrictive scope guards** (`*_scope_guard`). Postgres ORs permissive policies together, so one leftover or dashboard-created "published is readable by any authenticated user" policy would silently re-open the table while the scoped policies looked correct. Restrictive policies are ANDed, so the scope holds regardless of what else is granted.

Creators and admins keep full access, so teacher libraries and guest sandboxes are unaffected: a guest sees the quizzes/lessons **they** created, plus anything posted to a class they are in — which for a guest is nothing, since guests cannot join classes. This closes both the "Quiz Center shows another teacher's quizzes" leak and by-id reads of arbitrary published content.

If content still leaks after running 029, list the live policies — a permissive policy on these tables that is not `*_scoped` is the cause and must be dropped:

```sql
select tablename, policyname, permissive, cmd, qual
from pg_policies
where tablename in ('quizzes','lessons','lesson_series') and cmd = 'SELECT'
order by tablename, policyname;
```
