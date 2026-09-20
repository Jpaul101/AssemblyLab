// scripts/emu-conformance/grading-doc-claims-spec.cjs — keeps the numbers in
// docs/RULE_BASED_GRADING.md honest.
//
// Why this exists: that document is thesis reference material, and its worked
// examples are claims that will be examined. A worked example that silently stops
// matching the code is worse than no example. This pins every quoted mark,
// percentage and constant to the real module, so a future change to the scorer
// fails here instead of quietly invalidating the documentation.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const R = require(path.join(ROOT, 'public', 'js', 'grading-rules.js'));
const DOC = path.join(ROOT, 'docs', 'RULE_BASED_GRADING.md');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}

check('the document exists', fs.existsSync(DOC));
if (!fs.existsSync(DOC)) {
  console.log('1 FAILURES');
  process.exit(1);
}
const doc = fs.readFileSync(DOC, 'utf8');

// ── Constants quoted in the doc ───────────────────────────────────────────
check('doc: PASS_MARK is 75', R.PASS_MARK === 75, String(R.PASS_MARK));
check('doc: keyword threshold is 70', R.DEFAULT_KEYWORD_THRESHOLD === 70, String(R.DEFAULT_KEYWORD_THRESHOLD));

// ── 9.1 short answer, keyword ─────────────────────────────────────────────
const sa1 = { type: 'short-answer', points: 1, correctValue: 'AX', gradingRule: { mode: 'keyword', keywords: ['AX'], passThreshold: 70 } };
check('doc 9.1: "AX is the accumulator" scores 1/1', R.scoreObjective(sa1, 'AX is the accumulator') === 1);
check('doc 9.1: "the accumulator is BX" scores 0/1', R.scoreObjective(sa1, 'the accumulator is BX') === 0);
check('doc 9.1: "  ax  " scores 1/1 (normalisation)', R.scoreObjective(sa1, '  ax  ') === 1);

const sa2 = { type: 'short-answer', points: 8, correctValue: 'ax, accumulator', gradingRule: { mode: 'keyword', keywords: ['ax', 'accumulator'], passThreshold: 70 } };
check('doc 9.1: 2 of 2 keywords scores 8/8', R.scoreObjective(sa2, 'AX is the accumulator') === 8);
check('doc 9.1: 1 of 2 keywords (0.50) scores 0/8', R.scoreObjective(sa2, 'AX') === 0);

// ── 9.2 multiple choice ───────────────────────────────────────────────────
const mc = { type: 'multiple-choice', points: 2, options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }], correctIndex: 2, correctValue: 'C' };
check('doc 9.2: correct choice scores 2/2', R.scoreObjective(mc, '2') === 2);
check('doc 9.2: wrong choice scores 0/2', R.scoreObjective(mc, '0') === 0);

// ── 9.3 code io, proportional ─────────────────────────────────────────────
check('doc 9.3: 3 of 3 -> 6/6', R.scoreFromCases(6, 3, 3) === 6);
check('doc 9.3: 2 of 3 -> 4/6', R.scoreFromCases(6, 2, 3) === 4);
check('doc 9.3: 1 of 3 -> 2/6', R.scoreFromCases(6, 1, 3) === 2);
check('doc 9.3: 0 of 3 -> 0/6', R.scoreFromCases(6, 0, 3) === 0);

// ── 9.4 code completion ───────────────────────────────────────────────────
check('doc 9.4: passing output -> 2/2', R.scoreFromCompletion(2, 1) === 2);
check('doc 9.4: failing output -> 0/2', R.scoreFromCompletion(2, 0) === 0);

// ── 9.5 the full worked quiz ──────────────────────────────────────────────
check('doc 9.5: 7 of 11 rounds to 64', Math.round((7 / 11) * 100) === 64);
check('doc 9.5: 64 does not pass', R.isPass(64) === false);
check('doc 9.5: 11 of 11 is 100 and passes', Math.round((11 / 11) * 100) === 100 && R.isPass(100) === true);
check('doc 9.5: 8.25 of 11 lands exactly on 75', Math.round((8.25 / 11) * 100) === 75);
check('doc 9.5: the boundary passes', R.isPass(75) === true);

