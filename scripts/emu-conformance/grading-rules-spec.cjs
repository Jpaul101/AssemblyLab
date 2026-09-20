// scripts/emu-conformance/grading-rules-spec.cjs — the rule-based scoring algorithm.
//
// Two jobs:
//   1. EQUIVALENCE — score a matrix of answers with the new table-driven scorer in
//      public/js/grading-rules.js AND with a faithful copy of the previous
//      scoreQuestion, and assert identical marks for every rule that survives.
//      That is what proves the simplification changed no score.
//   2. NEW CONTRACT — the rules that were deleted (regex/containsall/order/partial)
//      and "manual" now resolve to ungradable (null) instead of being scored,
//      because the teacher UI can never create them and scoring a rule we cannot
//      honour is worse than leaving the question out of the total.
//
// Pure Node: grading-rules.js is UMD, so this needs no browser.
const fs = require('fs');
const path = require('path');

const RULES = require(path.join(__dirname, '..', '..', 'public', 'js', 'grading-rules.js'));

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}

// ── The previous implementation, kept here as the reference ────────────────
function oldKeywordCoverage(answerText, keywords) {
  if (!keywords.length) return 0;
  var matched = keywords.reduce(function (count, keyword) {
    return answerText.includes(keyword) ? count + 1 : count;
  }, 0);
  return matched / keywords.length;
}

function oldScoreQuestion(question, answerValue) {
  if (answerValue == null || String(answerValue).trim() === "") return null;
  if (question.type === "code-output") return null;   // not exercised (no runner here)
  var maxPoints = Math.max(1, Number(question.points || 1) || 1);
  var mode = String((question.gradingRule && question.gradingRule.mode)
    || (question.type === "multiple-choice" ? "exact" : "keyword")).toLowerCase();
  if (mode === "manual") return null;
  var expected = String(question.correctValue || "").trim().toLowerCase();
  var normalizedAnswer = String(answerValue).trim().toLowerCase();

  if (question.type === "multiple-choice") {
    if (question.correctIndex != null) {
      return Number(answerValue) === Number(question.correctIndex) ? maxPoints : 0;
    }
    if (!expected) return 0;
    if (question.options.length > 0 && /^\d+$/.test(normalizedAnswer)) {
      var selectedOption = question.options[Number(normalizedAnswer)];
      if (selectedOption) {
        var selectedText = String(selectedOption.text || "").trim().toLowerCase();
        var selectedValue = String(selectedOption.value || "").trim().toLowerCase();
        return (selectedText === expected || selectedValue === expected) ? maxPoints : 0;
      }
    }
    return normalizedAnswer === expected ? maxPoints : 0;
  }

  if (!expected) return 0;
  if (mode === "exact") return normalizedAnswer === expected ? maxPoints : 0;

  var keywords = question.gradingRule && Array.isArray(question.gradingRule.keywords)
    ? question.gradingRule.keywords.map(function (k) { return String(k || "").trim().toLowerCase(); }).filter(Boolean)
    : expected.split(",").map(function (item) { return item.trim().toLowerCase(); }).filter(Boolean);
  var passThreshold = Number(question.gradingRule && question.gradingRule.passThreshold) || 70;

  if (mode === "regex") {
    try {
      var pattern = String((question.gradingRule && question.gradingRule.regex) || expected);
      return new RegExp(pattern, 'i').test(String(answerValue)) ? maxPoints : 0;
    } catch (e) { return 0; }
  }
  if (mode === "containsall") {
    if (!keywords.length) return 0;
    return keywords.every(function (kw) { return normalizedAnswer.indexOf(kw) !== -1; }) ? maxPoints : 0;
  }
  if (mode === "order") {
    if (!keywords.length) return 0;
    var lastIdx = -1, matched = 0;
    for (var i = 0; i < keywords.length; i++) {
      var idx = normalizedAnswer.indexOf(keywords[i], lastIdx + 1);
      if (idx !== -1) { matched++; lastIdx = idx; }
    }
    var oc = matched / keywords.length;
    if (oc * 100 >= passThreshold) return maxPoints;
    return Math.max(0, Math.min(maxPoints, Math.round((maxPoints * oc) * 100) / 100));
  }
  var coverage = oldKeywordCoverage(normalizedAnswer, keywords);
  if (mode === "keyword") return coverage * 100 >= passThreshold ? maxPoints : 0;
  if (mode === "partial") {
    return Math.max(0, Math.min(maxPoints, Math.round((maxPoints * coverage) * 100) / 100));
  }
  return 0;
}

