# The Rule-Based Grading Algorithm

How AssemblyLab scores a quiz, explained in the simplest accurate way. Written as
thesis reference material: what the algorithm is, where it lives, how to defend it,
and worked examples for an appendix.

**The one file that contains the algorithm: `public/js/grading-rules.js`.**

---

## 1. The one-sentence version

> Every quiz question carries an explicit **rule** defined by the teacher, and the
> system grades by asking a single question: *how fully did the student's answer
> satisfy that rule?*

That single question *is* the algorithm. Everything below is detail hanging off it.

---

## 2. The analogy: a checklist, not a judge

A human grader reads an answer and **decides**. A rule-based grader decides nothing —
the teacher writes a checklist in advance, and grading is **ticking boxes and counting**.

| | |
| --- | --- |
| Checklist says | *the answer must contain "AX"* |
| Student writes | *"AX is the accumulator"* |
| System ticks | **1 of 1** → full marks |

No interpretation, no opinion, no model. Just arithmetic.

---

## 3. The core loop

```mermaid
flowchart TD
    A["Teacher writes the answer key"] --> B["Stored as a RULE<br/>mode + expected answer + keywords"]
    B --> C["Student submits an answer"]
    C --> D{"Which rule?"}
    D -->|exact| E["Does it match the key?"]
    D -->|keyword| F["How many keywords appear?"]
    E --> G["Satisfaction ratio 0 to 1"]
    F --> G
    G --> H["ratio x question points = the mark"]
    H --> I["Sum every question -> percentage"]
```

Three things worth memorising:

| # | Concept | Meaning |
| --- | --- | --- |
| 1 | **The rule** | What counts as correct — written by the teacher, stored in the database |
| 2 | **Satisfaction ratio** | A number from `0` to `1` — how well the answer matched |
| 3 | **The mark** | `satisfaction × question points` |

---

## 4. The rules themselves

Only **two** short-answer rules exist, because only two are authorable. Both are one
line each (`grading-rules.js:36-43`):

```js
var OBJECTIVE_RULES = {
  exact: function (rule, answer) {
    return answer === rule.expected ? 1 : 0;
  },
  keyword: function (rule, answer) {
    return keywordCoverage(answer, rule.keywords) >= rule.threshold ? 1 : 0;
  }
};
```

Read literally:

| Rule | Plain English | Returns |
| --- | --- | --- |
| `exact` | "Is the answer the same as the key?" | `1` yes, `0` no |
| `keyword` | "Do at least 70% of the key's keywords appear?" | `1` yes, `0` no |

`keyword` gets its ratio from one small helper (`grading-rules.js:50-58`):

```js
function keywordCoverage(answerText, keywords) {
  if (!keywords || !keywords.length) return 0;
  var matched = keywords.reduce(function (count, keyword) {
    return answerText.indexOf(keyword) !== -1 ? count + 1 : count;
  }, 0);
  return matched / keywords.length;
}
```

Before any comparison, the answer is normalised — trimmed and lowercased — so
`"  AX  "` and `"ax"` are the same answer (`grading-rules.js:45-47`).

---

## 5. From ratio to marks: one function

```js
// The ONLY place a satisfaction ratio becomes marks: one rounding, one clamp.
function toPoints(ratio, points) {
  var max = Math.max(1, Number(points) || 1);
  var safe = Number(ratio);
  if (!isFinite(safe)) safe = 0;
  return Math.round(max * Math.max(0, Math.min(1, safe)) * 100) / 100;
}
```
`grading-rules.js:97-104`

This is the design point that keeps the algorithm simple. **Every rule returns a
fraction; one function turns a fraction into marks.** Rounding and clamping exist
once, not inside each rule. Adding a rule means writing one function that returns
`0..1` — nothing else changes.

---

## 6. Scoring a whole quiz

Sum the parts and divide (`student-quiz.js:1593-1624`):

