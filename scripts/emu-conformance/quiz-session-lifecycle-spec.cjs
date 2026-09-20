// scripts/emu-conformance/quiz-session-lifecycle-spec.cjs — load the real quiz
// hub (studentQuiz.html) with a stubbed Supabase and drive the resume logic.
//
// Why this exists: submitting a quiz INSERTs a final quiz_attempts row but used
// to leave the run's in_progress row open. The hub's resume banner lists
// in_progress rows, so a finished quiz kept offering "Resume Quiz" with a live
// countdown until the whole duration elapsed. Source-text specs cannot see that
// (it depends on how the queries compose), so this drives window.StudentQuiz
// against a deliberately messy attempt table.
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
  console.log('SKIP  quiz-session-lifecycle-spec: Chrome not found.');
  process.exit(0);
}

const PAGE = path.join(ROOT, 'public', 'studentQuiz.html');
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__quiz-session-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const FINAL_QUIZ = '11111111-1111-1111-1111-111111111111';  // handed in; orphan row left open
const LIVE_QUIZ = '22222222-2222-2222-2222-222222222222';   // genuinely still running
const STARTED = Date.now() - 8 * 60 * 1000;                 // 8 minutes in

// Attempt rows, including the orphaned in_progress row for an already-finished
// quiz and a local draft for a DIFFERENT account on the same browser.
const rows = [
  { id: 'final-1', quiz_id: FINAL_QUIZ, quizId: FINAL_QUIZ, quizTitle: 'Handed In Quiz', status: 'submitted', started_at: new Date(STARTED).toISOString(), startedAt: new Date(STARTED).toISOString(), finished_at: new Date(STARTED + 60000).toISOString(), submittedAt: new Date(STARTED + 60000).toISOString() },
  { id: 'orphan-1', quiz_id: FINAL_QUIZ, quizId: FINAL_QUIZ, quizTitle: 'Handed In Quiz', status: 'in_progress', started_at: new Date(STARTED).toISOString(), startedAt: new Date(STARTED).toISOString() },
  { id: 'live-1', quiz_id: LIVE_QUIZ, quizId: LIVE_QUIZ, quizTitle: 'Still Running Quiz', status: 'in_progress', started_at: new Date(STARTED).toISOString(), startedAt: new Date(STARTED).toISOString() }
];

const stub = `
<script>
(function () {
  var ROWS = ${JSON.stringify(rows)};
  window.__updates = [];
  function matches(col, list) {
    if (col !== 'status') return ROWS;
    return ROWS.filter(function (r) { return list.indexOf(r.status) !== -1; });
  }
  function chain() {
    var state = { col: null, list: null, table: null };
    var api = {
      select: function () { return api; },
      limit: function () { return api; },
      order: function () { return api; },
      eq: function (col, val) { state.col = col; state.list = [val]; return api; },
      in: function (col, arr) { state.col = col; state.list = arr; return api; },
      or: function () { return api; },
      maybeSingle: function () { return Promise.resolve({ data: null, error: null }); },
      single: function () { return Promise.resolve({ data: null, error: null }); },
      update: function (patch) {
        return {
          eq: function (col, val) {
            window.__updates.push({ id: val, status: patch.status });
            return Promise.resolve({ error: null });
          }
        };
      },
      insert: function () { return { select: function () { return api; } }; },
      then: function (res) {
        var data = state.col ? matches(state.col, state.list) : ROWS;
        return Promise.resolve({ data: data, error: null }).then(res);
      },
      catch: function () { return api; }
    };
    return api;
  }
  window.supabase = {
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: { user: { id: 'u1', email: 's@example.com' } } } }); },
      getUser: function () { return Promise.resolve({ data: { user: { id: 'u1', email: 's@example.com' } } }); },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
      signOut: function () { return Promise.resolve({}); }
    },
    from: function (table) { var c = chain(); c.__table = table; return c; },
    channel: function () { return { on: function () { return this; }, subscribe: function () { return this; } }; },
    rpc: function () { return chain(); }
  };
  // Seed storage AFTER the stub so nothing else can clear it first.
  try {
    localStorage.setItem('userRole', 'student');
    // Superseded draft for the quiz that was already handed in.
    localStorage.setItem('studentQuizDraft_u1_${FINAL_QUIZ}', JSON.stringify({ quizId: '${FINAL_QUIZ}', quizTitle: 'Handed In Quiz', startedAtMs: ${STARTED}, durationMinutes: 60, answers: { q1: 'A' } }));
    // Genuine draft still in flight.
    localStorage.setItem('studentQuizDraft_u1_${LIVE_QUIZ}', JSON.stringify({ quizId: '${LIVE_QUIZ}', quizTitle: 'Still Running Quiz', startedAtMs: ${STARTED}, durationMinutes: 60, answers: { q1: 'B' } }));
    // Another account's draft on the same browser: must never be offered.
    localStorage.setItem('studentQuizDraft_u2_${LIVE_QUIZ}', JSON.stringify({ quizId: '${LIVE_QUIZ}', quizTitle: 'Other Account Quiz', startedAtMs: ${STARTED}, durationMinutes: 60, answers: {} }));
  } catch (e) {}
})();
</script>`;