// ── Matrix ─────────────────────────────────────────────────────────────────
const MC_OPTIONS = [{ text: 'AX' }, { text: 'BX' }, { text: 'CX' }, { text: 'DX' }];

const CASES = [
  // --- multiple choice ---
  ['MC by index, correct', { type: 'multiple-choice', points: 2, options: MC_OPTIONS, correctIndex: 2, correctValue: 'CX' }, '2'],
  ['MC by index, wrong', { type: 'multiple-choice', points: 2, options: MC_OPTIONS, correctIndex: 2, correctValue: 'CX' }, '0'],
  ['MC by option text', { type: 'multiple-choice', points: 3, options: MC_OPTIONS, correctValue: 'AX' }, '0'],
  ['MC by option value', { type: 'multiple-choice', points: 3, options: [{ value: 'acc' }, { value: 'base' }], correctValue: 'base' }, '1'],
  ['MC raw text fallback', { type: 'multiple-choice', points: 1, options: [], correctValue: 'Yes' }, 'yes'],
  ['MC case/space insensitivity', { type: 'multiple-choice', points: 1, options: [], correctValue: 'Yes' }, '  YES  '],
  ['MC no answer key', { type: 'multiple-choice', points: 5, options: [], correctValue: '' }, '0'],

  // --- short answer: exact ---
  ['exact hit', { type: 'short-answer', points: 5, correctValue: 'accumulator', gradingRule: { mode: 'exact' } }, 'Accumulator'],
  ['exact miss (substring)', { type: 'short-answer', points: 5, correctValue: 'accumulator', gradingRule: { mode: 'exact' } }, 'the accumulator register'],
  ['exact miss', { type: 'short-answer', points: 5, correctValue: 'accumulator', gradingRule: { mode: 'exact' } }, 'adder'],
  ['exact whitespace', { type: 'short-answer', points: 4, correctValue: 'mov ax', gradingRule: { mode: 'exact' } }, '  MOV AX '],

  // --- short answer: keyword (the default) ---
  ['keyword all present', { type: 'short-answer', points: 6, correctValue: 'ax, accumulator', gradingRule: { mode: 'keyword', passThreshold: 70 } }, 'AX is the accumulator'],
  ['keyword at threshold (70)', { type: 'short-answer', points: 6, correctValue: 'ax, bx, cx, dx, si, sp, bp, di, cs, ds', gradingRule: { mode: 'keyword', passThreshold: 70 } }, 'ax bx cx dx si sp bp'],
  ['keyword just under threshold', { type: 'short-answer', points: 6, correctValue: 'ax, bx, cx, dx, si, sp, bp, di, cs, ds', gradingRule: { mode: 'keyword', passThreshold: 70 } }, 'ax bx cx dx si sp'],
  ['keyword none present', { type: 'short-answer', points: 6, correctValue: 'ax, bx', gradingRule: { mode: 'keyword' } }, 'nothing relevant'],
  ['keyword explicit list', { type: 'short-answer', points: 5, correctValue: 'ignored', gradingRule: { mode: 'keyword', keywords: ['stack', 'pointer'] } }, 'the stack pointer'],
  ['keyword default threshold', { type: 'short-answer', points: 5, correctValue: 'one, two, three', gradingRule: { mode: 'keyword' } }, 'one two'],
  ['keyword no keywords', { type: 'short-answer', points: 5, correctValue: '', gradingRule: { mode: 'keyword' } }, 'anything'],

  // --- short answer: no rule at all (defaults to keyword) ---
  ['missing rule -> keyword hit', { type: 'short-answer', points: 3, correctValue: 'int 21h' }, 'use INT 21H'],
  ['missing rule -> keyword miss', { type: 'short-answer', points: 3, correctValue: 'int 21h' }, 'no call here'],

  // --- unanswered ---
  ['blank answer', { type: 'short-answer', points: 5, correctValue: 'x', gradingRule: { mode: 'exact' } }, ''],
  ['null answer', { type: 'short-answer', points: 5, correctValue: 'x', gradingRule: { mode: 'exact' } }, null],
  ['whitespace answer', { type: 'short-answer', points: 5, correctValue: 'x', gradingRule: { mode: 'exact' } }, '   ']
];