// The doc's per-question breakdown must actually sum to its totals.
const QUIZ = [
  { id: 'Q1', question: mc, answer: '2', points: 2, docEarned: 2 },
  { id: 'Q2', question: sa1, answer: 'AX is the accumulator', points: 1, docEarned: 1 },
  { id: 'Q3', points: 6, docEarned: R.scoreFromCases(6, 2, 3) },
  { id: 'Q4', points: 2, docEarned: R.scoreFromCompletion(2, 0) }
];
const docTotal = 11;
const docEarned = 7;
let sumPoints = 0, sumEarned = 0;
for (const row of QUIZ) {
  sumPoints += row.points;
  if (row.question) {
    const got = R.scoreObjective(row.question, row.answer);
    check('doc 9.5: ' + row.id + ' scores ' + row.docEarned + '/' + row.points, got === row.docEarned, String(got));
    sumEarned += got;
  } else {
    sumEarned += row.docEarned;
  }
}
check('doc 9.5: the per-question points sum to 11', sumPoints === docTotal, String(sumPoints));
check('doc 9.5: the per-question marks sum to 7', sumEarned === docEarned, String(sumEarned));

// ── 9.6 an ungradable question is excluded from both sides ────────────────
const ungradable = { type: 'short-answer', points: 2, correctValue: 'x', gradingRule: { mode: 'regex' } };
check('doc 9.6: an unsupported rule is ungradable', R.hasScorableAnswer(ungradable) === false);
check('doc 9.6: excluding Q4 leaves 9 gradable points', (2 + 1 + 6) === 9);
check('doc 9.6: 7 of 9 rounds to 78', Math.round((7 / 9) * 100) === 78);
check('doc 9.6: 78 passes (the exclusion does not penalise)', R.isPass(78) === true);

// ── The doc's structural claims ───────────────────────────────────────────
check('doc: states the algorithm lives in one file', doc.indexOf('public/js/grading-rules.js') !== -1);
check('doc: names exactly the two surviving rules',
  doc.indexOf('exact') !== -1 && doc.indexOf('keyword') !== -1
  && doc.indexOf('containsall') === -1 && doc.indexOf('"order"') === -1);
check('doc: records that no AI is involved in grading',
  /no ai is involved in grading/i.test(doc));
check('doc: distinguishes the pass mark from the keyword threshold',
  /do not confuse them/i.test(doc));
check('doc: states the denominator excludes ungradable questions',
  /not "all the points"/i.test(doc));

