// scripts/emu-conformance/assign-dedup-spec.cjs — three bug-fix contracts:
//  1. Once-only assigns: lesson_assignments has no DB unique constraint, so
//     sections.js assignLesson must check for a live (non-archived) row and
//     return { duplicate: true } instead of inserting a second one. Every
//     assign path must route through AssemblyLabSections.assignLesson (no raw
//     lesson_assignments inserts bypassing the guard) and report duplicates.
//  2. Posted-tab titles: professor-sections.js must self-heal missing posted
//     titles (defined AND invoked from the assigned-rows render) so rows never
//     show the bare fallback kind ("Lesson") instead of the real title.
//  3. Role-aware notification links: notifications.js must rewrite assignment
//     notifications to the teacher-side class detail when the active workspace
//     is the professor workspace (same account can be both roles).
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

// ── 1. Duplicate assigns ────────────────────────────────────────────────
const sectionsJs = read('public/js/sections.js');
check('sections defines findActiveLessonAssign', /function\s+findActiveLessonAssign\s*\(/.test(sectionsJs));
const finderMatch = sectionsJs.match(/async function findActiveLessonAssign\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/);
const finder = finderMatch ? finderMatch[0] : '';
check('finder filters non-archived rows', /\.eq\(\s*['"]is_archived['"]\s*,\s*false\s*\)/.test(finder), finder ? 'finder found' : 'finder body not found');
check('finder falls back on pre-023 DBs without is_archived', /column|schema cache/i.test(finder));
const assignLessonMatch = sectionsJs.match(/async function assignLesson\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/);
const assignLesson = assignLessonMatch ? assignLessonMatch[0] : '';
check('assignLesson checks before insert', /findActiveLessonAssign\(/.test(assignLesson), assignLesson ? 'assignLesson found' : 'assignLesson body not found');
check('assignLesson returns duplicate:true on live row', /duplicate:\s*true/.test(assignLesson));
check('assignLesson returns duplicate:false on fresh insert', /duplicate:\s*false/.test(assignLesson));
check('wrapper exports assignLesson (cache-invalidation wrap)', /assignLesson:\s*assignLessonWrap/.test(sectionsJs));
check('quiz/program assigns upsert on unique keys', /onConflict:\s*['"]class_id,quiz_id['"]/.test(sectionsJs) && /onConflict:\s*['"]class_id,program_id['"]/.test(sectionsJs));

// Callers route through the wrapper (no raw insert bypassing the guard).
const lessonCreate = read('public/teacherLesson-create.html');
check('lesson-create uses wrapper assignLesson', /AssemblyLabSections\.assignLesson\(/.test(lessonCreate));
check('lesson-create loads sections.js (wrapper available)', /src=["']js\/sections\.js/.test(lessonCreate));
check('lesson-create has no raw lesson_assignments insert', !/from\(\s*['"]lesson_assignments['"]\s*\)\s*\.\s*insert/.test(lessonCreate));
check('lesson-create counts duplicate results', /assigned\s*&&\s*assigned\.duplicate/.test(lessonCreate));
check('lesson-create reports already-posted when all dupes', /Already posted to this class\./.test(lessonCreate));

const seriesBuild = read('public/teacherSeries-build.html');
check('series-build uses wrapper assignLesson', /AssemblyLabSections\.assignLesson\(/.test(seriesBuild));
check('series-build has no raw lesson_assignments insert', !/from\(\s*['"]lesson_assignments['"]\s*\)\s*\.\s*insert/.test(seriesBuild));
check('series-build counts duplicate results', /res\s*&&\s*res\.duplicate/.test(seriesBuild));
check('series-build reports already-posted when all dupes', /Already posted to this class\./.test(seriesBuild));

const sectionsPage = read('public/js/professor-sections.js');
check('sections page pre-checks posted keys', /Already posted to this class\./.test(sectionsPage));
check('sections page handles duplicate result too', /lessonRes\s*&&\s*lessonRes\.duplicate/.test(sectionsPage));
// ── 2. Posted-tab title self-heal ───────────────────────────────────────
check('professor-sections defines healMissingPostedTitles', /function\s+healMissingPostedTitles\s*\(/.test(sectionsPage));
const healIdx = sectionsPage.indexOf('function healMissingPostedTitles(');
const healCallIdx = sectionsPage.indexOf('healMissingPostedTitles();', healIdx + 1);
check('healMissingPostedTitles is invoked after render', healIdx !== -1 && healCallIdx !== -1);
check('heal guards against retry loops (single-flight key)', /_titleHealKey/.test(sectionsPage));
check('heal retries each unresolved title exactly once',
  /const todo = gaps\.filter\(u => !healed\[u\.key\]\)/.test(sectionsPage));
check('posted rows fall back to kind only when title missing', /names\[\s*postedKey\([^)]*\)\s*\]\s*\|\|\s*['"]Lesson['"]/.test(sectionsPage));
// Titles are deliberately NOT kept in the 60s detail cache: a cached title can
// outlive a rename, so titles are fetched for the posted ids before every paint
// and the render self-heals if that fetch is skipped or fails. The fast path
// therefore cannot show a stale or missing title.
check('posted titles are fetched fresh before the first paint',
  /async function fetchTitlesForPosted\s*\(/.test(sectionsPage)
  && /await fetchTitlesForPosted\(\)\.catch\(\(\)=>\{\}\);\s*\r?\n\s*renderDetail\(\);/.test(sectionsPage));
check('detail cache stores assignments only, never stale titles',
  !/lessons:\s*state\.lessons\.slice/.test(sectionsPage) && !/quizzes:\s*state\.quizzes\.slice/.test(sectionsPage));

// ── 3. Role-aware notification rewrite ──────────────────────────────────
const notifJs = read('public/js/notifications.js');
check('notifications defines ASSIGN_NOTIF_TYPES', /ASSIGN_NOTIF_TYPES\s*=\s*\[\s*['"]new_lesson['"]/.test(notifJs));
check('notifications defines teacherClassHref', /function\s+teacherClassHref\s*\(/.test(notifJs));
const hrefMatch = notifJs.match(/function teacherClassHref\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/);
const hrefFn = hrefMatch ? hrefMatch[0] : '';
check('rewrite guards on professor workspace', /assemblyLabActiveWorkspace/.test(hrefFn) && /professor/.test(hrefFn), hrefFn ? 'href fn found' : 'href fn not found');
check('rewrite targets teacher-side class detail', /class-detail\.html\?classId=/.test(hrefFn));
check('rewrite requires class_id', /n\.class_id/.test(hrefFn));
check('rewrite applied to item.href before click', /item\.href\s*=\s*teacherClassHref\(\s*n\s*\)\s*\|\|\s*n\.link/.test(notifJs));
check('click handler navigates via item.href (rewritten)', /var href = item\.href;/.test(notifJs) && /window\.location\.href = href;/.test(notifJs));
check('notifications fetch includes class_id (select *)', /\.select\(\s*['"]\*['"]\s*\)/.test(notifJs));
check('mark-read still happens before navigate', /markRead\(\s*n\.id\s*\)\.then\(\s*go\s*,\s*go\s*\)/.test(notifJs));

if (failures) { console.log('FAILURES: ' + failures); process.exit(1); }
console.log('All assign-dedup checks passed.');
