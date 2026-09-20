// scripts/emu-conformance/quiz-library-tabs-spec.cjs — render the real Quiz
// Center and check the four library tabs split quizzes correctly.
//
// Why this exists: the library grouped quizzes with a two-way test
// ("attempted ? completed : available") and dropped past-due quizzes from the
// query entirely, so a quiz whose deadline had passed either gained an
// invitation to start something it could not, or sat under Completed while
// reading "Not attempted yet". The tabs now split three mutually exclusive
// states — Available / Completed / Missing — plus In progress. A quiz whose
// deadline passed without an attempt is called Missing, not Ended: "Ended" was
// also used by the teacher library for deadline-passed work, and it never said
// what the state meant for the student. The state key stays 'ended' in the DOM
// (data-quiz-state, tab ids); only the wording the student reads changed.
//
// Requires Chrome. Skips with a notice when Chrome is not installed.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  return candidates.find(function (p) { return fs.existsSync(p); }) || null;
}

const chrome = findChrome();
if (!chrome) {
  console.log('SKIP  quiz-library-tabs-spec: Chrome not found.');
  process.exit(0);
}

const PAGE = path.join(ROOT, 'public', 'studentQuiz.html');
const html = fs.readFileSync(PAGE, 'utf8');
// The grid itself lives in the sheet, so the recipe is asserted from source.
const QUIZ_CSS = fs.readFileSync(path.join(ROOT, 'public', 'css', 'student-quiz.css'), 'utf8');
const probeName = '__quiz-tabs-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const DAY = 864e5;
const iso = function (ms) { return new Date(ms).toISOString(); };

// Four quizzes, one per intended bucket.
const OPEN_QUIZ = 'a0000000-0000-0000-0000-000000000001';   // open, never attempted -> Available
const DONE_QUIZ = 'a0000000-0000-0000-0000-000000000002';   // open, attempted      -> Completed
const ENDED_QUIZ = 'a0000000-0000-0000-0000-000000000003';  // past due, unattempted -> Missing
const ENDED_DONE_QUIZ = 'a0000000-0000-0000-0000-000000000004'; // past due AND attempted -> Completed (attempt wins)
const UNSCORED_QUIZ = 'a0000000-0000-0000-0000-000000000005';   // attempted, NO score -> Completed
const ORPHAN_QUIZ = 'a0000000-0000-0000-0000-000000000006';     // scored run + newer scoreless duplicate -> shows the score

const quizzes = [
  { id: OPEN_QUIZ, title: 'Open Unattempted', status: 'published', "durationMinutes": 30, dueAt: iso(Date.now() + 5 * DAY), createdAt: iso(Date.now() - 4 * DAY), questions: [{ prompt: 'q' }], createdByName: 'Teacher One' },
  { id: DONE_QUIZ, title: 'Open Already Done', status: 'published', "durationMinutes": 30, dueAt: iso(Date.now() + 5 * DAY), createdAt: iso(Date.now() - 3 * DAY), questions: [{ prompt: 'q' }], createdByName: 'Teacher One' },
  { id: ENDED_QUIZ, title: 'Closed Unattempted', status: 'published', "durationMinutes": 30, dueAt: iso(Date.now() - 2 * DAY), createdAt: iso(Date.now() - 2 * DAY), questions: [{ prompt: 'q' }], createdByName: 'Teacher One' },
  { id: ENDED_DONE_QUIZ, title: 'Closed Already Done', status: 'published', "durationMinutes": 30, dueAt: iso(Date.now() - 2 * DAY), createdAt: iso(Date.now() - 1 * DAY), questions: [{ prompt: 'q' }], createdByName: 'Teacher One' },
  { id: UNSCORED_QUIZ, title: 'Attempted No Score', status: 'published', "durationMinutes": 30, dueAt: iso(Date.now() + 5 * DAY), createdAt: iso(Date.now() - 2.5 * DAY), questions: [{ prompt: 'q' }], createdByName: 'Teacher One' },
  { id: ORPHAN_QUIZ, title: 'Orphan Score Row', status: 'published', "durationMinutes": 30, dueAt: iso(Date.now() + 5 * DAY), createdAt: iso(Date.now() - 2.4 * DAY), questions: [{ prompt: 'q' }], createdByName: 'Teacher One' }
];

