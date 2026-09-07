// Test recursive CALL/RET
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..', 'public');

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

async function execSrc(src) {
  const expr = '(async function(SRC){' +
    'let asmErr=null;' +
    'try{assemble(SRC);}catch(e){asmErr=e&&e.message;}' +
    'if(asmErr)return {asmErr:asmErr};' +
    'let out="",guard=0;' +
    'while(guard++<10000){' +
    'if(halted)break;' +
    'const inst=instructions.find(function(x){return x.addr===regs.IP;});' +
    'if(!inst){halted=true;break;}' +
    'regs.IP=(regs.IP+1)&0xFFFF;' +
    'const r=await execOne(inst);' +
    'out+=(r&&r.output)||"";}' +
    'return {regs:{AX:regs.AX,BX:regs.BX,CX:regs.CX,DX:regs.DX,SP:regs.SP,BP:regs.BP,ZF:flags.ZF,CF:flags.CF,SF:flags.SF,OF:flags.OF},out:out,halted:halted};' +
    '})(' + JSON.stringify(src) + ')';
  return vm.runInContext(expr, sandbox);
}

(async () => {
  console.log('=== Test 1: Simple CALL/RET ===');
  let r = await execSrc('call sub1\nmov bx, ax\nHLT\nsub1:\nmov ax, 42\nret\n');
  console.log('AX=' + r.regs.AX + ' BX=' + r.regs.BX + ' halted=' + r.halted);
  console.log('Expected: AX=42 BX=42 halted=true');

  console.log('\n=== Test 2: Two-level recursion (doubling) ===');
  r = await execSrc('mov ax, 1\nmov cx, 2\ncall double\nmov bx, ax\nHLT\ndouble:\nadd ax, ax\ndec cx\njz done\ncall double\ndone:\nret\n');
  console.log('AX=' + r.regs.AX + ' BX=' + r.regs.BX + ' halted=' + r.halted);
  console.log('Expected: AX=4 BX=4 halted=true');

  console.log('\n=== Test 3: Factorial 3! (simplified) ===');
  r = await execSrc('mov ax, 3\ncall fact\nmov bx, ax\nHLT\nfact:\ncmp ax, 1\njle base\npush ax\ndec ax\ncall fact\npop cx\nmul cx\nret\nbase:\nmov ax, 1\nret\n');
  console.log('AX=' + r.regs.AX + ' BX=' + r.regs.BX + ' halted=' + r.halted);
  console.log('Expected: AX=6 BX=6 halted=true');

  console.log('\n=== Test 4: Factorial 5! ===');
  r = await execSrc('mov ax, 5\ncall fact\nmov bx, ax\nHLT\nfact:\ncmp ax, 1\njle base\npush ax\ndec ax\ncall fact\npop cx\nmul cx\nret\nbase:\nmov ax, 1\nret\n');
  console.log('AX=' + r.regs.AX + ' BX=' + r.regs.BX + ' halted=' + r.halted);
  console.log('Expected: AX=120 BX=120 halted=true');

  console.log('\n=== Debug: Check labels ===');
  r = await execSrc('mov ax, 1\ncall test\nHLT\ntest:\nmov bx, 2\nret\n');
  console.log('Labels: ' + JSON.stringify(vm.runInContext('Object.keys(labels)', sandbox)));
  console.log('Instructions: ' + JSON.stringify(vm.runInContext('instructions.map(i=>({addr:i.addr,mnemonic:i.mnemonic}))', sandbox)));
})().catch(e => console.error('ERROR', e));
