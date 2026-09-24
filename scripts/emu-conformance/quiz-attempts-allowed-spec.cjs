// scripts/emu-conformance/quiz-attempts-allowed-spec.cjs — drive the real
// start-permission gate against the per-quiz attempt limit.
//
// Why this exists: whether a student may start a quiz again was previously
// unconditional (any submitted/pending_review attempt allowed a fresh run), so a
// finished quiz could be retaken forever. The rule is now the quiz's own
// settings.attemptsAllowed (1 by default, 0 = unlimited), with a teacher retake
// grant newer than the last attempt always unlocking one more run. Migration
// 030 enforces the same rule in the database, so client and server must agree.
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
  console.log('SKIP  quiz-attempts-allowed-spec: Chrome not found.');
  process.exit(0);
}

const PAGE = path.join(ROOT, 'public', 'studentQuiz.html');
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__quiz-attempts-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const QUIZ_ID = '44444444-4444-4444-4444-444444444444';
const MIN = 60 * 1000;

const stub = `
<script>
(function () {
  window.__rows = [];
  window.__grants = [];
  window.__grantsError = null;
  var PROFILE = { id: 'student-1', role: 'student', account_status: 'active', approved: true, firstname: 'Stu', lastname: 'Dent', email: 'stu@example.com' };
  function rowsFor(table) {
    if (table === 'quiz_attempts') return window.__rows;
    if (table === 'quiz_retakes') {
      if (window.__grantsError) return null;
      return window.__grants;
    }
    if (table === 'user_profiles') return [PROFILE];
    return [];
  }
  function chain(table) {
    var state = { col: null, list: null };
    var api = {
      select: function () { return api; },
      limit: function () { return api; },
      order: function () { return api; },
      eq: function (col, val) { state.col = col; state.list = [val]; return api; },
      in: function (col, arr) { state.col = col; state.list = arr; return api; },
      or: function () { return api; },
      update: function () { return { eq: function () { return Promise.resolve({ error: null }); } }; },
      insert: function () { return { select: function () { return api; } }; },
      maybeSingle: function () { return Promise.resolve({ data: table === 'user_profiles' ? PROFILE : null, error: null }); },
      single: function () { return Promise.resolve({ data: table === 'user_profiles' ? PROFILE : null, error: null }); },
      then: function (res) {
        var rows = rowsFor(table);
        if (table === 'quiz_retakes' && window.__grantsError) {
          return Promise.resolve({ data: null, error: window.__grantsError }).then(res);
        }
        if (state.col === 'status' && table === 'quiz_attempts') {
          rows = rows.filter(function (r) { return state.list.indexOf(r.status) !== -1; });
        }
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
    channel: function () { return { on: function () { return this; }, subscribe: function () { return this; } }; },
    rpc: function () { return chain('rpc'); }
  };
  try { localStorage.setItem('userRole', 'student'); } catch (e) {}
})();
</script>`;

const makeRow = function (id, status, startedMs) {
  return '{ id: "' + id + '", quiz_id: QUIZ, quizId: QUIZ, status: "' + status + '", started_at: new Date(' + startedMs + ').toISOString(), startedAt: new Date(' + startedMs + ').toISOString()'
    + (status === 'submitted' ? ', finished_at: new Date(' + startedMs + ' + 60000).toISOString(), submittedAt: new Date(' + startedMs + ' + 60000).toISOString()' : '')
    + ' }';
};

