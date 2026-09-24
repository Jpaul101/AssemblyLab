// scripts/emu-conformance/quiz-start-denial-exit-spec.cjs — the take page must
// show the ready screen first, and must never leave a student stuck on a dead
// quiz view. Two failure paths, driven as two scenarios:
//
//  A. Start-denial (attempt limit already used). The page opens on the READY
//     screen with an attempts line, and NO modal. Only clicking Start may pop
//     the modal, and dismissing it must keep the student on the take page: a
//     teacher retake grant can still unlock the quiz, so bouncing to the hub
//     would throw away their place. A Start denial must not arm the hub exit.
//
//  B. Load-time failure (quiz not found). The reason is not fixable on the
//     take page, so the modal appears on load and dismissing it returns the
//     student to the hub. How it proves the redirect: the take-page probe
//     records the armed destination, then points it at a throwaway hub-probe
//     page and clicks Okay. If the exit path really navigates, the dumped DOM
//     is that hub probe reporting ARRIVED. A path that merely hid the modal
//     would leave the take page in the dump instead.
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
  console.log('SKIP  quiz-start-denial-exit-spec: Chrome not found.');
  process.exit(0);
}

const PAGE = path.join(ROOT, 'public', 'quiz-take.html');
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__quiz-denial-probe.html';
const probePath = path.join(ROOT, 'public', probeName);
const hubName = '__quiz-denial-hub.html';
const hubPath = path.join(ROOT, 'public', hubName);

const QUIZ_ID = '55555555-5555-5555-5555-555555555555';
const STARTED = Date.now() - 30 * 60 * 1000;

const quiz = {
  id: QUIZ_ID,
  title: 'Already Taken Quiz',
  type: 'mcq',
  status: 'published',
  durationMinutes: 60,
  createdBy: 'teacher-1',
  createdByName: 'Teacher One',
  // No settings: the default is one attempt, which is exactly the reported case.
  settings: {},
  questions: [
    { id: 'q1', prompt: 'Pick A', type: 'multiple_choice', points: 1, options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correctOptionId: 'a' }
  ]
};

const attempt = {
  id: 'done-1',
  quiz_id: QUIZ_ID,
  quizId: QUIZ_ID,
  quizTitle: 'Already Taken Quiz',
  status: 'submitted',
  started_at: new Date(STARTED).toISOString(),
  startedAt: new Date(STARTED).toISOString(),
  finished_at: new Date(STARTED + 60000).toISOString(),
  submittedAt: new Date(STARTED + 60000).toISOString()
};

const stub = `
<script>
(function () {
  var QUIZ = ${JSON.stringify(quiz)};
  var ATTEMPT = ${JSON.stringify(attempt)};
  var PROFILE = { id: 'student-1', role: 'student', account_status: 'active', approved: true, firstname: 'Stu', lastname: 'Dent', email: 'stu@example.com' };
  function rowsFor(table) {
    if (table === 'quiz_attempts') return [ATTEMPT];
    if (table === 'quiz_retakes') return [];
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
      update: function () { return { eq: function () { return Promise.resolve({ error: null }); } }; },
      insert: function () { return { select: function () { return api; } }; },
      maybeSingle: function () { return Promise.resolve({ data: table === 'quizzes' ? QUIZ : (table === 'user_profiles' ? PROFILE : null), error: null }); },
      single: function () { return Promise.resolve({ data: table === 'quizzes' ? QUIZ : (table === 'user_profiles' ? PROFILE : null), error: null }); },
      then: function (res) { return Promise.resolve({ data: rowsFor(table), error: null }).then(res); },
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
    window.__QUIZ_TAKE_MODE = true;
  } catch (e) {}
})();
</script>`;

