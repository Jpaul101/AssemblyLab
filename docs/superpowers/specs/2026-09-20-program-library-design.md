# Program Library — Teacher-Created Sample Programs per Class

Date: 2026-09-20

## Goal

Add a class-scoped Program Library: teachers create sample 8086 programs (title + description + code), assign them to specific classes, and students enrolled in those classes browse the library and one-click Load into `emulator.html` to run/step. Read-only for students; full CRUD for owning teacher.

## Current state (grounding)

- Content follows class-assignment pattern: `classes` + `class_students` + `lesson_assignments` / `quiz_assignments` (`public/js/sections.js:3,213-229,262-308`).
- Teacher lesson home is `public/teacherLesson.html` + `public/js/teacher-lesson-home.js` (tabs, table/card views, assign badges via `lesson_assignments`); quiz home is `public/teacherQuiz.html` + `public/js/teacher-quiz-home.js` (assignments from `quiz_assignments`).
- Student class browsing is `public/my-class.html` + `public/js/my-class.js` and `public/student-class-view.html` + `public/js/student-class-view.js`, both fed by `AssemblyLabSections.myAssignments / myAssignmentsForClass`.
- Emulator samples are hardcoded: `generateSamplePrograms()` + `populateExamplesTab()` + `loadExample()` in `public/js/8086-emulator.js:3650-3675`, rendered into `#example-list` in `public/emulator.html:2771-2778`. No DB backing, no per-class filtering.
- Migration convention: numbered idempotent SQL in `scripts/migrations/` (e.g. `020_series_sections_assignments.sql` defines `lesson_assignments`/`quiz_assignments` + RLS mirroring teacher-owner / enrolled-student reads).
- `PRODUCT.md:45` lists "Program Library: sample programs loadable into the editor" as confirmed capability, currently only the hardcoded demo.

## Design decisions (confirmed)

| Decision | Choice |
|---|---|
| Visibility | Class-assigned only. Only enrolled students of assigned classes see a program. Mirrors lessons/quizzes. |
| Student action | View + Load to emulator. Preview code in library, `Load in emulator` opens `emulator.html?program=<id>` and fills editor. No fork/copy v1. |
| Teacher workflow | Full CRUD in new page (`teacherPrograms.html`). Create/edit/delete + assign to class + list. Follows `teacherLesson.html` pattern. |
| Data model | New tables `sample_programs` + `program_assignments` (Approach A). No reuse of `lessons`, no JSON-in-class blob. |
| Emulator integration | Merge: hardcoded samples stay as fallback; assigned class programs prepend as "From your class" section when logged in. `?program=id` deep-link loads single program. |

Approaches rejected:
- (B) Reuse `lessons` with `kind='program'` — saves a migration but pollutes lesson progress (`lesson_progress`), series ordering, teacher reports, and status flows.
- (C) `classes.metadata` JSON blob — zero tables but no cross-class reuse, size limits, coarse RLS, breaks `AssemblyLabSections` assignment conventions.

## Data model — migration `036_program_library.sql`

```sql
create table if not exists public.sample_programs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text default '',
  code text not null,
  difficulty text default 'beginner',
  created_by uuid,
  created_by_name text default '',
  status text default 'published',
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.program_assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  program_id uuid not null references public.sample_programs(id) on delete cascade,
  created_by uuid,
  created_at timestamptz default now(),
  constraint uq_program_assign unique (class_id, program_id)
);

create index if not exists idx_program_assign_class on public.program_assignments(class_id);
create index if not exists idx_program_assign_program on public.program_assignments(program_id);
create index if not exists idx_sample_programs_creator on public.sample_programs(created_by);
```

RLS (mirror `020` lesson/quiz assignments):
- `sample_programs_select`: authenticated can select where `status='published'` and (assigned to their class via `program_assignments` + `class_students`, or `created_by = auth.uid()`, or admin). Drafts only owner/admin.
- `sample_programs_write_teacher`: `created_by = auth.uid()` or admin (all).
- `program_assignments_select`: class teacher, admin, or enrolled student of `class_id`.
- `program_assignments_write_teacher`: class teacher (`classes.professor_id = auth.uid()`) or admin.

Validation (client + rely on RLS server-side):
- title 1–120 chars, description ≤2000, code 1–20000 chars, must assemble (use existing `validateAssemblySyntax` before save).
- `difficulty` in `beginner|intermediate|advanced` (label only, matches emulator sample labels).

## Teacher UI — `public/teacherPrograms.html` + `public/js/teacher-programs.js` (new)

Follows `teacherLesson.html` manager (header + metrics + toolbar + tabbed card), scaled down:
- Header: "Program Library" + count badge + `New program` button.
- Metrics (3): Total programs, Assigned classes, Total students reached (via `program_assignments` → `class_students` count).
- Toolbar: search (title/description/code), difficulty filter, view toggle card/table, select mode for bulk delete/unassign.
- Tabs: All / Published / Drafts / Archived (reuse `status` + `is_active` pattern from lessons).
- Card: cover band + title + description clamp + difficulty chip + assign badges (class titles, same `.assign-tag` style) + actions (Edit, Assign, Archive, Delete).
- Drawer (slide-over like lesson drawer): detail + code preview (mono, read-only) + submissions section replaced with "Assigned to" roster (per-class student counts) + danger zone (archive/delete).
- Create/Edit modal: title, description, difficulty select, CodeMirror asm editor (reuse cdnjs CodeMirror 5 already allowed), Validate button (shows assembler errors inline), Save as Draft / Publish.
- Assign modal: reuse `assign-class-modal.js` pattern — checkbox list of `myClasses(uid)`, calls `AssemblyLabSections.assignProgram(classId, uid, programId)`; unassign via `unassign('program_assignments', id)`.
- Sidebar: add "Programs" nav entry in `shared-sidebar.js` professor section (icon `fa-code`), same as Lessons/Quizzes.

