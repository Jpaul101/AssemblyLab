# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are both students and teachers, confirmed:

- **Students (primary learners):** undergraduates in introductory computer-architecture / microprocessor coursework. Situation: assigned lessons and quizzes in a class. Job: write 8086 programs in the editor, step through execution to see registers/flags/memory, complete lessons and timed quizzes, review past results.
- **Teachers / Professors:** create and publish lessons and quizzes to a class, monitor per-student progress and answers. Situation: managing a course section via dashboards and Admin Command Desk flows.
- **Course administrators:** maintain rosters and accounts, import registrar CSVs, approve teacher-role requests, review governance/analytics. Secondary but required for access provisioning.

## Product Purpose

AssemblyLab is an interactive learning environment for introductory computer architecture and 8086 assembly programming that combines a program editor, execution visualizer, lesson library, assessments, and teacher administration tools.

It exists to make the machine stop being a black box for microprocessor coursework: learners see the exact registers, flags, and memory writes each instruction touches.

Success means students can write, step through, and understand 8086 programs in the browser, and instructors can assign content and track understanding without separate tooling.

## Positioning

In-browser 8086 editor with step-by-step register/flag/memory visualization tied directly to lessons and quizzes — not a standalone emulator.

A generic emulator (e.g. emu8086, MARS-style tools) executes code; AssemblyLab teaches with it: single-step execution, plain-language assembler errors, curated sample programs, guided lessons, auto-marked quizzes, and class progress in one workspace.

## Operating Context

- Institutional coursework use: accounts are provisioned by an administrator from registrar data; no public sign-up. Emulator pages are usable without an account for trial.
- Workflows: admin imports students → credentials emailed → student logs in → role-based redirect (`student-home.html`, `professor-dashboard.html`, `admin-dashboard.html`; pending teachers use `student-home.html` with status in `profile.html`) → assigned lessons/quizzes → results history.
- Teacher-role elevation: `teacher_pending` role while awaiting admin decision via `/api/decide-teacher` and `/api/request-teacher-role`.
- Environments: browser-only, works on phones; static frontend in `public/` served by Express (`backend/server.js`) on port 3000; networked features rely on Supabase Auth + Postgres (`user_profiles`, `classes`, `class_students`).
- Rituals: class sections, published lessons/quizzes per class, timed quiz attempts with review.

## Capabilities and Constraints

Confirmed functionality (six modules from `chapter1.md`, preserved):

A. Registration and Verification: Supabase Auth + `user_profiles` (role, approved, account_status), email verification / auto-confirm on import, password recovery.
B. Program Editor and Execution: 8086 editor with run/step/reset, visualizes CPU registers, flags, memory states.
C. Program Library: sample programs loadable into the editor (e.g. basic-arithmetic.asm demo in `landingPage.html`).
D. Learning Module: lessons on binary arithmetic, logic gates, memory organization, instruction semantics with inline examples.
E. Assessment Module: timed auto-marked quizzes, immediate feedback/scores, `pastResults.html` review.
F. Admin Command Desk: roster import (`/api/import-students`), teacher approvals, governance/analytics (`/api/admin-governance`, `/api/admin-analytics`).

Technical constraints:

- Frontend: static HTML/CSS/JS in `public/` (entry `landingPage.html`, `emulator.html`, `simulator.html`); dev command `node backend/server.js`.
- Emulator scope: pedagogical JavaScript 8086 simulator, not cycle-accurate. Intel 8086 16-bit, emu8086-compatible syntax. Registers AX BX CX DX SI DI SP BP; flags ZF CF SF OF PF DF; 256-byte demo memory in current engine.
- Backend: optional Express local/node layer for account management and persistence; Supabase service role required via `.env` (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`). Offline demo possible with static files.
- Auth constraint: public registration disabled by design; only registrar-imported users can log in. Minimal personal data; prefer identifiers and hashed credentials.
- Terminology: student, professor/teacher, teacher_pending, admin; approved/rejected; classes, sections.

Explicitly undecided: production deploy target, grading/LMS integration requirements.

## Brand Commitments

- Name: AssemblyLab. Institutional teaching-workspace voice: plain-language, coursework-oriented.
- Assets: `public/assets/images/assemblylab-logo.png`, favicons `favicon.ico` / `favicon-16.png` / `favicon-32.png` / `favicon-180.png`.
- Identity constraint from product: “Accounts are provisioned by your institution” — no public sign-up form; emulator free to try without account.
- No binding visual direction recorded during init.

## Evidence on Hand

- Product definition: `chapter1.md` (goals, six modules, stakeholders).
- Live marketing/product copy: `public/landingPage.html` (hero, features, how-access-works, emulator spec table).
- Emulator engines: `backend/emulator.js` (browser demo engine), `backend/server.js` `/run` (minimal MOV/ADD/INPUT/PRINT prototype — not the full 8086 engine).
- Auth/content integration: `public/js/auth.js`, `public/supabase-config.js`, `public/login.html`, `public/register.html`, `docs/FRONTEND_SETUP.md`, `docs/MIGRATION_GUIDE.md`, `docs/firestore_to_postgres_mapping.md`.
- APIs: `api/import-students.js`, `api/decide-teacher.js`, `api/request-teacher-role.js`, `api/admin-governance.js`, `api/admin-analytics.js`.
- Absences future work must not fabricate: no real testimonials, case studies, benchmarks, pricing, or licensing claims on hand.

## Product Principles

1. Show machine state for every instruction — understanding comes from seeing registers, flags, and memory change.
2. Coursework integration over standalone tooling — editor, lessons, quizzes, and progress belong together.
3. Gated institutional access preserves class integrity — provisioned accounts, verified roles, minimal data.
4. Pedagogical clarity over fidelity — explain errors in plain language; simulate to teach, not to emulate cycle-accurately.
5. Nothing to install — runs in the browser on any device so a lesson can start in seconds.