console.log('=== equivalence: surviving rules (new must equal old) ===');
let eqChecked = 0;
for (const [name, question, answer] of CASES) {
  const oldV = oldScoreQuestion(question, answer);
  const newV = RULES.scoreObjective(question, answer);
  const same = (oldV === null && newV === null) || (typeof oldV === 'number' && typeof newV === 'number' && Math.abs(oldV - newV) < 1e-9);
  eqChecked++;
  check(name, same, 'old=' + JSON.stringify(oldV) + ' new=' + JSON.stringify(newV));
}

console.log('');
console.log('=== new contract: deleted modes are now ungradable ===');
const DELETED = [
  ['regex', { type: 'short-answer', points: 5, correctValue: 'ax', gradingRule: { mode: 'regex', regex: '^a' } }, 'ax'],
  ['containsall', { type: 'short-answer', points: 5, correctValue: 'a, b', gradingRule: { mode: 'containsall' } }, 'a and b'],
  ['order', { type: 'short-answer', points: 5, correctValue: 'a, b', gradingRule: { mode: 'order' } }, 'a then b'],
  ['partial', { type: 'short-answer', points: 5, correctValue: 'a, b', gradingRule: { mode: 'partial' } }, 'a only'],
  ['manual', { type: 'short-answer', points: 5, correctValue: 'x', gradingRule: { mode: 'manual' } }, 'x']
];
for (const [mode, question, answer] of DELETED) {
  const newV = RULES.scoreObjective(question, answer);
  check(mode + ' resolves to ungradable', newV === null, 'got ' + JSON.stringify(newV));
  check(mode + ' is excluded from the total', RULES.hasScorableAnswer(question) === false, 'hasScorableAnswer');
}

console.log('');
console.log('=== gate and scorer agree (both via resolveRule) ===');
const ALL_QUESTIONS = CASES.map((c) => c[1]).concat(DELETED.map((d) => d[1]));
// The invariant that matters is that a question the gate calls ungradable can
// never contribute POSITIVE marks — that would inflate the numerator without
// inflating the denominator. Returning 0 is harmless (it is excluded from the
// denominator anyway, and adds nothing). This mirrors the previous behaviour,
// which also returned 0 for e.g. multiple choice with no answer key.
let inflated = [];
for (const q of ALL_QUESTIONS) {
  const gradable = RULES.hasScorableAnswer(q);
  const scored = RULES.scoreObjective(q, 'probe');
  if (!gradable && typeof scored === 'number' && scored > 0) {
    inflated.push(q.type + '/' + ((q.gradingRule || {}).mode || 'none') + '=' + scored);
  }
}
check('an ungradable question can never earn positive marks', inflated.length === 0, inflated.join(', ') || undefined);

// And the gate must never say "gradable" for a question nothing can score.
let promised = [];
for (const q of ALL_QUESTIONS) {
  if (!RULES.hasScorableAnswer(q)) continue;
  const scored = RULES.scoreObjective(q, 'probe');
  // Unanswered/ungradable scoring is fine only when the gate excludes it; if the
  // gate includes it, the scorer must be able to produce a number for SOME answer.
  if (scored === null) {
    const withKey = Object.assign({}, q, { correctValue: q.correctValue || 'probe' });
    if (RULES.scoreObjective(withKey, 'probe') === null) {
      promised.push(q.type + '/' + ((q.gradingRule || {}).mode || 'none'));
    }
  }
}
check('a gradable question is always scorable with an answer', promised.length === 0, promised.join(', ') || undefined);

