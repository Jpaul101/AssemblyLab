// emu8086 compatibility battery (Node, no browser).
// Loads the REAL public/js/8086-emulator.js in a DOM stub, then:
//  (A) targeted checks for every newly added emu8086 feature, and
//  (B) a smoke run over real C:/emu8086/examples/*.asm programs:
//      every file must ASSEMBLE with no "unsupported syntax" errors.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..', 'public');
const EXAMPLES = 'C:/emu8086/examples';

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
    scrollIntoView() {}, addEventListener(t, f) { (this._listeners[t] = this._listeners[t] || []).push(f); },
    __dispatch(t, ev) { (this._listeners[t] || []).forEach((fn) => fn(Object.assign({ preventDefault() {} }, ev))); },
  };
  el.classList = {
    add: (...c) => c.forEach((x) => el._cls.add(x)),
    remove: (...c) => c.forEach((x) => el._cls.delete(x)),
    toggle: (c, f) => (f === undefined ? (el._cls.has(c) ? el._cls.delete(c) : el._cls.add(c)) : (f ? el._cls.add(c) : el._cls.delete(c))),
    contains: (c) => el._cls.has(c),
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
  querySelectorAll() { return [makeEl(), makeEl(), makeEl()]; },
};
const store = {};
const sandbox = {
  console, document: documentStub, Date,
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
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', '8086-emulator.js'), 'utf8'), sandbox, { filename: '8086-emulator.js' });
// Stash the real dialog-driven getInput: execSrc overrides it per-test.
vm.runInContext('var __realGetInput = getInput;', sandbox);

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('PASS  ' + name);
  else { failures++; console.log('FAIL  ' + name + (extra !== undefined ? ' :: ' + extra : '')); }
}

// Whole run happens inside ONE evaluate (fast, and execOne gets the live
// instruction incl. REP prefixes). setup: {mem:[[addr,val]],regs:{AX:1},globals:{consoleTypeahead:'ab'}}
async function execSrc(src, opts) {
  opts = opts || {};
  const expr = '(async function(SRC, INPUTS, MAXS, SETUP){'
    + 'const queue=INPUTS.slice();'
    + 'getInput=function(){return Promise.resolve(queue.length?queue.shift():"");};'
    + 'let asmErr=null;'
    + 'try{assemble(SRC);}catch(e){asmErr=e&&e.message;}'
    + 'if(asmErr)return {asmErr:asmErr};'
    + 'if(SETUP){'
    + 'if(SETUP.mem)SETUP.mem.forEach(function(p){mem[p[0]]=p[1]&0xFF;});'
    + 'if(SETUP.regs)Object.keys(SETUP.regs).forEach(function(k){regs[k]=SETUP.regs[k]&0xFFFF;});'
    + 'if(SETUP.globals)Object.keys(SETUP.globals).forEach(function(k){eval(k+"="+JSON.stringify(SETUP.globals[k])+";");});'
    + '}'
    + 'let out="",guard=0;'
    + 'while(guard++<MAXS){'
    + 'if(halted)break;'
    + 'const inst=instructions.find(function(x){return x.addr===regs.IP;});'
    + 'if(!inst){halted=true;break;}'
    + 'regs.IP=(regs.IP+1)&0xFFFF;'
    + 'const r=await execOne(inst);'
    + 'out+=(r&&r.output)||"";}'
    + 'return {regs:{AX:regs.AX,BX:regs.BX,CX:regs.CX,DX:regs.DX,SI:regs.SI,DI:regs.DI,SP:regs.SP,BP:regs.BP,DS:regs.DS,ES:regs.ES,ZF:flags.ZF,CF:flags.CF,SF:flags.SF,OF:flags.OF,PF:flags.PF,DF:flags.DF,AF:flags.AF},'
    + 'out:out,halted:halted,steps:guard,capped:guard>=MAXS&&!halted};'
    + '})(' + JSON.stringify(src) + ',' + JSON.stringify(opts.inputs || []) + ',' + (opts.maxSteps || 200000) + ',' + JSON.stringify(opts.setup || null) + ')';
  return vm.runInContext(expr, sandbox);
}
const peek = (expr) => vm.runInContext(expr, sandbox);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), ms))]);