```js
const autoGradablePoints = questions.reduce(…);   // points that CAN be graded
const earnedPoints       = questions.reduce(…);   // points actually earned
const percent = autoGradablePoints > 0
  ? Math.round((earnedPoints / autoGradablePoints) * 100)
  : null;
```

**The denominator is not "all the points".** It is only the points that could be
graded. A question with no usable rule is excluded from *both* the numerator and the
denominator, so a broken question cannot drag a student's percentage down. This is
deliberate (`grading-rules.js:69-71`).

### The verdict

One constant, one function, used by every screen (`grading-rules.js:26, 169`):

```js
var PASS_MARK = 75;
function isPass(percent) { return Number(percent) >= PASS_MARK; }
```

---

## 7. Code questions use the same pattern

Same idea — *satisfaction × points* — but satisfaction is measured by **running the
program** instead of counting keywords.

```mermaid
flowchart LR
    A["Teacher writes test cases<br/>input -> expected output"] --> B["Student's program"]
    B --> C["Run in the 8086 emulator"]
    C --> D["Compare captured output"]
    D --> E["2 of 3 cases pass = 0.67"]
    E --> F["0.67 x 6 points = 4"]
```

```js
// Per-case marks: proportional to the cases passed.
function scoreFromCases(maxPoints, passed, total) {
  if (!total) return 0;
  return toPoints(Number(passed) / Number(total), maxPoints);
}

// Fill-in-the-blanks is all-or-nothing on the output.
function scoreFromCompletion(maxPoints, passed) {
  return toPoints(Number(passed) === 1 ? 1 : 0, maxPoints);
}
```
`grading-rules.js:272-282`

| Kind | Rule | Marks |
| --- | --- | --- |
| `io` | Run against a list of input/output cases | Proportional to cases passed |
| `completion` | Fill the blanks; output must match | All or nothing |

**Students never receive the hidden test cases.** The browser sees one visible sample
for practice; the grade is computed server-side (`api/judge.js`), where the remaining
cases live. Passing the sample does not guarantee a pass.

### Where grading physically runs

| Where | What is graded | Why |
| --- | --- | --- |
| **Browser** | Multiple choice, true/false, short answer | Instant, no round trip needed |
| **Server** (`POST /api/judge`) | Code questions | It needs the hidden test cases |

Grading is **never** left "pending" for a teacher. If the server cannot grade a code
answer, the attempt is not saved — the student is told to retry, and the retry grades
properly. An unassessed answer is never recorded as a mark.

---

## 8. Why this counts as "rule-based"

Rule-based means **the decision logic is written down explicitly, in advance, as
rules** — as opposed to being learned from data (machine learning) or supplied by a
person (manual grading).

| Property | How AssemblyLab satisfies it |
| --- | --- |
| **Explicit** | Rules are concrete stored values: `{ mode: "keyword", keywords: ["AX"], passThreshold: 70 }` |
| **Predefined** | Rules are authored *before* anyone answers |
| **Deterministic** | The same answer always earns the same mark — no randomness, no sampling |
| **Traceable** | Every mark is explainable: *"you matched 2 of 3 test cases"* |
| **No learning** | Nothing is fitted to data; there is no training step |
| **No judgement** | No human and no AI decides a mark (see below) |

**No AI is involved in grading.** AI generates quiz content and powers the tutoring
chat, but every mark is produced by the rule table above. The whole scoring path is
deterministic arithmetic, which is why it can be unit-tested and why two runs of the
same answer cannot disagree.

**One implementation, two runtimes.** The same file is loaded as a `<script>` tag in
the browser and `require()`d by the server, so the browser and the server cannot
disagree about what an answer is worth. A parity test asserts this.

---

## 9. Worked examples (appendix material)

### 9.1 Short answer — `keyword`

Question: *"Which register is the accumulator?"* — **1 point**

Rule: `{ mode: "keyword", keywords: ["AX"], passThreshold: 70 }`

