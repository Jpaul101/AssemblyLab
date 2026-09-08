# Retention Schedule — AssemblyLab

> Align with the school academic records schedule. Where the school rule is longer, the school rule prevails. Every deletion requires written confirmation.

| Data | Stored in | Keep until | Afterwards |
|---|---|---|---|
| `user_profiles` (email, names, program, section, year, birthday, student_id, role) | Supabase `user_profiles` | Active enrollment + `[1 AY or school records period]` | Delete auth user (`supabase.auth.admin.deleteUser`) + profile row |
| Class enrollments (`classes`, `class_students`) | Supabase | Same as profile | Delete enrollment rows |
| Quiz answers, scores, results history | Supabase quiz tables | Same as profile (needed for grade appeals: `[1 semester]` minimum) | Delete or anonymize (replace with `deleted-user`) |
| Teacher requests (pending/approved/rejected) + audit log | Supabase governance tables | `[3 years]` for accountability, then archive | Archive offline, remove PII |
| Credential emails (temp password) | Student Gmail inbox + SMTP logs | Immediately — single-use; change on first login | Never resend the old password; create a new one via recovery |
| Roster source files (Excel/CSV) | Admin laptop | Delete immediately after verified import | Secure delete; if archiving, encrypted + access log |
| Password-reset tokens | Supabase Auth | Single-use + expiring (default) | Auto-expire; no manual retention |
| Browser storage (`sb-*-auth-token`, drafts, theme) | Student/teacher browser | Until site data is cleared or logout | Tell the user: browser Settings → Clear site data |
| Backups | Supabase/backups | Next backup cycle after the deletion request | Confirm on the backup run |

## Deletion run (every end of term)

1. Get the list of graduated/withdrawn students from the registrar.
2. Export the grades the school needs before deleting.
3. Delete auth + profile + enrollments + results (or anonymize where stats are needed).
4. Include backup copies in the next cycle; log the run (date, operator, count — no passwords).
5. Notify the Source DPO that it is done, with the count.

## Out of scope

- Marks the law requires to be kept (e.g. CHED/school records) — keep per the law, never delete early.
- Anonymous usage counts (no names/emails) — may be kept for course improvement.
