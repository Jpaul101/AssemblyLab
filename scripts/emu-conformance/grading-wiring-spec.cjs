// scripts/emu-conformance/grading-wiring-spec.cjs — the shared grading module must
// actually be loaded, and the pass mark must have exactly one definition.
//
// Why this exists: the pass mark used to be a literal scattered across eight
// places, and the teacher surfaces disagreed with the student result screen (70 vs
// 75). Moving it into grading-rules.js only holds if (a) every page that uses it
// loads the module, and (b) the module loads BEFORE the scripts that call it —
// otherwise isPass() is undefined at call time and a verdict silently breaks.
//
// Static file checks, so it needs no browser and runs in CI.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}

const htmlFiles = fs.readdirSync(PUB).filter((f) => f.endsWith('.html'));
const jsFiles = fs.readdirSync(path.join(PUB, 'js')).filter((f) => f.endsWith('.js'));

// ── 1. load order ─────────────────────────────────────────────────────────
// Any page whose scripts reference AssemblyLabGrading must include the module tag,
// and it must come before the first script that could call into it.
const CONSUMERS = ['js/dashboard.js', 'js/class-activity.js', 'js/teacher-reports.js', 'js/professor-sections.js', 'js/student-quiz.js', 'js/code-io-judge.js'];

let orderProblems = [];
let pagesWithModule = [];
for (const page of htmlFiles) {
  const text = fs.readFileSync(path.join(PUB, page), 'utf8');
  const tagAt = text.indexOf('js/grading-rules.js');
  const usesModule = /AssemblyLabGrading/.test(text) || CONSUMERS.some((c) => text.indexOf('src="' + c) !== -1);
  if (tagAt === -1) {
    if (usesModule) orderProblems.push(page + ': uses grading-rules but no tag');
    continue;
  }
  pagesWithModule.push(page);
  // The tag must precede the first consumer script.
  let firstConsumerAt = -1;
  for (const c of CONSUMERS) {
    const at = text.indexOf('src="' + c);
    if (at !== -1 && (firstConsumerAt === -1 || at < firstConsumerAt)) firstConsumerAt = at;
  }
  if (firstConsumerAt !== -1 && firstConsumerAt < tagAt) {
    orderProblems.push(page + ': grading-rules.js loads AFTER its consumer');
  }
}
check('every page that needs the module loads it, before its consumers', orderProblems.length === 0, orderProblems.join(' | ') || undefined);
check('at least the expected pages load the module', pagesWithModule.length >= 8, pagesWithModule.join(', '));

// ── 2. one pass mark ──────────────────────────────────────────────────────
// The module defines it; nothing else may hardcode a pass threshold.
const RULES = require(path.join(PUB, 'js', 'grading-rules.js'));
check('PASS_MARK is 75', RULES.PASS_MARK === 75, String(RULES.PASS_MARK));

const PASS_FILES = CONSUMERS.concat(['js/quiz-cards.js', 'js/student-quiz.js', 'js/shared-sidebar.js']);
let hardcoded = [];
let unreadable = [];
for (const f of PASS_FILES) {
  // CONSUMERS entries are already relative to public/ ("js/dashboard.js"), so
  // this used to build public/js/js/dashboard.js, hit the missing-file guard
  // and skip every file — the check passed without scanning anything.
  const full = path.join(PUB, f);
  if (!fs.existsSync(full)) { unreadable.push(f); continue; }
  const lines = fs.readFileSync(full, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '');
    // A comparison against a literal 70/75 in a pass/fail role.
    if (/[<>]=?\s*(70|75)\b/.test(code) && !/passThreshold|DEFAULT_KEYWORD/.test(code)) {
      hardcoded.push(f + ':' + (i + 1) + ' ' + code.trim());
    }
  });
}
check('every scanned file was actually found', unreadable.length === 0, unreadable.join(', ') || undefined);
check('no surface hardcodes its own pass threshold', hardcoded.length === 0, hardcoded.join(' | ') || undefined);

// ── 3. the module is the only definition of the comparison helpers ────────
const HELPERS = ['stripInputEcho', 'compareOutput', 'toInputs', 'normalizeSourceText', 'escapeRe', 'scoreFor'];
let dupes = [];
const SCAN = jsFiles.map((f) => path.join(PUB, 'js', f))
  .concat(fs.readdirSync(path.join(ROOT, 'api')).filter((f) => f.endsWith('.js')).map((f) => path.join(ROOT, 'api', f)));
for (const full of SCAN) {
  const base = path.basename(full);
  if (base === 'grading-rules.js') continue;
  const text = fs.readFileSync(full, 'utf8');
  for (const h of HELPERS) {
    if (text.indexOf('function ' + h + '(') !== -1) dupes.push(base + ':' + h);
  }
}
check('comparison/point helpers are defined only in grading-rules.js', dupes.length === 0, dupes.join(', ') || undefined);

// ── 4. the deleted modes are gone from the scorer ─────────────────────────
const rulesSrc = fs.readFileSync(path.join(PUB, 'js', 'grading-rules.js'), 'utf8');
let leftOver = ['regex', 'containsall', 'order', 'partial'].filter((m) => new RegExp('\\b' + m + ':\\s*function').test(rulesSrc));
check('the deleted rule modes are gone from the scorer', leftOver.length === 0, leftOver.join(', ') || undefined);
check('exact and keyword survive', /\bexact:\s*function/.test(rulesSrc) && /\bkeyword:\s*function/.test(rulesSrc));

console.log('');
console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
