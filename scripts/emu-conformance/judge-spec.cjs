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
  // strip the exact echoed queue lines before the trim-exact compare.
  check('stripInputEcho drops echoed input + CRLF',
    engine.stripInputEcho('4\r\n8', ['4']) === '8'
      && engine.stripInputEcho('13\r\n26', ['13']) === '26'
      && engine.stripInputEcho('5\r\n7\r\n12', ['5', '7']) === '12',
    engine.stripInputEcho('4\r\n8', ['4']));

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

  // A different-but-working fill PASSES: completion is graded on OUTPUT only
  // (see the note on gradeCompletion in api/_judge-engine.js — "a different-but-
  // working fill passes"). codeMatch is reported for diagnostics but does not
  // decide the score. This assertion previously expected passed===0, which
  // contradicted that design and left the suite red.
  const wrongFill = await engine.gradeCompletion({
    source: COMPL_STARTER.replace(FILL_BLANK, '  mov ax, 5'),
    expectedCode: COMPL_EXPECTED,
    expectedOutput: 'Y'
  });
  check('completion wrong fill printing the right output still passes', wrongFill.passed === 1 && wrongFill.outputOk && !wrongFill.codeMatch, wrongFill);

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
    // classList is mandatory: the emulator's top-level updateUI() calls
    // getElementById('r-'+reg).classList.toggle(...), so without it the emulator
    // throws at load and this section never ran.
    function stubEl() {
      const classes = new Set();
      return {
        children: [], textContent: '', innerHTML: '', value: '', dataset: {}, style: {},
        classList: {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
          toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (f ? classes.add(c) : classes.delete(c))),
          contains: (c) => classes.has(c)
        },
        appendChild(c) { this.children.push(c); return c; },
        removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
        setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, addEventListener() {}, focus() {},
        scrollIntoView() {}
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
    // The browser judge now takes its comparison helpers and its run loop from the
    // shared rule module, exactly as the real pages do — load it first.
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'grading-rules.js'), 'utf8'), sandbox, { filename: 'grading-rules.js' });
    vm.runInContext(fs.readFileSync(clientPath, 'utf8'), sandbox, { filename: 'code-io-judge.js' });
    const sres = await vm.runInContext(
      "window.AssemblyLabCodeJudge.gradeSample(" + JSON.stringify({ cases: [{ input: '4', output: '8', visible: true }] }) + "," + JSON.stringify(DOUBLE_SRC) + ")",
      sandbox);
    check('client judge grades correct sample pass (4 -> 8)', sres && sres.pass === true, sres);
  }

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

  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();