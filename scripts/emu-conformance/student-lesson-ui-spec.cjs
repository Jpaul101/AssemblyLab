// scripts/emu-conformance/student-lesson-ui-spec.cjs — Node battery for the
// student lesson library (public/studentLesson.html + its hub controller).
//
// Pins three things, each from a real defect:
//
// 1. THE DOM CONTRACT — the hub controller addresses its elements by id.
// 2. ONE TABBED PANEL — the page used to stack three separate panels plus a
//    status dropdown that could contradict the panel you were looking at. It is
//    now one panel whose tabs ARE the status, so the dropdown is gone and the
//    inactive panels must actually hide (`display:grid` otherwise beats the
//    UA's `[hidden]` rule and every list renders at once).
// 3. LESSONS ONLY — quizzes belong to the Quiz page; they must not appear here.
//
// Static assertions, plus executed checks on the real grouping/roll-up logic.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
function argPath(flag) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? path.resolve(process.argv[i + 1]) : null;
}
const PAGE = argPath('--page') || path.join(ROOT, 'public', 'studentLesson.html');
const HUB_PATH = argPath('--hub') || path.join(ROOT, 'public', 'js', 'student-lesson-hub-supabase.js');
const html = fs.readFileSync(PAGE, 'utf8');
const hub = fs.readFileSync(HUB_PATH, 'utf8');
const teacher = fs.readFileSync(path.join(ROOT, 'public', 'teacherLesson.html'), 'utf8');

let failures = 0;
const pending = [];
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}
function hasId(id) { return new RegExp('id="' + id + '"').test(html); }
function extractFn(src, signature) {
  const s = src.indexOf(signature);
  if (s === -1) return '';
  const open = src.indexOf('{', s + signature.length - 1);
  if (open === -1) return '';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(s, i + 1); }
  }
  return '';
}

// ── 1. DOM contract ─────────────────────────────────────────────────────────
[
  'librarySearchInput', 'refreshLibraryBtn', 'assessmentLibraryEmpty',
  'libraryEmptyTitle', 'libraryEmptyDesc', 'emptyBrowseBtn',
  'libraryHeading',
  // One list + count per tab.
  'listNew', 'listRecent', 'listCompleted',
  'countNew', 'countRecent', 'countCompleted',
  'tabNew', 'tabRecent', 'tabCompleted'
].forEach(function (id) { check('hub id present: #' + id, hasId(id)); });

// Header is plain text by design: no header icon, no total-count pill.
// Per-tab counts carry the numbers; the hub controller guards the (now
// absent) badge element so older cached JS stays safe.
check('library header has no icon and no count pill',
  !hasId('libraryCountBadge') && !/<h2[^>]*>\s*<i/.test(html));

check('the status dropdown is gone (tabs are the status)',
  !hasId('libraryFilterSelect') && !/libraryFilterSelect/.test(hub));
check('the per-group panel shells are gone (one panel now)',
  !hasId('groupNew') && !hasId('groupRecent') && !hasId('groupCompleted'));
check('no orphaned styling for the old panels',
  !/\.library-groups\b/.test(html) && !/\.library-toolbar-panel\b/.test(html));
check('the bar still shows the way back to the hub and refresh',
  hasId('topBackToHubBtn') || hasId('refreshLibraryBtn'));

// ── 2. Tabs ─────────────────────────────────────────────────────────────────
check('the tabs live in one panel with the search box',
  /class="library-tabs"/.test(html) && /role="tablist"/.test(html));