## Student UI — Program Library section

- `my-class.html` / `student-class-view.html`: new "Sample programs" rail/section fed by extended `AssemblyLabSections.myAssignments` (adds `programs`, `programLinks`).
- `sections.js` additions:
  - `assignProgram(classId, uid, programId)` (upsert on `class_id,program_id`), `myAssignments` + `myAssignmentsForClass` fetch `program_assignments` → `sample_programs` (published only).
  - Cache invalidation extended to program assign/unassign (same `myAssignments:` + `classDetail:` keys).
- Card: title + description + difficulty chip + teacher name (`profMap`) + class badge; actions: `Preview` (modal with mono code block) + `Load in emulator` (`emulator.html?program=<id>`).
- Empty state: dashed card "No sample programs in this class yet — ask your teacher." (matches lesson empty-illustration pattern).
- Access rule: leaving a class (`leaveClass`) immediately hides its programs (assignment cache invalidated; RLS denies direct fetch).

## Emulator integration — `emulator.html` + `8086-emulator.js` (edited)

- `populateExamplesTab()` extended: after rendering hardcoded `generateSamplePrograms()`, if logged in, fetch `myAssignments` programs and prepend "From your class (N)" group with same `.example-btn` styling + class badge. Fallback to hardcoded only when logged out or query fails.
- Deep link: on load, if `?program=<uuid>`, fetch that `sample_programs` row (RLS enforces enrollment), `setEditorValue(code)`, log "loaded <title> from <class>", switch output tab. Invalid/unauthorized id → toast "Program unavailable — check your class enrollment." and keep default scaffold.
- No editor changes: loaded code is editable in place but Save does not write back (students have no write policy); teachers edit via `teacherPrograms.html`.
- `validateAssemblySyntax` reused so teacher-saved programs always load without assembler errors.

## Security

- RLS is authoritative (same shape as `020`): students cannot list unassigned programs even with id; teachers cannot edit others' programs or assign to classes they don't own (`classes.professor_id` check).
- Code is text only — runs only in the existing emulator sandbox (`execOne` stepping, no eval of extra JS). Import 200KB cap pattern reused for program `code` length guard (20KB stricter for library).
- Join-code flood guard and assignment-cache TTL (60s) unchanged.

## Files

New:
- `scripts/migrations/036_program_library.sql` — tables + indexes + RLS.
- `public/teacherPrograms.html` — manager page (mirrors `teacherLesson.html` shell).
- `public/js/teacher-programs.js` — CRUD + assign + tabs/search/view-toggle.
- `scripts/emu-conformance/program-library-spec.cjs` — conformance checks (see Testing).

Edited:
- `public/js/sections.js` — `assignProgram`, `myAssignments`/`myAssignmentsForClass` program fields, cache invalidation.
- `public/js/8086-emulator.js` — `populateExamplesTab` class group + `?program=` loader.
- `public/emulator.html` — examples panel group header (minimal).
- `public/my-class.html` + `public/js/my-class.js` — programs rail.
- `public/student-class-view.html` + `public/js/student-class-view.js` — programs section.
- `public/js/shared-sidebar.js` — professor "Programs" link.
- `public/professor-dashboard.html` (optional) — library rail includes programs count; defer if scope creeps.

Untouched:
- `lessons`, `quizzes`, `lesson_assignments`, `quiz_assignments` schemas and flows.
- Hardcoded `generateSamplePrograms()` list (stays as offline fallback).

## Testing

- `program-library-spec.cjs` (static + DOM-stub):
  - Migration contains both tables, unique `(class_id,program_id)`, RLS policies referencing `class_students` enrollment.
  - `sections.js` exposes `assignProgram`, returns `programs`/`programLinks` in both assignment fns.
  - `teacher-programs.js` validates title/code limits and calls `validateAssemblySyntax` before save.
  - Emulator merges class programs without dropping hardcoded samples; `?program=` with bad id shows unavailable message.
- Manual:
  - Teacher creates program → publishes → assigns to Class A only. Student in A sees it in class view + emulator examples; student in B does not (direct URL also denied).
  - Teacher edits code → student preview updates after cache TTL / refresh. Unassign → disappears. Archive → hidden from students, visible in teacher Archived tab. Delete → assignment rows cascade.
  - Offline/logged-out emulator still shows hardcoded samples.

## Out of scope

- Student fork/copy/download .asm, version history, comments/likes.
- Grading or progress tracking on programs (no `program_attempts`).
- Global/public library across institution; admin moderation queue.
- Syntax beyond current emulator (`VALID_INSTRUCTIONS_RE` set); no new mnemonics.