console.log('');
console.log('=== code-output point maths (matches the old api/judge.js scoreFor) ===');
function oldScoreFor(points, gradingKind, passed, total) {
  const p = Math.max(1, Number(points) || 1);
  if (gradingKind === 'completion') return passed === 1 ? p : 0;
  if (!total) return 0;
  return Math.round((p * passed / total) * 100) / 100;
}
const CODE_CASES = [
  [6, 'io', 2, 3], [6, 'io', 3, 3], [6, 'io', 0, 3], [5, 'io', 1, 4],
  [7, 'io', 1, 1], [10, 'io', 3, 7], [1, 'io', 0, 1], [4, 'io', 0, 0],
  [5, 'completion', 1, 1], [5, 'completion', 0, 1]
];
for (const [points, kind, passed, total] of CODE_CASES) {
  const oldV = oldScoreFor(points, kind, passed, total);
  const newV = kind === 'completion'
    ? RULES.scoreFromCompletion(points, passed)
    : RULES.scoreFromCases(points, passed, total);
  check('code ' + kind + ' ' + passed + '/' + total + ' @' + points + 'p', Math.abs(oldV - newV) < 1e-9, 'old=' + oldV + ' new=' + newV);
}

console.log('');
console.log('=== pass mark is one constant (75) ===');
check('PASS_MARK is 75', RULES.PASS_MARK === 75, String(RULES.PASS_MARK));
check('74 does not pass', RULES.isPass(74) === false);
check('75 passes', RULES.isPass(75) === true);
check('76 passes', RULES.isPass(76) === true);

console.log('');
console.log('=== output comparison: the server engine re-exports the shared helpers ===');
// api/_judge-engine.js no longer defines these; it re-exports them from the shared
// module. This checks the wiring is intact (a broken re-export would leave the
// server judge unable to compare output at all).
let ENGINE = null;
try {
  ENGINE = require(path.join(__dirname, '..', '..', 'api', '_judge-engine.js'));
} catch (e) {
  console.log('  (could not load api/_judge-engine.js: ' + e.message + ')');
}
if (ENGINE) {
  const COMPARE_CASES = [
    ['5\r\n8', ['5']], ['13\r\n26', ['13']], ['5\r\n7\r\n12', ['5', '7']],
    ['0\r0', ['0']], ['', ['x']], ['abc', []], ['x\ny', ['x', 'y']]
  ];
  let same = 0, diff = [];
  for (const [out, inputs] of COMPARE_CASES) {
    const a = ENGINE.stripInputEcho(out, inputs);
    const b = RULES.stripInputEcho(out, inputs);
    if (a === b) same++; else diff.push(JSON.stringify([out, inputs]) + ' engine=' + JSON.stringify(a) + ' shared=' + JSON.stringify(b));
  }
  check('the server judge re-exports stripInputEcho', typeof ENGINE.stripInputEcho === 'function', typeof ENGINE.stripInputEcho);
  check('re-exported stripInputEcho is the shared one', diff.length === 0, diff.join(' | ') || undefined);

  const OUT_PAIRS = [['5\n', '5'], ['5', '6'], ['  x ', 'x'], ['', ''], ['a', 'ab']];
  let cmpDiff = [];
  for (const [a, b] of OUT_PAIRS) {
    if (ENGINE.compareOutput(a, b) !== RULES.compareOutput(a, b)) cmpDiff.push(a + '/' + b);
  }
  check('re-exported compareOutput is the shared one', cmpDiff.length === 0, cmpDiff.join(', ') || undefined);

  const SRC = ['MOV AX, 5 ; c', '  mov ax , 5 ', '', 'ADD AX,BX\nHLT'];
  let srcDiff = SRC.filter((t) => ENGINE.normalizeSourceText(t) !== RULES.normalizeSourceText(t));
  check('re-exported normalizeSourceText is the shared one', srcDiff.length === 0, srcDiff.join(' | ') || undefined);

  const INP = ['', 'a', 'a\nb', null];
  let inpDiff = INP.filter((t) => JSON.stringify(ENGINE.toInputs(t)) !== JSON.stringify(RULES.toInputs(t)));
  check('re-exported toInputs is the shared one', inpDiff.length === 0, inpDiff.join(' | ') || undefined);

  // Point maths must reach the server judge (api/judge.js) from the shared module,
  // so both runtimes award identical marks.
  const judgeSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'api', 'judge.js'), 'utf8');
  check('api/judge.js uses the shared point maths',
    judgeSrc.indexOf('scoreFromCases(') !== -1 && judgeSrc.indexOf('scoreFromCompletion(') !== -1);
  check('api/judge.js no longer defines its own scoreFor', judgeSrc.indexOf('function scoreFor(') === -1);
}

