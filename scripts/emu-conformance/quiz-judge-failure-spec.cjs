// scripts/emu-conformance/quiz-judge-failure-spec.cjs — what happens when the
// grader cannot score a code answer, and what the student is told.
//
// Why this exists: every non-OK response used to be treated as a transient outage.
// The client retried four times and then said "Grading is briefly unavailable. Press
// Submit again" — misleading for a permanent failure. Serving the app from a plain
// static server (Live Server on :5500) returns 405 to POST /api/judge, so a student
// there was told to retry an endpoint that does not exist. Two guarantees now:
//   1. Only a genuine availability failure is retried.
//   2. The message matches the cause, so "press Submit again" appears only when
//      retrying can actually help.
//
// Usage:
//   node quiz-judge-failure-spec.cjs              405, non-JSON  (static server)
//   node quiz-judge-failure-spec.cjs ungradable   404 JSON, question not gradable
//   node quiz-judge-failure-spec.cjs outage       503           (transient)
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
  return candidates.find(function (p) { return fs.existsSync(p); });
}

const chrome = findChrome();
if (!chrome) {
  console.log('SKIP  quiz-judge-failure-spec: Chrome not found.');
  process.exit(0);
}

const MODE = ['ungradable', 'outage'].indexOf(process.argv[2]) !== -1 ? process.argv[2] : 'static';

const PAGE = path.join(ROOT, 'public', 'quiz-take.html');
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__quiz-judgefail-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const QUIZ_ID = '88888888-8888-8888-8888-888888888888';
const PROFILE = { id: 'student-1', role: 'student', account_status: 'active', approved: true, firstname: 'Stu', lastname: 'Dent', email: 'stu@example.com' };

const quiz = {
  id: QUIZ_ID,
  title: 'Judge Failure Probe',
  type: 'mcq',
  status: 'published',
  durationMinutes: 60,
  createdBy: 'teacher-1',
  createdByName: 'Teacher One',
  settings: {},
  questions: [
    { id: 'q1', prompt: 'Pick A', type: 'multiple-choice', points: 3, options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correctIndex: 0, gradingRule: { mode: 'exact', passThreshold: 100 } },
    { id: 'q2', prompt: 'Print 5', type: 'code-output', points: 7, gradingKind: 'io', caseCount: 1, cases: [{ id: 'c1', input: '', output: '5', visible: true }], gradingRule: { mode: 'code-io', passThreshold: 100 } }
  ]
};

// The stubbed response for this run.
const RESPONSES = {
  static: "{ ok: false, status: 405, headers: { get: function () { return 'text/html'; } }, clone: function () { return { json: function () { return Promise.reject(new Error('not json')); } }; }, json: function () { return Promise.reject(new Error('not json')); } }",
  ungradable: "{ ok: false, status: 404, headers: { get: function () { return 'application/json'; } }, clone: function () { return { json: function () { return Promise.resolve({ error: 'Question is not auto-gradable.' }); } }; }, json: function () { return Promise.resolve({ error: 'Question is not auto-gradable.' }); } }",
  outage: "{ ok: false, status: 503, headers: { get: function () { return 'text/html'; } }, clone: function () { return { json: function () { return Promise.reject(new Error('not json')); } }; }, json: function () { return Promise.reject(new Error('not json')); } }"
};

