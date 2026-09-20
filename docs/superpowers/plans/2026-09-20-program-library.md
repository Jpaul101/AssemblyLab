# Program Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Teachers create sample 8086 programs and assign them to classes; enrolled students browse them and load them into the emulator.

**Architecture:** New Supabase tables `sample_programs` + `program_assignments` mirroring `lesson_assignments` RLS; `sections.js` extended with `assignProgram` and program fields in `myAssignments`; new `teacherPrograms.html` manager; student rails in class views; emulator merges class programs with hardcoded samples plus `?program=` deep-link.

**Tech Stack:** Static HTML/CSS/JS in `public/`, Supabase Postgres + RLS, CodeMirror 5 (cdnjs, already allowed), Node `vm`-free static conformance spec (no Chrome required).

**Spec:** `docs/superpowers/specs/2026-09-20-program-library-design.md`

## Global Constraints

- Frontend: static HTML/CSS/JS in `public/`; dev command `node backend/server.js`.
- Emulator scope: pedagogical JS 8086, Intel 8086 16-bit emu8086 syntax; never add mnemonics beyond `VALID_INSTRUCTIONS_RE`.
- Machine output sets in JetBrains Mono light-on-navy; Signal Blue (#3b82f6) only for actions/focus/live change.
- `public/emulator.html` stays on blessed flat-light Operate fork; do not migrate to navy.
- No public sign-up; RLS is authoritative; client validation never replaces RLS.
- Program `code` limit 20000 chars; title 1-120; description <=2000; `difficulty` in `beginner|intermediate|advanced`.
- YAGNI: no fork/copy/download, no version history, no comments, no grading/progress on programs.

---

## File Map

- Create: `scripts/migrations/036_program_library.sql` — tables + indexes + RLS (idempotent).
- Create: `public/teacherPrograms.html` — teacher manager shell (copies `teacherLesson.html` structure, reduced).
- Create: `public/js/teacher-programs.js` — CRUD + search/filter/tabs + assign modal + CodeMirror editor + `validateAssemblySyntax` gate.
- Create: `scripts/emu-conformance/program-library-spec.cjs` — static source assertions, `node`-only, exit non-zero on FAIL.
- Modify: `public/js/sections.js` — add `assignProgram`, extend `myAssignments` + `myAssignmentsForClass` with `programs`/`programLinks`, extend cache invalidation.
- Modify: `public/js/shared-sidebar.js:181-189` — add professor link `{ href:"teacherPrograms.html", label:"Programs", icon:"fa-code", page:"programs" }`.
- Modify: `public/js/8086-emulator.js:3650-3675` — class group in `populateExamplesTab` + `?program=` loader.
- Modify: `public/emulator.html:2771-2796` — group header container for class programs (one div, no visual redesign).
- Modify: `public/my-class.html` + `public/js/my-class.js:79-100` — programs count in chip + programs rail per class.
- Modify: `public/student-class-view.html` + `public/js/student-class-view.js` — programs section with Preview + Load in emulator.
- Modify: `package.json:scripts` — add `"test:programs": "node scripts/emu-conformance/program-library-spec.cjs"`.

---

### Task 1: Migration 036 + failing conformance skeleton

**Files:**
- Create: `scripts/migrations/036_program_library.sql`
- Create: `scripts/emu-conformance/program-library-spec.cjs`
- Modify: `package.json:5-19` (add `test:programs` script)

**Interfaces:**
- Consumes: `scripts/migrations/020_series_sections_assignments.sql:53-176` (RLS pattern to mirror).
- Produces: SQL file exporting tables `public.sample_programs`, `public.program_assignments`; spec file run via `node scripts/emu-conformance/program-library-spec.cjs` exiting 0 on PASS.

- [ ] **Step 1: Write the failing test (static spec skeleton)**

```javascript
// scripts/emu-conformance/program-library-spec.cjs — static source assertions, no Chrome.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }
const mig = read('scripts/migrations/036_program_library.sql');
check('migration creates sample_programs', /create table if not exists public\.sample_programs/i.test(mig));
check('migration creates program_assignments', /create table if not exists public\.program_assignments/i.test(mig));
check('unique class+program', /unique\s*\(\s*class_id\s*,\s*program_id\s*\)/i.test(mig));
check('RLS references class_students enrollment', /class_students/i.test(mig) && /row level security/i.test(mig));
check('sections exposes assignProgram', /assignProgram/.test(read('public/js/sections.js')));
check('teacher page exists', fs.existsSync(path.join(ROOT, 'public', 'teacherPrograms.html')));
check('emulator merges class programs', /From your class|program_assignments|myAssignments/i.test(read('public/js/8086-emulator.js')));
if (failures) { console.log('FAILURES: ' + failures); process.exit(1); }
console.log('All program-library checks passed.');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: FAIL (migration missing, teacher page missing, `assignProgram` missing) with non-zero exit.

- [ ] **Step 3: Write minimal migration (idempotent, mirrors 020)**

```sql
-- 036_program_library.sql — run once in Supabase SQL editor. Safe to re-run.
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
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'set_timestamp_sample_programs') then
    create trigger set_timestamp_sample_programs before update on public.sample_programs
    for each row execute function trigger_set_timestamp();
  end if;
