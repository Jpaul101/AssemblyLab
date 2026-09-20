// scripts/emu-conformance/class-activity-missed-spec.cjs — the class activity
// roster must distinguish "not started" from "missed".
//
// Why this exists: the roster is built from quiz_attempts, so a student with no
// attempt row was shown "Not started" whatever the deadline. Once a quiz closes,
// a teacher reading "Not started" cannot tell a student who still has time from
// one the deadline already passed, so the missed ones never stood out.
//
// Loads the real class-activity page with stub data and checks the tag, the
// summary count, and that an ungraded submission is never called Missed.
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
  console.log('SKIP  class-activity-missed-spec: Chrome not found.');
  process.exit(0);
}

const PAGE = path.join(ROOT, 'public', 'class-activity.html');
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__class-activity-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const CLASS_ID = 'c1111111-1111-1111-1111-111111111111';
const ASSIGN_ID = 'a1111111-1111-1111-1111-111111111111';
const QUIZ_ID = 'q1111111-1111-1111-1111-111111111111';
const DAY = 864e5;

// Four students covering every branch: scored, submitted-but-ungraded, missed,
// and still open with no attempt.
const PROFILES = [
  { id: 's1', firstname: 'Ada', lastname: 'Lovelace', email: 'ada@example.com' },
  { id: 's2', firstname: 'Alan', lastname: 'Turing', email: 'alan@example.com' },
  { id: 's3', firstname: 'Grace', lastname: 'Hopper', email: 'grace@example.com' },
  { id: 's4', firstname: 'Edsger', lastname: 'Dijkstra', email: 'edsger@example.com' }
];

const ATTEMPTS = [
  // Scored attempt.
  { id: 'x1', user_id: 's1', userId: 's1', quiz_id: QUIZ_ID, quizId: QUIZ_ID, percent: 90, status: 'submitted' },
  // Handed in with no score recorded: the roster must not call this one Missed,
  // and must not claim a score it does not have.
  { id: 'x2', user_id: 's2', userId: 's2', quiz_id: QUIZ_ID, quizId: QUIZ_ID, status: 'submitted' }
  // s3 and s4 have no attempt rows at all.
];

// Run twice: a closed quiz, then an open one, to prove the tag follows the deadline.
const MODE = process.argv[2] === 'open' ? 'open' : 'closed';
const dueAt = MODE === 'closed' ? new Date(Date.now() - 2 * DAY).toISOString() : new Date(Date.now() + 3 * DAY).toISOString();

const stub = `
<script>
(function () {
  var PROFILES = ${JSON.stringify(PROFILES)};
  var ATTEMPTS = ${JSON.stringify(ATTEMPTS)};
  var DUE = ${JSON.stringify(dueAt)};
  var QUIZ = { id: '${QUIZ_ID}', title: 'Deadline Probe Quiz', dueAt: DUE, publishDueAt: null };
  var ASSIGN = { id: '${ASSIGN_ID}', quiz_id: '${QUIZ_ID}', class_id: '${CLASS_ID}', created_by: 't1', created_at: new Date(Date.now() - 5 * 86400000).toISOString() };
  function rowsFor(table) {
    if (table === 'quiz_assignments') return [ASSIGN];
    if (table === 'lesson_assignments') return [];
    if (table === 'quizzes') return [QUIZ];
    if (table === 'quiz_attempts') return ATTEMPTS;
    return [];
  }
  function chain(table) {
    var api = {
      select: function () { return api; },
      limit: function () { return api; },
      eq: function () { return api; },
      in: function () { return api; },
      order: function () { return api; },
      maybeSingle: function () { return Promise.resolve({ data: (rowsFor(table) || [])[0] || null, error: null }); },
      single: function () { return Promise.resolve({ data: (rowsFor(table) || [])[0] || null, error: null }); },
      then: function (res) { return Promise.resolve({ data: rowsFor(table), error: null }).then(res); },
      catch: function () { return api; }
    };
    return api;
  }
  window.supabase = {
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: { user: { id: 't1', email: 'teacher@example.com' } } } }); },
      getUser: function () { return Promise.resolve({ data: { user: { id: 't1', email: 'teacher@example.com' } } }); },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
      signOut: function () { return Promise.resolve({}); }
    },
    from: function (table) { return chain(table); },
    channel: function () { return { on: function () { return this; }, subscribe: function () { return this; }, track: function () { return this; } }; },
    rpc: function () { return chain('rpc'); }
  };
  try { localStorage.setItem('userRole', 'professor'); } catch (e) {}
})();
</script>`;

// Override the real sections module after it loads: the roster and class list are
// inputs to this page, not the thing under test.
const sectionsStub = `
<script>
window.AssemblyLabSections = {
  myClasses: function () { return Promise.resolve([{ id: '${CLASS_ID}', title: 'BSIT 2-A', program: 'BSIT', year_level: '2' }]); },
  classRoster: function () { return Promise.resolve({ profiles: ${JSON.stringify(PROFILES)}, photos: {} }); },
  seriesLessons: function () { return Promise.resolve([]); }
};
</script>`;