check('there are exactly three tabs: Available / Recent / Completed',
  (html.match(/class="lib-tab/g) || []).length === 3
  && />\s*Available\s*</.test(html) && />\s*Recent\s*</.test(html) && />\s*Completed\s*</.test(html),
  (html.match(/class="lib-tab/g) || []).length + ' tab(s)');
check('the first tab is labelled "Available", not "New" / "New from your teacher"',
  !/New from your teacher/.test(html) && !/>\s*New\s*</.test(html));
check('each tab exposes role/aria-selected/aria-controls',
  (html.match(/role="tab"/g) || []).length === 3
  && (html.match(/aria-selected=/g) || []).length >= 3
  && /aria-controls="listNew"/.test(html) && /aria-controls="listRecent"/.test(html)
  && /aria-controls="listCompleted"/.test(html));
check('each list is a tabpanel bound to its tab',
  (html.match(/role="tabpanel"/g) || []).length === 3
  && /aria-labelledby="tabNew"/.test(html));

// The hidden attribute is the mechanism, so the rule that makes it win matters.
check('inactive rails actually hide despite their display:grid',
  /\.lesson-rail\[hidden\]\s*\{\s*display:\s*none/.test(html));
check('showActiveTab() is what toggles visibility',
  /function showActiveTab\(\)/.test(hub)
  && /list\.hidden = g\.key !== state\.activeTab/.test(hub));
check('clicking a tab sets the active tab',
  /setActiveTab\(tab\.getAttribute\("data-tab"\)\)/.test(hub)
  && /state\.activeTab = key/.test(hub));
check('an unknown tab key is ignored',
  /if \(key !== "new" && key !== "recent" && key !== "completed"\) return;/.test(hub));

// ── 3. Search ───────────────────────────────────────────────────────────────
check('search filters by title only (status is the tab)',
  /function filterItems\(items\)/.test(hub)
  && !/libraryFilterSelect/.test(hub));
check('search follows its results to the tab that has them',
  /if \(query && !filtered\[state\.activeTab\]\.length\)/.test(hub)
  && /state\.activeTab = firstWithResults\.key/.test(hub));
check('an empty tab while searching says "no matches", not "nothing posted"',
  // The copy alone is not enough: it must sit behind a live `if (query)` guard,
  // or disabling that branch would leave the misleading wording in place.
  /if \(query\) \{[\s\S]{0,400}Nothing here matches/.test(hub));
check('the empty tab copy names the tab',
  /No matches in/.test(hub) && /group\.label \|\| group\.key/.test(hub));

// ── 4. Lessons only: no quizzes on this page ────────────────────────────────
check('quizzes are not merged into the lesson library',
  !/postedQuizzes/.test(hub) && !/assignments\.quizzes/.test(hub));
check('no quiz destination helper remains',
  !/quizHref/.test(hub) && !/quiz-take\.html/.test(hub));
check('no quiz kind in the cover/meta tables',
  !/quiz:\s*"/.test(hub) && !/kind: "quiz"/.test(hub));

// ── 5. Rail behaviour ───────────────────────────────────────────────────────
check('the library is a wrapping grid, not a horizontal rail',
  /\.lesson-rail\s*\{[^}]*display:\s*grid/.test(html)
  && /\.lesson-rail\s*\{[^}]*grid-template-columns:\s*repeat\(5/.test(html)
  && !/\.lesson-rail\s*\{[^}]*overflow-x/.test(html));
check('the grid steps down on the same breakpoints as the teacher libraries',
  /max-width:\s*1500px\)\s*\{\s*\.lesson-rail\s*\{[^}]*repeat\(4/.test(html)
  && /max-width:\s*1200px\)\s*\{\s*\.lesson-rail\s*\{[^}]*repeat\(3/.test(html)
  && /max-width:\s*900px\)\s*\{\s*\.lesson-rail\s*\{[^}]*repeat\(2/.test(html)
  && /max-width:\s*640px\)\s*\{\s*\.lesson-rail\s*\{[^}]*grid-template-columns:\s*1fr/.test(html));
check('an empty rail drops the grid so the message spans the panel',
  /\.lesson-rail:has\(> \.dashboard-empty-state--panel\)\s*\{\s*display:\s*block/.test(html));
// Arrows were removed on request: the rails scroll natively, and the buttons
// were clutter the quiz page did not have either.
check('the rail arrow buttons are gone',
  !/rail-arrow-btn/.test(html) && !/rail-arrow-btn/.test(hub));
check('no orphaned arrow wiring remains',
  !/data-rail-active/.test(html));

// ── 6. Cards — link, no XP ──────────────────────────────────────────────────
check('the card is an anchor carrying its destination',
  /"<a class='library-card' href='" \+ item\.href/.test(hub));
check('the in-card action button is gone',
  !/continue-btn/.test(hub) && !/continue-btn/.test(html));
check('lesson and topic both resolve a destination',
  /function lessonHref/.test(hub) && /function seriesHref/.test(hub)
  && /href: lessonHref\(/.test(hub) && /href: seriesHref\(/.test(hub));

// ── 7. Roll-up + grouping, executed ─────────────────────────────────────────
const groupFnBody = extractFn(hub, 'function groupItems(');
const buildSrc = [
  extractFn(hub, 'function lessonHref('),
  extractFn(hub, 'function seriesHref('),
  extractFn(hub, 'function formatLastAccessed('),
  extractFn(hub, 'function trackedLesson('),
  extractFn(hub, 'function seriesItem('),
  extractFn(hub, 'function buildLibraryItems(')
].join('\n');

(function () {
  const sb = {};
  vm.createContext(sb);
  try { vm.runInContext(groupFnBody + '\nsandbox_group = groupItems;', sb); }
  catch (e) { check('groupItems runs in isolation', false, String(e.message).slice(0, 120)); return; }
  check('groupItems runs in isolation', typeof sb.sandbox_group === 'function');
  const fixtures = [
    { id: 'posted', tracked: false, title: 'Posted' },
    { id: 'postedTopic', kind: 'series', tracked: false, title: 'Topic' },
    { id: 'old', tracked: true, completed: false, lastAccessed: 100, title: 'Older' },
    { id: 'new', tracked: true, completed: false, lastAccessed: 900, title: 'Newer' },
    { id: 'doneOld', tracked: true, completed: true, lastAccessed: 50, title: 'Done old' },
    { id: 'doneNew', tracked: true, completed: true, lastAccessed: 800, title: 'Done new' }
  ];
  const g = sb.sandbox_group(fixtures);
  check('every item lands in exactly one group',
    g.new.length + g.recent.length + g.completed.length === fixtures.length);
  check('untracked posted items (lessons + topics) go to New',
    g.new.map(function (i) { return i.id; }).sort().join(',') === 'posted,postedTopic');
  check('opened-unfinished go to Recent, newest first',
    g.recent.map(function (i) { return i.id; }).join(',') === 'new,old');
  check('finished go to Completed, newest first',
    g.completed.map(function (i) { return i.id; }).join(',') === 'doneNew,doneOld');
})();

(function () {
  if (buildSrc.indexOf('function buildLibraryItems(') === -1) {
    check('buildLibraryItems extracted', false); return;
  }
  const sb = {};
  vm.createContext(sb);
  try { vm.runInContext(buildSrc + '\nsandbox_build = buildLibraryItems;', sb); }
  catch (e) { check('buildLibraryItems runs in isolation', false, String(e.message).slice(0, 120)); return; }
  const build = sb.sandbox_build;
  const assignments = {
    series: [{ id: 'S1', title: 'Computer Architecture' }, { id: 'S2', title: 'Empty topic' }],
    lessons: [
      { id: 'L1', title: 'Topic lesson one', series_id: 'S1' },
      { id: 'L2', title: 'Topic lesson two', series_id: 'S1' },
      { id: 'L9', title: 'Lone lesson', series_id: null }
    ],
    quizzes: [{ id: 'Q1', title: 'Untitled Quiz' }]
  };
  const progress = [
    { lesson_id: 'L1', progress_percent: 50, completed: false, last_accessed_at: '2026-09-13T10:00:00Z' },
    { lesson_id: 'L2', progress_percent: 100, completed: true, last_accessed_at: '2026-09-12T10:00:00Z' }
  ];
  const out = build(progress, assignments, { L1: 'S1', L2: 'S1' }).all;
  check('posted quizzes never become library items',
    !out.some(function (i) { return i.kind === 'quiz'; }),
    out.map(function (i) { return i.kind; }));
  check('lessons inside a posted topic are rolled into it, not listed separately',
    !out.some(function (i) { return i.kind === 'lesson' && (i.coverKey === 'L1' || i.coverKey === 'L2'); }));
  const topic = out.filter(function (i) { return i.coverKey === 'series:S1'; })[0];
  // A topic counts whole completed lessons, matching series-take.html. L1 (50%,
  // not complete) does not count; L2 (complete) does. Without a totals map the
  // denominator falls back to the opened lessons (2), so 1/2 = 50%.
  check('the topic counts completed lessons against the whole topic',
    topic && topic.tracked === true && topic.progressPercent === 50 && topic.completed === false,
    topic && { p: topic.progressPercent, c: topic.completed });
  // With the real topic size, the same completion is a smaller share.
  const withTotals = build(progress, assignments, { L1: 'S1', L2: 'S1' }, { S1: 4 }).all;
  const sizedTopic = withTotals.filter(function (i) { return i.coverKey === 'series:S1'; })[0];
  check('a topic uses its full lesson count when supplied',
    sizedTopic && sizedTopic.progressPercent === 25 && sizedTopic.completed === false,
    sizedTopic && { p: sizedTopic.progressPercent, c: sizedTopic.completed });
  check('a lesson outside any posted topic keeps its own card',
    out.some(function (i) { return i.coverKey === 'L9'; }));
  check('no cover key is duplicated',
    out.length === Object.keys(out.reduce(function (m, i) { m[i.coverKey] = 1; return m; }, {})).length);
})();

// ── 8. Design consistency ───────────────────────────────────────────────────
check('covers use the shared pastel washes',
  ['#E0E7FF', '#CFFAFE', '#FEF3C7', '#D1FAE5'].every(function (hex) {
    return new RegExp(hex, 'i').test(html) && new RegExp(hex, 'i').test(teacher);
  }));
check('no indigo accent remains', !/#6366f1/i.test(html) && !/#4f46e5/i.test(html));
check('no decorative glass remains', !/backdrop-filter/.test(html));
check('the gradient hero is gone', !/modern-hero/.test(html) && !/hero-panel/.test(html));
check('library card keeps the shared cover glyph geometry', (function () {
  const m = html.match(/\.card-cover\s*>\s*i\s*\{([^}]*)\}/);
  return !!m && /font-size:\s*96px/.test(m[1]) && /rgba\(255,\s*255,\s*255/.test(m[1]);
})());
check('no XP on lesson cards', !/fa-bolt/.test(hub) && !/XP/.test(hub));
check('keyboard focus ring declared', /:focus-visible[^{]*\{[^}]*outline:\s*2px solid/.test(html));
check('reduced motion honoured', /prefers-reduced-motion:\s*reduce/.test(html));
check('no emoji used as icons', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html));

// Every non-header content section keeps the entrance animation.
check('content sections keep .reveal', (function () {
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const sections = (main.match(/<section[^>]*>/g) || []).filter(function (t) { return !/page-header/.test(t); });
  return sections.length >= 1 && sections.every(function (t) { return /\breveal\b/.test(t); });
})());

const open = (html.match(/\{/g) || []).length;
const close = (html.match(/\}/g) || []).length;
check('style block braces balance', open === close, { open: open, close: close });

Promise.all(pending).catch(function (err) {
  check('pending checks completed', false, String(err && err.message).slice(0, 140));
}).then(function () {
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
});