// ── The doc must QUOTE the numbers it claims ──────────────────────────────
// Checking the code produces 4 is not enough: the doc could still say 5. These
// assert the rendered text of the worked examples, which is what a reader (and an
// examiner) actually sees. This is the check that catches a stale document.
function docHas(text) {
  return doc.replace(/\s+/g, ' ').indexOf(text.replace(/\s+/g, ' ').trim()) !== -1;
}
const QUOTED = [
  ['9.1 first keyword row scores 1/1', '| `AX is the accumulator` | `ax is the accumulator` | `1/1 = 1.00` | `0.70` | `1` | **1 / 1** |'],
  ['9.1 second keyword row scores 0/1', '| `the accumulator is BX` | `the accumulator is bx` | `0/1 = 0.00` | `0.70` | `0` | **0 / 1** |'],
  ['9.1 2-of-2 keywords scores 8', '| `AX is the accumulator` | `2/2 = 1.00` | yes | `1` | **8** |'],
  ['9.1 1-of-2 keywords scores 0', '| `AX` | `1/2 = 0.50` | no | `0` | **0** |'],
  ['9.2 correct choice scores 2/2', '| index `2` | `1` | **2 / 2** |'],
  ['9.2 wrong choice scores 0/2', '| index `0` | `0` | **0 / 2** |'],
  ['9.3 3 of 3 -> 6/6', '| 3 of 3 | `1.00` | **6 / 6** |'],
  ['9.3 2 of 3 -> 4/6', '| 2 of 3 | `0.67` | **4 / 6** |'],
  ['9.3 1 of 3 -> 2/6', '| 1 of 3 | `0.33` | **2 / 6** |'],
  ['9.3 0 of 3 -> 0/6', '| 0 of 3 | `0.00` | **0 / 6** |'],
  ['9.4 completion passes 2/2', '| Matches expected | `1` | **2 / 2** |'],
  ['9.4 completion fails 0/2', '| Does not match | `0` | **0 / 2** |'],
  ['9.5 full quiz totals', '| | | **11** | | **7** |'],
  ['9.5 percent is 64', 'percent = round(7 / 11 × 100) = round(63.64) = 64'],
  ['9.5 64 does not pass', 'isPass(64)  ->  64 >= 75  ->  false   ->  "Needs Work"'],
  ['9.5 all-correct is 100', 'earned 11 of 11   ->  percent = 100   ->  "Passed"'],
  ['9.5 boundary is exactly 75', 'earned 8.25 of 11 ->  round(75.0) = 75 ->  isPass(75) = true -> "Passed"'],
  ['9.5 Q1 row', '| Q1 | Accumulator register? | Multiple choice | 2 | correct | 2 |'],
  ['9.5 Q2 row', '| Q2 | Name the register | Short answer (keyword) | 1 | 1 of 1 keyword | 1 |'],
  ['9.5 Q3 row', '| Q3 | Sum two inputs | Code `io`, 3 cases | 6 | 2 of 3 cases | 4 |'],
  ['9.5 Q4 row', '| Q4 | Fill the blank | Code `completion` | 2 | output mismatch | 0 |'],
  ['9.6 ungradable excludes Q4', 'autoGradablePoints = 2 + 1 + 6 = 9     (Q4 excluded)'],
  ['9.6 exclusion raises the result to 78', 'percent            = round(7 / 9 × 100) = 78   ->  "Passed"'],
  ['10 keyword threshold is 70', '`DEFAULT_KEYWORD_THRESHOLD = 70`'],
  ['10 pass mark is 75', '`PASS_MARK = 75`'],
  ['13 exact rule shape', '{ "mode": "exact", "passThreshold": 100 }'],
  ['13 keyword rule shape', '{ "mode": "keyword", "regex": "", "keywords": ["AX"], "passThreshold": 70 }'],
  ['13 io rule shape', '{ "mode": "code-io", "passThreshold": 100 }'],
  ['13 completion rule shape', '{ "mode": "code-completion", "passThreshold": 100 }']
];
let unquoted = QUOTED.filter(([, text]) => !docHas(text)).map(([label]) => label);
check('the doc quotes every worked number it claims', unquoted.length === 0, unquoted.join(' | ') || undefined);

// ── Quoted code excerpts must match the module, so the doc cannot drift ────
function bodyOf(fn) {
  return String(fn).replace(/\s+/g, ' ').trim();
}
function docHasCodeFragment(fragment) {
  return doc.replace(/\s+/g, ' ').indexOf(fragment.replace(/\s+/g, ' ').trim()) !== -1;
}
check('doc: quotes the real `exact` rule', docHasCodeFragment('return answer === rule.expected ? 1 : 0;'));
check('doc: quotes the real `keyword` rule', docHasCodeFragment('return keywordCoverage(answer, rule.keywords) >= rule.threshold ? 1 : 0;'));
check('doc: quotes the real toPoints body', docHasCodeFragment('return Math.round(max * Math.max(0, Math.min(1, safe)) * 100) / 100;'));
check('doc: quotes the real scoreFromCases body', docHasCodeFragment('return toPoints(Number(passed) / Number(total), maxPoints);'));
check('doc: quotes the real scoreFromCompletion body', docHasCodeFragment('return toPoints(Number(passed) === 1 ? 1 : 0, maxPoints);'));
check('doc: quotes the real pass verdict', docHasCodeFragment('function isPass(percent) { return Number(percent) >= PASS_MARK; }'));

// ── Line references must still point at the thing they name ───────────────
const RULES_SRC = fs.readFileSync(path.join(ROOT, 'public', 'js', 'grading-rules.js'), 'utf8').split('\n');
const REFS = [
  [26, 'var PASS_MARK'],
  [30, 'var DEFAULT_KEYWORD_THRESHOLD'],
  [36, 'var OBJECTIVE_RULES'],
  [45, 'function normalizeAnswerText'],
  [50, 'function keywordCoverage'],
  [72, 'function resolveRule'],
  [97, 'function toPoints'],
  [169, 'function isPass'],
  [272, 'function scoreFromCases'],
  [280, 'function scoreFromCompletion']
];
for (const [lineNo, needle] of REFS) {
  const line = String(RULES_SRC[lineNo - 1] || '');
  check('grading-rules.js:' + lineNo + ' is ' + needle, line.indexOf(needle) !== -1, line.trim().slice(0, 60));
}

console.log('');
console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
