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
// Constraints — AH=0Ah echoes keystrokes + '\r\n'). Strip the exact echoed
// queue lines so expected output is pure program output ("8"), not "4\r\n8".
// The CR/LF after the echo is REQUIRED: with an optional terminator, a real
// output equal to an input line (e.g. "0\r0" input 0) would be over-stripped.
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