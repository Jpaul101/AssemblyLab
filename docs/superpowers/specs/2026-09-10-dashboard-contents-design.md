# Dashboard Contents Redesign — AssemblyLab

**Date:** 2026-09-10 (revised same day per LMS research: resume/to-do/grades + detect/act)
**Status:** Approved (Option A', auto-graded constraint) + research revision below
**Scope:** `public/student-dashboard.html`, `public/professor-dashboard.html`, `public/admin-dashboard.html`, `public/js/dashboard.js`, `public/css/dashboard.css`, `public/css/admin-dashboard.css`, `public/js/admin-analytics.js` (deferred)

## Decision

Remove all panels that don't serve the single job of each role. Quizzes are auto-graded, so the entire professor `Needs review / pending_review` queue and its JS power-loop is deleted.

## Principle

Dashboard = launch pad, not report. Hubs already do reporting. Keep hero + one primary stream + one compact secondary strip. Everything else is a text link to its hub.

## Student — 3 blocks

1. **Hero** (`student-dashboard.html:56-67`) — welcome + subtitle + Section•Prof meta (shown only when joined; otherwise pill "Join your first lesson"). Keep `eyebrow`, `welcomeName`, `welcomeLine`, `mySectionLabel`, `myProfLabel`, `heroPill`. Delete hidden `sectionFeedLessons/Quizzes` divs. Kbd hint `/ g l g r` kept (was `studentKbdHint`).
2. **Continue learning** (`dashboard.js:1402-1407`) — featured full-width card with icon, title, progress bar, Resume/Review CTA → `lesson-take.html?lessonId=`. This is the job. Empty state: "Start your first lesson → Browse lessons".
3. **Up next** — single 3-row list that replaces both `Activity feed` (`studentLatestWork`, `dashboard.js:1413-1429`) and `Next steps` (`studentNextSteps`, `dashboard.js:1431-1436`) + deletes `dashboard-metric-grid` (`stat1/2/3`). Merged feed: newest quiz attempt (with `dashboardScoreValueHtml` color), next lesson/Event, emulator practice link. Empty state: "Start a lesson or quiz to see activity here."
4. **Removed from dashboard:** `dashboard-metric-grid` (3 metric cards `stat1Card/stat2Card/stat3Card`), `joinClassWrap` (`joinClassInput/BTN/Feedback/Help/Toast`, `student-dashboard.html:102-109`). Join class lives only on `my-class.html` / `student-class-view.html` + `sections.js`. Keep `studentKbdHint` for `/` until Join is fully off-dashboard, then hint can drop.

Data: `loadStudentStats` (`dashboard.js:1444-1472`) keeps `lesson_progress` + `quiz_attempts` fetch but drops the stat-card aria/label sync for `stat*Card`. `renderStudentDashboard` computes counts only for the merged `Up next` list and hero pill text.

## Professor — 3 blocks (no queue)

1. **Hero** (`professor-dashboard.html:54-63`) — "Professor workspace" + welcome + subtitle. Publish CTA (`teacherQuiz-create.html`) hidden when `published.length > 0` (empty-state only).
2. **At-a-glance strip** — replaces `professor-metric-grid` 3 cards (`dashboard.js:1482-1487`). Two values only: Published assessments (link → `teacherQuiz.html`) + Submissions received (with class average `average`). Delete `stat3` (Needs review) + its hint. Strip is a 2-col grid, not 3 cards.
3. **Recent submissions** — single list (`professorRecentActivity`, `dashboard.js:1511-1516`) 4 rows. Delete entire **Workflow priorities** featured panel (`professor-dashboard.html:72-78` — `professorPriorities`, `priorityBulkBar`, `priorityUndoBar`, `priorityKbdHint`) + disclosure `recentAssessmentsDisclosure` (`professor-dashboard.html:91-97`). Keep `recentSubmissionsDisclosure` as plain panel (not `<details>` collapsed) or keep as disclosure if user prefers both collapsed. Delete Quick actions 4 cards (`professor-dashboard.html:80-88`). Result: hero + strip + 1 list.
4. **Deleted JS/CSS:** `__professorPriorityCache/__professorUndoState/__professorUndoTimer`, `getProfessorPriorityRows`, `getProfessorSelectedIds`, `updatePriorityKbdHint`, `updatePriorityBulkBar`, `enhanceProfessorPriorities`, `openPriorityRow`, `focusPriorityRow`, `captureProfessorScrollAnchor`, `restoreProfessorScrollAnchor`, `reselectProfessorRows`, `restoreProfessorRowsLocally`, `showProfessorOfflineBar`, `markPriorityReviewed`, `persistPriorityReviewed`, `showPriorityUndo`, `restorePriorityUndo`, gaps in `bindDashboardKeys` j/k/e/Space/Enter for priority rows, `dashboardSetBusy`/`clearDisclosureCount` for `recentAssessmentsCount` where unused, and `renderProfessorLoadFailure` priority branch. CSS `dashboard.css:1748-1757` (`priority-bulk-bar`, `.priority-row`). Keep generic `dashboard-error` styles.

Empty states: prioritize publishing (`"Publish a quiz, share the code, submissions land here."` when `quizzes.length === 0`) else `"No submissions yet."`

## Admin — Overview trimmed to governance

**Overview tab** (`admin-dashboard.html:179-342`):
- KPIs: keep `pendingCount`, `approvedCount`, `studentCount` (`182-219`). Delete `onlineCount` card (`221-232`) + live dot.
- Delete `analytics-grid` first row: `activityCard` Quiz Activity `238-261` (chart + range-switch + delta).
- Keep `recentRequestsCard` `266-285` (5 rows) as the only secondary panel.
- Delete `more-analytics` toggle `288-294` + hidden panel `294-341`: `approvalFunnelCard` `296-308`, `topStudentsCard` `310-320`, `topQuizzesCard` `322-338`. Move any needed analytics to future dedicated `/analytics` if re-requested; no data fetched from dashboard.
- Keep greeting `welcome-head`, keep tab shells for Teachers / Users / Activity Log. Overview is now 3 KPI cards + 1 table.

JS: `admin-analytics.js` chart + funnel renderers become no-ops when their mount elements absent; guard against missing `activityChart/topQuizzesChart/funnelSteps` gracefully. No breaking change to `admin.js` governance (import, directory, audit).

## Files touched

- `public/student-dashboard.html` — remove metric grid, replace two panels with Up Next, remove joinClassWrap, keep continue card.
- `public/professor-dashboard.html` — collapse 3 metrics to 2-strip, remove priorities featured panel, remove one disclosure + quick actions, make hero CTA empty-state only.
- `public/admin-dashboard.html` — remove Online Users KPI, Quiz Activity, Recent Requests stays, remove More analytics section incl. funnel/top students/top quizzes.
- `public/js/dashboard.js` — delete priority queue power loop (~650 lines), update `renderStudentDashboard` to merged feed, update `renderProfessorDashboard` to 2-value strip + single list, guard for missing DOM nodes.
- `public/css/dashboard.css` — remove priority styles, add strip + Up Next compact styles, keep dark-mode guards.
- `public/css/admin-dashboard.css` — remove wide chart + analytics grid overrides if any.
- `public/js/admin-analytics.js` — early-return guards when overview analytics mounts missing.

## Out of scope

- No new backend queries; only fewer fetches.
- Sidebar nav unchanged (`shared-sidebar.js`).
- No visual companion browser build — text spec sufficient.

## Verification

- Load `student-dashboard.html` logged-in as student (with & without progress/attempts): hero pill correct, Continue card shows Resume/Review or Browse, Up next shows 1-3 rows or empty state, no metrics, no join input, no console errors.
- Load `professor-dashboard.html` as professor (0 quizzes, 1+ quizzes, 0 submissions, 1+ submissions): hero CTA only on empty, strip shows Published/Submissions, Recent submissions list or empty states, no priorities queue/bulk/undo/kbd, no JS errors when `professorPriorities` missing.
- Load `admin-dashboard.html` as admin: Overview shows 3 KPIs + Recent Requests, no charts/analytics panels, no JS errors from missing `activityChart`.

## Rationale

Quizzes auto-graded ⇒ no manual review lane. Dashboards were reporting what hubs already report. Cutting metrics/disclosures/charts brings Scan → Act in under 5 seconds per role and matches PRODUCT.md "Coursework integration over standalone tooling" + DESIGN.md Signal Rarity.

## Revision — research-backed home contents (same day)

Evidence: Teachable/Canvas 2026/Schoology student patterns (resume, to-do/deadlines, grades+feedback, course context); Accelerate/Tutor LMS + ERIC teacher studies (at-risk detection, review queue, per-class progress, create path).

Student (`student-dashboard.html`, `dashboard.js` render/loadStudentDashboard):
- Hero trimmed (kbd hint removed); Section/Prof meta + status pill kept.
- **Due & upcoming** (`studentDueList`, NEW): assigned quizzes via `AssemblyLabSections.myAssignments` `dueAt` (unattempted, overdue first) + assigned lessons not completed; rows link to `quiz-take.html?quiz=` / `lesson-take.html?lessonId=`. Falls back to in-progress lessons when feed unavailable.
- **Recent grades** (`studentGradesList`, NEW): latest 3 attempts with `dashboardScoreValueHtml` colors → `pastResults.html`. Replaces merged `Up next` feed.
- Strip (counts) + Continue learning + Quick tiles kept.

Professor (`professor-dashboard.html`, `dashboard.js` render/loadProfessorDashboard):
- Hero CTAs always visible: New quiz (`teacherQuiz-create.html`) + New lesson (`teacherLesson-create.html`).
- **Who needs help** (`professorNeedsAttention`, NEW featured): quizzes 2+ attempts avg<70 → `teacherQuiz.html`; students 2+ attempts avg<60 → `class-activity.html`. Empty: on-track message.
- Recent submissions kept (4 rows).
- **Per-section snapshot** (`professorSectionsSnapshot`, NEW): classes taught (`classes` where `professor_id`), enrollment via `class_students`, submissions/avg via `quiz_assignments` map; rows → `class-detail.html?classId=`. Replaces Recent assessments duplicate + quick-action tiles (sidebar owns nav).

## Revision — Wayground-style browse layer (same day)

Reference: Wayground student join dashboard (join-code hero + hello card + Recent Activity card rail with covers + accuracy bars + template rails) and teacher create home (greeting + Create/Search/Upload tabs + resource type tiles). Adapted to Machine Room tokens only — navy machine covers, single Signal Blue, Jakarta + JetBrains Mono, 12/16/20px radii, Lift shadows, pills for status.

Student (`student-dashboard.html`, `dashboard.css` wg-*):
- Top split replaces dark hero: join-code card (`joinClassInput/joinClassBtn/joinClassFeedback/joinClassHelp/joinToast` — revives `section-feed.js` wiring) + navy hello card (`welcomeName`, `mySectionLabel`, `myProfLabel`, `heroPill` status, mono register strip decorative).
- **Recent activity rail** (`studentActivityRail`, NEW): horizontal scroll-snap cover cards; unattempted assigned first (Assigned pill + due line), then graded attempts (Graded pill + mono score + accuracy bar pass ≥70 green / ≥40 amber / else red + "% accuracy" label); class names resolved via `quizLinks`→`classes`. See-all → `pastResults.html`. No new fetches — reuses `attempts` + `assignments`.
- Due & upcoming, Recent grades, strip, Continue learning unchanged.

Professor (`professor-dashboard.html`):
- Hero becomes greeting band + create tabs (Create a quiz → `teacherQuiz-create.html`, Write a lesson → `teacherLesson-create.html`, Open emulator → `emulator.html`); white-active-tab pattern on the navy hero. No JS ids involved.
- **Resource type tiles** (`wg-types`, NEW): Assessment / Lesson / Sections / Emulator big cards with brand-hue icon blocks (blue, navy, wash slate, code void). Static links, no JS.
- Metrics + Needs attention + Recent submissions + Sections snapshot unchanged.