exception when others then null; end $$;
alter table public.sample_programs enable row level security;
alter table public.program_assignments enable row level security;
drop policy if exists "sp_select" on public.sample_programs;
create policy "sp_select" on public.sample_programs for select to authenticated
  using (status = 'published' or created_by = auth.uid() or public.is_admin_role());
drop policy if exists "sp_write_teacher" on public.sample_programs;
create policy "sp_write_teacher" on public.sample_programs for all to authenticated
  using (created_by = auth.uid() or public.is_admin_role())
  with check (created_by = auth.uid() or public.is_admin_role());
drop policy if exists "pa_select" on public.program_assignments;
create policy "pa_select" on public.program_assignments for select to authenticated
  using (public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = program_assignments.class_id and c.professor_id = auth.uid())
    or exists (select 1 from public.class_students cs where cs.class_id = program_assignments.class_id and cs.student_id = auth.uid()));
drop policy if exists "pa_write_teacher" on public.program_assignments;
create policy "pa_write_teacher" on public.program_assignments for all to authenticated
  using (public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = program_assignments.class_id and c.professor_id = auth.uid()))
  with check (public.is_admin_role()
    or exists (select 1 from public.classes c where c.id = program_assignments.class_id and c.professor_id = auth.uid()));
```

Also add to `package.json` scripts: `"test:programs": "node scripts/emu-conformance/program-library-spec.cjs"`.

- [ ] **Step 4: Run test to verify migration checks now pass (other checks still fail — expected)**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: first 4 checks PASS, remaining FAIL. Do not force all-green yet.

- [ ] **Step 5: Commit**

```bash
git add scripts/migrations/036_program_library.sql scripts/emu-conformance/program-library-spec.cjs package.json
git commit -m "feat(programs): migration 036 + library spec skeleton"
```

---

### Task 2: `sections.js` — assign + fetch programs

**Files:**
- Modify: `public/js/sections.js:220-230,262-351,385-459`

**Interfaces:**
- Consumes: Supabase tables `program_assignments`, `sample_programs`.
- Produces: `AssemblyLabSections.assignProgram(classId, uid, programId) -> Promise<void>`; `myAssignments(uid)` and `myAssignmentsForClass(uid, classId)` return shapes extended with `programs: []`, `programLinks: []`.

- [ ] **Step 1: Write the failing test (extend spec with sections assertions)**

Add to `program-library-spec.cjs` before the final exit block:

```javascript
const sec = read('public/js/sections.js');
check('sections assignProgram upserts class+program', /assignProgram/.test(sec) && /program_assignments/.test(sec) && /onConflict/.test(sec));
check('myAssignments fetches programs', /sample_programs/.test(sec) && /programLinks/.test(sec));
check('unassign cache clears program detail', /myAssignments:/.test(sec) && /classDetail:/.test(sec));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: FAIL on the three new checks.

- [ ] **Step 3: Write minimal implementation in `sections.js`**