// Attempts for the two quizzes already taken (plus their accuracy).
const attempts = [
  { id: 'att-1', quiz_id: DONE_QUIZ, quizId: DONE_QUIZ, quizTitle: 'Open Already Done', status: 'submitted', user_id: 'student-1', userEmail: 'stu@example.com', started_at: iso(Date.now() - 60 * 60000), startedAt: iso(Date.now() - 60 * 60000), submittedAt: iso(Date.now() - 59 * 60000), finished_at: iso(Date.now() - 59 * 60000), percent: 80, earnedPoints: 4, autoGradablePoints: 5 },
  { id: 'att-2', quiz_id: ENDED_DONE_QUIZ, quizId: ENDED_DONE_QUIZ, quizTitle: 'Closed Already Done', status: 'submitted', user_id: 'student-1', userEmail: 'stu@example.com', started_at: iso(Date.now() - 30 * 60000), startedAt: iso(Date.now() - 30 * 60000), submittedAt: iso(Date.now() - 29 * 60000), finished_at: iso(Date.now() - 29 * 60000), percent: 100, earnedPoints: 5, autoGradablePoints: 5 },
  // The reported case: an attempt row exists but carries no score (a run the
  // timer closed before scoring, or a row written before grading was fully
  // automatic). It is a real attempt and belongs in Completed.
  { id: 'att-3', quiz_id: UNSCORED_QUIZ, quizId: UNSCORED_QUIZ, quizTitle: 'Attempted No Score', status: 'auto_submitted', user_id: 'student-1', userEmail: 'stu@example.com', started_at: iso(Date.now() - 20 * 60000), startedAt: iso(Date.now() - 20 * 60000), submittedAt: iso(Date.now() - 19 * 60000), finished_at: iso(Date.now() - 19 * 60000), percent: null, earnedPoints: null, autoGradablePoints: null },
  // The reported case: submitting left a scoreless row behind beside the scored
  // row for the same run, and the scoreless row is the newer of the two (the
  // live-session row is only closed lazily). Taking the newest row outright
  // reported a graded attempt as ungraded.
  { id: 'att-4', quiz_id: ORPHAN_QUIZ, quizId: ORPHAN_QUIZ, quizTitle: 'Orphan Score Row', status: 'submitted', user_id: 'student-1', userEmail: 'stu@example.com', started_at: iso(Date.now() - 40 * 60000), startedAt: iso(Date.now() - 40 * 60000), submittedAt: iso(Date.now() - 39 * 60000), finished_at: iso(Date.now() - 39 * 60000), percent: 80, earnedPoints: 4, autoGradablePoints: 5 },
  { id: 'att-5', quiz_id: ORPHAN_QUIZ, quizId: ORPHAN_QUIZ, quizTitle: 'Orphan Score Row', status: 'auto_submitted', user_id: 'student-1', userEmail: 'stu@example.com', started_at: iso(Date.now() - 40 * 60000), startedAt: iso(Date.now() - 40 * 60000), submittedAt: iso(Date.now() - 5 * 60000), finished_at: iso(Date.now() - 5 * 60000), percent: null, earnedPoints: null, autoGradablePoints: null }
];