| Student answer | Normalised | Coverage | Threshold | Ratio | Points |
| --- | --- | --- | --- | --- | --- |
| `AX is the accumulator` | `ax is the accumulator` | `1/1 = 1.00` | `0.70` | `1` | **1 / 1** |
| `the accumulator is BX` | `the accumulator is bx` | `0/1 = 0.00` | `0.70` | `0` | **0 / 1** |
| `  ax  ` | `ax` | `1/1 = 1.00` | `0.70` | `1` | **1 / 1** |

The third row shows normalisation: surrounding spaces and letter case do not matter.

Two keywords, 8-point question, rule `keywords: ["ax", "accumulator"]`:

| Answer | Coverage | `≥ 0.70`? | Ratio | Points |
| --- | --- | --- | --- | --- |
| `AX is the accumulator` | `2/2 = 1.00` | yes | `1` | **8** |
| `AX` | `1/2 = 0.50` | no | `0` | **0** |

### 9.2 Multiple choice — `exact`

Question: **2 points**, `correctIndex: 2`

| Student's choice | Ratio | Points |
| --- | --- | --- |
| index `2` | `1` | **2 / 2** |
| index `0` | `0` | **0 / 2** |

### 9.3 Code — `io` (proportional)

Question: **6 points**, 3 test cases. One case = `1/3` of the marks.

| Cases passed | Ratio | Points |
| --- | --- | --- |
| 3 of 3 | `1.00` | **6 / 6** |
| 2 of 3 | `0.67` | **4 / 6** |
| 1 of 3 | `0.33` | **2 / 6** |
| 0 of 3 | `0.00` | **0 / 6** |

### 9.4 Code — `completion` (all or nothing)

Question: **2 points**

| Output | Ratio | Points |
| --- | --- | --- |
| Matches expected | `1` | **2 / 2** |
| Does not match | `0` | **0 / 2** |

### 9.5 A full quiz, end to end

| # | Question | Type | Points | Rule outcome | Earned |
| --- | --- | --- | --- | --- | --- |
| Q1 | Accumulator register? | Multiple choice | 2 | correct | 2 |
| Q2 | Name the register | Short answer (keyword) | 1 | 1 of 1 keyword | 1 |
| Q3 | Sum two inputs | Code `io`, 3 cases | 6 | 2 of 3 cases | 4 |
| Q4 | Fill the blank | Code `completion` | 2 | output mismatch | 0 |
| | | | **11** | | **7** |

```
percent = round(7 / 11 × 100) = round(63.64) = 64
isPass(64)  ->  64 >= 75  ->  false   ->  "Needs Work"
```

The same quiz answered fully:

```
earned 11 of 11   ->  percent = 100   ->  "Passed"
```

A borderline attempt demonstrates the pass mark:

```
earned 8.25 of 11 ->  round(75.0) = 75 ->  isPass(75) = true -> "Passed"
```

### 9.6 An ungradable question does not penalise

If Q4 above had no usable rule, it is excluded from **both** sides:

```
autoGradablePoints = 2 + 1 + 6 = 9     (Q4 excluded)
earnedPoints       = 2 + 1 + 4 = 7
percent            = round(7 / 9 × 100) = 78   ->  "Passed"
```

Note the percentage *rises* from 64 to 78. That is intentional: the missing question is
removed from the assessment rather than counted as a zero the student never had a
chance to earn.

---

## 10. The two numbers — do not confuse them

These are frequently mixed up, including by panels.

| Number | Constant | Meaning |
| --- | --- | --- |
| **Keyword threshold** | `DEFAULT_KEYWORD_THRESHOLD = 70` | How much of one question's keyword list earns **full marks on that question** |
| **Pass mark** | `PASS_MARK = 75` | What quiz percentage counts as **passing the quiz** |

The first is a scoring parameter of one rule; the second is the verdict on a whole
attempt. They are deliberately separate.

