# Code Question Auto-Grading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add CodeChum-style auto-grading to `code-output` quiz questions — students write 8086 assembly (or complete a scaffold with `____` blanks) and their program is run against multiple stdin→expected-output cases using the real emulator, graded authoritatively server-side on submit.

**Architecture:** A pure judge engine (`api/_judge-engine.js`) loads the real `public/js/8086-emulator.js` in a Node `vm` DOM-stub and runs a program against an input queue, capturing stdout (mirror of `scripts/emu-conformance/emu8086-compat.cjs:70-95`). It grades `io` questions (run each case, trim-exact output compare) and `completion` questions (normalized code-text compare AND one run's output). A browser twin (`public/js/code-io-judge.js`) gives instant sample feedback. `api/judge.js` (mounted at `POST /api/judge` in `backend/server.js`, auto-served by Vercel as `/api/judge`) is the authoritative scorer at submit. Teacher builder and student take-page get a shared CodeMirror wrapper (`public/js/asm-editor.js`, reusing the existing `x86-asm` mode from `emulator.html:3201`).

**Tech Stack:** Vanilla JS (UMD globals), Express (local), Vercel serverless (`api/`), Supabase (auth + `quizzes`/`quiz_attempts`), Node `vm` + `fs`, CodeMirror 5.65.2 (cdnjs).

**Spec:** `docs/superpowers/specs/2026-09-13-code-judging-design.md`

## Global Constraints

- Endpoint is `POST /api/judge` (spec's `/api/judge/quiz` is implemented at `/api/judge` so one `api/judge.js` file serves both Express and Vercel — Vercel maps each `api/*.js` to that route; underscore-prefixed files are helpers, never routes).
- Vercel route convention: `api/_*.js` = helper module (no route); `api/*.js` = serverless function.
- CDNs already allowed by CSP (`vercel.json`): `cdnjs.cloudflare.com`, `cdn.jsdelivr.net`, `unpkg.com` in `script-src` and `style-src`.
- Emulator state resets are handled by `assemble(src)` itself (it refills `mem`, resets `regs`/`flags`/`instructions`/`halted`/`consoleTypeahead` — `8086-emulator.js:1135-1159`). Judges must NOT call `resetAll()` (it touches DOM/UI globals).
- Harness input convention (from `emu8086-compat.cjs:70-95`): override `getInput` to resolve `inputs.shift()` and `""` once empty. Wait `scan_num`/`get_string` consumes the queued line; an exhausted queue returns `""` (Enter-equivalent), so case inputs never need a trailing blank line.
- Output comparison: `String(actual).trim() === String(expected).trim()` (spec).
- Echo stripping (empirical, found during Task 1): the emulator echoes provided stdin into captured stdout — `AH=0Ah` echoes each keystroke to `output` and appends `\r\n` on Enter, and the AH=01h Enter echo is a bare `\r` (`8086-emulator.js:1755-1791`), so a queued `"4"` arrives as echoed `"4\r"` (or `"4\r\n"`) before the program's own output. WITHOUT stripping, a correct program that reads 4 and prints 8 would capture `"4\r8"` and FAIL a natural `"8"` expected output. Therefore both judges strip the exact echoed queue lines (each input line + its `\r\n|\r|\n` terminator, terminator REQUIRED so an output that merely STARTS with the same text as an input line — input `"0"` printing `"0"` captures `"0\r0"` -> `"0"` — is not over-stripped) before the trim-exact compare. The judge owns the input queue, so stripping is deterministic. Teachers author expected output as pure program output (`"8"`), never `"4\r8"`. Documented limitation: a program that legitimately prints text identical to an input line (with the terminator) has that text stripped too — teachers avoid such cases.
- Caps: max 5000 steps, max 4096 chars captured output (spec).
- Completion pass rule: normalized code text matches `expectedCode` AND single run output matches `expectedOutput` (spec).
- Anti-cheat (UI-hiding + server-authoritative, agreed 2026-09-13): hidden cases are never rendered to the student, the client judge only ever sees the visible/sample case, and grading is authoritative server-side on submit (the server owns the full set). Hidden cases MAY exist in the raw quiz payload — the student fetch is a browser-side `supabase.from('quizzes').select('*')` (`student-quiz.js:1736`), exactly like today's legacy `testCases` — but they must never be surfaced or graded client-side.
- Legacy (`gradingKind` absent) `code-output` questions keep the EXISTING `code-runner.js` grading path and the existing 3-register-case editor; do not change their stored shape.
- Windows PowerShell: prefer `node ...` invocations (cross-platform) over shell-specific syntax; no `&&`.

---
## File Map

| File | Responsibility | New/Modify |
|---|---|---|
| `api/_judge-engine.js` | vm harness + `runProgram` + `gradeIO` + `gradeCompletion` + normalizers | New |
| `scripts/emu-conformance/judge-spec.cjs` | Node TDD battery for engine + client judge parity | New |
| `api/judge.js` | `POST /api/judge` endpoint handler (express-style) | New |
| `backend/server.js` | mount `/api/judge`; imports `_judge-engine` | Modify |
| `public/js/code-io-judge.js` | browser judge (sample testing) using emulator globals | New |
| `public/js/asm-editor.js` | CodeMirror `x86-asm` wrapper (`AssemblyLabEditor.mount`) | New |
| `public/teacherQuiz-create.html` | code editor: grading-kind switch, dynamic IO cases, completion pane, legacy pane, CodeMirror, Test-with-correct-program | Modify |
| `public/js/teacher-quiz-create.js` | normalize/save/validate new shapes | Modify |
| `public/quiz-take.html` | CodeMirror + judge script includes, sample-test button, bigger code block | Modify |
| `public/js/student-quiz.js` | normalize (strip hidden), render + CodeMirror wiring, sample run, judge-on-submit, feedback | Modify |
| `docs/` (quiz-schema doc) | document new fields | Modify |

---
## Task 1: Judge engine `api/_judge-engine.js` + conformance tests

**Files:**
- Create: `api/_judge-engine.js`
- Create: `scripts/emu-conformance/judge-spec.cjs`
- Test: `scripts/emu-conformance/judge-spec.cjs`

**Interfaces:**
- Produces (later tasks consume):
  - `async function runProgram(source, { inputs, maxSteps }) -> { asmErr|null, out, steps, capped }`
  - `async function gradeIO({ source, cases, maxSteps }) -> { passed, total, perCase:[{index, pass}] }`
  - `async function gradeCompletion({ source, expectedCode, expectedOutput, input, maxSteps }) -> { passed:0|1, total:1, codeMatch, outputOk, asmErr }`
  - `function normalizeSourceText(s) -> string` (lowercase, comments stripped, `[\s,]+` collapsed to single space, trimmed)
  - `const { DEFAULT_MAX_STEPS, DEFAULT_MAX_OUTPUT }`

- [ ] **Step 1: Write the failing engine test battery**

Create `scripts/emu-conformance/judge-spec.cjs`:

```js
// scripts/emu-conformance/judge-spec.cjs — Node battery for the authoritative
// judge engine (api/_judge-engine.js) plus the browser-twin parity check.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const engine = require('../../api/_judge-engine.js');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// Double the input number with emu8086 scan_num/print_num.
const DOUBLE_SRC = [
  "include 'emu8086.inc'", 'org 100h', 'start:',
  '  call scan_num', '  mov ax, cx', '  add ax, ax', '  call print_num',
  '  ret', 'define_scan_num', 'define_print_num', 'end start'
].join('\n');

// Completion scaffold: fill the blank with `add ax, 3` to print 'Y'.
const FILL_BLANK = '  ____';
const COMPL_STARTER = [
  'org 100h', 'start:',
  '  mov ax, 2', FILL_BLANK, '  cmp ax, 5', '  jz ok',
  "  mov dl, 'N'", '  jmp done', 'ok:', "  mov dl, 'Y'",
  'done:', '  mov ah, 02h', '  int 21h', '  mov ax, 4C00h', '  int 21h',
  'end start'
].join('\n');
const COMPL_EXPECTED = COMPL_STARTER.replace(FILL_BLANK, '  add ax, 3');

(async () => {
  // 1. normalizeSourceText
  check('normalize strips comments/case/whitespace/commas',
    engine.normalizeSourceText("  MOV  AX, 2 ; hi\n\tadd AX , 3 \n") === 'mov ax 2 add ax 3',
    engine.normalizeSourceText("  MOV  AX, 2 ; hi\n\tadd AX , 3 \n"));

// 1b. echo stripping: the emulator echoes stdin (terminal-style), so judges
  // strip the exact echoed queue lines before the trim-exact compare. The term
  // separator is REQUIRED: input "0" printing "0" is captured "0\r0" and must
  // strip only the echo (-> "0").
  check('stripInputEcho drops echoed input + CRLF',
    engine.stripInputEcho('4\r\n8', ['4']) === '8'
      && engine.stripInputEcho('13\r\n26', ['13']) === '26'
      && engine.stripInputEcho('5\r\n7\r\n12', ['5', '7']) === '12'
      && engine.stripInputEcho('0\r0', ['0']) === '0',
    engine.stripInputEcho('0\r0', ['0']));

  // 2. io grading: DOUBLE_SRC, cases 4->8, 13->26, 0->0 (running + hidden)
  const io = await engine.gradeIO({
    source: DOUBLE_SRC,
    cases: [
      { input: '4', output: '8', visible: true },
      { input: '13', output: '26', visible: false },
      { input: '0', output: '0', visible: false }
    ]
  });
  check('io all 3 pass', io.passed === 3 && io.total === 3, io);
  check('io perCase has no actual/expected leak', io.perCase.every(c => !('actual' in c) && !('expected' in c)));

  const ioBad = await engine.gradeIO({
    source: DOUBLE_SRC.replace('add ax, ax', 'sub ax, ax'),
    cases: [{ input: '4', output: '8' }, { input: '13', output: '26' }]
  });
  check('io wrong program fails all', ioBad.passed === 0 && ioBad.total === 2, ioBad);

  // 3. completion: correct fill passes BOTH checks
  const okCompl = await engine.gradeCompletion({
    source: COMPL_EXPECTED,
    expectedCode: COMPL_EXPECTED,
    expectedOutput: 'Y'
  });
  check('completion correct fill passes', okCompl.passed === 1 && okCompl.codeMatch && okCompl.outputOk, okCompl);

  // Wrong fill that STILL prints Y (mov ax,5): outputOk true, codeMatch false -> fails
  const wrongFill = await engine.gradeCompletion({
    source: COMPL_STARTER.replace(FILL_BLANK, '  mov ax, 5'),
    expectedCode: COMPL_EXPECTED,
    expectedOutput: 'Y'
  });
  check('completion wrong fill printed Y but fails code check', wrongFill.passed === 0 && wrongFill.outputOk && !wrongFill.codeMatch, wrongFill);

  // 4. caps: an infinite loop is capped, not a pass
  const loop = await engine.gradeIO({
    source: 'org 100h\nstart:\njmp start\nend start',
    cases: [{ input: '', output: '' }],
    maxSteps: 5000
  });
  check('infinite loop capped and fails', loop.passed === 0 && loop.total === 1, loop);

  // 5. assembler error surfaces as fail
  const asmErr = await engine.gradeIO({
    source: 'this is not assembly',
    cases: [{ input: '', output: '' }]
  });
  check('bad assembly fails', asmErr.passed === 0 && asmErr.total === 1, asmErr);

  // 6. Browser-twin parity: load 8086-emulator.js + public/js/code-io-judge.js
  // into a vm sandbox and confirm the same output for the same input.
  // (Requires Task 3's file; guarded so Task 1 can pass first without it.)
  const clientPath = path.join(__dirname, '..', '..', 'public', 'js', 'code-io-judge.js');
  if (fs.existsSync(clientPath)) {
    // Same DOM stub shape the proven harness (emu8086-compat.cjs:13-58) uses —
    // 8086-emulator.js touches document at load, so a document stub is required.
    function stubEl() {
      return {
        children: [], textContent: '', innerHTML: '', value: '', dataset: {}, style: {},
        appendChild(c) { this.children.push(c); return c; },
        removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
        setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, addEventListener() {}, focus() {}
      };
    }
    const documentStub = {
      body: stubEl(), _els: {},
      getElementById(id) { if (!this._els[id]) this._els[id] = stubEl(); return this._els[id]; },
      createElement() { return stubEl(); }, addEventListener() {},
      querySelector() { return null; }, querySelectorAll() { return []; }
    };
    const sandbox = { console, document: documentStub, Date,
      setTimeout, clearTimeout, setInterval, clearInterval, URL, Blob,
      window: { addEventListener() {} },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', '8086-emulator.js'), 'utf8'), sandbox, { filename: '8086-emulator.js' });
    vm.runInContext(fs.readFileSync(clientPath, 'utf8'), sandbox, { filename: 'code-io-judge.js' });
    const sres = await vm.runInContext(
      "window.AssemblyLabCodeJudge.gradeSample(" + JSON.stringify({ cases: [{ input: '4', output: '8', visible: true }] }) + "," + JSON.stringify(DOUBLE_SRC) + ")",
      sandbox);
    check('client judge grades correct sample pass (4 -> 8)', sres && sres.pass === true, sres);
  }

  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();
```

- [ ] **Step 2: Run the test battery and confirm it fails**

Run: `node scripts/emu-conformance/judge-spec.cjs`
Expected: exits non-zero; `Cannot find module '../../api/_judge-engine.js'`.

- [ ] **Step 3: Implement `api/_judge-engine.js`**

Create `api/_judge-engine.js` (the DOM stub mirrors `emu8086-compat.cjs:13-57`; keep the macro/state facts in the header comments):

```js
// api/_judge-engine.js — authoritative 8086 judge core (CodeChum-style).
// Loads the REAL public/js/8086-emulator.js in a Node vm DOM-stub and runs a
// program against an input queue, capturing stdout. Pure module: no express.
// Vercel convention: underscore helpers are never routes.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const EMU_PATH = path.join(__dirname, '..', 'public', 'js', '8086-emulator.js');

const DEFAULT_MAX_STEPS = 5000;
const DEFAULT_MAX_OUTPUT = 4096;

function makeEl() {
  const el = {
    children: [], textContent: '', innerHTML: '', value: '', placeholder: '',
    dataset: {}, _attrs: {}, style: {}, _listeners: {}, disabled: false, hidden: false,
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
    removeAttribute(k) { delete this._attrs[k]; },
    hasAttribute(k) { return this._attrs[k] !== undefined; },
    focus() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    scrollIntoView() {}, addEventListener() {}
  };
  el.classList = {
    add: (...c) => c.forEach((x) => el._cls.add(x)),
    remove: (...c) => c.forEach((x) => el._cls.delete(x)),
    toggle: (c, f) => (f === undefined ? (el._cls.has(c) ? el._cls.delete(c) : el._cls.add(c)) : (f ? el._cls.add(c) : el._cls.delete(c))),
    contains: (c) => el._cls.has(c)
  };
  el._cls = new Set();
  Object.defineProperty(el, 'firstChild', { get() { return this.children[0] || null; } });
  return el;
}

const documentStub = {
  _els: {}, body: makeEl(),
  getElementById(id) { if (!this._els[id]) this._els[id] = makeEl(); return this._els[id]; },
  createElement() { return makeEl(); },
  addEventListener() {}, querySelector() { return null; },
  querySelectorAll() { return [makeEl(), makeEl(), makeEl()]; }
};
const store = {};
const sandbox = {
  console, Date, document: documentStub,
  window: { addEventListener() {} },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
  setTimeout, clearTimeout, setInterval, clearInterval, URL, Blob
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(EMU_PATH, 'utf8'), sandbox, { filename: '8086-emulator.js' });

// Whole run happens inside ONE evaluate (execOne sees live REP-prefixed
// instructions). getInput resolves the queue; empty queue => "" (Enter).
async function runProgram(source, opts) {
  opts = opts || {};
  const inputs = Array.isArray(opts.inputs) ? opts.inputs.map(String) : [];
  const maxSteps = Math.max(1, Number(opts.maxSteps) || DEFAULT_MAX_STEPS);
  const expr = '(async function(SRC, INPUTS, MAXS){'
    + 'const queue=INPUTS.slice();'
    + 'getInput=function(){return Promise.resolve(queue.length?queue.shift():"");};'
    + 'let asmErr=null;'
    + 'try{assemble(SRC);}catch(e){asmErr=(e&&e.message)||"assemble failed";}'
    + 'if(asmErr)return {asmErr:asmErr,out:"",steps:0,capped:false};'
    + 'let out="",guard=0;'
    + 'while(guard++<MAXS){'
    + 'if(halted)break;'
    + 'const inst=instructions.find(function(x){return x.addr===regs.IP;});'
    + 'if(!inst){halted=true;break;}'
    + 'regs.IP=(regs.IP+1)&0xFFFF;'
    + 'const r=await execOne(inst);'
    + 'out+=(r&&r.output)||"";'
    + 'if(out.length>4096)break;}'
    + 'return {asmErr:null,out:out,steps:guard,capped:guard>=MAXS&&!halted};'
    + '})(' + JSON.stringify(String(source || '')) + ',' + JSON.stringify(inputs) + ',' + maxSteps + ')';
  return vm.runInContext(expr, sandbox);
}

// Lowercase, drop comments, collapse whitespace/commas -> tolerant code compare.
function normalizeSourceText(s) {
  return String(s || '').split('\n').map((l) => l.replace(/;.*$/, '').trim().toLowerCase())
    .filter(Boolean).join('\n').replace(/[\s,]+/g, ' ').trim();
}

function compareOutput(actual, expected) {
  return String(actual || '').trim() === String(expected || '').trim();
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// The emulator echoes provided stdin into captured stdout (see Global
// Constraints — AH=0Ah echoes keystrokes; Enter echoes '\r' and may add '\n').
// Strip the exact echoed queue lines so expected output is pure program output
// ("8"), not "4\r8". The CR/LF terminator is REQUIRED so an output that merely
// STARTS with the same text as an input line (e.g. input "0" printing "0",
// captured "0\r0") is not over-stripped.
function stripInputEcho(out, inputs) {
  let s = String(out == null ? '' : out);
  const lines = Array.isArray(inputs) ? inputs : [];
  for (let i = 0; i < lines.length; i++) {
    const line = String(lines[i] == null ? '' : lines[i]).replace(/[\r\n]/g, '');
    if (!line) continue;
    s = s.replace(new RegExp(escapeRe(line) + '(?:\\r\\n|\\r|\\n)', 'g'), '');
  }
  return s;
}

// Splits a case input string into queue lines; '' -> empty queue (Enter-only).
function toInputs(input) {
  const t = String(input == null ? '' : input);
  return t === '' ? [] : t.split('\n');
}

async function gradeIO({ source, cases, maxSteps }) {
  const list = Array.isArray(cases) ? cases : [];
  const perCase = [];
  let passed = 0;
  for (let i = 0; i < list.length; i++) {
    const tc = list[i] || {};
    const inputs = toInputs(tc.input);
    const run = await runProgram(source, { inputs, maxSteps });
    const ok = !run.asmErr && !run.capped && compareOutput(stripInputEcho(run.out, inputs), tc.output);
    if (ok) passed++;
    perCase.push({ index: i, pass: ok });
  }
  return { passed, total: list.length, perCase };
}

async function gradeCompletion({ source, expectedCode, expectedOutput, input, maxSteps }) {
  const codeMatch = normalizeSourceText(source) === normalizeSourceText(expectedCode);
  const inputs = toInputs(input);
  const run = await runProgram(source, { inputs, maxSteps });
  const outputOk = !run.asmErr && !run.capped && compareOutput(stripInputEcho(run.out, inputs), expectedOutput);
  return { passed: codeMatch && outputOk ? 1 : 0, total: 1, codeMatch, outputOk, asmErr: run.asmErr };
}

module.exports = { runProgram, gradeIO, gradeCompletion, normalizeSourceText, compareOutput, toInputs, stripInputEcho, DEFAULT_MAX_STEPS, DEFAULT_MAX_OUTPUT };
```

- [ ] **Step 4: Run the battery and confirm it passes**

Run: `node scripts/emu-conformance/judge-spec.cjs`
Expected: sections 1-5 `PASS`; section 6 skipped (no client file yet); ends `ALL PASS`, exit 0.
If the emulator's `print_num` output has different formatting than expected (e.g. trailing `.`), lock the actual string into the test's expected outputs and note the emulator behavior in the judge-spec header.

- [ ] **Step 5: Commit**

```bash
git add api/_judge-engine.js scripts/emu-conformance/judge-spec.cjs
git commit -m "Add 8086 judge engine + conformance battery (io + completion)"
```

---
## Task 2: `POST /api/judge` endpoint + Express mount

**Files:**
- Create: `api/judge.js`
- Modify: `backend/server.js` (mount after the `/api/tutor` block, ~line 431)
- Test: manual curl against a running server

**Interfaces:**
- Consumes: `gradeIO`, `gradeCompletion`, `DEFAULT_MAX_STEPS` from `api/_judge-engine.js`; `createClient`/`supabase` already in `server.js`.
- Produces: `api/judge.js` exports an express handler `module.exports = async function judgeHandler(req, res)`; Vercel auto-routes it at `POST /api/judge`. Auth/rate-limit helpers copied from the proven `api/tutor.js:27-64` pattern (keep tutor.js untouched).

- [ ] **Step 1: Write the failing endpoint spec via a stub test**

Add to `scripts/emu-conformance/judge-spec.cjs`, appended before the closing `console.log(...)`:

```js
  // 7. Endpoint handler sanity (no real HTTP): valid body + stubbed supabase.
  // api/judge.js exports the handler directly (module.exports = async function),
  // so require() returns the function itself — no .judgeHandler property.
  const judgeHandler = require('../../api/judge.js');
  if (typeof judgeHandler === 'function') {
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: { questions: [] } }) })
        })
      })
    };
    const res = { statusCode: 0, body: null,
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; } };
    await judgeHandler({ body: { quizId: 'z', questionId: 'q', sourceCode: 'mov ax, 1' }, headers: {} }, res, { supabase: fakeSupabase });
    check('judge handler shape exists (no throw)', res.statusCode > 0 || res.body !== null, { statusCode: res.statusCode });
  }
```

- [ ] **Step 2: Run the battery — expect the new section to fail**

Run: `node scripts/emu-conformance/judge-spec.cjs`
Expected: section 7 fails (`Cannot find module '../../api/judge.js'`), earlier sections still pass.

- [ ] **Step 3: Implement `api/judge.js`**

```js
// api/judge.js — serverless endpoint (POST /api/judge) that grades code-quiz
// answers authoritatively on submit. Auto-served by Vercel at /api/judge and
// mounted at the same path by backend/server.js.
const { gradeIO, gradeCompletion, DEFAULT_MAX_STEPS } = require('./_judge-engine.js');
const { supabase: envSupabase } = require('./_supabase.js');

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 30;
const buckets = new Map();

function rateHit(key) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now >= b.reset) {
    b = { count: 0, reset: now + RATE_WINDOW_MS };
    buckets.set(key, b);
  }
  b.count += 1;
  if (buckets.size > 2000) {
    for (const [k, v] of buckets) {
      if (now >= v.reset) buckets.delete(k);
      if (buckets.size <= 1500) break;
    }
  }
  return b.count > RATE_MAX ? Math.ceil((b.reset - now) / 1000) : 0;
}

async function jwtUserId(req, supabase) {
  try {
    if (!supabase) return null;
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) return null;
    const token = h.slice(7);
    if (!token) return null;
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data || !data.user) return null;
    return data.user.id;
  } catch (e) { return null; }
}

function scoreFor(q, passed, total) {
  const points = Math.max(1, Number(q && q.points) || 1);
  if (q && q.gradingKind === 'completion') return passed === 1 ? points : 0;
  if (!total) return 0;
  return Math.round((points * passed / total) * 100) / 100;
}

module.exports = async function judgeHandler(req, res, ctx) {
  // Supabase resolution: Express passes the server's client via ctx (same-origin
  // CORS); Vercel reaches the _supabase singleton (the same pattern api/tutor.js
  // uses). envSupabase is null when env vars are missing -> 500 below.
  const supabase = (ctx && ctx.supabase) || envSupabase || null;
  try {
    const userId = await jwtUserId(req, supabase);
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const wait = rateHit('judge:' + userId);
    if (wait) return res.status(429).json({ error: 'Too many submissions. Wait ' + wait + 's.', code: 'rate_limited' });

    const body = req.body || {};
    const { quizId, questionId, sourceCode } = body;
    if (!quizId || !questionId || typeof sourceCode !== 'string' || sourceCode.length > 5000) {
      return res.status(400).json({ error: 'Missing quizId/questionId/sourceCode, or source too long.' });
    }
    if (!supabase) return res.status(500).json({ error: 'Judge unavailable (Supabase not configured).' });

    const { data: quizRow, error } = await supabase
      .from('quizzes').select('questions').eq('id', String(quizId)).maybeSingle();
    if (error || !quizRow) return res.status(404).json({ error: 'Quiz not found.' });

    const questions = Array.isArray(quizRow.questions) ? quizRow.questions : [];
    const q = questions.find((x) => String(x.id) === String(questionId));
    if (!q || !q.gradingKind) return res.status(404).json({ error: 'Question is not auto-gradable.' });

    let result;
    if (q.gradingKind === 'io') {
      result = await gradeIO({ source: sourceCode, cases: Array.isArray(q.cases) ? q.cases : [], maxSteps: DEFAULT_MAX_STEPS });
    } else if (q.gradingKind === 'completion') {
      result = await gradeCompletion({
        source: sourceCode, expectedCode: q.expectedCode, expectedOutput: q.expectedOutput,
        input: q.sampleInput, maxSteps: DEFAULT_MAX_STEPS
      });
    } else {
      return res.status(404).json({ error: 'Unknown gradingKind.' });
    }

    return res.json({
      questionId: String(q.id),
      gradingKind: q.gradingKind,
      passed: result.passed,
      total: result.total,
      earnedPoints: scoreFor(q, result.passed, result.total),
      perCase: result.perCase
    });
  } catch (e) {
    return res.status(500).json({ error: 'Judge failed: ' + String((e && e.message) || e).slice(0, 300) });
  }
};
```

Note: `ctx.supabase` lets the test feed a stub; `backend/server.js` passes its real client; Vercel falls back to the `_supabase` singleton (imported above, same pattern as `api/tutor.js:13`).

- [ ] **Step 4: Mount in `backend/server.js`**

Locate the `/api/tutor` block (`backend/server.js:426-432`). After it, add:

```js
// POST endpoint for the authoritative code-question judge (same-origin). Uses
// the real 8086 emulator headless; the server owns the hidden test cases.
const judgeHandler = require("../api/judge");
app.options("/api/judge", cors());
app.post("/api/judge", (req, res) => judgeHandler(req, res, { supabase }));
```

- [ ] **Step 5: Run battery + syntax check**

Run: `node scripts/emu-conformance/judge-spec.cjs`
Expected: section 7 passes (`statusCode > 0`, using the `{supabase}` ctx stub). Then `node --check backend/server.js` and `node --check api/judge.js` → no syntax errors.

- [ ] **Step 6: Manual end-to-end smoke (optional if port 3000 is occupied)**

If port 3000 is free, start the server, then:
```bash
node backend/server.js
```
In a second shell: `curl -i -X POST http://127.0.0.1:3000/api/judge -H "Content-Type: application/json" -d "{}"` — expect `400 {"error":"Missing quizId..."}` (auth check passes only with a Bearer token; without token you get `401`, which also proves the route is mounted). Kill the server.
Expected: route responds (401/400), not `404`.

- [ ] **Step 7: Commit**

```bash
git add api/judge.js backend/server.js scripts/emu-conformance/judge-spec.cjs
git commit -m "Add POST /api/judge authoritative grading endpoint"
```

---
## Task 3: Browser judge `public/js/code-io-judge.js`

**Files:**
- Create: `public/js/code-io-judge.js`
- Test: rerun `scripts/emu-conformance/judge-spec.cjs` (section 6 parity, auto-detected)

**Interfaces:**
- Consumes: runtime globals from `8086-emulator.js` (`assemble`, `execOne`, `instructions`, `regs`, `halted`), loaded BEFORE this script in the page.
- Produces: `global.AssemblyLabCodeJudge = { runProgram, gradeSample }`
  - `runProgram(source, { inputs, maxSteps }) -> Promise<{ asmErr, out, steps, capped }>`
  - `gradeSample(question, source) -> Promise<{ pass, actual, expected, error }|null>` (null when no visible case)

- [ ] **Step 1: Write the failing client judge**

(Review note: the client judge bundles a SELF-CONTAINED `document` stub mirroring the engine's `makeEl` (`_attrs`/`getAttribute`/`hasAttribute`/`_listeners` included, per `emu8086-compat.cjs:13-58`). Judge-spec §6's injected `stubEl` needs only whatever the client judge touches beyond its own stub — full shape is supplied by the engine's makeEl, so provide the FULL shape in both places to keep parity when §6 is unguarded.)

Create `public/js/code-io-judge.js`:

```js
/* AssemblyLab code-io-judge.js — instant 8086 judge for the STUDENT answer
 * box. Runs the real 8086-emulator.js globals against an input queue and
 * compares captured output trim-exact. Only ever sees the visible/sample case:
 * hidden case inputs/outputs live on the server and never reach this page.
 * gradeSample refuses questions without a visible case.
 */
(function (global) {
  'use strict';

  var DEFAULT_MAX_STEPS = 5000;
  var DEFAULT_MAX_OUTPUT = 4096;

  function toInputs(input) {
    var t = String(input == null ? '' : input);
    return t === '' ? [] : t.split('\n');
  }

  function compareOutput(actual, expected) {
    return String(actual || '').trim() === String(expected || '').trim();
  }

  function runProgram(source, opts) {
    opts = opts || {};
    var inputs = toInputs(opts.inputs);
    var maxSteps = Math.max(1, Number(opts.maxSteps) || DEFAULT_MAX_STEPS);
    return (async function () {
      var asmErr = null;
      try { assemble(String(source)); } catch (e) { asmErr = (e && e.message) || 'assemble failed'; }
      if (asmErr) return { asmErr: asmErr, out: '', steps: 0, capped: false };
      getInput = function () { return Promise.resolve(inputs.length ? inputs.shift() : ''); };
      var out = '', guard = 0, inst, r;
      while (guard++ < maxSteps) {
        if (halted) break;
        inst = instructions.find(function (x) { return x.addr === regs.IP; });
        if (!inst) { halted = true; break; }
        regs.IP = (regs.IP + 1) & 0xFFFF;
        r = await execOne(inst);
        out += (r && r.output) || '';
        if (out.length > DEFAULT_MAX_OUTPUT) break;
      }
      return { asmErr: null, out: out, steps: guard, capped: guard >= maxSteps && !halted };
    })();
  }

  function gradeSample(question, source) {
    var cases = Array.isArray(question && question.cases) ? question.cases : [];
    var sample = cases.filter(function (c) { return c.visible; })[0] || cases[0];
    if (!sample) return Promise.resolve(null);
    // Strip the emulator's stdin echo before comparing, so the check and the
    // reported "actual" are pure program output (see Global Constraints).
    var inputs = toInputs(sample.input);
    return runProgram(source, { inputs: inputs }).then(function (run) {
      var error = run.asmErr || (run.capped ? 'Step limit - possible infinite loop' : null);
      var clean = error ? '' : stripInputEcho(run.out, inputs);
      return {
        pass: !error && compareOutput(clean, sample.output),
        actual: clean,
        expected: String(sample.output == null ? '' : sample.output),
        error: error
      };
    });
  }

  // The emulator echoes stdin (terminal-style): a queued "4" arrives as echoed
  // "4\r" (Enter via AH=01h) before the program's own output. Stripping the
  // exact queue lines lets expected output be pure program output ("8"), not
  // "4\r8". The CR/LF terminator is REQUIRED so an output that merely STARTS
  // with an input line (input "0" printing "0", captured "0\r0") survives.
  function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function stripInputEcho(out, inputs) {
    var s = String(out == null ? '' : out);
    var list = Array.isArray(inputs) ? inputs : [];
    for (var i = 0; i < list.length; i++) {
      var line = String(list[i] == null ? '' : list[i]).replace(/[\r\n]/g, '');
      if (!line) continue;
      s = s.replace(new RegExp(escapeRe(line) + '(?:\\r\\n|\\r|\\n)', 'g'), '');
    }
    return s;
  }

  global.AssemblyLabCodeJudge = { runProgram: runProgram, gradeSample: gradeSample, stripInputEcho: stripInputEcho };
})(typeof window !== 'undefined' ? window : globalThis);
```

- [ ] **Step 2: Run the conformance battery (parity section 6 enabled)**

Run: `node scripts/emu-conformance/judge-spec.cjs`
Expected: section 6 now loads the client file and passes (`client judge output matches server (4 -> 8)`); all earlier sections still pass. If the client `out` differs from the server `out`, fix the client loop to match the engine exactly (they must sample the same stepping loop).

- [ ] **Step 3: Commit**

```bash
git add public/js/code-io-judge.js scripts/emu-conformance/judge-spec.cjs
git commit -m "Add browser judge for instant sample testing with parity check"
```

---
## Task 4: Shared CodeMirror wrapper `public/js/asm-editor.js`

**Files:**
- Create: `public/js/asm-editor.js`
- Test: browser-only (checked in Task 5/7 usage); `node --check` for syntax

**Interfaces:**
- Consumes: `window.CodeMirror` (5.65.2 from cdnjs, MUST be loaded first).
- Produces: `global.AssemblyLabEditor = { ensureMode(), mount(textarea, opts) }`
  - `mount(textarea, { height }) -> CodeMirror|null`; hides the `<textarea>` (keeps its id/name), inserts a holder div, and uses `CodeMirror.fromTextArea` so `editor.save()` writes back into the textarea on every change. Returns `null` (textarea left visible) when CodeMirror is missing.

- [ ] **Step 1: Implement the wrapper (copy the `x86-asm` mode from `emulator.html:3201-3268`)**

Create `public/js/asm-editor.js`:

```js
/* AssemblyLab asm-editor.js — lightweight CodeMirror 5 wrapper for assembly
 * answer boxes. Defines the x86-asm highlighting mode (idempotently, copied
 * from emulator.html) and mounts CodeMirror.fromTextArea over a <textarea> so
 * the existing form/JS still reads .value. Load AFTER codemirror.min.js.
 */
(function (global) {
  'use strict';

  function ensureMode() {
    if (!global.CodeMirror) return false;
    if (!CodeMirror.modes || !CodeMirror.modes['x86-asm']) {
      CodeMirror.defineMode('x86-asm', function () {
        var instructions = /^(mov|xchg|lea|les|lds|add|adc|sub|sbb|cmp|inc|dec|neg|mul|imul|div|idiv|and|or|xor|test|not|shl|sal|shr|sar|rol|ror|rcl|rcr|push|pop|pusha|popa|pushf|popf|jmp|jc|jnc|jna|jnb|jnae|jnbe|jng|jnge|jnl|jnle|je|jz|jne|jnz|jg|jge|jl|jle|ja|jae|jb|jbe|jo|jno|js|jns|jp|jnp|jcxz|loop|loope|loopz|loopne|loopnz|rep|repe|repz|repne|repnz|movsb|movsw|lodsb|lodsw|stosb|stosw|scasb|scasw|cmpsb|cmpsw|aaa|aas|aam|aad|daa|das|cmc|into|call|ret|retn|retf|int|iret|hlt|nop|clc|stc|cld|std|cli|sti|cbw|cwd|xlat|xlatb|in|out|wait|lahf|sahf)\b/i;
        var registers = /^(ax|bx|cx|dx|si|di|sp|bp|ip|ah|al|bh|bl|ch|cl|dh|dl|ds|es|ss|cs|flags|cf|pf|af|zf|sf|of|df|if|tf|nt|iopl|vm|rf|ac|id)$/i;
        var directives = /^(include|org|\.model|\.stack|\.data|\.code|\.exit|\.startup|end|define_|emu8086|db|dw|dd|dq|byte|word|dword|qword)/i;
        var keywords = /^(start|loop_|exit|main|subroutine)/i;
        return {
          startState: function () { return { inString: false, inComment: false }; },
          token: function (stream, state) {
            var m;
            if (stream.match(/^;.*$/)) return 'asm-comment';
            if (stream.match(/^'([^'\\]|\\.)*'/)) return 'asm-string';
            if (stream.match(/^"([^"\\]|\\.)*"/)) return 'asm-string';
            if (stream.match(/^(0x[0-9a-f]+|[0-9a-f]+h|[01]+b|[0-9]+)\b/i)) return 'asm-number';
            if (stream.match(/^[a-zA-Z_]\w*:/)) return 'asm-label';
            if (stream.match(directives)) return 'asm-directive';
            if (stream.match(instructions)) return 'asm-instruction';
            if (stream.match(registers)) return 'asm-register';
            if (stream.match(keywords)) return 'asm-label';
            if (stream.match(/^[[\](){}+\-*/=,]/)) return 'asm-operator';
            if (stream.eatSpace()) return null;
            stream.next();
            return null;
          }
        };
      });
    }
    return true;
  }

  function mount(textarea, opts) {
    opts = opts || {};
    if (!ensureMode() || !textarea) return null;
    var holder = document.createElement('div');
    holder.className = 'asm-cm-holder';
    textarea.style.display = 'none';
    textarea.setAttribute('data-cm-mounted', '1');
    textarea.parentNode.insertBefore(holder, textarea);
    var editor = CodeMirror.fromTextArea(textarea, {
      lineNumbers: true,
      lineWrapping: true,
      indentUnit: 2,
      tabSize: 2,
      indentWithTabs: true,
      theme: 'eclipse',
      mode: 'x86-asm',
      viewportMargin: 50,
      matchBrackets: true,
      readOnly: !!opts.readOnly
    });
    editor.setSize('100%', opts.height || '180px');
    editor.on('change', function () { editor.save(); });
    return editor;
  }

  global.AssemblyLabEditor = { ensureMode: ensureMode, mount: mount };
})(window);
```

- [ ] **Step 2: Syntax-check**

Run: `node --check public/js/asm-editor.js`
Expected: no output, exit 0.

- [ ] **Step 3: Commit**

```bash
git add public/js/asm-editor.js
git commit -m "Add shared assembly CodeMirror wrapper"
```

---
## Task 5: Teacher builder — grading-kind switch, dynamic cases, completion pane, legacy pane

**Files:**
- Modify: `public/teacherQuiz-create.html` (inline script at `:1467-1630`; container at `:1046-1076`; type cards at `:1480-1488`; save at `:1563-1619`)
- Test: manual browser flow

- [ ] **Step 1: Add CodeMirror + editor/wrapper includes to `teacherQuiz-create.html`**

Near the existing scripts (`teacherQuiz-create.html:1140-1147`) so order is: codemirror CSS (in `<head>`), then before `js/code-runner.js`:

```html
<link href="https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.2/codemirror.min.css" rel="stylesheet">
<script src="https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.2/codemirror.min.js"></script>
<script src="js/asm-editor.js"></script>
```

- [ ] **Step 2: Replace the fixed 3-case editor container (`:1046-1076`) with three panes**

Replace the whole `div#codeOutEditorContainer` inner content with:

- Common block (always visible inside it):
  - "Reference solution (full correct program)" textarea `#codeOutReferenceInput` (monospace), CodeMirror-mounted in Step 4.
  - "Starter code shown to student (use `____` for blanks)" textarea `#codeOutStarterInput`.
- Grading-kind segmented control:
  - radio `input[name="codeGradingKind"]` values `io` | `completion` | `legacy`, default `io`.
- `#coIOPane` (io): dynamic list container `#coCaseRows` (empty, filled by JS) + "＋ Add case" button `#coAddCaseBtn` + "Test with correct program" button `#coTestBtn` + result div `#coTestResult`.
- `#coCompletionPane` (completion): "Expected output" textarea `#coExpectedOutputInput`, "Sample input (optional)" textarea `#coSampleInputInput`, helper note about `____`.
- `#coLegacyPane` (legacy): keep the ORIGINAL 3 register-case markup verbatim (`co1ax/co1bx/co1exp` … `co3ax/co3bx/co3exp`) as-is.

Panes hide via this helper (Step 3 binds the segmented control to it):

```js
function setCodeGradingPane(kind) {
  document.getElementById('coIOPane').hidden = kind !== 'io';
  document.getElementById('coCompletionPane').hidden = kind !== 'completion';
  document.getElementById('coLegacyPane').hidden = kind !== 'legacy';
}
```

- [ ] **Step 3: Implement dynamic case row builder in the inline script**

Add near the editor helpers (`teacherQuiz-create.html:1443-1457`):

```js
var coCaseRows = document.getElementById('coCaseRows');
function coRowElt(caseData) {
  var div = document.createElement('div');
  div.className = 'co-case-row';
  div.style.cssText = 'border:1px solid var(--wg-border);border-radius:12px;padding:10px;margin-bottom:10px;display:grid;gap:8px;';
  div.innerHTML =
    '<label style="font-size:11px;">Input (stdin, one value per line)</label>' +
    '<textarea class="co-input" style="font-family:monospace;min-height:40px;">' + (caseData && caseData.input != null ? String(caseData.input).replace(/&/g, '&amp;').replace(/</g, '&lt;') : '') + '</textarea>' +
    '<label style="font-size:11px;">Expected output (input echo ignored; trim-exact)</label>' +
    '<textarea class="co-output" style="font-family:monospace;min-height:40px;">' + (caseData && caseData.output != null ? String(caseData.output).replace(/&/g, '&amp;').replace(/</g, '&lt;') : '') + '</textarea>' +
    '<div style="display:flex;gap:12px;align-items:center;">' +
    '<label style="font-size:11px;display:flex;gap:4px;align-items:center;"><input type="checkbox" class="co-visible" ' + ((caseData && caseData.visible) ? 'checked' : '') + '> Show as sample to students</label>' +
    '<button type="button" class="co-remove" style="margin-left:auto;font-size:11px;">Remove</button>' +
    '</div>';
  div.querySelector('.co-remove').addEventListener('click', function () { div.remove(); });
  return div;
}
function renderRowDefaults() {
  coCaseRows.innerHTML = '';
  coCaseRows.appendChild(coRowElt({ input: '2', output: '', visible: true }));
  coCaseRows.appendChild(coRowElt({ input: '', output: '', visible: false }));
  coCaseRows.appendChild(coRowElt({ input: '', output: '', visible: false }));
}
document.getElementById('coAddCaseBtn').addEventListener('click', function () {
  coCaseRows.appendChild(coRowElt({ input: '', output: '', visible: false }));
});
```

Bind the grading-kind radios to `setCodeGradingPane`. Call `renderRowDefaults()` when the code editor opens (`openEditor('code-output')`) and reset on `resetEditorFields()`.

- [ ] **Step 4: Wire CodeMirror for rewritten panes + test-with-correct-program**

In the `saveQuestionBtn`/editor init handlers, mount the reference and starter textareas once:

```js
function mountCodeMirrors() {
  if (!window.AssemblyLabEditor) return;
  window.AssemblyLabEditor.mount(document.getElementById('codeOutReferenceInput'), { height: '140px' });
  window.AssemblyLabEditor.mount(document.getElementById('codeOutStarterInput'), { height: '120px' });
}
```

Add the Test button handler (uses the client judge against the reference solution with ALL local cases, since the teacher is the author):

```js
document.getElementById('coTestBtn').addEventListener('click', async function () {
  var btn = document.getElementById('coTestBtn');
  var out = document.getElementById('coTestResult');
  if (!window.AssemblyLabCodeJudge) { out.textContent = 'Client judge not loaded.'; return; }
  if (!codeOutReferenceInput.value.trim()) { out.textContent = 'Paste the reference solution first.'; return; }
  var cases = Array.from(coCaseRows.querySelectorAll('.co-case-row')).map(function (row) {
    return {
      input: row.querySelector('.co-input').value,
      output: row.querySelector('.co-output').value,
      visible: row.querySelector('.co-visible').checked
    };
  });
  btn.disabled = true; btn.textContent = 'Testing…'; out.textContent = '';
  var passed = 0;
  try {
    for (var i = 0; i < cases.length; i++) {
      var r = await window.AssemblyLabCodeJudge.gradeSample({ cases: [cases[i]] }, codeOutReferenceInput.value);
      if (r && r.pass) passed++;
      out.textContent += 'Case ' + (i + 1) + ': ' + ((r && r.pass) ? 'PASS' : 'FAIL' + (r && r.error ? ' (' + r.error + ')' : '') + ' actual=' + JSON.stringify(r && r.actual)) + '\n';
    }
    out.textContent += '=> ' + passed + '/' + cases.length + ' pass';
  } catch (e) { out.textContent = 'Test error: ' + e.message; }
  finally { btn.disabled = false; btn.textContent = 'Test with correct program'; }
});
```

- [ ] **Step 5: Update `startEditQuestion` for `code-output` (`:1521-1530`)**

```js
} else if (activeType === 'code-output') {
  const kind = q.gradingKind || 'legacy';   // legacy = old register-case shape
  const radio = document.querySelector('input[name="codeGradingKind"][value="' + kind + '"]');
  if (radio) radio.checked = true;
  setCodeGradingPane(kind);
  document.getElementById('codeOutReferenceInput').value = q.code || '';
  document.getElementById('codeOutStarterInput').value = q.code && q.code !== (q.starterCode || '') ? q.code : (q.starterCode || q.code || '');
  if (kind === 'io') {
    coCaseRows.innerHTML = '';
    (Array.isArray(q.cases) ? q.cases : []).forEach(function (c) { coCaseRows.appendChild(coRowElt(c)); });
    if (!coCaseRows.children.length) renderRowDefaults();
  } else if (kind === 'completion') {
    document.getElementById('coExpectedOutputInput').value = q.expectedOutput || '';
    document.getElementById('coSampleInputInput').value = q.sampleInput || '';
  } else {
    // legacy: existing AX/BX fields are pre-filled as today (lines 1522-1530)
  }
}
```

- [ ] **Step 6: Update the `saveQuestionBtn` `code-output` branch (`:1589-1602`)**

```js
} else if (activeType === 'code-output') {
  const ref = document.getElementById('codeOutReferenceInput').value;
  const starter = document.getElementById('codeOutStarterInput').value;
  const kind = String(document.querySelector('input[name="codeGradingKind"]:checked').value);
  itemData.code = ref || starter;
  itemData.starterCode = starter;
  itemData.answer = kind === 'completion'
    ? 'auto: completion'
    : kind === 'io'
      ? 'auto: ' + coCaseRows.querySelectorAll('.co-case-row').length + ' cases'
      : 'auto: 3 cases';
  if (kind === 'io') {
    const rows = Array.from(coCaseRows.querySelectorAll('.co-case-row')).map((row, i) => ({
      id: 'c' + (i + 1),
      input: row.querySelector('.co-input').value,
      output: row.querySelector('.co-output').value,
      visible: row.querySelector('.co-visible').checked
    }));
    const bad = rows.findIndex((c) => !String(c.output).trim());
    if (bad !== -1) { window.showQuizInfo('Missing expected output', 'Case ' + (bad + 1) + ' needs an expected output.'); return; }
    itemData.gradingKind = 'io';
    itemData.cases = rows;
    itemData.gradingMode = 'io';
    itemData.gradingRule = { mode: 'code-io', passThreshold: 100 };
    itemData.backend = '8086';
  } else if (kind === 'completion') {
    const expOut = document.getElementById('coExpectedOutputInput').value;
    if (!String(expOut).trim()) { window.showQuizInfo('Missing expected output', 'Completion questions need one expected output.'); return; }
    itemData.gradingKind = 'completion';
    itemData.expectedCode = ref || starter;
    itemData.expectedOutput = expOut;
    itemData.sampleInput = document.getElementById('coSampleInputInput').value;
    itemData.sampleOutput = expOut;
    itemData.gradingMode = 'completion';
    itemData.gradingRule = { mode: 'code-completion', passThreshold: 100 };
    itemData.backend = '8086';
  } else {
    const mk = (axId, bxId, expId, name, visible) => ({
      name, visible: !!visible,
      init: { AX: Number(document.getElementById(axId).value || 0) || 0, BX: Number(document.getElementById(bxId).value || 0) || 0 },
      expected: { AX: Number(document.getElementById(expId).value || 0) || 0 }
    });
    itemData.testCases = [mk('co1ax','co1bx','co1exp','Sample',true), mk('co2ax','co2bx','co2exp','Hidden 1',false), mk('co3ax','co3bx','co3exp','Hidden 2',false)];
    itemData.gradingMode = 'testcases';
    itemData.gradingRule = { mode: 'testcases', passThreshold: 100 };
  }
}
```

Remove the old data-setting lines (`itemData.gradingMode = 'testcases';` unconditionally) — they now live in the branches above.

- [ ] **Step 7: Manual verification**

Start server (or Live Server from repo root) → `teacherQuiz-create.html` → add a Code Output question.
Expected: switching grading kinds shows the right pane; adding/removing IO cases works; Test with a sample program shows per-case PASS/FAIL; saving an IO and a completion question round-trips in the list. Verify a legacy question (open an existing quiz with a register-case code item) still shows/edits the AX/BX fields and saves the old shape.

- [ ] **Step 8: Commit**

```bash
git add public/teacherQuiz-create.html
git commit -m "Add IO/completion/legacy code-question editing to quiz builder"
```

---
## Task 6: Teacher normalize/save/validate

**Files:**
- Modify: `public/js/teacher-quiz-create.js` (`normalizeQuestionsForSave` `:39-85`, `validateQuizForSave` `:87-117`)
- Test: manual save; `node --check`

- [ ] **Step 1: Update `normalizeQuestionsForSave` code-output branch (`:76-81`)**

Replace the existing branch with:

```js
if (question.type === "code-output") {
  normalized.code = String(question.code || question.starterCode || "").trim();
  normalized.starterCode = String(question.starterCode != null ? question.starterCode : question.code || "").trim();
  normalized.gradingRule = question.gradingKind === "io"
    ? { mode: "code-io", passThreshold: 100 }
    : question.gradingKind === "completion"
      ? { mode: "code-completion", passThreshold: 100 }
      : { mode: "testcases", passThreshold: 100 };
  if (question.gradingKind === "io") {
    normalized.gradingKind = "io";
    normalized.gradingMode = "io";
    normalized.cases = (Array.isArray(question.cases) ? question.cases : []).map(function (c, i) {
      return { id: String(c.id || ("c" + (i + 1))), input: String(c.input == null ? "" : c.input), output: String(c.output == null ? "" : c.output), visible: !!c.visible };
    }).filter(function (c) { return c.id && String(c.output).trim() !== ""; });
    normalized.answer = "auto: " + normalized.cases.length + " cases";
    normalized.backend = "8086";
  } else if (question.gradingKind === "completion") {
    normalized.gradingKind = "completion";
    normalized.gradingMode = "completion";
    normalized.expectedCode = String(question.expectedCode || question.code || "").trim();
    normalized.expectedOutput = String(question.expectedOutput || "").trim();
    normalized.sampleInput = String(question.sampleInput == null ? "" : question.sampleInput);
    normalized.sampleOutput = normalized.expectedOutput;
    normalized.answer = "auto: completion";
    normalized.backend = "8086";
  } else {
    normalized.testCases = Array.isArray(question.testCases) ? question.testCases : [];
    normalized.correctAnswer = "auto: " + normalized.testCases.length + " cases";
  }
}
```

- [ ] **Step 2: Add validation to `validateQuizForSave` (`:99-115`)**

Inside the `questions.forEach` loop, before the closing brace, add:

```js
if (question.type === "code-output") {
  if (question.gradingKind === "io") {
    var ioCases = Array.isArray(question.cases) ? question.cases : [];
    if (!ioCases.length) errors.push(label + ": add at least one input/output test case.");
    ioCases.forEach(function (c, ci) {
      if (!String(c.output || "").trim()) errors.push(label + ": case " + (ci + 1) + " needs an expected output.");
      // Echo-collision guard: the emulator's stdin echo is stripped before
      // comparing, so a program that reads exactly the input and echoes it back
      // (e.g. AH=0Ah buffer printed via AH=09h) captures the input line PLUS its
      // own echo of it, and the strip removes both. Teachers must not use
      // expectedOutput == input for io cases.
      if (String(c.output || "").trim() === String(c.input || "").trim())
        errors.push(label + ": case " + (ci + 1) + " expected output equals its input — the emulator echoes stdin and the judge strips it, so that case cannot be graded reliably; change the input or expected output.");
    });
  } else if (question.gradingKind === "completion") {
    if (!String(question.expectedOutput || "").trim()) errors.push(label + ": expected output is required.");
  }
}
```

- [ ] **Step 3: Syntax-check + manual save test**

`node --check public/js/teacher-quiz-create.js` → clean. Then in the browser: publish a quiz containing io + completion + one legacy code question; confirm the saved `quizzes.questions` row keeps all three shapes intact (inspect Supabase table or the list round-trip).

- [ ] **Step 4: Commit**

```bash
git add public/js/teacher-quiz-create.js
git commit -m "Normalize and validate IO/completion code-question shapes on save"
```

---
## Task 7: Student take page — editor, sample run, render, normalize

**Files:**
- Modify: `public/quiz-take.html` (CSS `:77-89`, `:439-444`, scripts `:993-996`)
- Modify: `public/js/student-quiz.js` (`normalizeQuestion` `:484-530`, `renderQuestion` code branch `:1230-1258`, `hasScorableAnswer` `:1323-1337`, `scoreQuestion` `:1351-1365`)
- Test: manual browser flow

- [ ] **Step 1: Add editor + judge includes to `quiz-take.html`**

In `<head>` add the CodeMirror stylesheet; before `js/code-runner.js` add codemirror + asm-editor + emulator + code-io-judge (order matters):

```html
<link href="https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.2/codemirror.min.css" rel="stylesheet">
<script src="https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.2/codemirror.min.js"></script>
<script src="js/asm-editor.js"></script>
<script src="js/8086-emulator.js?v=20260911-1"></script>
<script src="js/code-io-judge.js"></script>
<script src="js/code-runner.js"></script>
<script src="js/student-quiz.js"></script>
```

(The page grows a ~4.7k-line emulator; accepted for correctness parity with the emulator page.)

- [ ] **Step 2: CSS + sample-test UI in the answer area (`:439-444`)**

Inside `#shortAnswerWrap`, after the textarea, add:

```html
<div id="codeRunRow" class="hidden mt-3 flex flex-wrap items-center gap-2">
  <button id="codeTestBtn" type="button" class="px-3 py-1.5 bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold">Test sample</button>
  <span id="codeTestResult" class="text-xs text-slate-500"></span>
</div>
```

Raise the code-block max-height for asm in `#questionCodeBlock` (change the `:88` rule to `max-height: 32vh; overflow: auto;`).

- [ ] **Step 3: `normalizeQuestion` — carry grading fields; strip hidden cases**

Add to the returned object (`student-quiz.js:517-529`) two fields, and normalize them right before `return`:

```js
const isCodeOutput = type === "code-output";
const gradingKind = String(rawQuestion.gradingKind || "").toLowerCase();
const rawCases = Array.isArray(rawQuestion.cases) ? rawQuestion.cases : [];
const visibleCases = gradingKind === "io" ? rawCases.filter(function (c) { return c.visible; }) : rawCases;
```

and in the returned object:

```js
gradingKind: gradingKind || null,
cases: gradingKind ? visibleCases.map(function (c) { return { id: String(c.id), input: String(c.input == null ? "" : c.input), output: String(c.output == null ? "" : c.output), visible: !!c.visible }; }) : [],
caseCount: gradingKind === "io" ? Math.max(visibleCases.length, rawCases.length) : (gradingKind === "completion" ? 1 : 0),
expectedOutput: gradingKind === "completion" ? String(rawQuestion.expectedOutput || "") : "",
sampleInput: gradingKind === "completion" ? String(rawQuestion.sampleInput || "") : ""
```

Note: `caseCount` uses `Math.max(visibleCases.length, rawCases.length)` — on the client `rawCases` only ever contains visible cases anyway (server is the source of the full set); the field exists for display and is corrected by the server response.

- [ ] **Step 4: Update `hasScorableAnswer` (`:1323-1326`)**

```js
if (question.type === "code-output") {
  if (question.gradingKind === "io") return Number(question.caseCount) > 0;
  if (question.gradingKind === "completion") return Boolean(String(question.expectedOutput || "").trim());
  return Array.isArray(question.testCases) && question.testCases.length > 0;
}
```

- [ ] **Step 5: Rewrite the `code-output` render branch (`:1242-1258`)**

```js
if (usesTextAnswer) {
  if (question.type === "code-output" && question.gradingKind) {
    // NEW modes: editor pre-filled with starter; the WHOLE text is the program.
    elements.shortAnswerInput.placeholder = "Write your 8086 code here…";
    var starter = question.starterCode || "";
    if (!String(state.answers[question.id] || "").trim()) {
      elements.shortAnswerInput.value = starter;
    } else {
      elements.shortAnswerInput.value = String(state.answers[question.id]);
    }
    var sample = (question.cases || []).filter(function (t) { return t.visible; })[0] || (question.cases || [])[0];
    if (question.gradingKind === "io") {
      var info = (starter ? "Starter:\n" + starter + "\n\n" : "") + (sample ? "Sample: input=" + JSON.stringify(sample.input) + " -> expected output:\n" + String(sample.output || "") : "No sample shown") + "\n(server grades all cases)";
      elements.questionCodeBlock.textContent = info;
    } else {
      elements.questionCodeBlock.textContent = (starter ? "Starter (fill the ____ blank):\n" + starter + "\n\n" : "") + "Expected output: " + String(question.expectedOutput || "");
    }
    elements.questionCodeBlock.classList.remove("hidden");
    elements.shortAnswerInput.style.height = "180px";
    // CodeMirror mount (safe no-op when CodeMirror missing)
    try {
      if (window.AssemblyLabEditor && elements.shortAnswerInput._cm) {
        elements.shortAnswerInput._cm.setValue(elements.shortAnswerInput.value);
      } else if (window.AssemblyLabEditor) {
        elements.shortAnswerInput._cm = window.AssemblyLabEditor.mount(elements.shortAnswerInput, { height: '200px' });
        if (elements.shortAnswerInput._cm) {
          elements.shortAnswerInput._cm.on('change', function () {
            setAnswerForQuestion(question, elements.shortAnswerInput.value);
          });
        }
      }
    } catch (e) {}
    elements.shortAnswerInput.oninput = function () {
      setAnswerForQuestion(question, elements.shortAnswerInput.value);
    };
    wireCodeTestButton(question);
  } else if (question.type === "code-output") {
    // legacy: keep the EXISTING behavior (placeholder, sample AX/BX info, appended grading)
    elements.shortAnswerInput.placeholder = "Write your 8086 code here (e.g. ADD AX, BX)...";
    var legacySample = (question.testCases || []).filter(function (t) { return t.visible; })[0] || (question.testCases || [])[0];
    var legacyInfo = (question.starterCode ? 'Starter:\n' + question.starterCode + '\n\n' : '') + (legacySample ? 'Sample: AX=' + ((legacySample.init || {}).AX) + ', BX=' + ((legacySample.init || {}).BX) + ' -> expect AX=' + ((legacySample.expected || {}).AX) + ' (+2 hidden cases)' : '3 test cases (1 sample + 2 hidden)');
    elements.questionCodeBlock.textContent = legacyInfo;
    elements.questionCodeBlock.classList.remove("hidden");
    elements.shortAnswerInput.oninput = function () {
      setAnswerForQuestion(question, elements.shortAnswerInput.value);
    };
  } else if (question.type === "code-snippet") {
    elements.shortAnswerInput.placeholder = "Type your answer based on the code snippet…";
  } else {
    elements.shortAnswerInput.placeholder = "Type your answer here…";
  }
  ...
}
```

- [ ] **Step 6: Add the sample-test wiring helper in `student-quiz.js`**

```js
function wireCodeTestButton(question) {
  var btn = document.getElementById("codeTestBtn");
  var result = document.getElementById("codeTestResult");
  if (!btn || !result) return;
  btn.classList.remove("hidden");
  btn.onclick = async function () {
    if (!window.AssemblyLabCodeJudge) { result.textContent = "Judge not loaded."; return; }
    var code = String(elements.shortAnswerInput.value || "");
    if (!code.trim()) { result.textContent = "Write some code first."; return; }
    btn.disabled = true;
    result.textContent = "Testing…";
    try {
      var r = await window.AssemblyLabCodeJudge.gradeSample(question, code);
      if (!r) { result.textContent = "No sample case for this question."; }
      else if (r.error) { result.textContent = "Error: " + r.error; }
      else { result.textContent = r.pass ? "Sample PASS" : "Sample FAIL — got " + JSON.stringify(r.actual) + ", expected " + JSON.stringify(r.expected); }
    } catch (e) { result.textContent = "Test error: " + e.message; }
    finally { btn.disabled = false; }
  };
}
```

Wire the button to send the CURRENT editor text (fromTextArea keeps `shortAnswerInput.value` current via `editor.save()` on change).

- [ ] **Step 7: Update `scoreQuestion` for new modes (`:1351-1365`)**

Prepend, before the existing `if (question.type === "code-output")` block:

```js
if (question.type === "code-output" && question.gradingKind) {
  // Authoritative score arrives from the server judge (set on submit). Before
  // submit this stays null so non-take previews show nothing for these.
  if (state.authoritativeScores && state.authoritativeScores[question.id] != null) {
    return state.authoritativeScores[question.id];
  }
  return null;
}
```

(Keep the legacy `code-output` branch below it intact.)

- [ ] **Step 8: Manual verification**

Take a saved quiz (io + completion + a legacy code question). Expected: code questions show a code block + CodeMirror box pre-filled with starter; "Test sample" runs the visible case and reports PASS/FAIL; navigating forward/back preserves the CodeMirror content; legacy question renders exactly as before.

- [ ] **Step 9: Commit**

```bash
git add public/quiz-take.html public/js/student-quiz.js
git commit -m "Render new code-question modes with CodeMirror + sample test"
```

---
## Task 8: Authoritative judge-on-submit + feedback

**Files:**
- Modify: `public/js/student-quiz.js` (`submitQuiz` `:1621-1733`, `calculateSubmissionResult` `:1466-1502`, `buildAnswerPayload` `:1504-1520`, add `state.authoritativeScores`)
- Test: manual end-to-end submit with server running; verify `quiz_attempts` row + fallback

- [ ] **Step 1: Add the remote-judge call**

Add a helper near `submitQuiz`:

```js
async function authBearer() {
  try {
    var sess = await window.supabase.auth.getSession();
    return (sess && sess.data && sess.data.session && sess.data.session.access_token) || null;
  } catch (e) { return null; }
}

// Authoritative server grading for gradingKind code questions. Returns
// { scores: {qid: number|null}, failed: boolean }.
async function judgeRemoteCodeQuestions(questions) {
  var scores = {};
  var failed = false;
  var token = await authBearer();
  for (var i = 0; i < questions.length; i++) {
    var q = questions[i];
    if (q.type !== "code-output" || !q.gradingKind) continue;
    var answer = state.answers[q.id];
    if (answer == null || String(answer).trim() === "") { scores[q.id] = 0; continue; }
    if (!token) { scores[q.id] = null; failed = true; continue; }
    try {
      var resp = await fetch("/api/judge", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({ quizId: state.currentQuiz.id, questionId: q.id, sourceCode: String(answer) })
      });
      if (!resp.ok) throw new Error("judge " + resp.status);
      var data = await resp.json();
      scores[q.id] = Number(data.earnedPoints) || 0;
      state.liveJudgeSummary = state.liveJudgeSummary || {};
      state.liveJudgeSummary[q.id] = { passed: data.passed, total: data.total, kind: data.gradingKind };
    } catch (e) {
      scores[q.id] = null;
      failed = true;
    }
  }
  return { scores: scores, failed: failed };
}
```

- [ ] **Step 2: Wire into `submitQuiz`**

At the top of `submitQuiz`, after the guards, insert:

```js
// Authoritative judge for code questions BEFORE composing the payload.
const remoteJudge = await judgeRemoteCodeQuestions(state.currentQuiz.questions);
state.authoritativeScores = remoteJudge.scores;
if (remoteJudge.failed) state.judgeUnavailable = true;
```

- [ ] **Step 3: Make pending_review fall back on judge failure (`:1661-1663`)**

Change the `status` expression to:

```js
status: (timeoutSubmit && (result.totalQuestions - result.answeredCount) > 0)
  ? "auto_submitted"
  : (state.judgeUnavailable || result.manualReviewCount > 0 ? "pending_review" : "submitted"),
```

(When judgeUnavailable, some code answers are unscored → teacher reviews. `earnedPoints`/`percent` still compute from the scored questions; unscored code questions count via `answeredCount` but 0 earned.)

- [ ] **Step 4: Per-question feedback after submit (result modal)**

In `calculateSubmissionResult`'s returned object add `liveSummary: state.liveJudgeSummary || {}`. In the result modal message builder (`:1706-1708`), when `state.liveJudgeSummary` has entries, append a line listing each code question as e.g. `"Q: passed 2/3 cases"` using `question.prompt.slice(0, 40)`. If none, message text is unchanged.

- [ ] **Step 5: Reset transient judge state**

At the end of `submitQuiz` success path and in `leaveQuiz()`, clear `state.authoritativeScores = null; state.judgeUnavailable = false; state.liveJudgeSummary = {};`.

- [ ] **Step 6: Manual end-to-end verification**

With `node backend/server.js` running and valid `.env`, sign in as a student, take a quiz with an io question (answer correct program → Test sample PASS) and a completion question (fill blank), submit.
Expected: `quiz_attempts.answers[<qid>].earnedPoints` equals the server judge result; io wrong program → partial (e.g. 2/3); completion wrong-blank-but-right-output → 0; message shows per-question case counts. Stop the server, resubmit (or use a network-blocked tab): the attempt saves with `status: "pending_review"` and those questions score 0 pending review.

- [ ] **Step 7: Commit**

```bash
git add public/js/student-quiz.js
git commit -m "Grade new code questions authoritatively on submit with pending_review fallback"
```

---
## Task 9: Docs, CSP check, regression

**Files:**
- Modify: `docs/FRONTEND_SETUP.md` or the doc that documents the `code-output` question shape (grep `testCases`/`code-output` under `docs/` and update that section)
- Modify: `docs/superpowers/specs/2026-09-13-code-judging-design.md` (endpoint path note)
- Test: full regression

- [ ] **Step 1: Update the quiz-schema doc**

Under the `code-output` question documentation, add the `gradingKind: "io" | "completion"` fields, the `cases: [{id,input,output,visible}]` shape, `expectedCode`/`expectedOutput`/`sampleInput`, a note that hidden cases are never rendered or graded client-side and are graded via `POST /api/judge`, and a note that expected outputs are pure program output — the judges strip the emulator's stdin echo before comparing. Document the known-emulator caveat: negative-number io cases are misgraded (correct `scan_num` value, corrupted `print_num` sign/division path — pre-existing defect reproduced identically under the reference `emu8086-compat.cjs` harness, out of scope), so teachers should avoid negative-input test cases until the emulator macro is fixed.

- [ ] **Step 2: Reconcile the spec drift (endpoint, API name, anti-cheat wording)**

In `docs/superpowers/specs/2026-09-13-code-judging-design.md`, fix three spots: (1) "`POST /api/judge/quiz`" (lines ~135, ~230) → "`POST /api/judge`" (one file serves Express + Vercel); (2) `AssemblyLabCodeJudge.run(...)` (line ~121) → `runProgram(...)` to match the implemented client judge; (3) soften the strict anti-cheat claims (lines ~124-125 "never enter the client", ~206 "Server is the only holder", ~252 "hidden case details absent") to: hidden cases are never rendered or graded client-side and the server is the authoritative scorer, but (like today's legacy `testCases`) they may still exist in the raw quiz payload since the student fetch is a browser-side Supabase `select('*')` — hiding is UI-level plus server-side grading, not network-level.

- [ ] **Step 3: Full regression**

Run: `node scripts/emu-conformance/judge-spec.cjs` → ALL PASS (incl. client parity). Then `npm run test:emu` → the pre-existing emulator battery still passes (engine shared file untouched). Then `node --check backend/server.js api/_judge-engine.js api/judge.js public/js/code-io-judge.js public/js/asm-editor.js public/js/teacher-quiz-create.js public/js/student-quiz.js`.

Browser: create a quiz with io (3 cases) + completion + legacy register; take it as a student (Test sample, submit, view attempt row); then as a teacher verify the saved shapes and that the legacy quiz still auto-grades through `code-runner.js`. Confirm the student UI never displays a hidden case and that "Test sample" only ever reports on the visible/sample case; in an authenticated submit, check DevTools Network → `POST /api/judge` that `perCase` carries only `index`/`pass` (no `actual`/`expected` leak).

- [ ] **Step 4: Commit**

```bash
git add docs/
git commit -m "Document code-question grading fields and reconcile endpoint path"
```

---
## Self-Review Notes

- Spec coverage: every spec section has a task — engine (1), endpoint (2), client judge (3), CodeMirror (4), teacher UI/modes (5, 6), student UI + hidden-case stripping (7), submit wiring + fallback (8), security/anti-cheat + legacy regression + docs (9).
- No placeholders: every task carries concrete file/line targets, code, run commands, and expected outcomes.
- Interface consistency: the engine's `gradeIO`/`gradeCompletion`/`normalizeSourceText` are imported verbatim by `api/judge.js` (Task 2) and exercised by `judge-spec.cjs`; the browser twin exposes the same `runProgram`/`gradeSample` names used by `teacherQuiz-create.html` (Task 5) and `student-quiz.js` (Task 7); `state.authoritativeScores` is set in Task 8 and read in Task 7's `scoreQuestion`.
- Self-review fixes (2026-09-13): (1) judge-spec §6 parity sandbox now includes the `document` DOM stub the real emulator needs at load (mirrors `emu8086-compat.cjs:13-58`); (2) judge-spec §7 test gate corrected — `api/judge.js` exports the handler directly, so `require(...)` is the function (no `.judgeHandler`); (3) anti-cheat constraint + Task 9 reconciled to UI-hiding + server-authoritative per user decision; spec drift (endpoint path, `run`→`runProgram`, anti-cheat wording) added to Task 9 Step 2.
- Echo-stripping decision (2026-09-13, empirical finding during Task 1): the emulator echoes stdin into captured output (`AH=0Ah`/AH=01h, `8086-emulator.js:1755-1791`), so a correct program reading 4 and printing 8 captures `"4\r8"`. Both judges now strip the exact echoed queue lines before the trim-exact compare (engine + client `stripInputEcho`, exported; battery §1b asserts it; §6 parity runs through `gradeSample`). Teacher expected outputs stay natural (`"8"`). Fix round 1 (commit 381070a) reverted the Implementer's 94e625b output-lock and hardened the strip regex to REQUIRE a `\r\n|\r|\n` terminator (verbatim `\r?\n?` over-stripped `"0\r0"` -> `""`); the terminator rule is now in the plan's engine + client judge code and §1b (asserts `stripInputEcho('0\r0', ['0']) === '0'`).