const stub = `
<script>
(function () {
  var QUIZZES = ${JSON.stringify(quizzes)};
  var ATTEMPTS = ${JSON.stringify(attempts)};
  var PROFILE = { id: 'student-1', role: 'student', account_status: 'active', approved: true, firstname: 'Stu', lastname: 'Dent', email: 'stu@example.com' };
  function rowsFor(table) {
    if (table === 'quizzes') return QUIZZES;
    if (table === 'quiz_attempts') return ATTEMPTS;
    if (table === 'quiz_retakes') return [];
    if (table === 'user_profiles') return [PROFILE];
    return [];
  }
  function chain(table) {
    var state = { status: null };
    var api = {
      select: function () { return api; },
      // Sorting is applied client-side by the page; ignore order/limit here.
      limit: function () { return api; },
      order: function () { return api; },
      eq: function (col, val) { if (col === 'status') state.status = val; return api; },
      in: function () { return api; },
      or: function () { return api; },
      update: function () { return { eq: function () { return Promise.resolve({ error: null }); } }; },
      insert: function () { return { select: function () { return api; } }; },
      maybeSingle: function () { return Promise.resolve({ data: table === 'user_profiles' ? PROFILE : null, error: null }); },
      single: function () { return Promise.resolve({ data: table === 'user_profiles' ? PROFILE : null, error: null }); },
      then: function (res) {
        var rows = rowsFor(table);
        if (state.status) rows = rows.filter(function (r) { return r.status === state.status; });
        return Promise.resolve({ data: rows, error: null }).then(res);
      },
      catch: function () { return api; }
    };
    return api;
  }
  window.supabase = {
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: { user: { id: 'student-1', email: 'stu@example.com' } } } }); },
      getUser: function () { return Promise.resolve({ data: { user: { id: 'student-1', email: 'stu@example.com' } } }); },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
      signOut: function () { return Promise.resolve({}); }
    },
    from: function (table) { return chain(table); },
    channel: function () { return { on: function () { return this; }, subscribe: function () { return this; }, track: function () { return this; } }; },
    rpc: function () { return chain('rpc'); }
  };
  try {
    localStorage.setItem('userRole', 'student');
    localStorage.removeItem('quizAttemptOrder');
  } catch (e) {}
  // Exposed so the probe can assert the score-selection rule the cards render
  // from, independently of the first-paint cache that repaints the same map.
  window.__probeAttempts = ATTEMPTS;
  window.__probeQuizIds = ${JSON.stringify({ open: OPEN_QUIZ, unscored: UNSCORED_QUIZ, orphan: ORPHAN_QUIZ })};
})();
</script>`;

