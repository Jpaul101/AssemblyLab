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

// The run loop lives in the shared rule module (public/js/grading-rules.js) so
// this judge and the browser judge execute a program identically. It is
// instantiated by SOURCE inside the VM context rather than called across realms:
// execOne must see live REP-prefixed instructions in the context where the
// emulator was loaded, and the emulator's state (regs/halted/instructions) is
// declared with `let`, so it is a lexical global rather than a property of the
// sandbox object we could pass in.
async function runProgram(source, opts) {
  opts = opts || {};
  const inputs = normalizeInputs(opts.inputs);
  const maxSteps = Math.max(1, Number(opts.maxSteps) || DEFAULT_MAX_STEPS);
  const expr = '(' + runLoop.toString() + ')('
    + JSON.stringify(String(source || '')) + ','
    + JSON.stringify(inputs) + ','
    + maxSteps + ')';
  return vm.runInContext(expr, sandbox);
}

// Output comparison and per-case point maths live in the shared rule module so
// this server judge and the browser judge decide "same output" and "same marks"
// with one implementation. Re-exported below for existing callers.
const {
  normalizeSourceText,
  compareOutput,
  stripInputEcho,
  toInputs,
  normalizeInputs,
  runLoop
} = require('../public/js/grading-rules.js');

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

// Completion (fill-in-the-blanks) is graded on OUTPUT ONLY: the student's
// program is run with the case input and must print the expected output. The
// code text is still compared and reported as `codeMatch` for diagnostics, but
// it no longer decides the score — a different-but-working fill passes.
async function gradeCompletion({ source, expectedCode, expectedOutput, input, maxSteps }) {
  const codeMatch = normalizeSourceText(source) === normalizeSourceText(expectedCode);
  const inputs = toInputs(input);
  const run = await runProgram(source, { inputs, maxSteps });
  const outputOk = !run.asmErr && !run.capped && compareOutput(stripInputEcho(run.out, inputs), expectedOutput);
  return { passed: outputOk ? 1 : 0, total: 1, codeMatch, outputOk, asmErr: run.asmErr };
}

// ---- generated-item verification ----
// An AI-written coding question is only useful when its OWN reference answer
// satisfies it: a wrong expected output / case makes the question unpassable
// for every student. These run the reference through the same engine the
// students face, so generation can drop the items that do not hold up.
async function verifyCodingItem(item, maxSteps) {
  const steps = Math.max(1, Number(maxSteps) || DEFAULT_MAX_STEPS);
  if (!item || typeof item !== "object") return { ok: false, reason: "not an item" };

  if (item.type === "io") {
    const cases = Array.isArray(item.cases) ? item.cases : [];
    if (!cases.length) return { ok: false, reason: "no test cases" };
    const r = await gradeIO({ source: item.code, cases: cases, maxSteps: steps });
    if (r.passed !== r.total) {
      return { ok: false, reason: "reference failed " + (r.total - r.passed) + "/" + r.total + " of its own cases" };
    }
    return { ok: true, reason: "" };
  }

  if (item.type === "code") {
    const r = await gradeCompletion({
      source: item.code, expectedCode: item.code, expectedOutput: item.expectedOutput,
      input: item.sampleInput, maxSteps: steps
    });
    if (r.passed !== 1) {
      return {
        ok: false,
        reason: r.asmErr
          ? "reference does not assemble: " + r.asmErr
          : "reference does not print its own expected output"
      };
    }
    return { ok: true, reason: "" };
  }

  return { ok: true, reason: "" };
}

// verifyCodingItems(items) -> { items, dropped:[{item, reason}] }
// Non-coding items pass through untouched.
async function verifyCodingItems(items, maxSteps) {
  const list = Array.isArray(items) ? items : [];
  const kept = [];
  const dropped = [];
  for (const item of list) {
    const isCoding = item && (item.type === "code" || item.type === "io");
    if (!isCoding) { kept.push(item); continue; }
    let verdict;
    try {
      verdict = await verifyCodingItem(item, maxSteps);
    } catch (e) {
      verdict = { ok: false, reason: String((e && e.message) || e).slice(0, 200) };
    }
    if (verdict.ok) kept.push(item);
    else dropped.push({ item: item, reason: verdict.reason });
  }
  return { items: kept, dropped: dropped };
}

module.exports = {
  runProgram,
  gradeIO,
  gradeCompletion,
  verifyCodingItem,
  verifyCodingItems,
  normalizeSourceText,
  compareOutput,
  toInputs,
  stripInputEcho,
  DEFAULT_MAX_STEPS,
  DEFAULT_MAX_OUTPUT
};