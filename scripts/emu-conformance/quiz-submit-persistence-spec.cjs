// scripts/emu-conformance/quiz-submit-persistence-spec.cjs — drive the real
// quiz submission and check how it persists to quiz_attempts.
//
// Why this exists: submitting used to INSERT a final row and leave the run's
// in_progress row open. That orphan kept the hub offering "Resume Quiz" with a
// live countdown, and gave the teacher roster two rows for one student (it keeps
// the newest started_at, and both rows carry the session start). The run must
// now be closed out in place: one attempt, one row.
//
// Also covers the fallback: if the row cannot be updated (RLS without migration
// 019's update_own policy, or a deleted row) the submission must still be
// recorded via insert, so no work is ever lost.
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
  console.log('SKIP  quiz-submit-persistence-spec: Chrome not found.');
  process.exit(0);
}

const PAGE = path.join(ROOT, 'public', 'quiz-take.html');
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__quiz-submit-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const QUIZ_ID = '33333333-3333-3333-3333-333333333333';
const SESSION_ID = 'session-row-1';

const quiz = {
  id: QUIZ_ID,
  title: 'Persistence Probe Quiz',
  type: 'mcq',
  status: 'published',
  durationMinutes: 60,
  createdBy: 'teacher-1',
  quizAuthorName: 'Teacher One',
  source: { kind: 'global' },
  questions: [
    { id: 'q1', prompt: 'Pick A', type: 'multiple_choice', points: 1, options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correctOptionId: 'a' },
    { id: 'q2', prompt: 'Pick B', type: 'multiple_choice', points: 1, options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correctOptionId: 'b' }
  ]
};

// MODE=update  -> the session row update succeeds (the happy path)
// MODE=blocked -> the update is refused, forcing the insert fallback
const mode = process.argv[2] === 'blocked' ? 'blocked' : 'update';