const report = [
  '<script>',
  'window.addEventListener("load", function () {',
  '  setTimeout(function () {',
  '    var L = [];',
  '    function out() {',
  '      var pre = document.createElement("pre"); pre.id = "probe";',
  '      pre.textContent = L.join("\\n"); document.body.appendChild(pre);',
  '    }',
  '    var QUIZ = { id: "' + QUIZ_ID + '", title: "Limit Probe", durationMinutes: 60, settings: {}, questions: [] };',
  '    var NOW = Date.now();',
  '    var MIN = 60000;',
  '    function quizWith(attemptsAllowed) {',
  '      return Object.assign({}, QUIZ, { settings: attemptsAllowed === null ? {} : { attemptsAllowed: attemptsAllowed } });',
  '    }',
  '    function row(id, status, startedMs) {',
  '      return { id: id, quiz_id: QUIZ.id, quizId: QUIZ.id, status: status,',
  '        started_at: new Date(startedMs).toISOString(), startedAt: new Date(startedMs).toISOString(),',
  '        finished_at: status === "submitted" ? new Date(startedMs + MIN).toISOString() : undefined,',
  '        submittedAt: status === "submitted" ? new Date(startedMs + MIN).toISOString() : undefined };',
  '    }',
  '    (async function () {',
  '      try {',
  '        if (!window.StudentQuiz || typeof window.StudentQuiz.checkStartPermission !== "function") { L.push("NO_API"); return out(); }',
  '        var gate = window.StudentQuiz.checkStartPermission;',
  '        async function run(label, attemptsAllowed, rows, grants, grantsError) {',
  '          window.__rows = rows || [];',
  '          window.__grants = grants || [];',
  '          window.__grantsError = grantsError || null;',
  '          var res = await gate(quizWith(attemptsAllowed));',
  '          L.push(label + "=" + (res && res.allowed ? "allowed" : "denied") + (res && res.resume ? "+resume" : "") + "|" + String((res && res.reason) || ""));',
  '        }',
  '        // No attempt yet: always allowed, whatever the limit.',
  '        await run("FRESH_DEFAULT", null, [], []);',
  '        await run("FRESH_ONE", 1, [], []);',
  '        await run("FRESH_UNLIMITED", 0, [], []);',
  '        // The reported bug: one finished attempt with the default limit.',
  '        await run("FINISHED_DEFAULT", null, [row("a1", "submitted", NOW - 10 * MIN)], []);',
  '        await run("FINISHED_ONE", 1, [row("a1", "submitted", NOW - 10 * MIN)], []);',
  '        await run("FINISHED_LEGACY_PENDING", 1, [row("a1", "pending_review", NOW - 10 * MIN)], []);',
  '        // Allowance not used up yet.',
  '        await run("FINISHED_TWO_ALLOWED", 2, [row("a1", "submitted", NOW - 10 * MIN)], []);',
  '        await run("FINISHED_TWO_USED", 2, [row("a1", "submitted", NOW - 20 * MIN), row("a2", "submitted", NOW - 10 * MIN)], []);',
  '        // Unlimited ignores the count entirely.',
  '        await run("UNLIMITED_MANY_USED", 0, [row("a1", "submitted", NOW - 30 * MIN), row("a2", "submitted", NOW - 20 * MIN), row("a3", "submitted", NOW - 10 * MIN)], []);',
  '        // A timed-out attempt blocks, unless a newer grant exists.',
  '        await run("TIMEOUT_NO_GRANT", 1, [row("a1", "auto_submitted", NOW - 10 * MIN)], []);',
  '        await run("TIMEOUT_WITH_GRANT", 1, [row("a1", "auto_submitted", NOW - 10 * MIN)], [{ granted_at: new Date(NOW - 5 * MIN).toISOString() }]);',
  '        await run("TIMEOUT_STALE_GRANT", 1, [row("a1", "auto_submitted", NOW - 10 * MIN)], [{ granted_at: new Date(NOW - 20 * MIN).toISOString() }]);',
  '        // A grant older than the last attempt must not unlock a used allowance.',
  '        await run("FINISHED_STALE_GRANT", 1, [row("a1", "submitted", NOW - 10 * MIN)], [{ granted_at: new Date(NOW - 20 * MIN).toISOString() }]);',
  '        await run("FINISHED_FRESH_GRANT", 1, [row("a1", "submitted", NOW - 10 * MIN)], [{ granted_at: new Date(NOW - 5 * MIN).toISOString() }]);',
  '        // A run still in flight is always resumable, even with the limit used.',
  '        await run("RESUME_IN_FLIGHT", 1, [row("a1", "in_progress", NOW - 2 * MIN)], []);',
  '        // A run past its duration is not resumable and counts as used.',
  '        await run("EXPIRED_IN_FLIGHT", 1, [row("a1", "in_progress", NOW - 90 * MIN)], []);',
  '      } catch (e) { L.push("THREW=" + (e && e.message)); }',
  '      out();',
  '    })();',
  '  }, 1500);',
  '});',
  '</script>'
].join('\n');

