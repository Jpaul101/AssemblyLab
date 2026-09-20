// scripts/emu-conformance/tutor-prompt-contract-spec.cjs — keeps the AI tutor's
// instruction contract honest.
//
// Why this exists: the tutor is prompted with the set of instructions it may
// use, and its examples are then executed by the REAL assembler. When that set
// was hand-written into the prompt it drifted from the assembler in both
// directions — suggesting mnemonics this emulator rejects ("Unknown
// instruction") and warning students off ones it accepts — so generated code
// failed to run. The prompt now derives the list from VALID_INSTRUCTIONS_RE /
// TWO_OP_OPS / ONE_OP_OPS / ZERO_OP_OPS / EMU_MACRO_PROCS, and this spec pins
// every claim in it to the real assembler's behaviour instead of trusting the
// prose.
//
// Node only, no browser: loads the real public/js/8086-emulator.js in a DOM
// stub (same approach as scripts/emu-conformance/run.cjs) and drives assemble().
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const EMULATOR = path.join(ROOT, 'public', 'js', '8086-emulator.js');
const TUTOR_API = path.join(ROOT, 'api', 'tutor.js');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ── DOM stub + real emulator load ─────────────────────────────────────────
function makeEl() {
  const el = {
    children: [], textContent: '', innerHTML: '', value: '', placeholder: '', dataset: {},
    _attrs: {}, style: {}, _cls: new Set(), _listeners: {}, disabled: false, hidden: false,
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
    removeAttribute(k) { delete this._attrs[k]; },
    hasAttribute(k) { return this._attrs[k] !== undefined; },
    focus() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    scrollIntoView() {}, addEventListener(t, f) { (this._listeners[t] = this._listeners[t] || []).push(f); },
    __dispatch(t, ev) { (this._listeners[t] || []).forEach((fn) => fn(Object.assign({ preventDefault() {} }, ev))); },
  };
  el.classList = {
    add: (...c) => c.forEach((x) => el._cls.add(x)),
    remove: (...c) => c.forEach((x) => el._cls.delete(x)),
    toggle: (c, f) => (f === undefined ? (el._cls.has(c) ? el._cls.delete(c) : el._cls.add(c)) : (f ? el._cls.add(c) : el._cls.delete(c))),
    contains: (c) => el._cls.has(c),
  };
  return el;
}

const store = {};
const sandbox = {
  console,
  document: {
    _els: {}, body: makeEl(),
    getElementById(id) { if (!this._els[id]) this._els[id] = makeEl(); return this._els[id]; },
    createElement() { return makeEl(); }, addEventListener() {}, querySelectorAll() { return []; },
  },
  window: { addEventListener() {} },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  },
  setTimeout, clearTimeout, setInterval, clearInterval, URL, Blob,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(EMULATOR, 'utf8'), sandbox, { filename: '8086-emulator.js' });

const g = (expr) => vm.runInContext(expr, sandbox);
// Assemble `src` and report the error message the emulator would show ('' when
// it assembles cleanly).
function assembleError(src) {
  const prev = sandbox.__err;
  sandbox.__err = null;
  vm.runInContext('try{assemble(' + JSON.stringify(src) + ');}catch(e){__err=e.message;}', sandbox);
  const err = sandbox.__err;
  sandbox.__err = prev;
  return err || '';
}

// ── The prompt and its derived pieces ─────────────────────────────────────
const TUTOR_SYS = g('TUTOR_SYS');
const CONTRACT = g('TUTOR_EMU_CONTRACT');
const MNEMONICS = g('EMU_MNEMONICS');
const RE = g('VALID_INSTRUCTIONS_RE');
const TWO = g('TWO_OP_OPS');
const ONE = g('ONE_OP_OPS');
const ZERO = g('ZERO_OP_OPS');
const MACRO_PROCS = g('Object.keys(EMU_MACRO_PROCS)');

check('TUTOR_SYS embeds the derived contract', TUTOR_SYS.endsWith(CONTRACT), TUTOR_SYS.length);
check('contract is non-trivial', CONTRACT.length > 500, CONTRACT.length);

// ── 1. The advertised set IS the assembler's set ──────────────────────────
const advertised = (CONTRACT.match(/Mnemonics: ([^.]+)\./) || [])[1];
check('contract advertises a mnemonic list', typeof advertised === 'string' && advertised.length > 0);
const advertisedList = String(advertised || '').split(',').map((s) => s.trim()).filter(Boolean);
check('advertised count matches the assembler table', advertisedList.length === MNEMONICS.length,
  advertisedList.length + ' vs ' + MNEMONICS.length);
check('advertised order matches VALID_INSTRUCTIONS_RE exactly',
  advertisedList.join(',') === MNEMONICS.join(','),
  advertisedList.filter((m, i) => m !== MNEMONICS[i]).slice(0, 5));

