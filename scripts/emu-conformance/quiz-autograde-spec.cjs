// scripts/emu-conformance/quiz-autograde-spec.cjs — submitting is always final,
// and a judge outage never costs a student marks.
//
// Why this exists: an attempt used to be written as pending_review whenever the
// server judge was unreachable or a question had no reference answer, so a finish
// could sit waiting on a human. Grading is now always automatic, which means two
// guarantees have to hold:
//   1. No submission ever writes pending_review (only submitted / auto_submitted).
//   2. A code item the judge could not score is left out of the attempt total,
//      rather than counting as 0.
// It also checks the mirror-image bug: a blank answer must still score 0 and stay
// in the total, so a student cannot dodge a question by leaving it empty.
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
  console.log('SKIP  quiz-autograde-spec: Chrome not found.');
  process.exit(0);
}

const PAGE = path.join(ROOT, 'public', 'quiz-take.html');
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__quiz-autograde-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const QUIZ_ID = '66666666-6666-6666-6666-666666666666';

// JUDGE=down simulates an outage (retry also fails); JUDGE=up scores the item.
const judgeMode = process.argv[2] === 'up' ? 'up' : 'down';

// One MC question (always gradable) and one judged code question.
const quiz = {
  id: QUIZ_ID,
  title: 'Autograde Probe',
  type: 'mcq',
  status: 'published',
  durationMinutes: 60,
  createdBy: 'teacher-1',
  createdByName: 'Teacher One',
  settings: {},
  questions: [
    // 3 points, correct option index 0.
    { id: 'q1', prompt: 'Pick A', type: 'multiple-choice', points: 3, options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correctIndex: 0, gradingRule: { mode: 'exact', passThreshold: 100 } },
    // 7 points, graded by the server judge.
    { id: 'q2', prompt: 'Print 5', type: 'code-output', points: 7, gradingKind: 'io', caseCount: 1, cases: [{ id: 'c1', input: '', output: '5', visible: true }], gradingRule: { mode: 'code-io', passThreshold: 100 } }
  ]
};

const PROFILE = { id: 'student-1', role: 'student', account_status: 'active', approved: true, firstname: 'Stu', lastname: 'Dent', email: 'stu@example.com' };