let harness = html.replace('<head>', '<head>\n<script>window.__pageErrors=[];window.addEventListener("error",function(e){window.__pageErrors.push(String(e.message||e.error));});</script>');
// The stub must load before any page script talks to Supabase. The sidebar tag
// is cache-busted, so match it with a pattern instead of a literal string; a
// literal replace silently does nothing once a version query is added and the
// probe then never initializes (it reports "no probe produced").
const sidebarTag = html.match(/<script\s+src="js\/shared-sidebar\.js[^"]*"><\/script>/);
if (!sidebarTag) {
  console.log('FAIL  the hub no longer loads js/shared-sidebar.js; this spec cannot inject its stub');
  failures++;
} else {
  harness = harness.replace(sidebarTag[0], stub + '\n  ' + sidebarTag[0]);
}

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
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-quiz-attempts-profile'),
      '--virtual-time-budget=12000', '--window-size=1400,900', '--dump-dom', url
    ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    dom = (e && e.stdout) ? String(e.stdout) : '';
  }

  const probe = readReport(dom);
  check('the hub ran far enough to report', probe.length > 0, probe ? '' : 'no probe produced');

  if (probe.indexOf('NO_API') !== -1) {
    check('window.StudentQuiz.checkStartPermission is exported', false, probe);
  } else if (probe) {
    const g = function (key) {
      const m = probe.match(new RegExp('^' + key + '=(.*)$', 'm'));
      return m ? m[1] : '';
    };
    const is = function (key, want) { return g(key).split('|')[0] === want; };
    const detail = function (condition) { return condition ? undefined : probe; };

    check('a first attempt is allowed', is('FRESH_DEFAULT', 'allowed') && is('FRESH_ONE', 'allowed') && is('FRESH_UNLIMITED', 'allowed'), detail(is('FRESH_ONE', 'allowed')));
    // The reported bug.
    check('a finished quiz is denied under the default limit', is('FINISHED_DEFAULT', 'denied') && is('FINISHED_ONE', 'denied'), detail(is('FINISHED_ONE', 'denied')));
    // A retired status must not become a free retake: legacy pending_review rows
    // are finalized attempts, so their allowance is spent.
    check('a legacy pending_review attempt counts as used', is('FINISHED_LEGACY_PENDING', 'denied'), detail(is('FINISHED_LEGACY_PENDING', 'denied')));
    check('the denial explains the attempt limit', /one attempt/i.test(g('FINISHED_ONE')), detail(/one attempt/i.test(g('FINISHED_ONE'))));
    check('an unused allowance still allows a start', is('FINISHED_TWO_ALLOWED', 'allowed'), detail(is('FINISHED_TWO_ALLOWED', 'allowed')));
    check('a used-up allowance of two denies', is('FINISHED_TWO_USED', 'denied'), detail(is('FINISHED_TWO_USED', 'denied')));
    check('unlimited ignores the number of finished attempts', is('UNLIMITED_MANY_USED', 'allowed'), detail(is('UNLIMITED_MANY_USED', 'allowed')));
    check('a timed-out attempt blocks without a grant', is('TIMEOUT_NO_GRANT', 'denied'), detail(is('TIMEOUT_NO_GRANT', 'denied')));
    check('the timeout denial says it timed out', /timed out/i.test(g('TIMEOUT_NO_GRANT')), detail(/timed out/i.test(g('TIMEOUT_NO_GRANT'))));
    check('a newer retake grant unlocks the run', is('TIMEOUT_WITH_GRANT', 'allowed') && is('FINISHED_FRESH_GRANT', 'allowed'), detail(is('TIMEOUT_WITH_GRANT', 'allowed')));
    check('a stale retake grant does not unlock it', is('TIMEOUT_STALE_GRANT', 'denied') && is('FINISHED_STALE_GRANT', 'denied'), detail(is('FINISHED_STALE_GRANT', 'denied')));
    check('a run in flight is resumable', is('RESUME_IN_FLIGHT', 'allowed+resume'), detail(is('RESUME_IN_FLIGHT', 'allowed+resume')));
    check('a run past its duration is not resumable', is('EXPIRED_IN_FLIGHT', 'denied'), detail(is('EXPIRED_IN_FLIGHT', 'denied')));
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-quiz-attempts-profile'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