// Every advertised mnemonic passes the exact predicate assemble() uses before
// it can run an instruction.
const notAccepted = advertisedList.filter((m) => !RE.test(m));
check('every advertised mnemonic passes the assembler predicate', notAccepted.length === 0, notAccepted);

// And nothing the assembler accepts is missing from the prompt, so the tutor
// never refuses a legal instruction.
const missing = MNEMONICS.filter((m) => advertisedList.indexOf(m) === -1);
check('no assembler mnemonic is omitted from the prompt', missing.length === 0, missing);

// ── 2. Operand-count claims match enforcement ─────────────────────────────
const twoClaim = (CONTRACT.match(/two operands for ([^;]+);/) || [])[1];
const oneClaim = (CONTRACT.match(/one for ([^;]+);/) || [])[1];
const zeroClaim = (CONTRACT.match(/none for ([^;]+);/) || [])[1];
check('contract states the two-operand set', String(twoClaim || '').split(',').length === TWO.length, twoClaim);
check('contract states the one-operand set', String(oneClaim || '').split(',').length === ONE.length);
check('contract states the zero-operand set', String(zeroClaim || '').split(',').length === ZERO.length);

check('two-operand instruction given one operand is rejected',
  /requires 2 operands/.test(assembleError('org 100h\nmov ax\nhlt')), assembleError('org 100h\nmov ax\nhlt'));
check('one-operand instruction given two operands is rejected',
  /requires 1 operand/.test(assembleError('org 100h\ninc ax, 1\nhlt')), assembleError('org 100h\ninc ax, 1\nhlt'));
check('zero-operand instruction given an operand is rejected',
  /takes no operands/.test(assembleError('org 100h\nhlt ax')), assembleError('org 100h\nhlt ax'));
check('RET with two operands is rejected',
  /RET requires 0 or 1 operand/.test(assembleError('org 100h\nret 4, 5')), assembleError('org 100h\nret 4, 5'));

// ── 3. The denylist is really rejected (representative program per claim) ──
// Each entry: the phrase the prompt names, a program using it, and the error
// fragment the real assembler produces.
const DENY = [
  ['.386', 'org 100h\n.386\nhlt', 'Unknown instruction'],
  ['MOVZX', 'org 100h\nmovzx ax, bl\nhlt', 'Unknown instruction "MOVZX"'],
  ['MOVSX', 'org 100h\nmovsx ax, bl\nhlt', 'Unknown instruction "MOVSX"'],
  ['ENTER', 'org 100h\nenter 4, 0\nhlt', 'Unknown instruction "ENTER"'],
  ['LEAVE', 'org 100h\nleave\nhlt', 'Unknown instruction "LEAVE"'],
  ['SETcc', 'org 100h\nsete al\nhlt', 'Unknown instruction "SETE"'],
  ['CMOVcc', 'org 100h\ncmove ax, bx\nhlt', 'Unknown instruction "CMOVE"'],
  ['BT', 'org 100h\nbt ax, 1\nhlt', 'Unknown instruction "BT"'],
  ['XADD', 'org 100h\nxadd ax, bx\nhlt', 'Unknown instruction "XADD"'],
  ['PUSHAD', 'org 100h\npushad\nhlt', 'Unknown instruction "PUSHAD"'],
  ['INVOKE', 'org 100h\ninvoke foo\nhlt', 'Unknown instruction "INVOKE"'],
];
for (const [phrase, src, fragment] of DENY) {
  check('prompt names ' + phrase + ' as unsupported',
    CONTRACT.indexOf(phrase) !== -1);
  const err = assembleError(src);
  check(phrase + ' is really rejected by the assembler',
    err.indexOf(fragment) !== -1, err || '(assembled cleanly)');
}
check('prompt warns about 32-bit registers', CONTRACT.indexOf('32-bit registers') !== -1);
check('32-bit register operands do not assemble',
  assembleError('org 100h\nmov eax, ebx\nhlt') !== '', assembleError('org 100h\nmov eax, ebx\nhlt'));

// The prompt must never call something unsupported that the assembler actually
// accepts — the drift that made the tutor refuse legal emu8086 syntax.
const TOLERATED = [
  ['.model', 'org 100h\n.model small\nhlt'],
  ['.stack', 'org 100h\n.stack 100h\nhlt'],
  ['.data', 'org 100h\n.data\nhlt'],
  ['PROC/ENDP', 'org 100h\nfoo proc\nret\nfoo endp\nhlt'],
  ['ASSUME', 'org 100h\nassume cs:code\nhlt'],
  ['far CALL', 'org 100h\ncall far ptr foo\nhlt\nfoo:\nret'],
  ['short JMP', 'org 100h\njmp short done\nhlt\ndone:\nhlt'],
  ['OFFSET', 'org 100h\nmov ax, offset msg\nhlt\nmsg db \'x$\''],
];
for (const [label, src] of TOLERATED) {
  const err = assembleError(src);
  check('assembler accepts ' + label + ' (prompt must not forbid it)', err === '', err);
}