(async () => {
  // ---------- A. assembler acceptance ----------
  {
    const exe = [
      '#make_exe#', 'stack segment stack', 'dw 128 dup(?)', 'stack ends',
      'data segment', 'msg db \'hi$\'', 'data ends',
      'code segment', 'assume cs:code, ds:data, ss:stack',
      'start:', 'mov ax, data', 'mov ds, ax',
      'mov dx, offset msg', 'mov ah, 09h', 'int 21h',
      'mov ax, 4C00h', 'int 21h', 'code ends', 'end start',
    ].join('\n');
    const r = await execSrc(exe);
    check('EXE skeleton assembles+runs', !r.asmErr && r.halted, r.asmErr || ('halted=' + r.halted));
    if (!r.asmErr) check('EXE prints via DS=0 data', r.out.indexOf('hi') !== -1, JSON.stringify(r.out));
  }
  {
    const r = await execSrc('LEN EQU 5\nmov cx, LEN\nmov ax, LEN+1\nHLT');
    check('EQU constants', !r.asmErr && r.regs.CX === 5 && r.regs.AX === 6, r.asmErr || JSON.stringify(r.regs));
  }
  {
    const r = await execSrc('jmp short done\nmov ax, 1\ndone:\nmov ax, 2\ncall far ptr sub\nHLT\nsub:\nret');
    check('short/far-ptr prefixes', !r.asmErr && r.regs.AX === 2, r.asmErr || JSON.stringify(r.regs));
  }
  {
    const r1 = await execSrc('mov ax, 0\ncmp ax, 0\njc no\nmov ax, 1\nno:\nHLT');
    const r2 = await execSrc('mov bx, 0\ncmp bx, 1\njnc yes\nmov bx, 9\nyes:\nHLT');
    check('JC/JNC aliases', !r1.asmErr && !r2.asmErr && r1.regs.AX === 1 && r2.regs.BX === 9, (r1.asmErr || r2.asmErr) || JSON.stringify({ AX: r1.regs.AX, BX: r2.regs.BX }));
  }
  {
    const r = await execSrc('mov ax, 0000_0011_0000_1100b\nmov bx, 0FFh\nmov cx, 1_000\nmov dx, 0x1_F\nHLT');
    check('underscore literals parse', !r.asmErr && r.regs.AX === 0x30C && r.regs.BX === 0xFF && r.regs.CX === 1000 && r.regs.DX === 0x1F,
      r.asmErr || JSON.stringify({ AX: r.regs.AX, BX: r.regs.BX, CX: r.regs.CX, DX: r.regs.DX }));
  }
  {
    const r = await execSrc('EQUALL EQU 0000_0010_0100_1001b\nmov ax, EQUALL\nHLT');
    check('underscore EQU + all_red pattern', !r.asmErr && r.regs.AX === 0x249, r.asmErr || ('AX=' + r.regs.AX));
  }
  {
    // OUT keeps full port state in ioPorts (the Devices lamp board was
    // removed from the UI; the engine behavior stays and is asserted here).
    const r = await execSrc('mov ax, 0000_0010_0100_1001b\nout 4, ax\nHLT');
    const port = peek('ioPorts[4]');
    check('OUT 4 stores word', !r.asmErr && port === 0x249, r.asmErr || ('port=' + port));
  }
  {
    // traffic_lights.asm is an infinite control loop: run just past the
    // first OUT (before any INT 15h wait) and check the port word.
    const res = await vm.runInContext('(async function(){'
      + 'getInput=function(){return Promise.resolve("");};'
      + 'let asmErr=null;'
      + 'try{assemble(' + JSON.stringify(fs.readFileSync(path.join(EXAMPLES, 'traffic_lights.asm'), 'utf8')) + ');}catch(e){asmErr=e&&e.message;}'
      + 'if(asmErr)return {asmErr:asmErr};'
      + 'let g=0;'
      + 'while(!halted&&g++<3){'
      + 'const inst=instructions.find(function(x){return x.addr===regs.IP;});'
      + 'if(!inst){halted=true;break;}'
      + 'regs.IP=(regs.IP+1)&0xFFFF;'
      + 'await execOne(inst);}'
      + 'updateUI([]);'
      + 'return {port:ioPorts[4]};'
      + '})()', sandbox);
    check('traffic_lights assembles', !res.asmErr, res.asmErr);
    if (!res.asmErr) {
      check('traffic_lights first OUT writes port 4', res.port === 0x249, JSON.stringify({ port: res.port }));
    }
  }
  {
    const r = await execSrc('call sub\nHLT\nsub:\nretf');
    check('RETF returns', !r.asmErr && r.halted, r.asmErr || 'nope');
  }
  {
    const r = await execSrc('mov bx, 0300h\nmov al, [0300h]\nxlatb\nHLT', { setup: { mem: [[0x300, 7], [0x307, 0x55]] } });
    check('XLATB translates', !r.asmErr && (r.regs.AX & 0xFF) === 0x55, r.asmErr || ('AX=' + r.regs.AX));
  }
  // ---------- B. string ops ----------
  {
    const src = [
      'org 100h', '.data', 's db \'hello\'', 'd db 5 dup(0)', '.code',
      'start:', 'mov si, offset s', 'mov di, offset d', 'mov cx, 5',
      'rep movsb', 'HLT',
    ].join('\n');
    const r = await execSrc(src);
    const got = peek('[0,1,2,3,4].map(function(k){return String.fromCharCode(mem[0x200+5+k]);}).join("")');
    check('rep movsb copies', !r.asmErr && got === 'hello', r.asmErr || got);
  }
  {
    // Backward copy starts SI/DI at the END of the ranges (real 8086 too).
    const src = 'mov si, 0302h\nmov di, 0312h\nmov cx, 3\nstd\nrep movsb\nHLT';
    const r = await execSrc(src, { setup: { mem: [[0x300, 1], [0x301, 2], [0x302, 3]] } });
    const got = peek('[mem[0x310],mem[0x311],mem[0x312]].join(",")');
    check('std makes movsb go backward', !r.asmErr && got === '1,2,3', r.asmErr || got);
  }
  {
    const src = 'mov si, 0300h\nmov di, 0310h\nmov cx, 4\nrepe cmpsb\nHLT';
    const r = await execSrc(src, { setup: { mem: [[0x300, 9], [0x301, 9], [0x302, 9], [0x303, 7], [0x310, 9], [0x311, 9], [0x312, 9], [0x313, 8]] } });
    check('repe cmpsb stops at mismatch', !r.asmErr && r.regs.CX === 0 && r.regs.ZF === 0, r.asmErr || JSON.stringify({ CX: r.regs.CX, ZF: r.regs.ZF }));
  }
  {
    const src = 'mov di, 0300h\nmov al, 7\nmov cx, 5\nrepne scasb\nHLT';
    const r = await execSrc(src, { setup: { mem: [[0x300, 1], [0x301, 2], [0x302, 7]] } });
    check('repne scasb finds byte', !r.asmErr && r.regs.DI === 0x303 && r.regs.ZF === 1, r.asmErr || JSON.stringify({ DI: r.regs.DI, ZF: r.regs.ZF }));
  }
  {
    const src = 'mov si, 0300h\nlodsb\nlodsw\nHLT';
    const r = await execSrc(src, { setup: { mem: [[0x300, 0x41], [0x301, 0x34], [0x302, 0x12]] } });
    check('lodsb/lodsw chain', !r.asmErr && r.regs.AX === 0x1234 && r.regs.SI === 0x303, r.asmErr || JSON.stringify({ AX: r.regs.AX, SI: r.regs.SI }));
  }
  {
    const src = 'mov di, 0310h\nmov al, 90\nmov cx, 4\nrep stosb\nHLT';
    const r = await execSrc(src);
    const got = peek('[mem[0x310],mem[0x311],mem[0x312],mem[0x313]].join(",")');
    check('rep stosb fills', !r.asmErr && got === '90,90,90,90', r.asmErr || got);
  }
  // ---------- C. BCD / misc ----------
  {
    const r = await execSrc('mov al, 9\nadd al, 5\naaa\nHLT');
    check('AAA adjusts', !r.asmErr && r.regs.AX === 0x0104, r.asmErr || ('AX=' + r.regs.AX));
  }
  {
    const r = await execSrc('mov ax, 0205h\naad\nHLT');
    check('AAD unpacks', !r.asmErr && (r.regs.AX & 0xFF) === 25, r.asmErr || ('AX=' + r.regs.AX));
  }
  {
    const r = await execSrc('mov al, 25\naam\nHLT');
    check('AAM packs', !r.asmErr && r.regs.AX === 0x0205, r.asmErr || ('AX=' + r.regs.AX));
  }
  {
    const r = await execSrc('mov al, 9\nadd al, 5\ndaa\nHLT');
    check('DAA adjusts', !r.asmErr && (r.regs.AX & 0xFF) === 0x14, r.asmErr || ('AX=' + r.regs.AX));
  }
  {
    const r = await execSrc('mov di, 0300h\nmov ax, 0B800h\nmov es, ax\nles di, [0300h]\nHLT', { setup: { mem: [[0x300, 0x34], [0x301, 0x12], [0x302, 0x78], [0x303, 0x56]] } });
    check('LES loads far pointer', !r.asmErr && r.regs.DI === 0x1234 && r.regs.ES === 0x5678, r.asmErr || JSON.stringify({ DI: r.regs.DI, ES: r.regs.ES }));
  }
  {
    const r = await execSrc('mov ax, 1\nmov bx, 2\npusha\nmov ax, 0\nmov bx, 0\npopa\nHLT');
    check('PUSHA/POPA roundtrip', !r.asmErr && r.regs.AX === 1 && r.regs.BX === 2, r.asmErr || JSON.stringify(r.regs));
  }
  {
    const r = await execSrc('mov al, 10000001b\nstc\nrcl al, 1\nHLT');
    check('RCL through carry', !r.asmErr && (r.regs.AX & 0xFF) === 3 && r.regs.CF === 1, r.asmErr || JSON.stringify({ AX: r.regs.AX, CF: r.regs.CF }));
  }
  {
    const r = await execSrc('stc\nlahf\nclc\nsahf\nHLT');
    check('LAHF/SAHF roundtrip', !r.asmErr && r.regs.CF === 1, r.asmErr || ('CF=' + r.regs.CF));
  }
  {
    const r = await execSrc('mov al, 0x41\nout 60h, al\nmov al, 0\nin al, 60h\nHLT');
    check('IN/OUT port loopback', !r.asmErr && (r.regs.AX & 0xFF) === 0x41, r.asmErr || ('AX=' + r.regs.AX));
  }
  {
    const r = await execSrc('mov al, 5\ninto\nmov bl, 1\nHLT');
    check('INTO passes when OF=0', !r.asmErr && r.regs.BX === 1, r.asmErr || JSON.stringify(r.regs));
  }
  {
    const r = await execSrc('mov ax, 4000h\nadd ax, 4000h\ninto\nHLT');
    check('INTO halts when OF=1', !r.asmErr && r.halted, r.asmErr || 'not halted');
  }
  {
    const r = await execSrc('mov si, 0300h\nmov al, 41h\nmov [si], al\nHLT');
    const b0 = peek('mem[0x300]'), b1 = peek('mem[0x301]');
    check('mov [si], al stays byte-wide', !r.asmErr && b0 === 0x41 && b1 === 0, r.asmErr || (b0 + '/' + b1));
  }
  {
    const r = await execSrc('mov si, 0300h\nmov al, 41h\nadd [si], al\nHLT', { setup: { mem: [[0x300, 1], [0x301, 0xAA]] } });
    const b0 = peek('mem[0x300]'), b1 = peek('mem[0x301]');
    check('add [si], al is byte-wide', !r.asmErr && b0 === 0x42 && b1 === 0xAA, r.asmErr || (b0 + '/' + b1));
  }
  // ---------- D. macros ----------
  {
    const r = await execSrc('putc \'A\'\nputc 66\nHLT');
    check('PUTC prints', !r.asmErr && r.out === 'AB', r.asmErr || JSON.stringify(r.out));
  }
  {
    const r = await execSrc('cursoroff\ngotoxy 10, 5\ncursoron\nmov al, 65\nmov ah, 0Eh\nint 10h\nHLT');
    check('GOTOXY/CURSOR assemble+run', !r.asmErr && r.out === 'A' && r.halted, r.asmErr || JSON.stringify(r.out));
  }
  {
    const r = await execSrc('mov ax, 1234h\nDEFINE_CLEAR_SCREEN\ncall clear_screen\nHLT');
    check('CLEAR_SCREEN runs, DS preserved', !r.asmErr && r.regs.DS === 0 && r.regs.AX === 0x1234, r.asmErr || JSON.stringify({ DS: r.regs.DS, AX: r.regs.AX }));
  }
  // ---------- E. interrupts ----------
  {
    const r = await execSrc('mov al, 88\nmov ah, 09h\nmov bh, 0\nmov bl, 7\nmov cx, 3\nint 10h\nHLT');
    check('INT10 AH=09 repeats char', !r.asmErr && r.out === 'XXX', r.asmErr || JSON.stringify(r.out));
  }
  {
    const r = await execSrc('.data\ns db \'versie\', 0\n.code\nmov bp, offset s\nmov cx, 6\nmov ah, 13h\nint 10h\nHLT');
    check('INT10 AH=13 writes string', !r.asmErr && r.out.indexOf('versie') !== -1, r.asmErr || JSON.stringify(r.out));
  }
  {
    const r = await execSrc('mov ax, 1003h\nint 10h\nmov ah, 0\nmov al, 3\nint 10h\nmov al, 65\nmov ah, 0Eh\nint 10h\nHLT');
    check('INT10 mode set + 1003h valid', !r.asmErr && r.out === 'A', r.asmErr || JSON.stringify(r.out));
  }
  {
    const r = await execSrc('mov ah, 01h\nint 16h\nHLT', { setup: { globals: { consoleTypeahead: 'ab' } } });
    check('INT16 peek sees waiting key', !r.asmErr && (r.regs.AX & 0xFF) === 97 && r.regs.ZF === 0, r.asmErr || JSON.stringify({ AX: r.regs.AX, ZF: r.regs.ZF }));
  }
  {
    const r = await execSrc('mov ah, 01h\nint 16h\nHLT');
    check('INT16 peek empty sets ZF', !r.asmErr && r.regs.ZF === 1, r.asmErr || ('ZF=' + r.regs.ZF));
  }
  {
    const r = await execSrc('mov ah, 08h\nint 21h\nHLT', { inputs: ['Q'] });
    check('INT21 AH=08 no echo', !r.asmErr && (r.regs.AX & 0xFF) === 81 && r.out === '', r.asmErr || JSON.stringify({ AX: r.regs.AX, out: r.out }));
  }
  {
    const r = await execSrc('mov dl, 0FFh\nmov ah, 06h\nint 21h\nHLT');
    check('INT21 AH=06 empty input sets ZF', !r.asmErr && r.regs.ZF === 1, r.asmErr || ('ZF=' + r.regs.ZF));
  }
  {
    const r = await execSrc('mov ah, 0Bh\nint 21h\nHLT');
    check('INT21 AH=0B empty status', !r.asmErr && (r.regs.AX & 0xFF) === 0, r.asmErr || ('AX=' + r.regs.AX));
  }
  {
    const r = await execSrc('mov ah, 0Ch\nmov al, 01h\nint 21h\nHLT', { inputs: ['Z'] });
    check('INT21 AH=0C dispatches to 01', !r.asmErr && (r.regs.AX & 0xFF) === 90, r.asmErr || ('AX=' + r.regs.AX));
  }
  {
    const r = await execSrc('mov ah, 2Ah\nint 21h\nmov ah, 2Ch\nint 21h\nHLT');
    check('INT21 date/time sane', !r.asmErr && r.regs.CX > 2000, r.asmErr || JSON.stringify({ CX: r.regs.CX, DX: r.regs.DX }));
  }
  {
    const r = await execSrc('mov dx, 1234h\nmov al, 60h\nmov ah, 25h\nint 21h\nmov ah, 35h\nmov al, 60h\nint 21h\nHLT');
    check('INT21 vector set/get roundtrip', !r.asmErr && r.regs.BX === 0x1234, r.asmErr || ('BX=' + r.regs.BX));
  }
  {
    const src = [
      '.data', 'fn db \'t.txt\', 0', 'buf db 8 dup(?)', '.code',
      'mov dx, offset fn', 'mov ah, 3Ch', 'mov cx, 0', 'int 21h', 'mov bx, ax',
      'mov dx, offset buf', 'mov ah, 40h', 'mov cx, 3', 'int 21h',
      'mov ah, 3Eh', 'int 21h',
      'mov dx, offset fn', 'mov ah, 3Dh', 'mov al, 0', 'int 21h', 'mov bx, ax',
      'mov dx, offset buf', 'mov ah, 3Fh', 'mov cx, 8', 'int 21h',
      'mov si, ax',
      'mov ah, 3Eh', 'int 21h',
      'mov dx, offset fn', 'mov ah, 41h', 'int 21h',
      'HLT',
    ].join('\n');
    const r = await execSrc(src, { setup: { mem: [[0x206, 72], [0x207, 105], [0x208, 33]] } });
    const got = peek('[mem[0x206],mem[0x207],mem[0x208]].join(",")');
    check('DOS file create/write/read/delete', !r.asmErr && got === '72,105,33' && r.regs.SI === 3 && r.regs.CF === 0, r.asmErr || (got + ' SI=' + (r.regs && r.regs.SI)));
  }
  {
    const src2 = '.data\nfn db \'nope.txt\', 0\n.code\nmov dx, offset fn\nmov ah, 3Dh\nmov al, 0\nint 21h\nHLT';
    const r2 = await execSrc(src2);
    check('open missing file sets CF+AX=2', !r2.asmErr && r2.regs.CF === 1 && (r2.regs.AX & 0xFFFF) === 2, r2.asmErr || JSON.stringify({ CF: r2.regs.CF, AX: r2.regs.AX }));
  }
  {
    const src3 = '.data\nfn db \'s.txt\', 0\n.code\nmov dx, offset fn\nmov ah, 3Ch\nmov cx, 0\nint 21h\nmov bx, ax\nmov ah, 42h\nmov al, 0\nmov cx, 0\nmov dx, 10\nint 21h\nHLT';
    const r3 = await execSrc(src3);
    check('seek past end positions', !r3.asmErr && r3.regs.AX === 10 && r3.regs.DX === 0 && r3.regs.CF === 0, r3.asmErr || JSON.stringify({ AX: r3.regs.AX, DX: r3.regs.DX }));
  }
  {
    const r = await execSrc('int 20h');
    check('INT 20h terminates', !r.asmErr && r.halted, r.asmErr || 'not halted');
  }
  {
    // Reset is the emergency brake: it stays enabled while running...
    const res = await vm.runInContext('(async()=>{'
      + 'setButtons(true);'
      + 'const out={runDisabled:document.getElementById("btn-run").disabled===true,'
      + 'resetDisabled:document.getElementById("btn-reset").disabled===true};'
      + 'setButtons(false);'
      + 'return out;})()', sandbox);
    check('run locks Run button', res.runDisabled === true);
    check('run never locks Reset button', res.resetDisabled === false);
  }
  {
    // ...and it actually stops a run stuck waiting for input.
    const res = await vm.runInContext('(async()=>{'
      + 'getInput=__realGetInput;'
      + 'getEditorValue=function(){return "mov ah, 01h\\nint 21h\\nHLT";};'
      + 'halted=false;stepCount=0;'
      + 'const p=runFull();'
      + 'await new Promise(function(r){setTimeout(r,150);});'
      + 'const midRunning=running;'
      + 'resetAll();'
      + 'const done=await Promise.race([p.then(function(){return "ok";}),'
      + 'new Promise(function(_,rej){setTimeout(function(){rej(new Error("TIMEOUT"));},5000);})]).catch(function(){return "TIMEOUT";});'
      + 'const st={midRunning:midRunning,done:done,running:running,steps:stepCount,'
      + 'runEnabled:document.getElementById("btn-run").disabled!==true,'
      + 'stepEnabled:document.getElementById("btn-step").disabled!==true,'
      + 'mach:document.getElementById("mach-state").textContent};'
      + 'try{delete globalThis.getEditorValue;}catch(e){}'
      + 'return st;})()', sandbox);
    check('run waits for input', res.midRunning === true);
    check('reset during input wait ends the run', res.done === 'ok' && res.running === false, JSON.stringify(res));
    check('reset restores ready state', res.mach === 'READY' && res.steps <= 1, JSON.stringify(res));
    check('reset re-enables the run buttons', res.runEnabled === true && res.stepEnabled === true, JSON.stringify(res));
  }
  {
    // emu8086-style compile gate: hard editor errors block Run.
    const res = await vm.runInContext('(async()=>{'
      + 'validateAssemblySyntax=function(){return [{severity:"error",message:"bogus",line:0}];};'
      + 'getEditorValue=function(){return "mov ax,";};'
      + 'halted=false;stepCount=0;'
      + 'await runFull();'
      + 'const st={running:running,steps:stepCount};'
      + 'try{delete globalThis.getEditorValue;}catch(e){}'
      + 'try{delete globalThis.validateAssemblySyntax;}catch(e){}'
      + 'return st;})()', sandbox);
    check('editor errors block Run', res.running === false && res.steps === 0, JSON.stringify(res));
  }
  {
    // CRLF sources must not fuse comments into operands in the precheck.
    const list = vm.runInContext('analyzeRuleIssues("mov cx, 4Ch    ; x = 5,000\\r\\nHLT\\r\\n")', sandbox) || [];
    check('precheck tolerates CRLF comments', !list.some((i) => String(i.rule || '') === 'operand-count-two'), JSON.stringify(list));
  }
  {
    // Empty / comment-only / data-only sources are not broken programs:
    // the explicit-termination rule must stay silent.
    const none = (src) => vm.runInContext('analyzeRuleIssues(' + JSON.stringify(src) + ')', sandbox) || [];
    check('empty editor has no issues', none('').length === 0, JSON.stringify(none('')));
    check('comment-only source has no issues', none('; hello\n; world').length === 0);
    check('data-only source has no issues', none("msg db 'hi$'").length === 0);
    const endless = none('MOV AX, 01h\nADD AX, 02h');
    check('real endless code still warns', endless.some((i) => String(i.rule || '') === 'explicit-termination'), JSON.stringify(endless));
    const deliberateLoop = none('next:\nmov ax, [si]\nadd si, 2\njmp next');
    check('deliberate endless loop does not warn', !deliberateLoop.some((i) => String(i.rule || '') === 'explicit-termination'), JSON.stringify(deliberateLoop));
    const int20end = none('mov ax, 1\nint 20h');
    check('INT 20h counts as explicit end', !int20end.some((i) => String(i.rule || '') === 'explicit-termination'), JSON.stringify(int20end));
  }
  {
    const r = await execSrc('int 11h\nmov bx, ax\nint 12h\nHLT');
    check('INT 11h/12h run', !r.asmErr && r.halted, r.asmErr || 'nope');
  }
  {
    const r = await execSrc('mov ah, 0\nint 1Ah\nmov ax, 3300h\nint 33h\nHLT');
    check('INT 1Ah + INT 33h run', !r.asmErr && (r.regs.AX & 0xFFFF) === 0, r.asmErr || ('AX=' + r.regs.AX));
  }
  // ---------- F. verified real examples ----------
  async function example(name, inputs, verify) {
    let src;
    try { src = fs.readFileSync(path.join(EXAMPLES, name), 'utf8'); }
    catch (e) { check('example ' + name + ' readable', false, e.message); return; }
    const r = await execSrc(src, { inputs: inputs || [''], maxSteps: 300000 });
    if (r.asmErr) { check('example ' + name + ' assembles', false, r.asmErr); return; }
    check('example ' + name + ' assembles', true);
    if (verify) verify(r);
    else check('example ' + name + ' halts', r.halted === true, 'capped=' + r.capped + ' steps=' + r.steps);
  }
  await example('1_sample.asm', [''], (r) => {
    // NOTE: the original example has no space after the comma (12 chars).
    const cells = peek('[1,2,3,4,5,6,7,8,9,10,11,12].map(function(c){return String.fromCharCode(mem[0xB8000+c*2]);}).join("")');
    check('1_sample spells Hello,World!', cells === 'Hello,World!', cells);
    check('1_sample halts', r.halted === true);
  });
  await example('hello.asm', [''], (r) => {
    check('hello.asm prints greeting', r.out.indexOf('Hello, world!') !== -1, JSON.stringify(r.out.slice(0, 60)));
    check('hello.asm halts past END', r.halted === true);
  });
  await example('loops.asm', ['x'], (r) => {
    check('loops.asm BX=155', r.regs.BX === 155, 'BX=' + r.regs.BX);
    check('loops.asm printed digits', r.out.indexOf('1') !== -1 && r.out.indexOf('3') !== -1, JSON.stringify(r.out.slice(0, 40)));
  });
  await example('bcd_aaa.asm', [''], (r) => {
    check('bcd_aaa prints 14', r.out.indexOf('14') !== -1, JSON.stringify(r.out));
    check('bcd_aaa halts', r.halted === true);
  });
  await example('string.asm', ['hi', '', ''], (r) => {
    check('string.asm echoes input', r.out.indexOf('hi') !== -1, JSON.stringify(r.out.slice(0, 160)));
    check('string.asm prints prompt', r.out.indexOf("You've entered:") !== -1, JSON.stringify(r.out.slice(0, 300)));
  });
  // Palindrome regression: `s_size = $ - m1` must measure 25 (data space,
  // bare db lines allocate), the first print must stop at its own '$',
  // and the verdict must match emu8086 ("...is palindrome!", msg1 only).
  {
    const src = [
      'org 100h', 'jmp start', 'm1:', 's db \'able was ere ere saw elba\'',
      's_size = $ - m1', '  db 0Dh,0Ah,\'$\'', 'start:',
      'mov ah, 9', 'mov dx, offset s', 'int 21h',
      'lea di, s', 'mov si, di', 'add si, s_size', 'dec si',
      'mov cx, s_size', 'cmp cx, 1', 'je is_palindrome', 'shr cx, 1',
      'next_char:', 'mov al, [di]', 'mov bl, [si]', 'cmp al, bl',
      'jne not_palindrome', 'inc di', 'dec si', 'loop next_char',
      'is_palindrome:', 'mov ah, 9', 'mov dx, offset msg1', 'int 21h', 'jmp stop',
      'not_palindrome:', 'mov ah, 9', 'mov dx, offset msg2', 'int 21h',
      'stop:', 'mov ah, 0', 'int 16h', 'ret',
      'msg1 db "  this is palindrome!$"', 'msg2 db "  this is not a palindrome!$"',
    ].join('\n');
    const r = await execSrc(src, { inputs: [''] });
    const ssize = peek('typeof equConsts!=="undefined"?equConsts["s_size"]:"?"');
    check('palindrome s_size=25', !r.asmErr && ssize === 25, r.asmErr || ('s_size=' + ssize));
    check('palindrome verdict correct', !r.asmErr && r.out.indexOf('this is palindrome!') !== -1 && r.out.indexOf('not a palindrome') === -1, JSON.stringify(r.out));
  }
  await example('HelloWorld.asm', [''], null);
  await example('factorial.asm', ['5', ''], null);
  await example('print.asm', [''], null);
  await example('int21.asm', ['', '', ''], null);
  await example('cmpsb.asm', [''], null);
  await example('scasb.asm', [''], null);
  await example('reverse.asm', ['abc', '', ''], null);
  await example('palindrome.asm', ['aba', '', ''], null);
  await example('sort.asm', [''], null);
  await example('stack.asm', [''], null);
  await example('add_two_arrays.asm', [''], null);
  await example('count_chars.asm', ['ab', '', ''], null);
  await example('convert_to_upper_case.asm', ['ab', '', ''], null);
  await example('bcd_aas.asm', [''], null);
  await example('bin2dec.asm', ['5', ''], null);
  await example('print_AX.asm', [''], null);
  await example('print_al.asm', [''], null);
  await example('attrib.asm', [''], null);
  await example('colors.asm', [''], null);
  await example('double_word.asm', [''], null);
  await example('fahrenheit.asm', ['9', ''], null);

  // ---------- G. full-directory assemble sweep ----------
  {
    const files = fs.readdirSync(EXAMPLES).filter((f) => /\.asm$/i.test(f)).sort();
    const bad = [];
    for (const f of files) {
      const src = fs.readFileSync(path.join(EXAMPLES, f), 'utf8');
      try { vm.runInContext('assemble(' + JSON.stringify(src) + ')', sandbox); }
      catch (e) { bad.push(f + ' :: ' + (e && e.message)); }
    }
    console.log('assemble sweep: ' + (files.length - bad.length) + '/' + files.length + ' files assemble');
    bad.forEach((b) => console.log('  ASM-FAIL ' + b));
    check('all example files assemble', bad.length === 0, bad.slice(0, 5).join(' | '));
  }

  console.log(failures === 0 ? '\nALL COMPAT CHECKS PASSED' : '\n' + failures + ' CHECK(S) FAILED');
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
