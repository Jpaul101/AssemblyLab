# AssemblyLab — DPA Compliance Checklist (Admin)

> For the school administrator. Based on RA 10173 (Data Privacy Act of 2012) and NPC Circulars 16-05, 2022-01. This is not legal advice — have it reviewed by the school DPO/counsel before public launch.

## 1. Before launch (blockers)

- [ ] Fill in the placeholders in `public/contact.html` (school name, office address, support email, DPO email, office hours).
- [ ] Designate a Data Protection Officer (DPO) and list their contact on the Privacy Notice + Contact page.
- [ ] Sign the Data Sharing Agreement (DSA) between the school/registrar and the AssemblyLab team — see `docs/DSA_TEMPLATE.md`.
- [ ] Confirm the lawful basis: enrollment contract / legitimate educational purpose (not "consent" where coursework is required).
- [ ] Verify all users are 18+ (college). If there are SHS/minors, stop — a parental consent flow is required (not yet in the code).
- [ ] Review `privacy.html`, `terms.html`, `cookies.html` dates and accuracy.

## 2. Roster import hygiene (every import)

- [ ] Accept only the official registrar file — never receive rosters via personal email/chat.
- [ ] Minimum fields only: `email, firstname, lastname, program, section, year_level, birthday, student_id`. Do not add photo, address, phone, or grades.
- [ ] Delete the source Excel/CSV from the admin laptop after import (or archive it encrypted with an access log).
- [ ] Is `Send temporary password` unchecked when distributing manually? If checked, remind students it is single-use.
- [ ] The import is logged in the audit trail (`account.student_imported` — automatic in `api/import-students.js`).

## 3. Accounts and passwords

- [ ] All temp passwords are single-use — enforce change on first login.
- [ ] Reset links are single-use + expiring (Supabase default). Never send passwords via chat.
- [ ] Suspended admins (`account_status=suspended`) cannot import — already enforced in `backend/server.js requireAdmin`.
- [ ] Teacher approvals: criteria + timeline from the school; rejected requests have a deletion path.

## 4. Data subject rights (when someone files a request)

| Request | Action | Where in the code |
|---|---|---|
| Access (view their data) | Export the requester's `user_profiles` row + enrollments + results | Supabase `user_profiles`, `class_students`, quiz tables |
| Correction | Edit via the admin directory or student edit form | `admin-dashboard.html` User Directory |
| Deletion | Delete the auth user + profile (where no retention duty applies) | `supabase.auth.admin.deleteUser` + profile delete |
| Complaint | Refer to the DPO → NPC if unresolved | `contact.html` |

- [ ] Reply to the request within the school SLA (suggested: 15 days, per NPC practice).
- [ ] Log the request and action (never log passwords).

## 5. Retention and disposal (see `docs/RETENTION_SCHEDULE.md`)

- [ ] Active enrollment: keep.
- [ ] After graduation/withdrawal + records schedule: delete or anonymize.
- [ ] Browser drafts (`localStorage`) are not covered by server deletion — tell the user to clear site data.
- [ ] Backup copies: include in the deletion run.

## 6. Third parties (annual review)

- [ ] Supabase region/keys are in `.env`, never committed. Anon key only on the client.
- [ ] Gmail SMTP app password is rotated; `EMAIL_FROM` is correct.
- [ ] AI provider (Groq/Gemini/OpenAI/OpenRouter) — never paste PII into AI fields; all AI drafts are teacher-reviewed.
- [ ] CDN list (Google Fonts, jsDelivr, cdnjs, unpkg `lucide@0.469.0`) — check for new trackers before updating. If GA/ads are ever added, add a consent banner + update `cookies.html`.
- [ ] `vercel.json` CSP headers intact; `backend/server.js` CORS is not `allow-all` in prod (`FRONTEND_ORIGIN` env).

## 7. Incident response (in case of leak/breach)

1. Contain (rotate keys, suspend accounts).
2. Assess (what data, how many people).
3. Notify the DPO within 24 hours; NPC notification for breaches with risk (NPC Circular 16-03: 72 hours).
4. Notify affected students if required.
5. Document and fix the root cause.

## 8. Quarterly self-audit (15 min)

- [ ] `git grep -i "lucide@latest\|google-analytics\|fbq("` — should return no hits.
- [ ] `git grep 'alt=""'` in `public/index.html`, `register.html` — should return no hits.
- [ ] Footer legal links work: `/privacy.html`, `/terms.html`, `/cookies.html`, `/contact.html`.
- [ ] `robots.txt` blocks `/demo-script.html` and dashboards.