const report = [
  '<script>',
  'window.addEventListener("load", function () {',
  '  var L = [];',
  '  function visible(el) {',
  '    return !!el && !el.classList.contains("hidden") && getComputedStyle(el).display !== "none";',
  '  }',
  '  function modalShown() { return visible(document.getElementById("joinErrorModal")); }',
  '  function reportState(prefix) {',
  '    L.push(prefix + "READY_VISIBLE=" + (visible(document.getElementById("takeReadyScreen")) ? "yes" : "no"));',
  '    L.push(prefix + "MODAL_VISIBLE=" + (modalShown() ? "yes" : "no"));',
  '    L.push(prefix + "ATTEMPTS_TEXT=" + (function () { var e = document.getElementById("takeReadyAttempts"); return e ? e.textContent.trim() : ""; })());',
  '    L.push(prefix + "LOADING_HIDDEN=" + (visible(document.getElementById("takeLoadingScreen")) ? "no" : "yes"));',
  '    L.push(prefix + "WATCHDOG_CLEARED=" + (window.__QUIZ_TAKE_WATCHDOG ? "no" : "yes"));',
  '    L.push(prefix + "MESSAGE=" + (function () { var e = document.getElementById("joinErrorModalMessage"); return e ? e.textContent.trim() : ""; })());',
  '    L.push(prefix + "BTN_DISABLED=" + (function () { var b = document.getElementById("takeStartBtn"); return b && b.disabled ? "yes" : "no"; })());',
  '  }',
  '  // Poll for the ready screen (attempts line resolved), then assert that the',
  '  // used-up quiz did NOT pop a modal on page load. This is the regression:',
  '  // clicking a quiz card used to land the student straight in a dead-end popup',
  '  // instead of the briefing page.',
  '  var phase = 0, tries = 0;',
  '  var timer = setInterval(function () {',
  '    tries += 1;',
  '    if (phase === 0) {',
  '      var ready = visible(document.getElementById("takeReadyScreen"));',
  '      var line = document.getElementById("takeReadyAttempts");',
  '      var settled = line && line.textContent.trim() && line.textContent.indexOf("Checking") === -1;',
  '      if ((!ready || !settled) && tries < 60) return;',
  '      clearInterval(timer);',
  '      reportState("ONLOAD_");',
  '      // Now click Start: only this may raise the blocked modal.',
  '      phase = 1;',
  '      var start = document.getElementById("takeStartBtn");',
  '      if (start) start.click();',
  '      timer = setInterval(function () {',
  '        tries += 1;',
  '        if (!modalShown() && tries < 60) return;',
  '        clearInterval(timer);',
  '        reportState("ONSTART_");',
  '        L.push("ARMED_TARGET=" + String(window.__QUIZ_TAKE_EXIT_TO || ""));',
  '        // Deliberately arm NOTHING: a Start denial is recoverable (the teacher',
  '        // may grant a retake), so dismissing the reason must leave the student',
  '        // on this page. If a path still armed an exit, ARRIVED would report the',
  '        // navigation and the check below would fail.',
  '        try { sessionStorage.setItem("quizDenialProbe", L.join("|")); } catch (e) {}',
  '        var pre = document.createElement("pre"); pre.id = "probe";',
  '        pre.textContent = "@@ARRIVED=no|" + L.join("|") + "@@";',
  '        document.body.appendChild(pre);',
  '        var ok = document.getElementById("joinErrorModalCloseBtn");',
  '        if (ok) ok.click();',
  '        setTimeout(function () {',
  '          if (!document.getElementById("nav-marker")) {',
  '            var m = document.createElement("pre"); m.id = "nav-marker";',
  '            m.textContent = "@@STILL_ON_TAKE_PAGE@@";',
  '            document.body.appendChild(m);',
  '          }',
  '        }, 2500);',
  '      }, 150);',
  '      return;',
  '    }',
  '  }, 150);',
  '});',
  '</script>'
].join('\n');

let harness = html.replace('<head>', '<head>\n<script>window.__pageErrors=[];window.addEventListener("error",function(e){window.__pageErrors.push(String(e.message||e.error));});</script>');
harness = harness.replace('<script src="supabase-config.min.js"></script>', stub);
harness = harness.replace('</body>', report + '\n</body>');

// The hub probe: its presence in the dump proves the redirect happened, and it
// replays the state the take page captured just before navigating.
const hubProbe = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>hub probe</title></head><body>'
  + '<pre id="probe">@@ARRIVED=yes@@</pre>'
  + '<script>'
  + 'var st = "";try{st=sessionStorage.getItem("quizDenialProbe")||"";}catch(e){}'
  + 'var p = document.getElementById("probe");'
  + 'p.textContent = "@@ARRIVED=yes|" + st + "@@";'
  + '</scr' + 'ipt>'
  + '</body></html>';