```javascript
async function assignProgram(classId, uid, programId) {
  await assertClassPostable(classId);
  const { error } = await sb().from('program_assignments').upsert(
    { class_id: classId, program_id: programId, created_by: uid },
    { onConflict: 'class_id,program_id' });
  if (error) throw error;
  try { invalidateAssignCache(uid); sessionStorage.removeItem('classDetail:' + String(classId)); } catch (e) {}
}
```

In `myAssignments` after the quiz fetch block, add:

```javascript
const { data: pa } = await sb().from('program_assignments').select('*').in('class_id', classIds);
const programIds = [...new Set((pa || []).map(x => x.program_id).filter(Boolean))];
let programs = [];
if (programIds.length) {
  const { data } = await sb().from('sample_programs').select('id,title,description,difficulty,status,created_by').in('id', programIds).eq('status', 'published');
  programs = data || [];
}
// include in result: { classes, profMap, lessons, series, quizzes, programs, lessonLinks: la||[], quizLinks: qa||[], programLinks: pa||[] }
```

Mirror the same in `myAssignmentsForClass` (single-class `eq('class_id', classId)` queries). Wrap `assignProgram` with the same archived-class guard as `assignQuizWrap` and export it in `global.AssemblyLabSections`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: sections checks PASS; teacher/emulator checks still FAIL.

- [ ] **Step 5: Commit**

```bash
git add public/js/sections.js scripts/emu-conformance/program-library-spec.cjs
git commit -m "feat(programs): sections assign + fetch programs"
```

---

### Task 3: Teacher page shell `teacherPrograms.html`

**Files:**
- Create: `public/teacherPrograms.html`
- Modify: `public/js/shared-sidebar.js:181-189`

**Interfaces:**
- Consumes: `css/dashboard.css`, `css/shared-sidebar.css`, `js/shared-sidebar.js`, `js/sections.js`.
- Produces: Page at `public/teacherPrograms.html` with `#programList`, `#programSearch`, `#programTabs`, `#newProgramBtn`, sidebar page key `programs`.

- [ ] **Step 1: Write the failing test**

Add to spec:

```javascript
const tp = read('public/teacherPrograms.html');
check('teacher page has list + search + tabs', /id="programList"/.test(tp) && /id="programSearch"/.test(tp) && /data-tab/.test(tp));
check('teacher page loads teacher-programs.js', /teacher-programs\.js/.test(tp));
check('sidebar has Programs link', /teacherPrograms\.html/.test(read('public/js/shared-sidebar.js')));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: FAIL on the three new checks.

- [ ] **Step 3: Write minimal page (copy `teacherLesson.html` head/sidebar/main, strip to programs)**

Structure: same `<head>` (dashboard.css + shared-sidebar.css + Font Awesome + Jakarta/Mono fonts + sidebar preload), `<body class="dashboard student-theme professor-theme" data-role="professor">`, `#sharedSidebarMount data-active-page="programs"`, `main.student-main` with `.page-header` (h1 "Program Library" + `#programCount` badge + `#newProgramBtn`), `.lesson-toolbar` with `#programSearch` input + difficulty `#programFilter` select, `section.tabbed-manager-card` with `.tab-bar` buttons `data-tab="all|published|drafts|archived"` and `#programList` grid, plus `#programModal` (title/description/difficulty/code textarea/CodeMirror host `#programCodeEditor`/error `#programCodeErrors`/save `#programSaveDraft` + `#programSavePublished`) and `#programAssignModal` (class checkbox list `#programClassList`). Scripts: `vendor/supabase-2.110.3.min.js`, `supabase-config.min.js`, `js/sections.js`, `js/shared-sidebar.js`, `js/teacher-programs.js`. Sidebar edit: insert `{ href: "teacherPrograms.html", label: "Programs", icon: "fa-code", page: "programs" }` after the Quiz entry in the professor links array only.

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: teacher page + sidebar checks PASS.

- [ ] **Step 5: Commit**

```bash
git add public/teacherPrograms.html public/js/shared-sidebar.js scripts/emu-conformance/program-library-spec.cjs
git commit -m "feat(programs): teacher programs page shell + sidebar"
```

---

### Task 4: `teacher-programs.js` CRUD + validation + assign

**Files:**
- Create: `public/js/teacher-programs.js`