const stub = `
<script>
(function () {
  var QUIZ = ${JSON.stringify(quiz)};
  var PROFILE = { id: 'student-1', role: 'student', account_status: 'active', approved: true, firstname: 'Stu', lastname: 'Dent', email: 'stu@example.com' };
  var MODE = ${JSON.stringify(mode)};
  window.__writes = [];
  function chain(table) {
    var state = { table: table };
    var api = {
      select: function () { return api; },
      limit: function () { return api; },
      order: function () { return api; },
      eq: function (col, val) { state.col = col; state.val = val; return api; },
      in: function () { return api; },
      or: function () { return api; },
      update: function (patch) {
        var target = { table: table, patch: patch };
        var upd = {
          eq: function (col, val) {
            target.id = val;
            window.__writes.push(target);
            if (MODE === 'blocked') {
              // RLS refusal: an error, so the client must fall back to insert.
              return { select: function () { return Promise.resolve({ data: null, error: { message: 'permission denied' } }); } };
            }
            return { select: function () { return Promise.resolve({ data: [{ id: val }], error: null }); } };
          }
        };
        return upd;
      },
      insert: function (row) {
        window.__writes.push({ table: table, insert: row });
        return { select: function () { return { maybeSingle: function () { return Promise.resolve({ data: { id: 'new-row' }, error: null }); } }; },
                 then: function (r) { return Promise.resolve({ data: [{ id: 'new-row' }], error: null }).then(r); } };
      },
      maybeSingle: function () { return Promise.resolve({ data: rowFor(state.table), error: null }); },
      single: function () { return Promise.resolve({ data: rowFor(state.table), error: null }); },
      then: function (res) {
        var data = state.table === 'quizzes' ? QUIZ : (state.table === 'user_profiles' ? PROFILE : []);
        return Promise.resolve({ data: data, error: null }).then(res);
      },
      catch: function () { return api; }
    };
    return api;
  }
  function rowFor(table) {
    if (table === 'quizzes') return QUIZ;
    if (table === 'user_profiles') return PROFILE;
    return null;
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
    window.__QUIZ_TAKE_MODE = true;
    window.__presetSessionRowId = '${SESSION_ID}';
    window.__probeLog = [];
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
  '        window.__queryParms = location.search;',
  '        L.push("SEARCH=" + location.search);',
  '        L.push("API=" + (window.StudentQuiz && typeof window.StudentQuiz.submit));',
  '        if (!window.StudentQuiz || typeof window.StudentQuiz.submit !== "function") { L.push("NO_API"); return out(); }',
  '        var st = window.StudentQuiz.getState();',
  '        L.push("HAS_QUIZ=" + !!st.currentQuiz);',
  '        L.push("TAKE_MODE=" + String(window.__QUIZ_TAKE_MODE));',
  '        L.push("LOG=" + JSON.stringify(window.__probeLog || []).slice(0, 300));',
  '        // currentQuiz is still null here by design: the take page parks on its',
  '        // ready screen until Start runs beginQuizSession.',
  '        var startBtn = document.getElementById("takeStartBtn");',
  '        if (startBtn) startBtn.click();',
  '        await new Promise(function (r) { setTimeout(r, 700); });',
  '        st = window.StudentQuiz.getState();',
  '        L.push("STARTED=" + (!!st.currentQuiz && st.currentQuestionIndex === 0 ? "yes" : "no"));',
  '        if (!st.currentQuiz) { L.push("START_DID_NOT_APPLY"); return out(); }',
  '        // Ignore the row-creation insert that starting performs; the checks are',
  '        // about what the SUBMISSION writes.',
  '        window.__writesBefore = (window.__writes || []).length;',
  '        st.startedAtMs = Date.now() - 120000;',
  '        st.sessionRowId = window.__presetSessionRowId;',
  '        st.answers = { q1: "a", q2: "b" };',
  '        await window.StudentQuiz.submit();',
  '        var writes = (window.__writes || []).slice(window.__writesBefore);',
  '        var attemptWrites = writes.filter(function (w) { return w.table === "quiz_attempts"; });',
  '        var updates = attemptWrites.filter(function (w) { return !!w.patch; });',
  '        var inserts = attemptWrites.filter(function (w) { return !!w.insert; });',
  '        L.push("ATTEMPT_WRITES=" + attemptWrites.length);',
  '        L.push("UPDATES=" + updates.length);',
  '        L.push("INSERTS=" + inserts.length);',
  '        L.push("UPDATE_TARGET=" + (updates[0] ? updates[0].id : ""));',
  '        L.push("UPDATE_STATUS=" + (updates[0] ? String(updates[0].patch.status) : ""));',
  '        L.push("UPDATE_HAS_FINISHED=" + (updates[0] && updates[0].patch.finished_at ? "yes" : "no"));',
  '        L.push("UPDATE_HAS_ANSWERS=" + (updates[0] && updates[0].patch.answers && updates[0].patch.answers.q1 ? "yes" : "no"));',
  '        L.push("INSERT_STATUS=" + (inserts[0] ? String(inserts[0].insert.status) : ""));',
  '        L.push("SESSION_CLEARED=" + (st.sessionRowId === null ? "yes" : "no"));',
  '        L.push("DRAFT_CLEARED=" + (localStorage.getItem("studentQuizDraft_student-1_' + QUIZ_ID + '") === null ? "yes" : "no"));',
  '      } catch (e) { L.push("THREW=" + (e && e.message)); }',
  '      out();',
  '    })();',
  '  }, 1500);',
  '});',
  '</script>'
].join('\n');

let harness = html.replace('<head>', '<head>\n<script>window.__pageErrors=[];window.__probeLog=[];window.addEventListener("error",function(e){window.__pageErrors.push(String(e.message||e.error));});' +
  'var __cl=console.log,__cw=console.warn,__ce=console.error;' +
  'console.log=function(){try{window.__probeLog.push("log: "+Array.prototype.slice.call(arguments).join(" "));}catch(x){}return __cl.apply(console,arguments);};' +
  'console.warn=function(){try{window.__probeLog.push("warn: "+Array.prototype.slice.call(arguments).join(" "));}catch(x){}return __cw.apply(console,arguments);};' +
  'console.error=function(){try{window.__probeLog.push("err: "+Array.prototype.slice.call(arguments).join(" "));}catch(x){}return __ce.apply(console,arguments);};' +
  '</script>');
harness = harness.replace('<script src="supabase-config.min.js"></script>', stub);
harness = harness.replace('</body>', report + '\n</body>');

function readReport(dom) {
  const m = dom.match(/<pre[^>]*id="probe"[^>]*>([\s\S]*?)<\/pre>/);
  return m ? m[1]
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : '';
}

try {
  fs.writeFileSync(probePath, harness);
  // The take page resolves the quiz from ?quiz=<id>; without it nothing is applied.
  const url = 'file:///' + probePath.replace(/\\/g, '/') + '?quiz=' + QUIZ_ID;
  let dom = '';
  try {
    dom = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-first-run',
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-quiz-submit-profile'),
      '--virtual-time-budget=12000', '--window-size=1400,900', '--dump-dom', url
    ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    dom = (e && e.stdout) ? String(e.stdout) : '';
  }

  const probe = readReport(dom);
  check('the take page ran far enough to report', probe.length > 0, probe ? '' : 'no probe produced');

  if (probe.indexOf('NO_API') !== -1 || probe.indexOf('NO_QUIZ_APPLIED') !== -1) {
    const errs = dom.match(/__pageErrors=(\[[\s\S]*?\])/);
    check('the quiz was applied and submit() is reachable', false,
      probe + ' | pageErrors=' + (errs ? errs[1] : 'none') + ' | href=' + (/<title>([^<]*)<\/title>/.exec(dom) || [])[1]);
  } else if (probe) {
    const g = function (key) {
      const m = probe.match(new RegExp('^' + key + '=(.*)$', 'm'));
      return m ? m[1] : '';
    };
    const ok = function (key, want) { return g(key) === want; };
    const detail = function (condition) { return condition ? undefined : probe; };

    if (mode === 'update') {
      const status = g('UPDATE_STATUS');
      check('submitting closes the session row in place', ok('UPDATES', '1') && ok('UPDATE_TARGET', SESSION_ID), detail(ok('UPDATES', '1') && ok('UPDATE_TARGET', SESSION_ID)));
      check('no second attempt row is inserted', ok('INSERTS', '0'), detail(ok('INSERTS', '0')));
      // Grading is automatic, so an attempt is finalized on submit. pending_review
      // is retired and must never be written again.
      check('the closed row is finalized as submitted', ok('UPDATE_STATUS', 'submitted'), detail(ok('UPDATE_STATUS', 'submitted')));
      check('the closed row records a finish time', ok('UPDATE_HAS_FINISHED', 'yes'), detail(ok('UPDATE_HAS_FINISHED', 'yes')));
      check('the closed row records the submitted answers', ok('UPDATE_HAS_ANSWERS', 'yes'), detail(ok('UPDATE_HAS_ANSWERS', 'yes')));
      check('the in-memory session id is released', ok('SESSION_CLEARED', 'yes'), detail(ok('SESSION_CLEARED', 'yes')));
      check('the local draft is removed', ok('DRAFT_CLEARED', 'yes'), detail(ok('DRAFT_CLEARED', 'yes')));
    } else {
      check('a refused update falls back to inserting the final row', ok('UPDATES', '1') && ok('INSERTS', '1'), detail(ok('UPDATES', '1') && ok('INSERTS', '1')));
      check('the fallback insert is finalized as submitted', ok('INSERT_STATUS', 'submitted'), detail(ok('INSERT_STATUS', 'submitted')));
      check('the submission is not lost', ok('INSERTS', '1'), detail(ok('INSERTS', '1')));
    }
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-quiz-submit-profile'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