// ── 4. I/O macro claims ───────────────────────────────────────────────────
check('contract lists the macro procedures from EMU_MACRO_PROCS',
  MACRO_PROCS.every((m) => CONTRACT.indexOf(m) !== -1), MACRO_PROCS);
check('contract mentions the pthis form', CONTRACT.indexOf('call pthis') !== -1);
check('contract mentions the DEFINE_ requirement', /DEFINE_/.test(CONTRACT));

const MACRO_OK = [
  ['print "text"', "org 100h\nprint 'Hi'\nhlt"],
  ['printn "text"', "org 100h\nprintn 'Hi'\nhlt"],
  ['putc', 'org 100h\nputc 65\nhlt'],
  ['gotoxy col,row', 'org 100h\ngotoxy 1, 2\nhlt'],
  ['cursoroff', 'org 100h\ncursoroff\nhlt'],
  ['cursoron', 'org 100h\ncursoron\nhlt'],
  ['call pthis + db line', "org 100h\ncall pthis\ndb 'Hi',0\nhlt"],
];
for (const [label, src] of MACRO_OK) {
  const err = assembleError(src);
  check('macro form ' + label + ' assembles', err === '', err);
}
for (const proc of MACRO_PROCS) {
  const ret = proc === 'print_num_uns' ? 'mov ax, 5' : (proc === 'get_string' ? 'mov di, 0200h\nmov dx, 8' : (proc === 'scan_num' ? '' : (proc === 'print_string' ? "mov si, offset m" : 'mov ax, 5')));
  const extra = proc === 'print_string' ? "\nm db 'Hi',0" : '';
  const src = 'org 100h\n' + (ret ? ret + '\n' : '') + 'call ' + proc + '\nhlt' + extra + '\nDEFINE_' + proc.toUpperCase();
  const err = assembleError(src);
  check('call ' + proc + ' with DEFINE_' + proc.toUpperCase() + ' assembles', err === '', err);
}

const MACRO_BAD = [
  ['print 13,10', 'print 13,10', 'org 100h\nprint 13,10\nhlt', 'requires a quoted string'],
  ['PRINT_NUM as a bare instruction', 'PRINT_NUM as a bare instruction', 'org 100h\nmov ax, 5\nprint_num ax\nhlt', 'Unknown instruction "PRINT_NUM"'],
  ['get_num', 'get_num', 'org 100h\ncall get_num\nhlt', 'get_num'],
  ['read_num', 'read_num', 'org 100h\ncall read_num\nhlt', 'read_num'],
  ['call pthis with no db line', '"call pthis" followed by a db line', 'org 100h\ncall pthis\nhlt', 'must be followed by a db line'],
];
for (const [label, phrase, src, fragment] of MACRO_BAD) {
  check('prompt forbids ' + label, CONTRACT.indexOf(phrase) !== -1, phrase);
  const err = assembleError(src);
  check(label + ' really fails to assemble', err.indexOf(fragment) !== -1, err || '(assembled cleanly)');
}

// ── 5. The prompt still fits the server's cap ─────────────────────────────
const apiSrc = fs.readFileSync(TUTOR_API, 'utf8');
const cap = Number((apiSrc.match(/MAX_SYS_CHARS\s*=\s*(\d+)/) || [])[1]);
check('api/tutor.js declares MAX_SYS_CHARS', Number.isFinite(cap) && cap > 0, cap);
check('TUTOR_SYS fits inside MAX_SYS_CHARS (no silent server-side truncation)',
  TUTOR_SYS.length <= cap, TUTOR_SYS.length + ' <= ' + cap);
// The contract sits at the END of the prompt, so a cap regression would cut
// exactly the part that keeps generated code runnable. Pin both ends of the
// prompt being intact within the cap.
const withinCap = TUTOR_SYS.slice(0, cap);
check('the whole contract survives the cap', withinCap.indexOf(CONTRACT) !== -1);
check('the code-output rules survive the cap', /never truncate/i.test(withinCap) && /org 100h/.test(withinCap));
// Guards against the derived contract replacing the persona/accuracy rules.
check('the persona and accuracy rules are still present',
  /CMP compares operand1-operand2/.test(TUTOR_SYS) && /friendly, knowledgeable 8086 assembly tutor/.test(TUTOR_SYS));

console.log('');
console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