const report = [
  '<script>',
  'window.addEventListener("load", function () {',
  '  var tries = 0;',
  '  var timer = setInterval(function () {',
  '    tries += 1;',
  '    var cards = document.querySelectorAll("#quizGridContainer .quiz-card");',
  '    var ready = cards.length >= 4 || tries >= 60;',
  '    if (!ready) return;',
  '    clearInterval(timer);',
  '    var L = [];',
  '    function stateOf(card) { return card.getAttribute("data-quiz-state"); }',
  '    function titleOf(card) { var h = card.querySelector("h3"); return h ? h.textContent.trim() : ""; }',
  '    Array.prototype.forEach.call(cards, function (c) {',
  '    // Every card: title -> state, openability, closed styling, cover tag, bar text, aria.',
  '      var pill = c.querySelector(".quiz-cover .status-pill");',
  '      var bar = c.querySelector(".acc-bar");',
  '      L.push("CARD=" + titleOf(c) + "|" + stateOf(c) + "|" + (c.getAttribute("data-start-href") ? "openable" : "inert")',
  '        + "|" + (c.classList.contains("is-ended") ? "closed-style" : "normal-style")',
  '        + "|" + (pill ? "pill:" + pill.textContent.trim() : "no-pill")',
  '        + "|" + (bar ? "bar:" + bar.textContent.trim() : "no-bar")',
  '        + "|" + (c.getAttribute("aria-label") || "no-aria"));',
  '    });',
  '    // Tab labels and their counts, in DOM order.',
  '    var tabs = document.querySelectorAll(".lib-tab[data-quiz-tab]");',
  '    L.push("TABS=" + Array.prototype.map.call(tabs, function (t) {',
  '      return t.getAttribute("data-quiz-tab") + ":" + String(t.textContent).replace(/\\s+/g, " ").trim();',
  '    }).join(" ~ "));',
  '    function countFor(id) { var e = document.getElementById(id); return e ? e.textContent.trim() : "?"; }',
  '    L.push("COUNTS=available:" + countFor("countAvailable") + ",completed:" + countFor("countCompleted") + ",ended:" + countFor("countEnded"));',
  '    // Switch tabs and record which cards are visible + whether a card shows twice.',
  '    function visibleTitles() {',
  '      var out = [];',
  '      Array.prototype.forEach.call(document.querySelectorAll("#quizGridContainer .quiz-card"), function (c) {',
  '        if (c.getAttribute("data-quiz-hidden") === "1") return;',
  '        out.push(titleOf(c));',
  '      });',
  '      return out.sort().join(",");',
  '    }',
  '    function clickTab(name) {',
  '      var t = document.querySelector(".lib-tab[data-quiz-tab=\\"" + name + "\\"]");',
  '      if (t) t.click();',
  '    }',
  '    var seen = {};',
  '    ["available", "completed", "ended"].forEach(function (name) {',
  '      clickTab(name);',
  '      L.push("TAB_" + name.toUpperCase() + "=" + visibleTitles());',
  '      visibleTitles().split(",").filter(Boolean).forEach(function (t) {',
  '        seen[t] = (seen[t] || 0) + 1;',
  '      });',
  '    });',
  '    var dupes = Object.keys(seen).filter(function (k) { return seen[k] > 1; });',
  '    L.push("IN_TWO_TABS=" + (dupes.length ? dupes.join(",") : "none"));',
  '    // The live score-selection rule the cards render from, run against the raw',
  '    // fixture rows so a wrong rule cannot be hidden by the first-paint cache.',
  '    function probeAcc(quizId) {',
  '      if (!window.QuizCards || typeof window.QuizCards.accuracyFrom !== "function") return "no-helper";',
  '      var v = window.QuizCards.accuracyFrom(window.__probeAttempts, quizId, function (a) {',
  '        var t = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;',
  '        return isNaN(t) ? 0 : t;',
  '      });',
  '      return v == null ? "null" : String(v);',
  '    }',
  '    L.push("HELPER_ORPHAN=" + probeAcc(window.__probeQuizIds.orphan));',
  '    L.push("HELPER_UNSCORED=" + probeAcc(window.__probeQuizIds.unscored));',
  '    L.push("HELPER_OPEN=" + probeAcc(window.__probeQuizIds.open));',
  '    // Layout: the library must be a wrapping grid, not a sideways rail. The',
  '    // rail hid every card past the right edge behind a horizontal scroll.',
  '    var grid = document.getElementById("quizGridContainer");',
  '    if (grid) {',
  '      // Unhide every card first: a hidden card contributes no width, which',
  '      // would let a sideways rail measure as if it fit.',
  '      Array.prototype.forEach.call(grid.querySelectorAll(".quiz-card"), function (c) { c.removeAttribute("data-quiz-hidden"); });',
  '      // The entrance stagger animates transform, so cards would report',
  '      // different tops mid-flight and a single row would look like several.',
  '      var still = document.createElement("style");',
  '      still.textContent = "#quizGridContainer .quiz-card { animation: none !important; }";',
  '      document.head.appendChild(still);',
  '      void grid.offsetHeight;',
  '      var gs = getComputedStyle(grid);',
  '      L.push("GRID_DISPLAY=" + gs.display);',
  '      L.push("GRID_OVERFLOW_X=" + gs.overflowX);',
  '      L.push("GRID_SIDE_SCROLL=" + Math.max(0, grid.scrollWidth - grid.clientWidth));',
  '      // More cards than tracks has to produce a second row.',
  '      var rowTops = {};',
  '      Array.prototype.forEach.call(grid.querySelectorAll(".quiz-card"), function (c) {',
  '        rowTops[Math.round(c.getBoundingClientRect().top)] = true;',
  '      });',
  '      L.push("GRID_ROWS=" + Object.keys(rowTops).length);',
  '      var firstTop = Math.round(grid.querySelector(".quiz-card").getBoundingClientRect().top);',
  '      var firstRowCount = 0;',
  '      Array.prototype.forEach.call(grid.querySelectorAll(".quiz-card"), function (c) {',
  '        if (Math.round(c.getBoundingClientRect().top) === firstTop) firstRowCount += 1;',
  '      });',
  '      L.push("GRID_FIRST_ROW=" + firstRowCount);',
  '      // The panel owns the vertical scroll: main clips, the region scrolls.',
  '      // Stack enough cards to overflow the region, or "scrollable" would be',
  '      // true by accident of a short library rather than by the panel fitting',
  '      // the viewport.',
  '      var originals = Array.prototype.slice.call(grid.querySelectorAll(".quiz-card"));',
  '      for (var r = 0; r < 3; r++) { originals.forEach(function (c) { grid.appendChild(c.cloneNode(true)); }); }',
  '      void grid.offsetHeight;',
  '      var mainEl = document.querySelector("main.quiz-dashboard-main");',
  '      var region = document.querySelector(".quiz-library-section > .library-panels");',
  '      L.push("PANEL_MAIN_OVERFLOW=" + getComputedStyle(mainEl).overflowY);',
  '      L.push("PANEL_REGION_OVERFLOW=" + getComputedStyle(region).overflowY);',
  '      L.push("PANEL_REGION_SCROLLABLE=" + (region.scrollHeight > region.clientHeight + 1));',
  '    }',
  '    // The ended tab must explain itself when empty and be selected properly.',
  '    clickTab("ended");',
  '    L.push("ENDED_TAB_ACTIVE=" + (document.getElementById("tabEnded").classList.contains("is-active") ? "yes" : "no"));',
  '    L.push("ENDED_EMPTY_HIDDEN=" + (document.getElementById("endedEmpty").hidden ? "yes" : "no"));',
  '    var pre = document.createElement("pre"); pre.id = "probe";',
  '    pre.textContent = "@@" + L.join("\\n") + "@@";',
  '    document.body.appendChild(pre);',
  '  }, 200);',
  '});',
  '</script>'
].join('\n');

