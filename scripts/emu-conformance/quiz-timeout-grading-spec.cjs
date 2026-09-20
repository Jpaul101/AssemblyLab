// scripts/emu-conformance/quiz-timeout-grading-spec.cjs — the forced timeout
// close, and the self-inflicted failure cases that must NOT be excluded.
//
// Why this exists: a run that hits its time limit cannot be deferred, so it is
// recorded with whatever could be graded. Only a genuine grading outage may drop
// an item from the total. If a refusal to grade (429 rate limit, expired session)
// also dropped the item, a student could inflate their own score: answer wrong,
// exhaust the judge's rate limit, let the timer expire, and have the answer
// removed from the denominator instead of scored 0.
//
// Usage:
//   node quiz-timeout-grading-spec.cjs            judge unreachable (5xx/network)
//   node quiz-timeout-grading-spec.cjs rate        judge refuses with 429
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
  console.log('SKIP  quiz-timeout-grading-spec: Chrome not found.');
  process.exit(0);
}

const PAGE = path.join(ROOT, 'public', 'quiz-take.html');
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__quiz-timeout-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const QUIZ_ID = '77777777-7777-7777-7777-777777777777';
const mode = process.argv[2] === 'rate' ? 'rate' : 'unavailable';

// One MC question (3 pts, correct) + one code question (7 pts, answered WRONG).
// If the code item is excluded the score is 3/3 = 100%; if it is counted as 0 the
// score is 3/10 = 30%. That gap is the exploit.
const quiz = {
  id: QUIZ_ID,
  title: 'Timeout Grading Probe',
  type: 'mcq',
  status: 'published',
  durationMinutes: 30,
  createdBy: 'teacher-1',
  createdByName: 'Teacher One',
  settings: {},
  questions: [
    { id: 'q1', prompt: 'Pick A', type: 'multiple-choice', points: 3, options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correctIndex: 0, gradingRule: { mode: 'exact', passThreshold: 100 } },
    { id: 'q2', prompt: 'Print 5', type: 'code-output', points: 7, gradingKind: 'io', caseCount: 1, cases: [{ id: 'c1', input: '', output: '5', visible: true }], gradingRule: { mode: 'code-io', passThreshold: 100 } }
  ]
};

const PROFILE = { id: 'student-1', role: 'student', account_status: 'active', approved: true, firstname: 'Stu', lastname: 'Dent', email: 'stu@example.com' };

