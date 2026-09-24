# Data Sharing Agreement (Template) — Class Roster → AssemblyLab

> DRAFT only. Have it reviewed by school counsel/DPO. Fill in all `[brackets]` before signing. One copy for the registrar, one copy for the AssemblyLab admin.

## Parties

- **Source (School/Registrar):** `[School Name]`, `[Office, Address]`, represented by `[Name, Title]`, email `[registrar@[school].edu]`.
- **Recipient (AssemblyLab operator):** `[Department/Team Name]`, `[Office, Address]`, represented by `[Name, Title]`, email `[support@[school].edu]`.
- **DPO (Source):** `[Name]`, `[dpo@[school].edu]`.

## Background

AssemblyLab (`public/`) is an institutional 8086 teaching workspace. There is no public sign-up. Accounts come only from the official class roster import (`admin-dashboard.html` → `POST /api/import-students`), in accordance with `privacy.html` and `terms.html` (8 Sept 2026).

## 1. Shared data (minimum necessary)

`email, firstname, lastname, program, section, year_level, student_id` — no birthday, photo, address, phone, or grades. No additional fields may be added without an amendment.

## 2. Purpose (only)

Account provisioning, class assignment, marking, and progress tracking for `[Course Code(s), Semester/AY]`. Must not be used for marketing, ads, or other research without separate permission.

## 3. Lawful basis

Enrollment contract / legitimate educational purpose under RA 10173. The Source warrants that it has the authority to share the roster for coursework.

## 4. Duties of the Recipient

1. Admin-only import (`requireAdmin` JWT + role check), audit-logged (`account.student_imported`).
2. Temp passwords are single-use; instruct students to change them immediately.
3. Do not share the roster file outside the admin team; delete the source file after import (or archive it encrypted with an access log).
4. Implement `docs/RETENTION_SCHEDULE.md`.
5. Report suspected breaches to the Source DPO within 24 hours.
6. Sub-processors (disclosed in `privacy.html` §4): Supabase (auth+DB), Gmail SMTP (credential mail), Google Fonts/jsDelivr/cdnjs (CDN), configured AI provider (`[Groq/Gemini/OpenAI/OpenRouter — specify]`). No ad trackers. Any sub-processor change requires prior notice + a Privacy Notice update.

## 5. Duties of the Source

1. Provide only accurate and up-to-date rosters.
2. Inform students (enrollment notice) that the roster will be used in AssemblyLab — link to `privacy.html`.
3. Handle data-subject requests jointly with the Recipient.

## 6. Retention and return/destruction

Per `docs/RETENTION_SCHEDULE.md`. When `[Semester/AY]` + the records schedule ends, the Recipient shall delete or anonymize accounts/coursework upon the Source's instruction, including backup copies in the next backup cycle. Provide written confirmation of deletion.

## 7. Security

HTTPS, Supabase RLS, admin JWT verification, least-privilege admin accounts, `.env` secrets never committed, `vercel.json` CSP headers intact.

## 8. Term and termination

Effective on `[date]` until `[end of AY]`; auto-renews unless revoked with `[30]` days' written notice. Upon termination: no new imports; existing data per §6.

## 9. Signatures

| | Source | Recipient |
|---|---|---|
| Name/Title | | |
| Signature/Date | | |
| DPO concur | | — |

## Annex A — class list scope

`[Course codes, sections, headcount, import dates]`

## Annex B — privacy notice links

- `https://[domain]/privacy.html`
- `https://[domain]/terms.html`
- `https://[domain]/cookies.html`
- `https://[domain]/contact.html`