---

## 11. Where to point in a defence

Open **`public/js/grading-rules.js`** and say:

> "This is the entire scoring algorithm. Each rule is a small pure function that takes
> the answer and returns how well it satisfied the rule, from 0 to 1. One shared
> function converts that fraction into marks. The same file is used by the browser and
> the server, so grading cannot disagree with itself."

Useful supporting facts:

| Claim | Evidence |
| --- | --- |
| The algorithm is one file | `public/js/grading-rules.js` (307 lines, including comments) |
| Two rules, testable in isolation | `OBJECTIVE_RULES`, `grading-rules.js:36-43` |
| One rounding site | `toPoints`, `grading-rules.js:97-104` |
| The marker is never under-counted | `student-quiz.js:1593-1624` — denominator is gradable points only |
| Hidden answers cannot leak | `api/judge.js` — grading happens server-side; the browser receives only the visible sample |
| Deterministic | Verified by an equivalence suite: the previous implementation and the current one produce identical marks across 23 cases |
| Browser and server agree | Verified by a parity suite comparing both runtimes on the same programs |

### If asked "what would you use instead?"

| Alternative | Why it was not chosen |
| --- | --- |
| **Manual grading** | Does not scale; slow feedback; inconsistent between markers and over time |
| **AI / LLM as marker** | Non-deterministic, so the same answer can score differently; unexplainable; cannot be audited |
| **Naive exact string match** | Punishes correct answers for case or spacing; no partial credit; cannot grade code that works but looks different |

The rule-based approach was chosen because it is **deterministic, explainable and
auditable** — properties the alternatives lack.

---

## 12. Implementation map

| Concern | File | Detail |
| --- | --- | --- |
| **Rule table** | `public/js/grading-rules.js` | `OBJECTIVE_RULES` |
| Rule resolution (question → rule) | `public/js/grading-rules.js` | `resolveRule` |
| Keyword coverage | `public/js/grading-rules.js` | `keywordCoverage` |
| Ratio → marks | `public/js/grading-rules.js` | `toPoints` |
| Code point maths | `public/js/grading-rules.js` | `scoreFromCases`, `scoreFromCompletion` |
| Pass verdict | `public/js/grading-rules.js` | `isPass` |
| Attempt totals | `public/js/student-quiz.js` | `calculateSubmissionResult` |
| Browser code judge | `public/js/code-io-judge.js` | sample testing only |
| Server code judge | `api/judge.js` → `api/_judge-engine.js` | authoritative grading |
| 8086 execution | `public/js/8086-emulator.js` | the emulator both judges run |
| Rule authoring | `public/js/teacher-quiz-create.js` | saves the rule into the question |
| Tests | `scripts/emu-conformance/grading-*.cjs`, `judge-*-spec.cjs` | equivalence, wiring, parity |

---

## 13. Stored rule shapes (real data)

Examples sampled from the live database, showing what a rule looks like at rest:

```json
// Multiple choice and true/false — always exact
{ "mode": "exact", "passThreshold": 100 }

// Short answer — keyword rule, 70% coverage for full marks
{ "mode": "keyword", "regex": "", "keywords": ["AX"], "passThreshold": 70 }

// Code, input/output cases
{ "mode": "code-io", "passThreshold": 100 }
// paired with: gradingKind "io", 2 cases

// Code, fill in the blanks
{ "mode": "code-completion", "passThreshold": 100 }
// paired with: gradingKind "completion"
```

A rule is therefore **inspectable in the database** — which is what makes the marking
auditable rather than a black box.

---

## 14. Scope note

The algorithm grades **objective and code** questions. A question whose stored rule is
not one the scorer can honour (or a code question with no grading mode) is treated as
**ungradable** and excluded from the attempt total rather than scored zero, so a data
problem never costs a student marks. The teacher UI offers no way to author such a
question, so this path exists only as a safety net for legacy data.