// The helpers are defined in exactly one file; everything else re-exports.
{
  const files = [
    path.join(__dirname, '..', '..', 'public', 'js', 'student-quiz.js'),
    path.join(__dirname, '..', '..', 'public', 'js', 'code-io-judge.js'),
    path.join(__dirname, '..', '..', 'api', '_judge-engine.js'),
    path.join(__dirname, '..', '..', 'api', 'judge.js')
  ];
  const NAMES = ['stripInputEcho', 'compareOutput', 'toInputs', 'normalizeSourceText', 'escapeRe', 'scoreFor'];
  let dupes = [];
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const n of NAMES) {
      if (text.indexOf('function ' + n + '(') !== -1) dupes.push(path.basename(f) + ':' + n);
    }
  }
  check('no comparison/point helper is defined outside the shared module', dupes.length === 0, dupes.join(', ') || undefined);
}

console.log('');
console.log('=== output comparison behaviour ===');
check('identical output compares equal', RULES.compareOutput('5\n', '5') === true);
check('different output compares unequal', RULES.compareOutput('5', '6') === false);
check('stdin echo is stripped', RULES.stripInputEcho('4\r\n8', ['4']) === '8', JSON.stringify(RULES.stripInputEcho('4\r\n8', ['4'])));
check('multiple echoed lines are stripped', RULES.stripInputEcho('5\r\n7\r\n12', ['5', '7']) === '12', JSON.stringify(RULES.stripInputEcho('5\r\n7\r\n12', ['5', '7'])));
check('input splits into queue lines', JSON.stringify(RULES.toInputs('a\nb')) === '["a","b"]', JSON.stringify(RULES.toInputs('a\nb')));
check('empty input means Enter only', JSON.stringify(RULES.toInputs('')) === '[]');

// normalizeInputs is what both judges use. It must recognise an ALREADY-SPLIT
// array and not re-split it: String(['3','4']) is '3,4', so the old browser path
// collapsed a two-line queue into one line and the emulator read the wrong input.
check('an array passes through as separate lines',
  JSON.stringify(RULES.normalizeInputs(['3', '4'])) === '["3","4"]',
  JSON.stringify(RULES.normalizeInputs(['3', '4'])));
check('a string is split on newlines',
  JSON.stringify(RULES.normalizeInputs('3\n4')) === '["3","4"]',
  JSON.stringify(RULES.normalizeInputs('3\n4')));
check('an empty string means no input',
  JSON.stringify(RULES.normalizeInputs('')) === '[]',
  JSON.stringify(RULES.normalizeInputs('')));
check('null means no input', JSON.stringify(RULES.normalizeInputs(null)) === '[]');
check('array items are coerced to strings',
  JSON.stringify(RULES.normalizeInputs([3, 4])) === '["3","4"]',
  JSON.stringify(RULES.normalizeInputs([3, 4])));

// The shared run loop must stay self-contained: the server instantiates it via
// toString() inside its VM, so any reference to another helper in this module
// would be undefined there. Check the source names no module-private helper.
{
  const loopSrc = RULES.runLoop.toString();
  const forbidden = ['toInputs', 'normalizeInputs', 'compareOutput', 'stripInputEcho', 'normalizeAnswerText', 'resolveRule', 'toPoints'];
  const leaked = forbidden.filter((n) => new RegExp('\\b' + n + '\\s*\\(').test(loopSrc));
  check('runLoop is self-contained (safe to stringify into the VM)', leaked.length === 0, leaked.join(', ') || undefined);
  check('runLoop uses the emulator globals by name', /\bregs\b/.test(loopSrc) && /\binstructions\b/.test(loopSrc) && /\bexecOne\b/.test(loopSrc));
}
check('source normalisation drops comments/space', RULES.normalizeSourceText('MOV AX, 5 ; c') === 'mov ax 5', RULES.normalizeSourceText('MOV AX, 5 ; c'));

console.log('');
console.log('cases compared: ' + eqChecked);
console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