const report = [
  '<script>',
  'window.addEventListener("load", function () {',
  '  var tries = 0;',
  '  var timer = setInterval(function () {',
  '    tries += 1;',
  '    var rows = document.querySelectorAll("#activityRoster li");',
  '    var settled = rows.length >= 4 || tries >= 60;',
  '    if (!settled) return;',
  '    clearInterval(timer);',
  '    var L = [];',
  '    Array.prototype.forEach.call(rows, function (li) {',
  '      var stat = li.querySelector(".roster-stats");',
  '      // The name is the span before the stats; its first text node only, since',
  '      // the span also carries a screen-reader copy of the email.',
  '      var nameEl = stat ? stat.previousElementSibling : null;',
  '      var name = "";',
  '      if (nameEl && nameEl.firstChild) name = String(nameEl.firstChild.textContent || "").replace(/\\s+/g, " ").trim();',
  '      var tagEl = li.querySelector(".roster-tag");',
  '      L.push("ROW=" + name + "|" + (stat ? stat.textContent.replace(/\\s+/g, " ").trim() : "(no stats)")',
  '        + "|" + (tagEl ? "tag:" + tagEl.textContent.trim() : "no-tag"));',
  '    });',
  '    var stats = document.getElementById("activityStats");',
  '    L.push("STATS=" + (stats ? stats.textContent.replace(/\\s+/g, " ").trim() : ""));',
  '    L.push("MISSED_TAGS=" + document.querySelectorAll("#activityRoster .roster-tag.is-missed").length);',
  '    L.push("OPENABLE=" + document.querySelectorAll("#activityRoster .roster-tag.is-missed").length);',
  '    // Dark mode must actually apply to the tag: a selector shaped like',
  '    // "body.dashboard .some-class" only works when that class is nested.',
  '    var anyTag = document.querySelector("#activityRoster .roster-tag.is-missed");',
  '    if (anyTag) {',
  '      L.push("TAG_LIGHT=" + getComputedStyle(anyTag).color + "/" + getComputedStyle(anyTag).backgroundColor);',
  '      document.documentElement.classList.add("dark-mode");',
  '      L.push("TAG_DARK_MATCHES=" + anyTag.matches("html.dark-mode body.dashboard .roster-tag.is-missed"));',
  '      L.push("TAG_DARK=" + getComputedStyle(anyTag).color + "/" + getComputedStyle(anyTag).backgroundColor);',
  '      document.documentElement.classList.remove("dark-mode");',
  '    }',
  '    var pre = document.createElement("pre"); pre.id = "probe";',
  '    pre.textContent = "@@" + L.join("\\n") + "@@";',
  '    document.body.appendChild(pre);',
  '  }, 200);',
  '});',
  '</script>'
].join('\n');

let harness = html.replace('<script src="js/sections.js"></script>', '<script src="js/sections.js"></script>\n' + sectionsStub);
harness = harness.replace('<script src="supabase-config.min.js"></script>', stub);
harness = harness.replace('</body>', report + '\n</body>');

function readProbe(dom) {
  const m = dom.match(/<pre[^>]*id="probe"[^>]*>@@([\s\S]*?)@@<\/pre>/);
  return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : '';
}

try {
  fs.writeFileSync(probePath, harness);
  const url = 'file:///' + probePath.replace(/\\/g, '/')
    + '?classId=' + CLASS_ID + '&assignId=' + ASSIGN_ID;
  let dom = '';
  try {
    dom = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-first-run',
      '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-class-activity-profile'),
      '--virtual-time-budget=15000', '--window-size=1440,1000', '--dump-dom', url
    ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    dom = (e && e.stdout) ? String(e.stdout) : '';
  }

  const probe = readProbe(dom);
  check('the activity page ran far enough to report', probe.length > 0, probe ? '' : 'no probe produced');

  if (probe) {
    const line = function (key) {
      const m = probe.match(new RegExp('^' + key + '=(.*)$', 'm'));
      return m ? m[1] : '';
    };
    const rowFor = function (name) {
      const m = probe.match(new RegExp('^ROW=' + name + '[^\\n]*$', 'm'));
      return m ? m[0] : '';
    };
    const detail = function (ok) { return ok ? undefined : probe; };

    check('every enrolled student is listed', (probe.match(/^ROW=/gm) || []).length === 4, detail((probe.match(/^ROW=/gm) || []).length === 4));
    check('a scored student shows their score', /90%/.test(rowFor('Ada Lovelace')), detail(/90%/.test(rowFor('Ada Lovelace'))));

    if (MODE === 'closed') {
      check('a never-attempted student is tagged Missed', /tag:Missed/.test(rowFor('Grace Hopper')), detail(/tag:Missed/.test(rowFor('Grace Hopper'))));
      check('the tag is applied to every missed student', line('MISSED_TAGS') === '2', detail(line('MISSED_TAGS') === '2'));
      check('a handed-in ungraded attempt is not called Missed', !/tag:Missed/.test(rowFor('Alan Turing')), detail(!/tag:Missed/.test(rowFor('Alan Turing'))));
      check('an attempt with no recorded score reads as awaiting grade', /Awaiting grade/.test(rowFor('Alan Turing')), detail(/Awaiting grade/.test(rowFor('Alan Turing'))));
      check('the summary counts the missed students', /2\s*missed/.test(line('STATS')), detail(/2\s*missed/.test(line('STATS'))));
      check('the tag restyles for dark mode', line('TAG_DARK_MATCHES') === 'true' && line('TAG_DARK') !== line('TAG_LIGHT'), detail(line('TAG_DARK') !== line('TAG_LIGHT')));
    } else {
      check('an open quiz tags nobody Missed', line('MISSED_TAGS') === '0', detail(line('MISSED_TAGS') === '0'));
      check('an unattempted student of an open quiz reads Not started', /Not started/.test(rowFor('Grace Hopper')), detail(/Not started/.test(rowFor('Grace Hopper'))));
      check('the summary omits a missed count when there are none', !/missed/.test(line('STATS')), detail(!/missed/.test(line('STATS'))));
    }
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
  try { fs.rmSync(path.join(ROOT, '.tmp-class-activity-profile'), { recursive: true, force: true }); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