let harness = html.replace('<head>', '<head>\n<script>window.__pageErrors=[];window.addEventListener("error",function(e){window.__pageErrors.push(String(e.message||e.error));});</script>');
harness = harness.replace('<script src="supabase-config.min.js"></script>', stub);
harness = harness.replace('</body>', report + '\n</body>');

function readProbe(dom) {
  const m = dom.match(/<pre[^>]*id="probe"[^>]*>@@([\s\S]*?)@@<\/pre>/);
  return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : '';
}

try {
  fs.writeFileSync(probePath, harness);
  const url = 'file:///' + probePath.replace(/\\/g, '/');
  let dom = '';
  try {
    dom = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-first-run',
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-quiz-tabs-profile'),
      '--virtual-time-budget=15000', '--window-size=1440,1000', '--dump-dom', url
    ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    dom = (e && e.stdout) ? String(e.stdout) : '';
  }

  const probe = readProbe(dom);
  check('the hub ran far enough to report', probe.length > 0, probe ? '' : 'no probe produced');

  if (probe) {
    const line = function (key) {
      const m = probe.match(new RegExp('^' + key + '=(.*)$', 'm'));
      return m ? m[1] : '';
    };
    const cardOf = function (title) {
      const m = probe.match(new RegExp('^CARD=' + title + '\\|(.*)$', 'm'));
      return m ? m[1] : '';
    };
    const detail = function (ok) { return ok ? undefined : probe; };

    check('the Missing tab exists', /ended:Missing/i.test(line('TABS')), detail(/ended:Missing/i.test(line('TABS'))));
    check('an open unattempted quiz is Available', cardOf('Open Unattempted').indexOf('available|openable') === 0, detail(cardOf('Open Unattempted').indexOf('available|openable') === 0));
    check('an attempted quiz is Completed', cardOf('Open Already Done').indexOf('completed|openable') === 0, detail(cardOf('Open Already Done').indexOf('completed|openable') === 0));
    // The reported bug: this used to be Completed (and offered a start).
    check('a past-due unattempted quiz is Ended', cardOf('Closed Unattempted').indexOf('ended|') === 0, detail(cardOf('Closed Unattempted').indexOf('ended|') === 0));
    check('an ended quiz is not openable', cardOf('Closed Unattempted').indexOf('|inert') !== -1, detail(cardOf('Closed Unattempted').indexOf('|inert') !== -1));
    check('an ended quiz gets the closed style', cardOf('Closed Unattempted').indexOf('closed-style') !== -1, detail(cardOf('Closed Unattempted').indexOf('closed-style') !== -1));
    check('an attempted quiz that also ended stays Completed', cardOf('Closed Already Done').indexOf('completed|openable') === 0, detail(cardOf('Closed Already Done').indexOf('completed|openable') === 0));
    const missedCard = cardOf('Closed Unattempted');
    const openCard = cardOf('Open Unattempted');
    const doneCard = cardOf('Open Already Done');
    check('the ended card carries a Missing tag', missedCard.indexOf('pill:Missing') !== -1, detail(missedCard.indexOf('pill:Missing') !== -1));
    check('an open quiz carries no Missing tag', openCard.indexOf('no-pill') !== -1, detail(openCard.indexOf('no-pill') !== -1));
    check('an attempted quiz carries no Missing tag', doneCard.indexOf('no-pill') !== -1, detail(doneCard.indexOf('no-pill') !== -1));
    check('the tag is stated for screen readers', /missing, deadline/i.test(missedCard), detail(/missing, deadline/i.test(missedCard)));

    // The reported bug: a quiz that WAS attempted but has no recorded score was
    // labelled "Not attempted yet" while sitting in Completed.
    const unscoredCard = cardOf('Attempted No Score');
    check('an attempted-but-unscored quiz is Completed', unscoredCard.indexOf('completed|') === 0, detail(unscoredCard.indexOf('completed|') === 0));
    check('an attempted-but-unscored quiz does NOT say "Not attempted yet"', unscoredCard.indexOf('bar:Not attempted yet') === -1, detail(unscoredCard.indexOf('bar:Not attempted yet') === -1));
    // Grading is automatic, so nothing can be waiting on a human: the caption
    // must not promise a score that is never coming.
    check('an attempted-but-unscored quiz does NOT say "Awaiting score"', unscoredCard.indexOf('bar:Awaiting score') === -1, detail(unscoredCard.indexOf('bar:Awaiting score') === -1));
    check('an attempted-but-unscored quiz says it was not scored', unscoredCard.indexOf('bar:Not scored') !== -1, detail(unscoredCard.indexOf('bar:Not scored') !== -1));
    // The reported bug: a scored run whose scoreless duplicate row was newer,
    // so the card claimed the attempt had no score.
    const orphanCard = cardOf('Orphan Score Row');
    check('a scored run with a newer scoreless row still shows its score', orphanCard.indexOf('bar:80% accuracy') !== -1, detail(orphanCard.indexOf('bar:80% accuracy') !== -1));
    check('a scored run with a newer scoreless row is not reported as unscored',
      orphanCard.indexOf('bar:Not scored') === -1 && orphanCard.indexOf('bar:Awaiting score') === -1,
      detail(orphanCard.indexOf('bar:Not scored') === -1 && orphanCard.indexOf('bar:Awaiting score') === -1));
    check('a never-attempted quiz still says "Not attempted yet"', openCard.indexOf('bar:Not attempted yet') !== -1, detail(openCard.indexOf('bar:Not attempted yet') !== -1));
    check('a missing quiz says "Missing" and is captioned with the deadline', /bar:Missing · /.test(missedCard), detail(missedCard));
    check('the tab counts reflect the split', /available:1,completed:4,ended:1/.test(line('COUNTS')), detail(/available:1,completed:4,ended:1/.test(line('COUNTS'))));
    check('the Available tab lists only the open unattempted quiz', line('TAB_AVAILABLE') === 'Open Unattempted', detail(line('TAB_AVAILABLE') === 'Open Unattempted'));
    check('the Completed tab lists every attempted quiz', line('TAB_COMPLETED') === 'Attempted No Score,Closed Already Done,Open Already Done,Orphan Score Row', detail(line('TAB_COMPLETED')));
    check('the Missing tab lists only the closed unattempted quiz', line('TAB_ENDED') === 'Closed Unattempted', detail(line('TAB_ENDED') === 'Closed Unattempted'));
    check('no quiz appears under two tabs', line('IN_TWO_TABS') === 'none', detail(line('IN_TWO_TABS') === 'none'));
    check('selecting the Missing tab activates it', line('ENDED_TAB_ACTIVE') === 'yes', detail(line('ENDED_TAB_ACTIVE') === 'yes'));
    check('the Missing empty notice stays hidden when it has cards', line('ENDED_EMPTY_HIDDEN') === 'yes', detail(line('ENDED_EMPTY_HIDDEN') === 'yes'));
    // Selection rule, checked against the raw rows: the newest scored attempt
    // wins even when a scoreless row for the same quiz is newer, and a quiz with
    // no scored attempt stays unscored.
    check('the score rule ignores a newer scoreless row', line('HELPER_ORPHAN') === '80', detail(line('HELPER_ORPHAN') === '80'));
    check('the score rule still reports a quiz with no score as unscored', line('HELPER_UNSCORED') === 'null', detail(line('HELPER_UNSCORED') === 'null'));
    check('the score rule reports a never-attempted quiz as unscored', line('HELPER_OPEN') === 'null', detail(line('HELPER_OPEN') === 'null'));
    // Layout: cards wrap into rows instead of scrolling sideways off the edge.
    check('the library lays out as a grid, not a sideways rail',
      line('GRID_DISPLAY') === 'grid' && line('GRID_OVERFLOW_X') !== 'auto',
      detail('display=' + line('GRID_DISPLAY') + ' overflow-x=' + line('GRID_OVERFLOW_X')));
    check('the grid uses the teacher libraries\' column recipe',
      /\.quiz-page \.quiz-grid \{[\s\S]{0,120}?grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/.test(QUIZ_CSS)
      && /max-width: 1500px\) \{ \.quiz-page \.quiz-grid \{ grid-template-columns: repeat\(4/.test(QUIZ_CSS)
      && /max-width: 1200px\) \{ \.quiz-page \.quiz-grid \{ grid-template-columns: repeat\(3/.test(QUIZ_CSS)
      && /max-width: 900px\) \{ \.quiz-page \.quiz-grid \{ grid-template-columns: repeat\(2/.test(QUIZ_CSS)
      && /max-width: 640px\) \{ \.quiz-page \.quiz-grid \{ grid-template-columns: 1fr/.test(QUIZ_CSS));
    check('no card needs a sideways scroll to reach',
      line('GRID_SIDE_SCROLL') === '0', detail(line('GRID_SIDE_SCROLL')));
    check('more cards than columns wrap onto another row',
      Number(line('GRID_ROWS')) >= 2, detail(line('GRID_ROWS')));
    check('the first row holds one card per column',
      Number(line('GRID_FIRST_ROW')) === 4, detail('first row = ' + line('GRID_FIRST_ROW')));
    // Panel scroll: the page clips and the library region scrolls, so the tabs
    // and the panel header stay put — the pattern the other manager pages use.
    check('the desktop shell hands vertical scroll to the panel',
      line('PANEL_MAIN_OVERFLOW') === 'hidden' && line('PANEL_REGION_OVERFLOW') === 'auto',
      detail('main=' + line('PANEL_MAIN_OVERFLOW') + ' region=' + line('PANEL_REGION_OVERFLOW')));
    check('a library taller than the viewport can actually be scrolled',
      line('PANEL_REGION_SCROLLABLE') === 'true', detail(line('PANEL_REGION_SCROLLABLE')));
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-quiz-tabs-profile'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