**Interfaces:**
- Consumes: `window.supabase`, `AssemblyLabSections.myClasses/assignProgram/unassign`, global `validateAssemblySyntax(code) -> [{line,message}]` (defined in `emulator.html`; guard with `typeof validateAssemblySyntax === 'function'` and fall back to non-empty check).
- Produces: Renders `#programList`, exposes `window.TeacherPrograms = { load, saveProgram, removeProgram, openAssign }` for the spec probe.

- [ ] **Step 1: Write the failing test**

Add to spec:

```javascript
const tj = read('public/js/teacher-programs.js');
check('validates title/code limits', /120/.test(tj) && /20000/.test(tj) && /validateAssemblySyntax/.test(tj));
check('CRUD uses sample_programs', /from\(['"]sample_programs['"]\)/.test(tj) && /\.insert/.test(tj) && /\.update/.test(tj) && /\.delete/.test(tj));
check('assign uses assignProgram', /assignProgram/.test(tj));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: FAIL (file missing).

- [ ] **Step 3: Write minimal implementation**

Required behaviors in `teacher-programs.js` (IIFE, `state = { user, programs: [], assigns: [], filter, tab }`):
1. `load()`: session user → `supabase.from('sample_programs').select('*').eq('created_by', uid).order('updated_at',{ascending:false}).limit(100)`; fetch teacher classes via `AssemblyLabSections.myClasses(uid)`; fetch `program_assignments` for own programs to render assign badges; render cards with difficulty chip + status pill + assign tags + Edit/Assign/Archive/Delete buttons; wire search/filter/tabs/select-mode exactly like `teacher-lesson-home.js` simplified (no series logic).
2. `saveProgram({title, description, difficulty, code, status})`: trim; throw on title empty/>120, description >2000, code empty/>20000, difficulty not in set; run `validateAssemblySyntax` when available and throw joined messages; `insert` (new) or `update` (edit) with `created_by: uid`; on RLS error show `#programModalError`.
3. `removeProgram(id)`: confirm → `delete().eq('id', id)` (assignments cascade via FK).
4. `openAssign(programId)`: list classes with checked state from existing `program_assignments`; on toggle call `AssemblyLabSections.assignProgram(classId, uid, programId)` or `AssemblyLabSections.unassign('program_assignments', assignId)`; invalidate caches.
5. CodeMirror: if `window.CodeMirror` present, attach to `#programCodeEditor` with `mode:'text/x-gas'`, sync back to hidden textarea on save.

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: teacher-programs checks PASS.

- [ ] **Step 5: Commit**

```bash
git add public/js/teacher-programs.js scripts/emu-conformance/program-library-spec.cjs public/teacherPrograms.html
git commit -m "feat(programs): teacher CRUD + assign wiring"
```

---

### Task 5: Student library rails (my-class + class view)

**Files:**
- Modify: `public/js/my-class.js:75-100`, `public/my-class.html`
- Modify: `public/js/student-class-view.js`, `public/student-class-view.html`

**Interfaces:**
- Consumes: `AssemblyLabSections.myAssignments` result `{ programs, programLinks, profMap, classes }`.
- Produces: Per-class program counts + cards with Preview modal and `Load in emulator` link `emulator.html?program=<id>`.

- [ ] **Step 1: Write the failing test**

Add to spec:

```javascript
check('my-class renders programs', /program/i.test(read('public/js/my-class.js')) && /emulator\.html\?program=/.test(read('public/js/my-class.js')));
check('class view renders programs', /emulator\.html\?program=/.test(read('public/js/student-class-view.js')));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: FAIL on both.

- [ ] **Step 3: Write minimal implementation**

`my-class.js`: extend `classCountChip(nLessons, nQuizzes, nPrograms)` to append `• N programs`; in `render()`, read `state.data.programs` + `programLinks`, group by `class_id` via links, render under each class row a `programs-rail` div with up to 4 cards (title + difficulty chip + `Load` anchor). Empty: `<p class="assign-none">No sample programs yet.</p>`. Extend `matchesSearch` to include program titles.
`student-class-view.js`: new section `#classPrograms` after lessons list; each card shows teacher name from `profMap`, description clamp, mono Preview `<details>` with escaped code, and primary button `Load in emulator`. Leave-class flow unchanged (cache invalidation from Task 2 hides programs).

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: student checks PASS.