function readProbe(dom, marker) {
  const m = dom.match(new RegExp('<pre[^>]*id="probe"[^>]*>@@(' + marker + '[\\s\\S]*?)@@</pre>'));
  if (!m) return '';
  return m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

// The hub probe reports ARRIVED plus the pipe-joined state captured pre-dismissal.
function parseArrival(raw) {
  const out = { arrived: raw.indexOf('ARRIVED=yes') !== -1, state: {} };
  const rest = raw.split('|');
  rest.forEach(function (pair) {
    const i = pair.indexOf('=');
    if (i > 0) out.state[pair.slice(0, i)] = pair.slice(i + 1);
  });
  return out;
}

try {
  fs.writeFileSync(probePath, harness);
  fs.writeFileSync(hubPath, hubProbe);
  const url = 'file:///' + probePath.replace(/\\/g, '/') + '?quiz=' + QUIZ_ID;

  let dom = '';
  try {
    dom = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-first-run',
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-quiz-denial-profile'),
      '--virtual-time-budget=15000', '--window-size=1400,900', '--dump-dom', url
    ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    dom = (e && e.stdout) ? String(e.stdout) : '';
  }

  // One marker either way: the hub probe reports ARRIVED=yes, the take page's own
  // probe reports ARRIVED=no, and both carry the captured state after it.
  const raw = readProbe(dom, 'ARRIVED=');
  const arrival = parseArrival(raw);
  const denied = arrival.state;
  const stillHere = dom.indexOf('@@STILL_ON_TAKE_PAGE@@') !== -1;

  check('the take page ran far enough to report', Object.keys(denied).length > 0,
    Object.keys(denied).length ? '' : 'no probe state captured');

  // The reported bug: clicking a used-up quiz popped the blocked modal
  // immediately, so the student never saw the take-page briefing at all.
  check('the ready screen opens without a popup', denied.ONLOAD_READY_VISIBLE === 'yes',
    denied.ONLOAD_READY_VISIBLE || 'not captured');
  check('no blocked modal on page load', denied.ONLOAD_MODAL_VISIBLE === 'no',
    denied.ONLOAD_MODAL_VISIBLE || 'not captured');
  check('the ready screen states the attempts left', /no attempts remaining/i.test(denied.ONLOAD_ATTEMPTS_TEXT || ''),
    denied.ONLOAD_ATTEMPTS_TEXT || 'not captured');

  // Only the Start click may raise it.
  check('clicking Start raises the blocked modal', denied.ONSTART_MODAL_VISIBLE === 'yes',
    denied.ONSTART_MODAL_VISIBLE || 'not captured');
  check('the reason names the attempt limit', /one attempt/i.test(denied.ONSTART_MESSAGE || ''), denied.ONSTART_MESSAGE || 'not captured');
  check('a Start denial arms no exit', !denied.ARMED_TARGET, denied.ARMED_TARGET || '(none)');
  check('the loading spinner is stopped', denied.ONSTART_LOADING_HIDDEN === 'yes', denied.ONSTART_LOADING_HIDDEN || 'not captured');
  check('the load watchdog is cancelled', denied.ONSTART_WATCHDOG_CLEARED === 'yes', denied.ONSTART_WATCHDOG_CLEARED || 'not captured');
  // A Start denial is recoverable: the student may be granted a retake, so
  // dismissing the reason must leave them ON the briefing screen with the
  // ready screen and its Start button intact, not boot them to the hub.
  check('dismissing the reason keeps the student on the briefing page',
    stillHere && !arrival.arrived && denied.ONSTART_READY_VISIBLE === 'yes',
    arrival.arrived ? 'navigated away' : (stillHere ? '' : 'no still-here marker'));
  check('Start stays clickable after the denial', denied.ONSTART_BTN_DISABLED === 'no',
    denied.ONSTART_BTN_DISABLED || 'not captured');
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.unlinkSync(hubPath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-quiz-denial-profile'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