const stub = `
<script>
(function () {
  var QUIZ = ${JSON.stringify(quiz)};
  var PROFILE = ${JSON.stringify(PROFILE)};
  var MODE = ${JSON.stringify(mode)};
  window.__writes = [];
  window.__judgeCalls = 0;
  function rowsFor(table) {
    if (table === 'quizzes') return QUIZ;
    if (table === 'user_profiles') return [PROFILE];
    return [];
  }
  function chain(table) {
    var api = {
      select: function () { return api; },
      limit: function () { return api; },
      order: function () { return api; },
      eq: function () { return api; },
      in: function () { return api; },
      or: function () { return api; },
      update: function (patch) {
        return { eq: function (col, val) {
          window.__writes.push({ table: table, patch: patch, id: val });
          return { select: function () { return Promise.resolve({ data: [{ id: val }], error: null }); } };
        } };
      },
      insert: function (row) {
        window.__writes.push({ table: table, insert: row });
        return { select: function () { return { maybeSingle: function () { return Promise.resolve({ data: { id: 'new' }, error: null }); } }; } };
      },
      maybeSingle: function () { return Promise.resolve({ data: (rowsFor(table) || QUIZ), error: null }); },
      single: function () { return Promise.resolve({ data: (rowsFor(table) || QUIZ), error: null }); },
      then: function (res) { return Promise.resolve({ data: rowsFor(table), error: null }).then(res); },
      catch: function () { return api; }
    };
    return api;
  }
  window.supabase = {
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: { access_token: 'test-token', user: { id: 'student-1', email: 'stu@example.com' } } } }); },
      getUser: function () { return Promise.resolve({ data: { user: { id: 'student-1', email: 'stu@example.com' } } }); },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
      signOut: function () { return Promise.resolve({}); }
    },
    from: function (table) { return chain(table); },
    channel: function () { return { on: function () { return this; }, subscribe: function () { return this; }, track: function () { return this; } }; },
    rpc: function () { return chain('rpc'); }
  };
  // The judge always fails here: MODE chooses whether it is a genuine outage
  // (503, excludable) or a refusal to grade (429, must stay counted).
  window.fetch = function (url) {
    if (String(url).indexOf('/api/judge') !== -1) {
      window.__judgeCalls += 1;
      return Promise.resolve(MODE === 'rate'
        ? { ok: false, status: 429, json: function () { return Promise.resolve({ error: 'Too many submissions.', code: 'rate_limited' }); } }
        : { ok: false, status: 503, json: function () { return Promise.resolve({}); } });
    }
    return Promise.resolve({ ok: false, status: 404, json: function () { return Promise.resolve({}); } });
  };
  window.__alerts = [];
  window.alert = function (m) { window.__alerts.push(String(m)); };
  try {
    localStorage.setItem('userRole', 'student');
    window.__QUIZ_TAKE_MODE = true;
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
  '      pre.textContent = "@@" + L.join("\\n") + "@@"; document.body.appendChild(pre);',
  '    }',
  '    (async function () {',
  '      try {',
  '        if (!window.StudentQuiz || typeof window.StudentQuiz.submit !== "function") { L.push("NO_API"); return out(); }',
  '        var startBtn = document.getElementById("takeStartBtn");',
  '        if (startBtn) startBtn.click();',
  '        await new Promise(function (r) { setTimeout(r, 700); });',
  '        var st = window.StudentQuiz.getState();',
  '        if (!st.currentQuiz) { L.push("START_FAILED"); return out(); }',
  '        window.__writesBefore = (window.__writes || []).length;',
  '        st.startedAtMs = Date.now() - 60000;',
  '        st.sessionRowId = "row-1";',
  '        // MC answered correctly; the code answer is WRONG.',
  '        st.answers = { q1: "0", q2: "NOP\\nNOP" };',
  '        // Forced timeout close: the run cannot be deferred.',
  '        await window.StudentQuiz.submit({ timeout: true });',
  '        var writes = (window.__writes || []).slice(window.__writesBefore);',
  '        var attemptWrites = writes.filter(function (w) { return w.table === "quiz_attempts"; });',
  '        var payload = null;',
  '        attemptWrites.forEach(function (w) { if (!payload) payload = w.patch || w.insert; });',
  '        L.push("TIMEOUT=" + (window.__QUIZ_TAKE_MODE ? "yes" : "no"));',
  '        L.push("JUDGE_CALLS=" + window.__judgeCalls);',
  '        L.push("ATTEMPT_WRITES=" + attemptWrites.length);',
  '        L.push("STATUS=" + (payload ? String(payload.status) : "(no write)"));',
  '        L.push("EARNED=" + (payload ? String(payload.earnedPoints) : "?"));',
  '        L.push("AUTOGRADABLE=" + (payload ? String(payload.autoGradablePoints) : "?"));',
  '        L.push("PERCENT=" + (payload ? String(payload.percent) : "?"));',
  '      } catch (e) { L.push("THREW=" + (e && e.message)); }',
  '      out();',
  '    })();',
  '  }, 1500);',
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
  const url = 'file:///' + probePath.replace(/\\/g, '/') + '?quiz=' + QUIZ_ID;
  let dom = '';
  try {
    dom = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-first-run',
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-timeout-grading'),
      '--virtual-time-budget=20000', '--window-size=1400,900', '--dump-dom', url
    ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    dom = (e && e.stdout) ? String(e.stdout) : '';
  }

  const probe = readProbe(dom);
  check('the take page ran far enough to report', probe.length > 0, probe ? '' : 'no probe produced');

  if (probe.indexOf('NO_API') !== -1 || probe.indexOf('START_FAILED') !== -1) {
    check('the quiz started and submit() is reachable', false, probe);
  } else if (probe) {
    const g = function (key) {
      const m = probe.match(new RegExp('^' + key + '=(.*)$', 'm'));
      return m ? m[1] : '';
    };
    const detail = function (ok) { return ok ? undefined : probe; };

    // A timed-out run must be recorded: the timer already closed it.
    check('a forced timeout close still records the attempt', g('ATTEMPT_WRITES') === '1', detail(g('ATTEMPT_WRITES') === '1'));
    // The fixture answers every question, so the status is "submitted"; the
    // auto_submitted flag is reserved for runs closed with questions unanswered.
    // Either way it must be final — never left open and never pending_review.
    check('the timed-out attempt is finalized, not left open',
      ['submitted', 'auto_submitted'].indexOf(g('STATUS')) !== -1,
      detail(['submitted', 'auto_submitted'].indexOf(g('STATUS')) !== -1));

    if (mode === 'unavailable') {
      // Genuine outage: the item is excluded so an infrastructure failure does
      // not cost the student the 7 points. 3 earned / 3 possible.
      check('a grading outage excludes the item from the total', g('AUTOGRADABLE') === '3', detail(g('AUTOGRADABLE') === '3'));
      check('the outage therefore does not cost the student marks', g('PERCENT') === '100', detail(g('PERCENT') === '100'));
    } else {
      // Refusal to grade (429): the answer WAS assessable, it just was not
      // allowed. It stays counted as 0 so the rate limit cannot be farmed for
      // free marks. 3 earned / 10 possible.
      check('a rate-limited item is NOT excluded (no free marks)', g('AUTOGRADABLE') === '10', detail(g('AUTOGRADABLE') === '10'));
      check('a rate-limited item counts as 0', g('PERCENT') === '30', detail(g('PERCENT') === '30'));
      check('the wrong answer is not rewarded', Number(g('EARNED')) === 3, detail(Number(g('EARNED')) === 3));
    }
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-timeout-grading'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