- [ ] **Step 5: Commit**

```bash
git add public/js/my-class.js public/my-class.html public/js/student-class-view.js public/student-class-view.html scripts/emu-conformance/program-library-spec.cjs
git commit -m "feat(programs): student library rails + load links"
```

---

### Task 6: Emulator merge + `?program=` deep-link

**Files:**
- Modify: `public/js/8086-emulator.js:3650-3675`
- Modify: `public/emulator.html:2771-2796`

**Interfaces:**
- Consumes: `AssemblyLabSections.myAssignments`, `sample_programs` row, existing `setEditorValue(code)` / `cmEditor.setValue`.
- Produces: `populateExamplesTab()` renders class group first; `loadClassProgram(elOrId)` fetches one row with RLS; `?program=<uuid>` auto-loads on boot.

- [ ] **Step 1: Write the failing test**

Add to spec:

```javascript
const emu = read('public/js/8086-emulator.js');
check('emulator has class group + deep link', /From your class/.test(emu) && /\?program=|URLSearchParams/.test(emu) && /loadClassProgram|sample_programs/.test(emu));
check('hardcoded samples kept as fallback', /generateSamplePrograms/.test(emu));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: FAIL on class-group check.

- [ ] **Step 3: Write minimal implementation**

In `populateExamplesTab()`: keep existing `samples` render; before it, `if (window.supabase && window.AssemblyLabSections)` then `getSession` → `myAssignments(uid)` → `programs` → prepend `<div class="example-group-label">From your class (N)</div>` + buttons with `data-program-id`, `onclick="loadClassProgram(this)"`, hidden textarea with escaped code OR fetch-on-click by id (prefer fetch-on-click to avoid dumping all code into DOM). Add `emulator.html` container `<div id="class-example-list"></div>` above `#example-list`.
Deep link: on `DOMContentLoaded`, parse `new URLSearchParams(location.search).get('program')`; if uuid-like, `supabase.from('sample_programs').select('id,title,code').eq('id', v).maybeSingle()`; on data call `setEditorValue(data.code)` + `logLine('loaded ' + title + ' from your class.', 'ok')`; on error/empty show `logLine('program unavailable — check your class enrollment.', 'err')` and keep scaffold. Escape titles with existing `esc()` helper; never inject raw code as HTML.

- [ ] **Step 4: Run test to verify it passes**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: ALL checks PASS.

- [ ] **Step 5: Commit**

```bash
git add public/js/8086-emulator.js public/emulator.html scripts/emu-conformance/program-library-spec.cjs
git commit -m "feat(programs): emulator class merge + deep link"
```

---

### Task 7: Full verification + docs touch-up

**Files:**
- Modify: `scripts/emu-conformance/program-library-spec.cjs` (final strictness), `docs/` only if a claim changed.

**Interfaces:**
- Consumes: All tasks above.
- Produces: `npm run test:programs` green; manual class-scoping proof.

- [ ] **Step 1: Harden the spec (no new behavior)**

Add final assertions: migration has `is_active` + `difficulty` columns; teacher page has `#programModalError` + `#programClassList`; emulator escapes titles (`esc(` or `textContent`). Run once to confirm they pass against Tasks 1-6 code; fix code (not spec) if any fail.

- [ ] **Step 2: Run full suite**

Run: `node scripts/emu-conformance/program-library-spec.cjs`
Expected: `All program-library checks passed.` exit 0.
Run: `node scripts/emu-conformance/run.cjs` (existing emulator conformance, ensures no assembler regression).
Expected: PASS (or pre-existing skips only).

- [ ] **Step 3: Manual proof (record outcome in commit message)**

Teacher creates program → assigns Class A only → student A sees it in class view + emulator examples + `?program=` loads → student B direct URL denied → unassign hides → archive hides. Paste checklist result into the commit body.

- [ ] **Step 4: Commit**

```bash
git add scripts/emu-conformance/program-library-spec.cjs
git commit -m "test(programs): harden spec + verify suite green" -m "Manual: A sees / B denied / unassign hides / archive hides"
```
