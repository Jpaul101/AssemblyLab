# Code Question Auto-Grading (Input/Output + Completion modes)

Date: 2026-09-13

## Goal

Upgrade the existing `code-output` auto-graded question type so students write
**or complete** 8086 assembly and get graded CodeChum-style: full programs run
against several **different stdin inputs** and their printed output is compared
**trim-exact** to the expected output. Pure fill-in-the-blank questions check
**code text + one output**. Legacy register-based `code-output` questions keep
their current behavior and grading path.

## Current state (grounding)

- Question types are stored in `quizzes.questions` (jsonb). The builder
  (`public/teacherQuiz-create.html`) supports `multiple-choice`, `true-false`,
  `short-answer`, `code-snippet`, and `code-output` ("Code Output
  (auto-graded)").
- The `code-output` model today: `{type, prompt, points, code, starterCode,
  testCases:[{name,visible,init:{AX,BX},expected:{AX}}], gradingMode:'testcases',
  gradingRule:{mode:'testcases',passThreshold:100}}` with exactly 3 fixed slots.
- Grading runs 100% client-side through `public/js/code-runner.js`, a 148-line
  toy 8086 subset. It only compares **register values**; INT 21h output is a
  literal marker, not captured text; there is no stdin. `code-runner.js:48-134`.
- The student flow is `public/quiz-take.html` + `public/js/student-quiz.js`
  (loads `code-runner.js`; `scoreQuestion` at `student-quiz.js:1351-1364`;
  submit INSERTs `quiz_attempts` at `student-quiz.js:1670-1700`).
- The full 8086 emulator `public/js/8086-emulator.js` implements real INT 21h
  DOS I/O: stdin services AH=01h/06h/07h/08h/0Ah (buffered line input with
  echo), console output appended to a per-step `output` string.
- A proven headless harness exists: `scripts/emu-conformance/emu8086-compat.cjs`
  loads the real emulator in a Node `vm` DOM-stub and exposes `execSrc(src,
  {inputs:[...]}) -> {regs, out, halted, steps, capped}` (lines 70-95). This is
  the blueprint for both the client-side and server-side judges.

## Design decisions (confirmed)

| Decision | Choice |
|---|---|
| Judge location | Hybrid: instant client-side sample runs; authoritative server-side grade on submit |
| Grading modes | `io` (multiple input→output cases) and `completion` (code text + one output) |
| Legacy compatibility | Questions without `gradingKind` keep the current register path unchanged |
| Case count | Dynamic list, default 3 (1 visible sample + hidden) |
| Output comparison | Trim + exact |
| Completion pass rule | Code text matches expected (normalized) AND single run prints expected output |
| Visible cases | Only the sample (visible) case shows input + expected output to students |
| Editor | CodeMirror 5 (cdnjs) in the take page and teacher builder |
| Judged program | Exactly the editor contents, pre-filled with `starterCode` |

## Question model

`code-output` questions gain an optional `gradingKind`.

### `io` mode

```
{
  type: "code-output",
  prompt, points,
  code: "<expected/reference solution>",     // stored, hidden from students
  starterCode: "<optional starting scaffold>",
  gradingKind: "io",
  cases: [
    { id: "c1", input: "5", output: "120", visible: true  },   // sample
    { id: "c2", input: "7", output: "5040", visible: false },
    { id: "c3", input: "0", output: "1", visible: false }
  ],
  answer: "auto: 3 cases",
  gradingRule: { mode: "code-io", passThreshold: 100 },
  backend: "8086"
}
```

- Input strings may be multi-line; each line is one entry in the emulator
  stdin queue. Trailing empty submit (Enter) semantics follow the existing
  harness convention.
- Output comparison: `actual.trim() === expected.trim()`.

### `completion` mode

```
{
  type: "code-output",
  prompt, points,
  code: "<expected completed solution>",
  starterCode: "<scaffold with ____ blanks>",
  gradingKind: "completion",
  expectedCode: "<same as code; normalized compare target>",
  expectedOutput: "42",
  sampleInput: "5",                 // optional single input for the check run
  sampleOutput: "42",               // shown to student
  answer: "auto: completion",
  gradingRule: { mode: "code-completion", passThreshold: 100 },
  backend: "8086"
}
```

- Blanks are written as four underscores `____` in `starterCode`; students
  replace them with their code.
- Pass requires BOTH:
  1. Code text match: normalized student program equals normalized
     `expectedCode` (lowercase, comments removed, all whitespace collapsed).
  2. One run: emulator executed on the student program with the single sample
     input (or empty stdin) captures stdout; `actual.trim() === expectedOutput.trim()`.

### Legacy

Questions without `gradingKind` (current `testCases:[{init,expected}]` shape)
continue to grade through the existing `code-runner.js` path. `normalize...`
and the student render/scoring code must branch on `gradingKind` presence so
everything old behaves identically.

## Judge engine

### Client judge — `public/js/code-io-judge.js` (new)

- Loads with `8086-emulator.js` on `quiz-take.html`.
- Reuses the `execSrc` pattern in-browser: override the emulator's `getInput`
  with a queue, step `execOne` until halt or cap, collect `output`.
- API: `AssemblyLabCodeJudge.run(source, {inputs:[], maxSteps}) -> {out,
  steps, capped, asmErr}` and `AssemblyLabCodeJudge.gradeSample(question,
  source) -> {passed, actual, expected, error}`.
- Only ever holds/returns the **sample** (visible) case. Hidden case inputs and
  outputs never enter the client.
- Used for the "Test sample" button and any pre-submit feedback.

### Server judge — `api/judge.js` (new)

- Node module loading the real emulator in a `vm` DOM-stub, mirroring
  `scripts/emu-conformance/emu8086-compat.cjs`. `api/` keeps its own copy of
  the harness (scripts/ is not part of the deployed runtime), and the conformance
  battery stays the authoritative behavior reference.
- Mounted in `backend/server.js`:
  `POST /api/judge/quiz` with `{ quizId, questionId, sourceCode }` and a
  Bearer token verified via Supabase auth.
- Server loads the quiz row from Supabase (source of truth), locates the
  question, and grades:
  - `io`: run each case with its input queue; compare output trim-exact. Only
    the sample's input/output ever travels in the response; hidden cases
    return pass/fail only.
  - `completion`: normalized code-text compare + single run vs `expectedOutput`.
- Guards: max 5000 steps, max 4096 bytes captured output, per-case timeout,
  per-user rate limit (reuse the existing `api/_ai.js` rate-limit pattern),
  reject unknown quiz/question ids.
- Response: `{ passed, total, earnedPoints, cases:[{index, pass}] }` (no hidden
  content). `earnedPoints` = round(points * passed / total) for `io`;
  points for all-or-nothing `completion`.

### Submit wiring — `student-quiz.js`

- At submit, for each `gradingKind` code question with a non-empty answer, call
  the judge endpoint first, then use the authoritative `earnedPoints` when
  building `buildAnswerPayload()`.
- If the judge endpoint fails or times out: that question scores `null` and the
  attempt goes to `pending_review` (existing manual-review path) instead of a
  silent client-side grade.
- The existing `scoreQuestion` client path stays for legacy questions and for
  live quiz previews.

## Editor

- Add CodeMirror 5 from cdnjs (already allowed by the Site CSP
  `script-src ... cdnjs.cloudflare.com ...`): `codemirror.min.css`,
  `codemirror.min.js`, plus a small custom assembly mode (or `text/x-gas`
  fallback) and line numbers.
- Used in:
  - `quiz-take.html` student answer box (pre-filled with `starterCode`; var
    mirrors the existing answer textarea so `setAnswerForQuestion` still
    receives the text).
  - `teacherQuiz-create.html` code field(s): reference code, starter, and
    expected-code/completion inputs.
- Hide/show-safe: call `refresh()` when modal/card transitions reveal an editor.

## Teacher UI

- Code editor gains a "Grading type" segmented control: **Input/Output** |
  **Complete the code**.
- IO mode:
  - Dynamic case list (default 3 rows): each row has an input textarea,
    expected-output textarea, a "Show as sample to students" toggle, and a
    remove button; "+ Add case" appends.
  - "Test with correct program" button: runs the reference `code` through the
    server judge (or client judge with the same `execSrc` engine) and reports
    each case pass/fail so broken cases are caught before publishing.
- Completion mode: starter (with `____`), expected completed code, expected
  output, optional sample input; shows a live preview of normalized compare.
- Save/validate/normalize updated in `teacher-quiz-create.js`
  (`normalizeQuestionsForSave`, `validateQuizForSave`); hidden/invalid cases
  rejected at save.

## Student UI

- CodeMirror answer box pre-filled with `starterCode`.
- Info line shows the sample case (input → expected output), and for
  completion, the expected output.
- "Test sample" button runs the client judge and shows pass/fail with actual vs
  expected for the sample; disables while running (steps/timeout can take a
  moment).
- After submit: per-question feedback `passed X/Y` for `io`; pass/fail for
  `completion`.
- Legacy code questions render exactly as today (textarea, no sample button).

## Security & anti-cheat

- Server is the only holder of hidden case inputs/outputs.
- Student-submitted payloads never include expected outputs; they carry the
  source text only.
- Judge endpoint verifies the user via Supabase JWT, validates the quiz/question
  ids exist, and returns scores only for questions authored with
  `gradingKind` — never arbitrary code execution outside the emulator sandbox.
- Rate limit + caps prevent CPU/output abuse.
- The emulator runs inside a Node `vm` with a DOM stub; no network, no files,
  no child processes from student code.

## Files

New:
- `public/js/grading-rules.js` — **the rule-based scoring algorithm**, shared by
  the browser and the server (see "Consolidated scoring" below).
- `public/js/code-io-judge.js` — client judge (sample testing).
- `api/judge.js` — server judge (authoritative grading).
- `scripts/emu-conformance/judge-spec.cjs` — Node scenarios for both modes.
- `scripts/emu-conformance/grading-rules-spec.cjs` — rule/scorer unit tests plus the
  scorer-equivalence check against the previous implementation.
- `scripts/emu-conformance/grading-wiring-spec.cjs` — load order and one-pass-mark checks.
- `scripts/emu-conformance/judge-runloop-parity-spec.cjs` — browser/VM run-loop parity.

Edited:
- `public/teacherQuiz-create.html` — grading-mode switch, dynamic cases,
  CodeMirror; "Test with correct program".
- `public/js/teacher-quiz-create.js` — normalize/save/validate.
- `public/quiz-take.html` — CodeMirror + `code-io-judge.js` + sample button.
- `public/js/student-quiz.js` — render, sample run, submit judge wiring,
  feedback.

## Consolidated scoring (supersedes parts of this document)

The rule-based scoring algorithm now lives in **one file**, `public/js/grading-rules.js`,
loaded as a `<script>` tag on every page that grades and `require()`d by the server
(`api/_judge-engine.js`, `api/judge.js`). It holds the objective rule table
(`exact`, `keyword`), the resolution of a question to its rule, the code-output
comparison helpers, the per-case point maths, the pass mark, and the code run loop.

Consequences:

- **The rule set is now exactly the authorable set.** The scorer previously carried
  `regex`, `containsall`, `order` and `partial` branches that no teacher UI could
  create. They were removed; a question whose stored mode is not `exact`/`keyword`
  is treated as **ungradable** and left out of the attempt total rather than scored 0.
  A stored-data audit confirmed no question uses them.
- **`code-runner.js` (the legacy client-side register grader) is deleted.** The audit
  found no question relying on it, so `code-output` without a `gradingKind` is now
  ungradable rather than client-graded. This also removes a tamperable client-side
  scoring path; every code question is graded by the server.
- **One run loop.** `grading-rules.js` defines `runLoop` once. The browser calls it
  directly; `api/_judge-engine.js` instantiates it via `toString()` **inside** its VM
  context, because `execOne` must see live REP-prefixed instructions in that realm and
  the emulator's state is `let`-declared, so it is not a property of the sandbox object.
  `runLoop` must therefore stay self-contained — it may not reference other helpers in
  the module. This is asserted by a spec.
- **One pass mark (75).** It was 75 on the student result screen but 70 in the teacher
  roster, class activity, dashboard and reports — the same attempt could be "Passed" for
  the student and "not passing" for the teacher. All surfaces now call `isPass()`.
  Note this is distinct from `gradingRule.passThreshold` (default 70), which is how much
  keyword coverage earns full marks on one short-answer question.
- **Load order matters.** Every page and harness must load `js/grading-rules.js` before
  `student-quiz.js`, `code-io-judge.js` or `dashboard.js`. A spec asserts this.
- `backend/server.js` — mount `POST /api/judge/quiz`.
- `docs/` — quiz model doc updated (cases, gradingKind).

Untouched:
- `public/js/code-runner.js` — legacy path stays for old questions.
- Existing legacy quizzes and their stored test cases.

## Testing

- `scripts/emu-conformance/judge-spec.cjs`:
  - io: sum loop with input (`5`→`8`, `12`→`90`), factorial, string echo —
    assert trim-exact stdout pass and that a wrong program fails.
  - completion: correct fill passes (code text + output); wrong fill that still
    prints expected output fails the code-text check; structurally-different
    but correct programs fail only the code-text check (flagged explicitly as
    the intended strictness of completion mode).
  - guards: step cap returns `capped`, oversized output truncated, unknown quiz
    id → 404.
- Manual:
  - Teacher creates an IO question (3 cases) and a completion question, saves,
    views round-trip edit.
  - Student opens quiz, edits starter in CodeMirror, "Test sample", submits;
    `quiz_attempts` row shows authoritative score; hidden case details absent.
  - Legacy register quiz still grades with `code-runner.js` unchanged.
  - Judge server unreachable → code questions fall to `pending_review`.

## Out of scope

- Change to legacy register-based grading.
- Server-side persistence of per-case results (teacher review reads
  `answers[questionId].earnedPoints` as today).
- Multiple languages (8086 only).
- Timeout/retry tuning beyond coarse caps.