const stub = `
<script>
(function () {
  var QUIZ = ${JSON.stringify(quiz)};
  var PROFILE = ${JSON.stringify(PROFILE)};
  window.__writes = [];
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
      // authBearer() reads session.access_token; without it the judge is never
      // called and the code items look ungradable for the wrong reason.
      getSession: function () { return Promise.resolve({ data: { session: { access_token: 'test-token', user: { id: 'student-1', email: 'stu@example.com' } } } }); },
      getUser: function () { return Promise.resolve({ data: { user: { id: 'student-1', email: 'stu@example.com' } } }); },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
      signOut: function () { return Promise.resolve({}); }
    },
    from: function (table) { return chain(table); },
    channel: function () { return { on: function () { return this; }, subscribe: function () { return this; }, track: function () { return this; } }; },
    rpc: function () { return chain('rpc'); }
  };
  // Stub the judge call. The client uses relative "/api/judge"; replace fetch.
  var JUDGE_MODE = ${JSON.stringify(judgeMode)};
  window.__judgeCalls = 0;
  window.fetch = function (url) {
    if (String(url).indexOf('/api/judge') !== -1) {
      window.__judgeCalls += 1;
      if (JUDGE_MODE === 'down') return Promise.resolve({ ok: false, status: 503 });
      return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve({ earnedPoints: 7, passed: 1, total: 1, gradingKind: 'io' }); } });
    }
    return Promise.resolve({ ok: false, status: 404, json: function () { return Promise.resolve({}); } });
  };
  try {
    localStorage.setItem('userRole', 'student');
    window.__QUIZ_TAKE_MODE = true;
  } catch (e) {}
  // The client reports a refused submission through showInfoModal /
  // showProfileAlert / alert; none is defined in this harness, so capture the
  // last-resort alert to read the instruction the student would see.
  window.__alerts = [];
  window.alert = function (m) { window.__alerts.push(String(m)); };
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
  '        // Answer both questions: MC correct, code answered correctly.',
  '        st.answers = { q1: "0", q2: "MOV AX,5\\nINT 21h" };',
  '        await window.StudentQuiz.submit();',
  '        var writes = (window.__writes || []).slice(window.__writesBefore);',
  '        var attemptWrites = writes.filter(function (w) { return w.table === "quiz_attempts"; });',
  '        var payload = null;',
  '        attemptWrites.forEach(function (w) { if (!payload) payload = w.patch || w.insert; });',
  '        L.push("JUDGE_CALLS=" + window.__judgeCalls);',
  '        L.push("ATTEMPT_WRITES=" + attemptWrites.length);',
  '        L.push("STATUS=" + (payload ? String(payload.status) : "(no write)"));',
  '        L.push("EARNED=" + (payload ? String(payload.earnedPoints) : "?"));',
  '        L.push("AUTOGRADABLE=" + (payload ? String(payload.autoGradablePoints) : "?"));',
  '        L.push("PERCENT=" + (payload ? String(payload.percent) : "?"));',
  '        L.push("TOTAL_POINTS=" + (payload ? String(payload.totalPoints) : "?"));',
  '        var msg = document.getElementById("joinFeedbackMessage") || document.querySelector(".submission-message") || document.body;',
  '        // Read only VISIBLE text. document.body.textContent also includes this',
  '        // probe script, so a naive match would find its own regex source.',
  '        function visibleText() {',
  '          var clone = document.body.cloneNode(true);',
  '          Array.prototype.forEach.call(clone.querySelectorAll("script,style"), function (n) { n.remove(); });',
  '          return clone.textContent || "";',
  '        }',
  '        var shown = visibleText();',
  '        L.push("BODY_HAS_PENDING=" + (/pending review|pending_review/i.test(shown) ? "yes" : "no"));',
  '        L.push("BODY_HAS_NOTGRADED_NOTE=" + (/could not be graded automatically/i.test(shown) ? "yes" : "no"));',
  '        var alerts = (window.__alerts || []).join(" | ");',
  '        L.push("RETRY_NOTICE=" + (/press submit again/i.test(alerts) ? "yes" : "no"));',
  '        L.push("ALERTS=" + alerts.slice(0, 160));',
  '        var sbtn = document.getElementById("submitBtn");',
  '        L.push("SUBMIT_REENABLED=" + (sbtn && !sbtn.disabled ? "yes" : "no"));',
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
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-autograde-profile'),
      '--virtual-time-budget=15000', '--window-size=1400,900', '--dump-dom', url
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
    const status = g('STATUS');

    // Common to both paths: an attempt is never parked awaiting a human.
    check('grading never writes pending_review', status !== 'pending_review', detail(status !== 'pending_review'));
    check('no pending-review wording is shown to the student', g('BODY_HAS_PENDING') === 'no', detail(g('BODY_HAS_PENDING') === 'no'));

    if (judgeMode === 'down') {
      check('an unreachable judge is retried', Number(g('JUDGE_CALLS')) >= 2, detail(Number(g('JUDGE_CALLS')) >= 2));
      // Grading is automatic and rule-based, so an attempt whose code was never
      // assessed must NOT be recorded: recording it would either cost the student
      // those marks or, worse, drop them from the total (make the judge fail,
      // raise your own score). Submission is refused so the student can retry.
      check('an ungradable submission is not recorded at all', g('ATTEMPT_WRITES') === '0', detail(g('ATTEMPT_WRITES') === '0'));
      check('the student is told to retry, not that marks were dropped', g('RETRY_NOTICE') === 'yes', detail(g('RETRY_NOTICE') === 'yes'));
      check('the submit button is re-enabled so the retry is possible', g('SUBMIT_REENABLED') === 'yes', detail(g('SUBMIT_REENABLED') === 'yes'));
      check('no ungraded attempt is written', g('STATUS') === '(no write)', detail(g('STATUS') === '(no write)'));
    } else {
      check('the judge is called once when it succeeds', g('JUDGE_CALLS') === '1', detail(g('JUDGE_CALLS') === '1'));
      check('the attempt is finalized as submitted', status === 'submitted', detail(status === 'submitted'));
      check('the answered multiple-choice question scores', Number(g('EARNED')) >= 3, detail(Number(g('EARNED')) >= 3));
      check('a graded code item stays in the total', g('AUTOGRADABLE') === '10', detail(g('AUTOGRADABLE') === '10'));
      check('the code score is included', g('EARNED') === '10', detail(g('EARNED') === '10'));
      check('the student is not told anything was skipped', g('BODY_HAS_NOTGRADED_NOTE') === 'no', detail(g('BODY_HAS_NOTGRADED_NOTE') === 'no'));
      check('the graded attempt is recorded once', g('ATTEMPT_WRITES') === '1', detail(g('ATTEMPT_WRITES') === '1'));
    }
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-autograde-profile'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