const report = [
  '<script>',
  'window.addEventListener("load", function () {',
  '  setTimeout(function () {',
  '    var L = [];',
  '    function out() {',
  '      var pre = document.createElement("pre"); pre.id = "probe";',
  '      pre.textContent = L.join("\\n"); document.body.appendChild(pre);',
  '    }',
  '    (async function () {',
  '      try {',
  '        if (!window.StudentQuiz || typeof window.StudentQuiz.listActiveSessions !== "function") {',
  '          L.push("NO_API"); return out();',
  '        }',
  '        var sessions = await window.StudentQuiz.listActiveSessions();',
  '        var byQuiz = {};',
  '        sessions.forEach(function (s) { byQuiz[s.quizId] = (byQuiz[s.quizId] || 0) + 1; });',
  '        L.push("SESSIONS=" + sessions.length);',
  '        L.push("FINAL_QUIZ_LISTED=" + (byQuiz["' + FINAL_QUIZ + '"] ? "yes" : "no"));',
  '        L.push("LIVE_QUIZ_LISTED=" + (byQuiz["' + LIVE_QUIZ + '"] ? "yes" : "no"));',
  '        var titles = sessions.map(function (s) { return s.title; }).join("|");',
  '        L.push("TITLES=" + titles);',
  '        var otherDraft = sessions.filter(function (s) { return s.title === "Other Account Quiz"; }).length;',
  '        L.push("OTHER_ACCOUNT_DRAFT_LISTED=" + (otherDraft ? "yes" : "no"));',
  '        L.push("SUPERSEDED_DRAFT_REMOVED=" + (localStorage.getItem("studentQuizDraft_u1_' + FINAL_QUIZ + '") === null ? "yes" : "no"));',
  '        L.push("LIVE_DRAFT_KEPT=" + (localStorage.getItem("studentQuizDraft_u1_' + LIVE_QUIZ + '") !== null ? "yes" : "no"));',
  '        L.push("ORPHAN_LISTED=" + (byQuiz["' + FINAL_QUIZ + '"] ? "yes" : "no"));',
  '        L.push("NO_STATUS_REWRITE=" + ((window.__updates || []).length === 0 ? "yes" : "no"));',
  '        L.push("LIVE_ROW_UNTOUCHED=" + ((window.__updates || []).some(function (u) { return u.id === "live-1"; }) ? "no" : "yes"));',
  '        var until = "";',
  '        sessions.forEach(function (s) { if (s.quizId === "' + LIVE_QUIZ + '") until = s.sessionRowId; });',
  '        L.push("LIVE_SESSION_ROW=" + until);',
  '      } catch (e) { L.push("THREW=" + e.message); }',
  '      out();',
  '    })();',
  '  }, 1500);',
  '});',
  '</script>'
].join('\n');

let harness = html.replace('<head>', '<head>\n<script>window.__pageErrors=[];window.addEventListener("error",function(e){window.__pageErrors.push(String(e.message||e.error));});</script>');
harness = harness.replace('<script src="js/shared-sidebar.js"></script>', stub + '\n  <script src="js/shared-sidebar.js"></script>');
harness = harness.replace('</body>', report + '\n</body>');

function readReport(dom) {
  const m = dom.match(/<pre[^>]*id="probe"[^>]*>([\s\S]*?)<\/pre>/);
  return m ? m[1]
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : '';
}

try {
  fs.writeFileSync(probePath, harness);
  const url = 'file:///' + probePath.replace(/\\/g, '/');
  let dom = '';
  try {
    dom = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-first-run',
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-quiz-session-profile'),
      '--virtual-time-budget=12000', '--window-size=1400,900', '--dump-dom', url
    ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    dom = (e && e.stdout) ? String(e.stdout) : '';
  }

  const probe = readReport(dom);
  check('the hub ran far enough to report', probe.length > 0, probe ? '' : 'no probe produced');

  if (probe.indexOf('NO_API') !== -1) {
    check('window.StudentQuiz.listActiveSessions is exported', false, probe);
  } else if (probe) {
    const g = function (key) {
      const m = probe.match(new RegExp('^' + key + '=(.*)$', 'm'));
      return m ? m[1] : '';
    };
    // Details only on failure; the probe dump is long and identical across checks.
    const detail = function (ok) { return ok ? undefined : probe; };
    check('a handed-in quiz is NOT offered as resumable', g('FINAL_QUIZ_LISTED') === 'no', detail(g('FINAL_QUIZ_LISTED') === 'no'));
    check('a genuinely running quiz IS offered as resumable', g('LIVE_QUIZ_LISTED') === 'yes', detail(g('LIVE_QUIZ_LISTED') === 'yes'));
    check('the in-progress quiz keeps its session row', g('LIVE_SESSION_ROW') === 'live-1', detail(g('LIVE_SESSION_ROW') === 'live-1'));
    check("another account's draft is ignored", g('OTHER_ACCOUNT_DRAFT_LISTED') === 'no', detail(g('OTHER_ACCOUNT_DRAFT_LISTED') === 'no'));
    check('the superseded local draft is cleaned up', g('SUPERSEDED_DRAFT_REMOVED') === 'yes', detail(g('SUPERSEDED_DRAFT_REMOVED') === 'yes'));
    check('an in-flight draft is left alone', g('LIVE_DRAFT_KEPT') === 'yes', detail(g('LIVE_DRAFT_KEPT') === 'yes'));
    // The legacy orphan row is only hidden, never rewritten: a status rewrite
    // would give the teacher roster a second, scoreless "Completed" row for a
    // student it de-duplicates by newest started_at.
    check('the orphaned session row is not rewritten', g('NO_STATUS_REWRITE') === 'yes', detail(g('NO_STATUS_REWRITE') === 'yes'));
    check('the running session row is not closed', g('LIVE_ROW_UNTOUCHED') === 'yes', detail(g('LIVE_ROW_UNTOUCHED') === 'yes'));
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-quiz-session-profile'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