const stub = `
<script>
(function () {
  var QUIZ = ${JSON.stringify(quiz)};
  var PROFILE = ${JSON.stringify(PROFILE)};
  var RESP = ${RESPONSES[MODE]};
  window.__judgeCalls = 0;
  window.__writes = [];
  function rowsFor(table) {
    if (table === 'quizzes') return [QUIZ];
    if (table === 'user_profiles') return [PROFILE];
    return [];
  }
  function chain(table) {
    var api = {
      select: function () { return api; }, limit: function () { return api; },
      order: function () { return api; }, eq: function () { return api; },
      in: function () { return api; }, or: function () { return api; },
      update: function (patch) {
        return { eq: function (col, val) {
          window.__writes.push({ patch: patch, id: val });
          return { select: function () { return Promise.resolve({ data: [{ id: val }], error: null }); } };
        } };
      },
      insert: function (row) { window.__writes.push({ insert: row }); return { select: function () { return { maybeSingle: function () { return Promise.resolve({ data: { id: 'new' }, error: null }); } }; } }; },
      maybeSingle: function () { return Promise.resolve({ data: rowsFor(table)[0] || null, error: null }); },
      single: function () { return Promise.resolve({ data: rowsFor(table)[0] || null, error: null }); },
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
    from: function (t) { return chain(t); },
    channel: function () { return { on: function () { return this; }, subscribe: function () { return this; }, track: function () { return this; } }; },
    rpc: function () { return chain('rpc'); }
  };
  window.fetch = function (url) {
    if (String(url).indexOf('/api/judge') !== -1) {
      window.__judgeCalls += 1;
      return Promise.resolve(RESP);
    }
    return Promise.resolve({ ok: false, status: 404, json: function () { return Promise.resolve({}); } });
  };
  window.__alerts = [];
  window.alert = function (m) { window.__alerts.push(String(m)); };
  try { localStorage.setItem('userRole', 'student'); window.__QUIZ_TAKE_MODE = true; } catch (e) {}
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
  '        st.answers = { q1: "0", q2: "MOV AX,5" };',
  '        await window.StudentQuiz.submit();',
  '        await new Promise(function (r) { setTimeout(r, 300); });',
  '        var writes = (window.__writes || []).slice(window.__writesBefore);',
  '        L.push("JUDGE_CALLS=" + window.__judgeCalls);',
  '        L.push("ATTEMPT_WRITES=" + writes.filter(function (w) { return w.patch || w.insert; }).length);',
  '        function visibleText() {',
  '          var c = document.body.cloneNode(true);',
  '          Array.prototype.forEach.call(c.querySelectorAll("script,style"), function (n) { n.remove(); });',
  '          return c.textContent || "";',
  '        }',
  '        L.push("ALERTS=" + (window.__alerts || []).join(" || ").replace(/\\s+/g, " "));',
  '        var shown = visibleText();',
  '        // The message may arrive as a modal (visible text) or, when no modal',
  '        // helper exists, as an alert. Search both, or the assertions look in the',
  '        // wrong place and pass for the wrong reason.',
  '        var all = shown + " " + (window.__alerts || []).join(" ");',
  '        L.push("SAYS_RETRY=" + (/press submit again/i.test(all) ? "yes" : "no"));',
  '        L.push("SAYS_NPM_DEV=" + (/npm run dev/i.test(all) ? "yes" : "no"));',
  '        L.push("SAYS_TEACHER=" + (/tell your teacher/i.test(all) ? "yes" : "no"));',
  '        var sbtn = document.getElementById("submitBtn");',
  '        L.push("RESUBMITTABLE=" + (sbtn && !sbtn.disabled ? "yes" : "no"));',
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
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-judgefail'),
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
    const calls = Number(g('JUDGE_CALLS'));

    check('the submit button is re-enabled so a retry is possible', g('RESUBMITTABLE') === 'yes', detail(g('RESUBMITTABLE') === 'yes'));

    if (MODE === 'outage') {
      // A real outage IS worth retrying.
      check('a transient outage is retried', calls > 1, detail(calls > 1));
      check('a transient outage says to press Submit again', g('SAYS_RETRY') === 'yes', detail(g('SAYS_RETRY') === 'yes'));
      check('a transient outage is not blamed on the setup', g('SAYS_NPM_DEV') === 'no', detail(g('SAYS_NPM_DEV') === 'no'));
    } else {
      // A permanent failure must not be retried, and must not tell the student to
      // retry something that cannot succeed.
      check('a permanent failure is not retried', calls === 1, detail(calls === 1));
      check('a permanent failure does NOT say to press Submit again', g('SAYS_RETRY') === 'no', detail(g('SAYS_RETRY') === 'no'));
      check('nothing is recorded as an attempt', g('ATTEMPT_WRITES') === '0', detail(g('ATTEMPT_WRITES') === '0'));
    }

    if (MODE === 'static') {
      check('a missing endpoint names the local setup', g('SAYS_NPM_DEV') === 'yes', detail(g('SAYS_NPM_DEV') === 'yes'));
    }
    if (MODE === 'ungradable') {
      check('an ungradable question tells the student to tell their teacher', g('SAYS_TEACHER') === 'yes', detail(g('SAYS_TEACHER') === 'yes'));
    }
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-judgefail'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
