// Differential/proof harness for AssemblyLab 8086 core (Node, no browser).
// Stubs the DOM, loads the REAL public/js/8086-emulator.js, and runs programs.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..', 'public');

function makeEl() {
  const el = {
    children: [],
    textContent: '',
    innerHTML: '',
    value: '',
    placeholder: '',
    dataset: {},
    _attrs: {},
    style: {},
    _cls: new Set(),
    _listeners: {},
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
    removeAttribute(k) { delete this._attrs[k]; },
    hasAttribute(k) { return this._attrs[k] !== undefined; },
    focus() {}, querySelector() { return null; },
    querySelectorAll() { return []; },
    scrollIntoView() { this._scrolledIntoView = true; },
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    // test-only helper: fire listeners of a type with a fake event
    __dispatch(type, ev) { (this._listeners[type] || []).forEach((fn) => fn(Object.assign({ preventDefault() {} }, ev))); },
  };
  el.classList = {
    add: (...c) => c.forEach((x) => el._cls.add(x)),
    remove: (...c) => c.forEach((x) => el._cls.delete(x)),
    toggle: (c, f) => (f === undefined ? (el._cls.has(c) ? el._cls.delete(c) : el._cls.add(c)) : (f ? el._cls.add(c) : el._cls.delete(c))),
    contains: (c) => el._cls.has(c),
  };
  Object.defineProperty(el, 'firstChild', { get() { return this.children[0] || null; } });
  return el;
}

const documentStub = {
  _els: {},
  body: makeEl(),
  getElementById(id) {
    if (!this._els[id]) this._els[id] = makeEl();
    return this._els[id];
  },
  createElement() { return makeEl(); },
  addEventListener() {},
  querySelectorAll() { return [makeEl(), makeEl(), makeEl()]; },
};

const store = {};
const sandbox = {
  console,
  document: documentStub,
  window: { addEventListener() {} },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  },
  setTimeout, clearTimeout, setInterval, clearInterval,
  URL, Blob,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const code = fs.readFileSync(path.join(ROOT, 'js', '8086-emulator.js'), 'utf8');
vm.runInContext(code, sandbox, { filename: '8086-emulator.js' });
// Earlier tests stub getInput per-test; stash the real dialog version first
// so later tests can restore it.
vm.runInContext('var __realGetInput = getInput;', sandbox);

const run = (snippet) => vm.runInContext(snippet, sandbox);

let failures = 0;
function check(name, cond, extra) {
  if (cond) { console.log('PASS  ' + name); }
  else { failures++; console.log('FAIL  ' + name + (extra !== undefined ? ' :: ' + extra : '')); }
}

// Drive the core like the Run button does (pre-increment IP, exec loop).
async function runProgram(src, inputs) {
  const queue = (inputs || []).slice();
  sandbox.getInput = async () => queue.length ? queue.shift() : '';
  await run('assemble(' + JSON.stringify(src) + ')');
  let output = '';
  let guard = 0;
  const st = await run('({halted: (typeof halted!=="undefined"?halted:true)})');
  void st;
  while (guard++ < 200000) {
    const halted = vm.runInContext('halted', sandbox);
    if (halted) break;
    const inst = vm.runInContext(
      '(function(){const i=instructions.find(function(x){return x.addr===regs.IP;});return i||null;})()',
      sandbox
    );
    if (!inst) { vm.runInContext('halted=true', sandbox); break; }
    vm.runInContext('regs.IP=(regs.IP+1)&0xFFFF', sandbox);
    const r = await vm.runInContext(
      '(async function(){return await execOne(' + JSON.stringify({ op: inst.op, args: inst.args, addr: inst.addr, raw: inst.raw, srcLine: inst.srcLine }) + ');})()',
      sandbox
    );
    // execOne works on the live instruction object; simpler: call with real ref:
    void r;
    output += (r && r.output) || '';
  }
  const regs = vm.runInContext('({AX:regs.AX,BX:regs.BX,CX:regs.CX,DX:regs.DX,SI:regs.SI,DI:regs.DI,SP:regs.SP,BP:regs.BP})', sandbox);
  return { regs, output, steps: guard };
}

(async () => {
  // NOTE: execOne needs the live instruction (closures over nothing — plain
  // object is fine since it only reads op/args).
  void runProgram;

  // --- Test 1: MUL single-operand (was AX=0 before fix) ---
  {
    const src = 'MOV AX, 01h\nMOV CX, 05h\nMUL CX\nHLT';
    const res = await vm.runInContext(`(async()=>{
      assemble(${JSON.stringify(src)});
      regs.IP=0x100; let g=0, out='';
      while(!halted && g++<50){
        const inst=instructions.find(function(x){return x.addr===regs.IP;});
        if(!inst){halted=true;break;}
        regs.IP=(regs.IP+1)&0xFFFF;
        const r=await execOne(inst);
        out+=r.output||'';
      }
      return {AX:regs.AX,DX:regs.DX,out};
    })()`, sandbox);
    check('MUL CX => AX=5', res.AX === 5, 'AX=' + res.AX);
  }

  // --- Test 2: Factorial 5! => AX=0078h (120) ---
  {
    const src = [
      'MOV CX, 05h', 'MOV AX, 01h', 'fact_loop:', 'MUL CX',
      'LOOP fact_loop', 'HLT',
    ].join('\n');
    const res = await vm.runInContext(`(async()=>{
      assemble(${JSON.stringify(src)});
      regs.IP=0x100; let g=0;
      while(!halted && g++<500){
        const inst=instructions.find(function(x){return x.addr===regs.IP;});
        if(!inst){halted=true;break;}
        regs.IP=(regs.IP+1)&0xFFFF;
        await execOne(inst);
      }
      return {AX:regs.AX};
    })()`, sandbox);
    check('Factorial 5! => AX=120', res.AX === 120, 'AX=' + res.AX);
  }

  // --- Test 3: macro expansion of the class activity program ---
  {
    const activity = fs.readFileSync(path.join(__dirname, 'activity.asm'), 'utf8');
    const expanded = vm.runInContext('(expandEmu8086Macros(' + JSON.stringify(activity) + '))', sandbox);
    check('expansion defines print_string', /print_string:/.test(expanded));
    check('expansion defines scan_num', /scan_num:/.test(expanded));
    check('expansion defines get_string', /get_string:/.test(expanded));
    check('expansion defines print_num', /print_num:/.test(expanded));
    check('no call pthis remains', !/call\s+pthis/i.test(expanded));
    check('no DEFINE_ remains', !/^DEFINE_/im.test(expanded));
    check('pthis became mov/int/jmp + labeled db', /mov dx, offset __emu_pthis_1/i.test(expanded));
    // Assemble must not throw.
    let err = null;
    try { vm.runInContext('assemble(' + JSON.stringify(activity) + ')', sandbox); }
    catch (e) { err = e && e.message; }
    check('activity program assembles', err === null, err);
  }

  // --- Test 4: end-to-end activity run with scripted input paul/8 ---
  {
    const activity = fs.readFileSync(path.join(__dirname, 'activity.asm'), 'utf8');
    const res = await vm.runInContext(`(async()=>{
      // Whole lines; each needs its Enter as a separate empty submit.
      const queue=['paul','','8',''];
      let dialogs=0;
      getInput=async()=>{dialogs++;return queue.length?queue.shift():'';};
      assemble(${JSON.stringify(activity)});
      regs.IP=0x100; let g=0, out='';
      while(!halted && g++<200000){
        const inst=instructions.find(function(x){return x.addr===regs.IP;});
        if(!inst){halted=true;break;}
        regs.IP=(regs.IP+1)&0xFFFF;
        const r=await execOne(inst);
        out+=r.output||'';
      }
      return {out, AX:regs.AX, CX:regs.CX, dialogs};
    })()`, sandbox);
    check('activity prints Hello, paul', res.out.indexOf('Hello, paul') !== -1, JSON.stringify(res.out.slice(0, 200)));
    check('activity prints entered number 8', /entered number : 8/.test(res.out), JSON.stringify(res.out.slice(0, 300)));
    // CX at halt is scan_num's doing (print_num preserves it); AX at halt is
    // intentionally NOT asserted — trailing prints legitimately leave flags.
    check('activity CX=8 (scan_num preserved)', res.CX === 8, 'CX=' + res.CX);
    check('activity needed 4 input reads (2 lines + 2 Enters)', res.dialogs === 4, 'dialogs=' + res.dialogs);
  }

  // --- Test 5: empty submit is the Enter key (get_string ends, no hang) ---
  {
    const tiny = 'mov di, 0200h\nmov dx, 10\ncall get_string\nmov cx, 5\nHLT\nDEFINE_GET_STRING';
    const res = await vm.runInContext(`(async()=>{
      let dialogs=0;
      getInput=async()=>{dialogs++;return '';};
      assemble(${JSON.stringify(tiny)});
      regs.IP=0x100; let g=0;
      while(!halted && g++<5000){
        const inst=instructions.find(function(x){return x.addr===regs.IP;});
        if(!inst){halted=true;break;}
        regs.IP=(regs.IP+1)&0xFFFF;
        await execOne(inst);
      }
      return {CX:regs.CX, steps:g, dialogs, hung:g>=5000};
    })()`, sandbox);
    check('empty submit terminates get_string (no hang)', res.hung === false && res.CX === 5, 'hung=' + res.hung + ' CX=' + res.CX + ' steps=' + res.steps);
    check('empty name took 1 dialog', res.dialogs === 1, 'dialogs=' + res.dialogs);
  }

  // --- Test 6: top-level RET counts as an explicit program end ---
  {
    const activity = fs.readFileSync(path.join(__dirname, 'activity.asm'), 'utf8');
    const noEnd = 'MOV AX, 01h\nADD AX, 02h';
    const norm = (list) => (list || []).map((i) => String(i.rule || '')).join(',');
    const withRet = norm(vm.runInContext('(analyzeRuleIssues(' + JSON.stringify(activity) + '))', sandbox));
    const withoutEnd = norm(vm.runInContext('(analyzeRuleIssues(' + JSON.stringify(noEnd) + '))', sandbox));
    check('activity (ends with ret) has no termination warning', withRet.indexOf('explicit-termination') === -1, withRet);
    check('endless program still warns', withoutEnd.indexOf('explicit-termination') !== -1, withoutEnd);
  }

  // --- Test 7: direct video RAM writes (SANTOS via DS=0B800h) ---
  {
    const santos = fs.readFileSync(path.join(__dirname, 'santos.asm'), 'utf8');
    const res = await vm.runInContext('(async()=>{'
      + 'assemble(' + JSON.stringify(santos) + ');'
      + 'regs.IP=0x100; let g=0;'
      + 'while(!halted && g++<5000){'
      + 'const inst=instructions.find(function(x){return x.addr===regs.IP;});'
      + 'if(!inst){halted=true;break;}'
      + 'regs.IP=(regs.IP+1)&0xFFFF;'
      + 'await execOne(inst);'
      + '}'
      + 'let cells="";'
      + 'for(let c=0;c<6;c++){const o=0xB8000+(1*80+c)*2;'
      + 'cells+=String.fromCharCode(mem[o]) + ":" + mem[o+1].toString(16) + ";";}'
      + 'return {cells:cells, DS:regs.DS, vgaTouched:(typeof vgaTouched!=="undefined"?vgaTouched:"?")};'
      + '})()', sandbox);
    check('video RAM spells SANTOS with attr 0F', res.cells === 'S:f;A:f;N:f;T:f;O:f;S:f;', res.cells);
    check('DS latched 0B800h', res.DS === 0xB800, 'DS=' + res.DS);
    check('video mirror flagged', res.vgaTouched === true, String(res.vgaTouched));
  }

  // --- Test 8: print/printn macros + decimal-to-binary program, input 5 ---
  {
    const src = fs.readFileSync(path.join(__dirname, 'binconv.asm'), 'utf8');
    const expanded = vm.runInContext('(expandEmu8086Macros(' + JSON.stringify(src) + '))', sandbox);
    check('print calls expanded (none remain)', !/^\s*printn?\s+["']/im.test(expanded));
    let err = null;
    let res = null;
    try {
      // '5' line + explicit empty Enter; no auto-CR is injected.
      res = await vm.runInContext('(async()=>{'
        + 'let dialogs=0;'
        + 'const queue=["5",""];'
        + 'getInput=async()=>{dialogs++;return queue.length?queue.shift():"";};'
        + 'assemble(' + JSON.stringify(src) + ');'
        + 'regs.IP=0x100; let g=0, out="";'
        + 'while(!halted && g++<200000){'
        + 'const inst=instructions.find(function(x){return x.addr===regs.IP;});'
        + 'if(!inst){halted=true;break;}'
        + 'regs.IP=(regs.IP+1)&0xFFFF;'
        + 'const r=await execOne(inst);'
        + 'out+=r.output||"";}'
        + 'return {out:out, dialogs:dialogs};'
        + '})()', sandbox);
    } catch (e) { err = e && e.message; }
    check('binconv assembles+runs', err === null, err);
    if (res) {
      check('binconv prompts for input', res.out.indexOf('Input a decimal number:') !== -1, JSON.stringify(res.out.slice(0, 120)));
      check('binconv 5 => 101', /(^|[^0-9])101([^0-9]|$)/.test(res.out), JSON.stringify(res.out));
      check('binconv needed 2 dialogs (line + Enter)', res.dialogs === 2, 'dialogs=' + res.dialogs);
    }
  }

  // --- Test 9: user PROC/ENDP, @data, trailing-proc termination ---
  {
    const prog = [
      'org 100h', '.DATA', 'rate dw ?',
      '.CODE', 'start:', 'mov ax, @data', 'mov ds, ax',
      'mov ax, 5', 'call double_it', 'mov rate, ax', 'ret',
      'double_it PROC', 'add ax, ax', 'ret', 'double_it ENDP',
      'end start',
    ].join('\n');
    const norm = (list) => (list || []).map((i) => String(i.rule || '')).join(',');
    const issues = norm(vm.runInContext('(analyzeRuleIssues(' + JSON.stringify(prog) + '))', sandbox));
    check('proc program has no termination warning', issues.indexOf('explicit-termination') === -1, issues);
    let err = null;
    let res = null;
    try {
      res = await vm.runInContext('(async()=>{'
        + 'assemble(' + JSON.stringify(prog) + ');'
        + 'regs.IP=0x100; let g=0;'
        + 'while(!halted && g++<5000){'
        + 'const inst=instructions.find(function(x){return x.addr===regs.IP;});'
        + 'if(!inst){halted=true;break;}'
        + 'regs.IP=(regs.IP+1)&0xFFFF;'
        + 'await execOne(inst);'
        + '}'
        + 'return {AX:regs.AX, DS:regs.DS, memRate:mem[0x200]};'
        + '})()', sandbox);
    } catch (e) { err = e && e.message; }
    check('proc program assembles+runs', err === null, err);
    if (res) {
      check('call double_it doubled AX (5=>10)', res.AX === 10, 'AX=' + res.AX);
      check('@data resolved so DS stayed 0', res.DS === 0, 'DS=' + res.DS);
      check('result stored to rate (mem[200h]=10)', res.memRate === 10, 'mem=' + res.memRate);
    }
  }

  // --- Test 9b: menu-choice read must not poison the next digit loop ---
  // (regression: auto-CR after single-char submits made getnum read CX=0)
  {
    const prog = [
      'mov ah, 1', 'int 21h',
      'mov cx, 0',
      'rd:',
      'mov ah, 1', 'int 21h',
      'cmp al, 13', 'je done',
      "sub al, '0'", 'mov ah, 0', 'push ax',
      'mov ax, cx', 'mov dx, 10', 'mul dx', 'mov cx, ax',
      'pop ax', 'add cx, ax', 'jmp rd',
      'done:', 'HLT',
    ].join('\n');
    const res = await vm.runInContext('(async()=>{'
      + 'let dialogs=0;'
      + 'const queue=["1","42",""];'
      + 'getInput=async()=>{dialogs++;return queue.length?queue.shift():"";};'
      + 'assemble(' + JSON.stringify(prog) + ');'
      + 'regs.IP=0x100; let g=0;'
      + 'while(!halted && g++<5000){'
      + 'const inst=instructions.find(function(x){return x.addr===regs.IP;});'
      + 'if(!inst){halted=true;break;}'
      + 'regs.IP=(regs.IP+1)&0xFFFF;'
      + 'await execOne(inst);'
      + '}'
      + 'return {CX:regs.CX, dialogs:dialogs};'
      + '})()', sandbox);
    check('digit loop read 42 (no phantom CR)', res.CX === 42, 'CX=' + res.CX);
    check('took 3 dialogs (choice, digits, Enter)', res.dialogs === 3, 'dialogs=' + res.dialogs);
  }

  // --- Test 10: consoleLine tracks the open line for the dialog ---
  {
    const res = await vm.runInContext('(async()=>{'
      + 'const queue=["ab"];'
      + 'getInput=async()=>queue.length?queue.shift():"";'
      + 'assemble("mov ah, 1\\nint 21h\\nmov ah, 1\\nint 21h\\nHLT");'
      + 'regs.IP=0x100; let g=0; const seen=[];'
      + 'while(!halted && g++<500){'
      + 'const inst=instructions.find(function(x){return x.addr===regs.IP;});'
      + 'if(!inst){halted=true;break;}'
      + 'regs.IP=(regs.IP+1)&0xFFFF;'
      + 'await execOne(inst);'
      + 'seen.push(consoleLine);'
      + '}'
      + 'return {seen:seen};'
      + '})()', sandbox);
    check('line tracker saw "a" then "ab"', res.seen.indexOf('a') !== -1 && res.seen.indexOf('ab') !== -1, JSON.stringify(res.seen));
  }

  // --- Test 10b: terminal keystrokes deliver to pending reads ---
  {
    const res = await vm.runInContext(`(async()=>{
      getInput=__realGetInput;
      const term=document.getElementById('terminal');
      const cap=document.getElementById('terminal-caption');
      const p1=getInput('prompt1');
      const waitingOn=term.classList.contains('term-waiting');
      term.__dispatch('keydown',{key:'x'});
      const v1=await p1;
      const p2=getInput('prompt2');
      term.__dispatch('keydown',{key:'Enter'});
      const v2=await p2;
      const p3=getInput('prompt3');
      term.__dispatch('keydown',{key:'Backspace'});
      const v3=await p3;
      const p4=getInput('prompt4');
      term.__dispatch('keydown',{key:'a',ctrlKey:true});
      term.__dispatch('paste',{clipboardData:{getData:function(){return 'pq';}}});
      const v4=await p4;
      await new Promise(function(r){setTimeout(r,450);});
      const autoCleared=!term.classList.contains('term-waiting');
      return {v1, waitingOn, v2, v3, v4, autoCleared, capReset:cap.textContent};
    })()`, sandbox);
    check('terminal key delivers char', res.v1 === 'x', JSON.stringify(res.v1));
    check('waiting state shown on read', res.waitingOn === true);
    check('terminal Enter delivers CR', res.v2 === '\r', JSON.stringify(res.v2));
    check('terminal Backspace delivers BS', res.v3 === '\x08', JSON.stringify(res.v3));
    check('ctrl keys ignored, paste delivers text', res.v4 === 'pq', JSON.stringify(res.v4));
    check('waiting state auto-clears when idle', res.autoCleared === true);
    check('caption restored after idle', res.capReset === '▶ Program Output', JSON.stringify(res.capReset));
  }

  // --- Test 11: AH=0Ah line entry via terminal keystrokes ---
  {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const runP = vm.runInContext(`(async()=>{
      assemble('mov dx, 0300h\\nmov ah, 0Ah\\nint 21h\\nHLT');
      mem[0x300]=5;
      regs.IP=0x100; let g=0, out='';
      while(!halted && g++<5000){
        const inst=instructions.find(function(x){return x.addr===regs.IP;});
        if(!inst){halted=true;break;}
        regs.IP=(regs.IP+1)&0xFFFF;
        const r=await execOne(inst);
        out+=r.output||'';
      }
      return {len:mem[0x301], b0:mem[0x302], b1:mem[0x303], term:mem[0x304], out};
    })()`, sandbox);
    await sleep(80);
    const term = documentStub.getElementById('terminal');
    term.__dispatch('keydown', { key: 'a' });
    await sleep(30);
    term.__dispatch('keydown', { key: 'b' });
    await sleep(30);
    term.__dispatch('keydown', { key: 'Enter' });
    const res = await runP;
    check('0Ah stored length 2', res.len === 2, 'len=' + res.len);
    check('0Ah stored "ab"', res.b0 === 97 && res.b1 === 98, 'b0=' + res.b0 + ' b1=' + res.b1);
    check('0Ah stored CR terminator', res.term === 13, 'term=' + res.term);
    check('0Ah echoed typed line', res.out.indexOf('ab') !== -1, JSON.stringify(res.out));
  }

  // --- Test 12: typewriter queues output and drains it in order ---
  {
    const res = await vm.runInContext(`(async()=>{
      termClear();
      if(termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
      termWrite('hi');
      const queued=termQueue.length;
      const beforePaint=termBuffer;
      termPumpTick();
      const afterOne=termBuffer;
      while(termQueue.length) termPumpTick();
      if(termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
      return {queued, beforePaint, afterOne, final:termBuffer};
    })()`, sandbox);
    check('typewriter queues instead of instant paint', res.queued === 2 && res.beforePaint === '', JSON.stringify(res));
    check('typewriter reveals one char per tick', res.afterOne === 'h', JSON.stringify(res));
    check('typewriter drains in order', res.final === 'hi', JSON.stringify(res));
  }

  // --- Test 13: backspace cancels queued chars; catch-up flushes floods ---
  {
    const res = await vm.runInContext(`(async()=>{
      termClear();
      if(termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
      termWrite('ab');
      termWrite('\b');
      const afterBS=termQueue.length;
      while(termQueue.length) termPumpTick();
      const bsResult=termBuffer;
      termClear();
      if(termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
      let big='';
      for(let i=0;i<300;i++) big+='x';
      termWrite(big);
      const floodLen=termQueue.length;
      termPumpTick();
      const floodLeft=termQueue.length;
      const floodShown=termBuffer.length;
      if(termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
      termClear();
      return {afterBS, bsResult, floodLen, floodLeft, floodShown};
    })()`, sandbox);
    check('backspace cancels unrevealed char', res.afterBS === 1 && res.bsResult === 'a', JSON.stringify(res));
    check('flood (>240) queued whole', res.floodLen === 300, 'len=' + res.floodLen);
    check('flood drains instantly (catch-up)', res.floodLeft === 0 && res.floodShown === 300, JSON.stringify({ left: res.floodLeft, shown: res.floodShown }));
  }

  // --- Test 14: reduced-motion path paints instantly ---
  {
    const res = await vm.runInContext(`(async()=>{
      termClear();
      if(termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
      termTypewriterOn=false;
      termWrite('ab');
      const buf=termBuffer, qlen=termQueue.length;
      termTypewriterOn=true;
      termClear();
      return {buf, qlen};
    })()`, sandbox);
    check('reduced-motion paints synchronously', res.buf === 'ab' && res.qlen === 0, JSON.stringify(res));
  }

  // --- Test 15: waiting caption stays short (prompt text lives on screen) ---
  {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const res = await vm.runInContext(`(async()=>{
      const cap=document.getElementById('terminal-caption');
      const p=getInput('Select currency to convert: 1. US Dollar 2. AU Dollar Enter choice:');
      const shown=cap.textContent;
      const term=document.getElementById('terminal');
      term.__dispatch('keydown',{key:'Enter'});
      await p;
      await new Promise(function(r){setTimeout(r,450);});
      return {shown, restored:cap.textContent, waitingGone:!term.classList.contains('term-waiting')};
    })()`, sandbox);
    await sleep(0);
    check('caption never echoes prompt text', res.shown.indexOf('US Dollar') === -1, JSON.stringify(res.shown));
    check('caption shows waiting hint', /waiting for input/.test(res.shown), JSON.stringify(res.shown));
    check('caption restored after idle', res.restored === '▶ Program Output', JSON.stringify(res.restored));
    check('waiting style cleared after idle', res.waitingGone === true);
  }

  // --- Test 16: AF flag tracked and displayed (ADD 0Fh+01h sets AF) ---
  {
    const res = await vm.runInContext(`(async()=>{
      assemble('mov ax, 0Fh\\nadd al, 01h\\nHLT');
      regs.IP=0x100; let g=0;
      while(!halted && g++<50){
        const inst=instructions.find(function(x){return x.addr===regs.IP;});
        if(!inst){halted=true;break;}
        regs.IP=(regs.IP+1)&0xFFFF;
        await execOne(inst);
      }
      updateUI([]);
      return {AF:flags.AF, shown:document.getElementById('fv-AF').textContent};
    })()`, sandbox);
    check('AF set by nibble carry', res.AF === 1, 'AF=' + res.AF);
    check('AF rendered to flag panel', String(res.shown) === '1', JSON.stringify(res.shown));
  }

  // --- Test 17: collapsible side rails toggle + persist ---
  {
    const res = await vm.runInContext(`(async()=>{
      const layout=document.getElementById('emuLayout');
      const left=document.getElementById('toggle-left');
      const beforeL=layout.classList.contains('hide-left');
      toggleEmuPanel('left');
      const afterL=layout.classList.contains('hide-left');
      const persisted=JSON.parse(localStorage.getItem('emulatorPanelState')||'{}');
      const aria=left.getAttribute('aria-pressed');
      toggleEmuPanel('left');
      const back=layout.classList.contains('hide-left');
      toggleEmuPanel('right');
      const rightOn=document.getElementById('emuLayout').classList.contains('hide-right');
      toggleEmuPanel('right');
      const rightOff=document.getElementById('emuLayout').classList.contains('hide-right');
      return {beforeL, afterL, persisted, aria, back, rightOn, rightOff};
    })()`, sandbox);
    check('left rail starts expanded', res.beforeL === false);
    check('left rail collapses on toggle', res.afterL === true);
    check('collapse persists to storage', res.persisted && res.persisted.hideLeft === true, JSON.stringify(res.persisted));
    check('toggle button exposes state', res.aria === 'false', JSON.stringify(res.aria));
    check('left rail re-expands on second toggle', res.back === false);
    check('right rail toggles both ways', res.rightOn === true && res.rightOff === false);
  }

  // --- Test 18: output auto-reveals on phones, ignored on desktop ---
  {
    const term = documentStub.getElementById('terminal');
    term._scrolledIntoView = false;
    sandbox.window.matchMedia = () => ({ matches: true });
    vm.runInContext('revealEmuOutput()', sandbox);
    const phoneHit = term._scrolledIntoView === true;
    term._scrolledIntoView = false;
    sandbox.window.matchMedia = () => ({ matches: false });
    vm.runInContext('revealEmuOutput()', sandbox);
    const deskMiss = term._scrolledIntoView !== true;
    delete sandbox.window.matchMedia;
    check('output reveals on phones', phoneHit === true);
    check('output left alone on desktop', deskMiss === true);
  }

  // --- Test 18b: mobile view switching state ---
  {
    const res = await vm.runInContext(`(async()=>{
      setEmuMobileView('cpu');
      const a=document.body.dataset.mview;
      setEmuMobileView('side');
      const b=document.body.dataset.mview;
      setEmuMobileView('bogus');
      const c=document.body.dataset.mview;
      let stored=null;
      try{stored=localStorage.getItem('emulatorMobileView');}catch(e){}
      setEmuMobileView('code');
      return {a, b, c, stored};
    })()`, sandbox);
    check('view switches to cpu', res.a === 'cpu', JSON.stringify(res.a));
    check('view switches to side', res.b === 'side', JSON.stringify(res.b));
    check('invalid view falls back to code', res.c === 'code', JSON.stringify(res.c));
    check('view persists to storage', res.stored === 'code', JSON.stringify(res.stored));
  }

  // --- Test 19: output tabs switch panes exclusively (Output/Log only) ---
  {
    const res = await vm.runInContext(`(async()=>{
      switchOutTab('log');
      const lShown=document.getElementById('out-log').hasAttribute('hidden')===false;
      const oHidden=document.getElementById('out-output').hasAttribute('hidden')===true;
      switchOutTab('output');
      const oBack=document.getElementById('out-output').hasAttribute('hidden')===false;
      const lHidden=document.getElementById('out-log').hasAttribute('hidden')===true;
      switchOutTab('bogus');
      const oDefault=document.getElementById('out-output').hasAttribute('hidden')===false;
      return {lShown, oHidden, lHidden, oBack, oDefault};
    })()`, sandbox);
    check('log tab shows log pane only', res.lShown === true && res.oHidden === true, JSON.stringify(res));
    check('output tab restores', res.oBack === true && res.lHidden === true);
    check('unknown tab falls back to output', res.oDefault === true);
  }

  // --- Test 20: video touch renders inline in Output (no tab switch) ---
  {
    const res = await vm.runInContext(`(async()=>{
      vgaTouched=false;
      renderVgaScreen();
      const wrapHidden=document.getElementById('vga-wrap').style.display==='none';
      mem[0xB8000]=88; mem[0xB8001]=15; vgaTouched=true;
      renderVgaScreen();
      const wrapShown=document.getElementById('vga-wrap').style.display!=='none';
      const html=document.getElementById('vga-screen').innerHTML;
      vgaTouched=false; mem[0xB8000]=0; mem[0xB8001]=0;
      renderVgaScreen();
      const wrapGone=document.getElementById('vga-wrap').style.display==='none';
      return {wrapHidden, wrapShown, wrapGone, hasX:html.indexOf('X')!==-1};
    })()`, sandbox);
    check('screen block hidden with no video writes', res.wrapHidden === true);
    check('first touch renders screen inline', res.wrapShown === true);
    check('rendered cell shows written char', res.hasX === true);
    check('screen block hides again when cleared', res.wrapGone === true);
  }

  // --- Test 21: machine-state pill lifecycle ---
  {
    const res = await vm.runInContext(`(async()=>{
      const pill=()=>document.getElementById('mach-state');
      setMachState('running');
      const run={t:pill().textContent, s:pill().dataset.state};
      getInput('test prompt');
      const waiting=pill().textContent;
      const term=document.getElementById('terminal');
      term.__dispatch('keydown',{key:'a'});
      const restored=pill().textContent;
      setMachState('halted');
      const halted=pill().textContent;
      setMachState('error');
      const err=pill().textContent;
      setMachState('ready');
      await new Promise(function(r){setTimeout(r,450);});
      return {run, waiting, restored, halted, err};
    })()`, sandbox);
    check('running paints RUNNING', res.run.t === 'RUNNING' && res.run.s === 'running', JSON.stringify(res.run));
    check('input wait paints WAITING', res.waiting === 'WAITING', JSON.stringify(res.waiting));
    check('resolve restores base state', res.restored === 'RUNNING', JSON.stringify(res.restored));
    check('halted and error paint', res.halted === 'HALTED' && res.err === 'ERROR', JSON.stringify({ halted: res.halted, err: res.err }));
  }

  // --- Test 22: autoplay starts and stops ---
  {
    const res = await vm.runInContext(`(async()=>{
      halted=false;
      togglePlay();
      const started=(typeof playTimer!=='undefined'&&playTimer!==null);
      const btn=document.getElementById('btn-play').innerHTML;
      togglePlay();
      const stopped=(typeof playTimer==='undefined'||playTimer===null);
      return {started, btn, stopped};
    })()`, sandbox);
    check('play starts timer', res.started === true);
    check('play button shows Pause', /Pause/.test(res.btn), JSON.stringify(res.btn));
    check('play toggles off', res.stopped === true);
  }

  // --- Test 23: autoplay halts at program end (via real stepOnce) ---
  {
    const res = await vm.runInContext(`(async()=>{
      getEditorValue=function(){return 'MOV AX, 1\\nHLT';};
      halted=false; stepCount=0;
      togglePlay();
      let g=0;
      while(isPlaying()&&g++<400){ await new Promise(function(r){setTimeout(r,25);}); }
      const steps=stepCount;
      try{delete globalThis.getEditorValue;}catch(e){}
      return {playing:isPlaying(), steps};
    })()`, sandbox);
    check('autoplay stops at HLT', res.playing === false, 'playing=' + res.playing);
    check('autoplay executed steps', res.steps === 2, 'steps=' + res.steps);
  }

  // --- Test 24: time travel back and forward with input replay ---
  {
    const res = await vm.runInContext(`(async()=>{
      let dialogs=0;
      getInput=function(){dialogs++;return Promise.resolve('Q');};
      termTypewriterOn=false;
      assemble('mov ah, 01h\\nint 21h\\nmov bl, al\\nmov ax, 5\\nadd ax, 3\\nHLT');
      regs.IP=0x100; let g=0;
      while(!halted && g++<5000){
        const inst=instructions.find(function(x){return x.addr===regs.IP;});
        if(!inst){halted=true;break;}
        regs.IP=(regs.IP+1)&0xFFFF;
        const before=Object.assign({},regs), beforeFlags=Object.assign({},flags);
        const r=await execOne(inst);
        addStepEntry(inst,getChangedRegs(before),before,Object.assign({},regs),getChangedFlags(beforeFlags),beforeFlags,Object.assign({},flags),r.output||'');
        stepCount++;
      }
      if(halted&&haltStep===null)haltStep=stepCount;
      const afterRun={AX:regs.AX,BL:regs.BX,steps:stepCount,logLen:inputLog.length,dlg:dialogs,max:maxStep,recs:stepRecords.length};
      getInput=__realGetInput;
      await gotoStep(2);
      const back={AX:regs.AX,BL:regs.BX,steps:stepCount,dlg:dialogs,logLen:inputLog.length,term:termBuffer};
      await gotoStep(0);
      const zero={AX:regs.AX,steps:stepCount,term:termBuffer};
      const inst0=instructions.find(function(x){return x.addr===regs.IP;});
      regs.IP=(regs.IP+1)&0xFFFF;
      const b0=Object.assign({},regs), bf0=Object.assign({},flags);
      const r0=await execOne(inst0);
      addStepEntry(inst0,getChangedRegs(b0),b0,Object.assign({},regs),getChangedFlags(bf0),bf0,Object.assign({},flags),r0.output||'');
      stepCount++;
      const fwd={AX:regs.AX,steps:stepCount};
      termTypewriterOn=true;
      return {afterRun, back, zero, fwd};
    })()`, sandbox);
    check('run recorded input + records', res.afterRun.logLen === 1 && res.afterRun.recs === 6 && res.afterRun.max === 6, JSON.stringify({ logLen: res.afterRun.logLen, recs: res.afterRun.recs, max: res.afterRun.max }));
    check('goto(2) restores mid-state', res.back.AX === 0x151 && res.back.BL === 0 && res.back.steps === 2, JSON.stringify(res.back));
    check('goto uses cache (no new dialogs)', res.back.dlg === 1, 'dialogs=' + res.back.dlg);
    check('goto(2) rebuilt terminal output', res.back.term === 'Q', JSON.stringify(res.back.term));
    check('goto(0) zeroes state', res.zero.AX === 0 && res.zero.steps === 0, JSON.stringify(res.zero));
    check('live step after goto works', res.fwd.AX === 0x100 && res.fwd.steps === 1, JSON.stringify(res.fwd));
  }

  // --- Test 25: step explanations render in the Steps tab; tutor is chat-only ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      clearTutorChat();
      const local=localStepExplain({raw:'PUSH AX'},[]);
      const rec={idx:1,inst:{raw:'PUSH AX',srcLine:0},changedRegs:['AX'],beforeRegs:{AX:0},afterRegs:{AX:5},changedFlags:[],beforeFlags:{},afterFlags:{}};
      const d=renderStepRecord(rec);
      const html=d.innerHTML;
      const noStepBubble=(typeof addTutorStepBubble==='undefined');
      refreshTutorKeyState();
      const inputDisabled=document.getElementById('tutor-input').disabled===true;
      const storedKey=localStorage.getItem('8086_wkey');
      return {what:local.what,
        inSteps:html.indexOf('step-explain')!==-1 && html.indexOf('Pushes a word onto the stack')!==-1,
        hasTrace:html.indexOf('chip')!==-1,
        noStepBubble, inputDisabled, storedKey};
    })()`, sandbox);
    check('local PUSH explanation content', /stack/i.test(res.what), JSON.stringify(res.what));
    check('step explanation renders in the Steps tab entry', res.inSteps === true, JSON.stringify(res));
    check('step entry keeps register trace chips', res.hasTrace === true);
    check('tutor no longer gets step-note bubbles', res.noStepBubble === true);
    // The provider key now lives on the server (POST /api/tutor), so there is no
    // per-browser key to gate the chat input on — it must stay enabled, and the
    // client must never have to store key material to use the tutor.
    check('chat input enabled with no browser-side key', res.inputDisabled === false && res.storedKey === null, JSON.stringify(res));
  }

  // --- Test 26: chat with key renders user bubble + AI reply ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      const input=document.getElementById('tutor-input');
      input.disabled=false;input.value='What is happening right now?';
      // /api/tutor replies {success:true, reply:<text>}. Provider-specific
      // shapes (and the provider key itself) never reach the browser.
      const replyText=JSON.stringify({what:'AI says hi',why:'Because AI.',tip:'Tip!'});
      const replyBody=JSON.stringify({success:true,reply:replyText});
      const replyObj={success:true,reply:replyText};
      let sentBody=null;
      fetch=function(url,opts){sentBody=JSON.parse(opts.body);return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve(replyBody);},json:function(){return Promise.resolve(replyObj);}});};
      getEditorValue=function(){return 'MOV AX, 1';};
      assemble('MOV AX, 1');regs.IP=0x100;
      const ctx=buildTutorContext();
      await sendTutorMessage();
      const threadEl=document.getElementById('tutor-thread');
      const html=threadEl.children.map(function(c){return c.innerHTML||'';}).join('');
      fetch=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {asked:html.indexOf('What is happening')!==-1, filled:html.indexOf('AI says hi')!==-1,
        marked:ctx.indexOf('--> MOV AX, 1')!==-1, anchored:ctx.indexOf('Copies data from source to destination')!==-1,
        grounded:sentBody?sentBody.userMsg.indexOf('Machine context:')!==-1:false};
    })()`, sandbox);
    check('chat renders user question', res.asked === true);
    check('AI reply fills chat thread', res.filled === true);
    check('tutor context marks the current line', res.marked === true);
    check('tutor context anchors the local step analysis', res.anchored === true);
    check('state question sends the live machine context', res.grounded === true);
  }

  // --- Test 26b: identical question is served from the reply cache ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      let calls=0;
      const replyBody2=JSON.stringify({success:true,reply:'cached answer'});
      fetch=function(){calls++;return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve(replyBody2);},json:function(){return Promise.resolve({success:true,reply:'cached answer'});}});};
      getEditorValue=function(){return 'MOV AX, 1';};
      await sendTutorMessage('What is the AX register?');
      const first=calls;
      tutorHistory.length=0;
      await sendTutorMessage('What is the AX register?');
      const second=calls;
      fetch=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {first, second};
    })()`, sandbox);
    check('first question hits the endpoint', res.first === 1, 'calls='+res.first);
    check('identical question served from cache', res.second === 1, 'calls='+res.second);
  }

  // --- Test 26c: greetings reply locally without hitting the AI endpoint ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      let calls=0;
      fetch=function(){calls++;return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve('{"success":true,"reply":"should never be called"}');},json:function(){return Promise.resolve({success:true,reply:'should never be called'});}});};
      await sendTutorMessage('hi');
      const tEl=document.getElementById('tutor-thread');
      const html=tEl.children.map(function(c){return c.innerHTML||'';}).join('');
      fetch=undefined;
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {calls, greeted:html.indexOf('Hello!')!==-1, thinking:html.toLowerCase().indexOf('thinking')!==-1};
    })()`, sandbox);
    check('greeting does not hit the AI endpoint', res.calls === 0, 'calls='+res.calls);
    check('greeting renders a local welcome', res.greeted === true);
    check('greeting never shows a spinner', res.thinking === false);
  }

  // --- Test 26d: general concept questions skip the machine-context block ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      let capturedBody=null;
      fetch=function(url,opts){capturedBody=JSON.parse(opts.body);return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve('{"success":true,"reply":"sure!"}');},json:function(){return Promise.resolve({success:true,reply:'sure!'});}});};
      await sendTutorMessage('What does the MOV instruction do?');
      fetch=undefined;
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {hasContext:capturedBody?capturedBody.userMsg.indexOf('Machine context:')!==-1:null,
        asked:capturedBody?capturedBody.userMsg.indexOf('MOV instruction')!==-1:false};
    })()`, sandbox);
    check('general question omits machine context', res.hasContext === false, JSON.stringify(res));
    check('general question still reaches the AI', res.asked === true);
  }

  // --- Test 26e: current-step context names the last EXECUTED instruction,
  // not the next one that regs.IP has already advanced to ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      const src='MOV AX, 5\\nMOV BX, 7\\nHLT';
      getEditorValue=function(){return src;};
      assemble(src);regs.IP=0x100;
      stepRecords=[];halted=false;totalExecuted=0;maxStep=0;
      const i0=instructions.find(function(x){return x.addr===regs.IP;});
      regs.IP=(regs.IP+1)&0xFFFF;
      const b0=Object.assign({},regs),bf0=Object.assign({},flags);
      await execOne(i0);
      pushStepRecord({inst:{raw:i0.raw,srcLine:i0.srcLine,addr:i0.addr},
        changedRegs:getChangedRegs(b0),beforeRegs:b0,afterRegs:Object.assign({},regs),
        changedFlags:getChangedFlags(bf0),beforeFlags:bf0,afterFlags:Object.assign({},flags),output:''});
      const ctx=buildTutorContext();
      try{delete globalThis.getEditorValue;}catch(e){}
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {last:ctx.indexOf('Current step (last executed): MOV AX, 5')!==-1,
        next:ctx.indexOf('Next up: MOV BX, 7')!==-1,
        marksFirst:ctx.indexOf('--> MOV AX, 5')!==-1,
        notSecond:ctx.indexOf('--> MOV BX, 7')===-1,
        ax:ctx.indexOf('AX=0005')!==-1};
    })()`, sandbox);
    check('context names the last executed step', res.last === true, JSON.stringify(res));
    check('context lists the next instruction separately', res.next === true);
    check('context marks the executed line, not the next one', res.marksFirst === true && res.notSecond === true);
    check('context shows the executed step result', res.ax === true);
  }

  // --- Test 27: playback speed cycles 1x/2x/4x and persists ---
  {
    const res = await vm.runInContext(`(async()=>{
      playSpeedIdx=1;
      const labels=[];
      cyclePlaySpeed(); labels.push(document.getElementById('btn-speed').textContent);
      const idx1=playSpeedIdx;
      cyclePlaySpeed(); labels.push(document.getElementById('btn-speed').textContent);
      const idx2=playSpeedIdx;
      cyclePlaySpeed(); labels.push(document.getElementById('btn-speed').textContent);
      const idx3=playSpeedIdx;
      let stored=null;
      try{stored=localStorage.getItem('emulatorPlaySpeed');}catch(e){}
      const delays=PLAY_SPEEDS.map(function(s){return s.ms;});
      return {labels, idx1, idx2, idx3, stored, delays,
        faster: PLAY_SPEEDS[1].ms < 350 && PLAY_SPEEDS[2].ms < PLAY_SPEEDS[1].ms};
    })()`, sandbox);
    check('speed cycles 2x→4x→1x with labels', res.idx1 === 2 && res.idx2 === 0 && res.idx3 === 1 && res.labels.join(',') === '4×,1×,2×', JSON.stringify(res));
    check('speed persists', res.stored === '1', JSON.stringify(res.stored));
    check('top speed is fast (<150ms)', res.faster === true && res.delays[2] <= 100, JSON.stringify(res.delays));
  }

  // --- Test 28: autoplay never opens the floating AI Tutor or yanks side tabs ---
  {
    const res = await vm.runInContext(`(async()=>{
      getEditorValue=function(){return 'MOV AX, 1\\nHLT';};
      halted=false; stepCount=0;
      const panel=document.getElementById('tutor-panel');
      const fab=document.getElementById('fab-tutor');
      panel.classList.remove('open');panel.setAttribute('aria-hidden','true');fab.setAttribute('aria-expanded','false');
      document.getElementById('tab-steps').style.display='';
      togglePlay();
      playStepping=true;
      try{await stepOnce({scroll:false});}finally{playStepping=false;}
      const tutorStillClosed=!panel.classList.contains('open') && panel.getAttribute('aria-hidden')==='true';
      const fabStillHidden=fab.getAttribute('aria-expanded')==='false';
      const stepsStillShown=document.getElementById('tab-steps').style.display==='';
      stopPlayback();
      try{delete globalThis.getEditorValue;}catch(e){}
      return {tutorStillClosed, fabStillHidden, stepsStillShown};
    })()`, sandbox);
    check('autoplay leaves the AI Tutor closed', res.tutorStillClosed === true && res.stepsStillShown === true && res.fabStillHidden === true, JSON.stringify(res));
  }

  // --- Test 28b: floating AI Tutor panel toggles open/closed ---
  {
    const res = await vm.runInContext(`(()=>{
      const panel=document.getElementById('tutor-panel');
      const fab=document.getElementById('fab-tutor');
      fab.setAttribute('aria-expanded','false');
      panel.setAttribute('aria-hidden','true');panel.classList.remove('open');
      toggleTutorPanel();
      const opened=panel.classList.contains('open') && panel.getAttribute('aria-hidden')==='false' && fab.getAttribute('aria-expanded')==='true';
      toggleTutorPanel(false);
      const closed=!panel.classList.contains('open') && panel.getAttribute('aria-hidden')==='true' && fab.getAttribute('aria-expanded')==='false';
      toggleTutorPanel(true);
      const reopen=panel.classList.contains('open');
      toggleTutorPanel(false);
      return {opened, closed, reopen};
    })()`, sandbox);
    check('tutor panel opens via FAB', res.opened === true, JSON.stringify(res));
    check('tutor panel closes via close button', res.closed === true, JSON.stringify(res));
    check('tutor panel reopens via force-open', res.reopen === true, JSON.stringify(res));
  }

  // --- Test 28c: floating Examples panel toggles and is exclusive with the Tutor ---
  {
    const res = await vm.runInContext(`(()=>{
      const ex=document.getElementById('examples-panel');
      const tu=document.getElementById('tutor-panel');
      const btn=document.getElementById('toggle-examples');
      ex.classList.remove('open');ex.setAttribute('aria-hidden','true');
      btn.setAttribute('aria-expanded','false');
      toggleTutorPanel(true); // open the tutor first
      toggleExamplesPanel();  // should open Examples AND close the Tutor
      const opened=ex.classList.contains('open') && ex.getAttribute('aria-hidden')==='false' && btn.getAttribute('aria-expanded')==='true';
      const tutorClosed=!tu.classList.contains('open') && tu.getAttribute('aria-hidden')==='true';
      toggleExamplesPanel(false);
      const closed=!ex.classList.contains('open') && ex.getAttribute('aria-hidden')==='true' && btn.getAttribute('aria-expanded')==='false';
      toggleTutorPanel(false);
      return {opened, tutorClosed, closed};
    })()`, sandbox);
    check('examples panel opens via book icon', res.opened === true, JSON.stringify(res));
    check('opening examples closes the tutor panel', res.tutorClosed === true);
    check('examples panel closes again', res.closed === true);
  }


  // --- Test 27: explain-JSON repairs (fences, single quotes, bare keys, trailing prose) ---
  {
    const res = await vm.runInContext(`(async()=>{
      const cases = {
        clean: '{"what":"a","why":"b","tip":"c"}',
        fenced: '\`\`\`json\\n{"what":"a","why":"b"}\\n\`\`\`',
        single: "{'what':'a','why':'b'}",
        singleApos: "{'what':\\"don't stop\\",'why':'b'}",
        bare: '{what:"a",why:"b"}',
        trailingComma: '{"what":"a","why":"b",}',
        trailingProse: '{"what":"a"} hope this helps {AX: 5}',
        garbage: 'no json here at all'
      };
      const out = {};
      for (const k of Object.keys(cases)) {
        try { out[k] = tryParseExplainJson(cases[k]); }
        catch (e) { out[k] = 'THREW:' + e.message; }
      }
      return out;
    })()`, sandbox);
    check('clean JSON parses', res.clean && res.clean.what === 'a', JSON.stringify(res.clean));
    check('fenced JSON parses', res.fenced && res.fenced.what === 'a', JSON.stringify(res.fenced));
    check('single-quoted parses', res.single && res.single.what === 'a', JSON.stringify(res.single));
    check('apostrophe inside single quotes survives', res.singleApos && res.singleApos.what === "don't stop", JSON.stringify(res.singleApos));
    check('bare keys parse', res.bare && res.bare.what === 'a', JSON.stringify(res.bare));
    check('trailing comma parses', res.trailingComma && res.trailingComma.what === 'a', JSON.stringify(res.trailingComma));
    check('trailing prose ignored', res.trailingProse && res.trailingProse.what === 'a', JSON.stringify(res.trailingProse));
    check('garbage returns null', res.garbage === null, JSON.stringify(res.garbage));
  }

  // --- Test 28: non-JSON AI reply still renders as readable chat prose ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      const replyBody3=JSON.stringify({success:true,reply:'not json at all'});
      fetch=function(){return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve(replyBody3);},json:function(){return Promise.resolve({success:true,reply:'not json at all'});}});};
      getEditorValue=function(){return 'MOV AX, 1';};
      await sendTutorMessage('Explain this step.');
      const threadEl2=document.getElementById('tutor-thread');
      const html=threadEl2.children.map(function(c){return c.innerHTML||'';}).join('');
      fetch=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {html};
    })()`, sandbox);
        check('prose AI reply renders in chat', res.html.indexOf('not json at all') !== -1, JSON.stringify(res.html.slice(0, 160)));
    check('user question bubble present', res.html.indexOf('Explain this step.') !== -1);
  }

  // --- Test 33: explain-step button on a step entry opens tutor + asks about that step ---
{
    const src33 = `(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      const panel=document.getElementById('tutor-panel');
      panel.classList.remove('open');
      toggleTutorPanel(true);
      const replyText=JSON.stringify({what:'Copies data','why':'Source to dest','tip':'Does not affect flags'});
      const replyBody=JSON.stringify({success:true,reply:replyText});
      let sentUserMsg='__NOT_SENT__';
      fetch=function(url,opts){
        sentUserMsg=JSON.parse(opts.body).userMsg;
        return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve(replyBody);},json:function(){return Promise.resolve(JSON.parse(replyBody));}});
      };
      getEditorValue=function(){return 'MOV AX, 1'};
      assemble('MOV AX, 1');regs.IP=0x100;
      const input=document.getElementById('tutor-input');
      input.disabled=false;
      const rec={idx:2,inst:{raw:'MOV AX, 1',srcLine:0},changedRegs:['AX'],beforeRegs:{AX:0},afterRegs:{AX:1},changedFlags:[],beforeFlags:{},afterFlags:{}};
            stepRecords=[null,null,rec];
      const d=renderStepRecord(rec);
      const hasExplainBtn=d.innerHTML.indexOf('step-explain-btn')!==-1;
      await explainStepRecord(2);
      const threadEl=document.getElementById('tutor-thread');
      const html=threadEl.children.map(function(c){return c.innerHTML||''}).join('');
      fetch=undefined;
      delete globalThis.getEditorValue;
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {openedPanel:panel.classList.contains('open'), hasExplainBtn, userMsg:sentUserMsg, userBubble:html.indexOf('Explain this specific instruction')!==-1, replyBubble:html.indexOf('Copies data')!==-1};
    })()`;
    const res = await vm.runInContext(src33, sandbox);
    check('explain-step button is present on each step entry', res.hasExplainBtn === true, JSON.stringify(res));
    check('explain-step opens the tutor panel', res.openedPanel === true, JSON.stringify(res));
    check('explain-step sends the right instruction to the tutor', typeof res.userMsg === 'string' && res.userMsg.indexOf('MOV AX, 1') !== -1, JSON.stringify(res.userMsg));
    check('explain-step shows the user question in the chat', res.userBubble === true, JSON.stringify(res));
    check('explain-step shows the AI reply in the chat', res.replyBubble === true, JSON.stringify(res));
  }



  // --- Test 29: malformed full-program reply falls back to local analysis ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      fetch=function(){return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve('{"success":true,"reply":"just some prose, no json"}');},json:function(){return Promise.resolve({success:true,reply:'just some prose, no json'});}});};
      getEditorValue=function(){return 'MOV AX, 1\\nADD AX, 2\\nHLT';};
      await tutorProgramExplain();
      const threadEl3=document.getElementById('tutor-thread');
      const html=threadEl3.children.map(function(c){return c.innerHTML||'';}).join('');
      fetch=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {html};
    })()`, sandbox);
    check('full fallback renders analysis', res.html.indexOf('8086 program analysis') !== -1 || res.html.indexOf('Primary instructions used') !== -1 || res.html.indexOf('Instructions used') !== -1 || res.html.indexOf('The run completed') !== -1, JSON.stringify(res.html.slice(0, 160)));
    check('full fallback notes malformed AI', res.html.indexOf('malformed') !== -1);
    check('no scary JSON error shown', res.html.indexOf('double-quoted property') === -1);
  }

  // --- Test 29b: fallback is grounded in actual run data when a run exists ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      fetch=function(){return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve('{"success":true,"reply":"nope"}');},json:function(){return Promise.resolve({success:true,reply:'nope'});}});};
      getEditorValue=function(){return 'MOV AX, 5\\nADD AX, 3\\nHLT';};
      const f0={ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0};
      const mk=(raw,srcLine,before,after,chg)=>({inst:{raw:raw,srcLine:srcLine},changedRegs:chg,beforeRegs:before,afterRegs:after,changedFlags:[],beforeFlags:f0,afterFlags:f0,output:''});
      // Sparse array on purpose: null slots must be tolerated. totalExecuted
      // drives the true step count now that records are capped.
      stepRecords=[null,mk('MOV AX, 5',0,{AX:0,IP:0},{AX:5,IP:1},['AX','IP']),mk('ADD AX, 3',1,{AX:5,IP:1},{AX:8,IP:2},['AX','IP']),mk('HLT',2,{AX:8,IP:2},{AX:8,IP:3},['IP'])];
      totalExecuted=3;
      await tutorProgramExplain();
      const threadEl5=document.getElementById('tutor-thread');
      const html=threadEl5.children.map(function(c){return c.innerHTML||'';}).join('');
      fetch=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {html};
    })()`, sandbox);
    check('run-grounded fallback reports the run', res.html.indexOf('The run completed') !== -1, JSON.stringify(res.html.slice(0, 200)));
    check('run-grounded fallback shows real values', res.html.indexOf('0008h') !== -1 && res.html.indexOf('0005h') !== -1, JSON.stringify(res.html.slice(0, 200)));
    check('run-grounded fallback notes the halt', res.html.indexOf('It ended by halting with') !== -1);
    check('run-grounded fallback has no inventory lead', res.html.indexOf('executable instruction') === -1);
  }

  // --- Test 30: non-JSON endpoint body is diagnosed, not cryptic ---
  {
    const res = await vm.runInContext(`(async()=>{
      const out={};
      try{
        await readAiEnvelope({text:function(){return Promise.resolve('<html><body>404</body></html>');}});
        out.htmlOk=false;
      }catch(e){ out.htmlOk=/did not return JSON/.test(e.message||'') && /<html>/.test(e.message||''); }
      try{
        const good=await readAiEnvelope({text:function(){return Promise.resolve('{"result":{"what":"x"}}');}});
        out.jsonOk=good && good.data && good.data.result && good.data.result.what==='x';
      }catch(e){ out.jsonOk=false; }
      return out;
    })()`, sandbox);
    check('HTML body diagnosed as endpoint issue', res.htmlOk === true, JSON.stringify(res));
    check('valid envelope still parses', res.jsonOk === true);
  }

  // --- Test 31: fallback carries the raw reply for diagnosis ---
  {
    const res = await vm.runInContext(`(async()=>{
      try{localStorage.setItem('8086_wkey','test-key');}catch(e){}
      clearTutorCache();clearTutorChat();
      const replyBody4=JSON.stringify({success:true,reply:'{oops {{{ not json'});
      fetch=function(){return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve(replyBody4);},json:function(){return Promise.resolve({success:true,reply:'{oops {{{ not json'});}});};
      getEditorValue=function(){return 'MOV AX, 1';};
      await tutorProgramExplain();
      const threadEl4=document.getElementById('tutor-thread');
      const html=threadEl4.children.map(function(c){return c.innerHTML||'';}).join('');
      fetch=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      try{localStorage.removeItem('8086_wkey');}catch(e){}
      return {hasDetails:html.indexOf('explain-raw')!==-1, hasRaw:html.indexOf('oops')!==-1};
    })()`, sandbox);
    check('fallback shows raw-reply viewer', res.hasDetails === true);
    check('raw reply text included', res.hasRaw === true);
  }

  // --- Test 32: emu8086 example files run verbatim (name header, # directives, INT 16h) ---
  {
    const res = await vm.runInContext(`(async()=>{
      // The classic emu8086 "hi-world" structure: name header, # directive,
      // VGA memory writes, a color loop, INT 16h key wait, then ret.
      const src=['name "hi-world"','#make_COM#','','org 100h','','mov ax, 0b800h','mov ds, ax','',"mov [02h], 'H'","mov [04h], 'e'",'','mov cx, 2','mov di, 03h','c:  mov [di], 11101100b','    add di, 2','    loop c','','mov ah, 0','int 16h','','ret'].join('\\n');
      let err=null;
      try{assemble(src);}catch(e){err=e.message;}
      getInput=function(){return 'x';};
      halted=false;
      let steps=0,runErr=null;
      try{
        while(!halted&&steps<200){
          const inst=instAtIP();
          if(!inst){halted=true;break;}
          regs.IP=u16(regs.IP+1);
          await execOne(inst);
          steps++;
        }
      }catch(e2){runErr=e2.message;}
      getInput=undefined;
      const base=segLinear('DS',0);
      const h=rd8(base+2), eChar=rd8(base+4), attr1=rd8(base+3), attr2=rd8(base+5), al=regs.AX&0xFF;
      return {err,runErr,h,eChar,attr1,attr2,al,steps,halted};
    })()`, sandbox);
    check('emu8086 name/# header lines are skipped', res.err === null, JSON.stringify(res));
    check('emu8086 hi-world writes chars to VGA memory', res.h === 72 && res.eChar === 101, JSON.stringify(res));
    check('emu8086 color loop writes attributes', res.attr1 === 0xEC && res.attr2 === 0xEC, JSON.stringify(res));
    check('INT 16h waits for a key and returns it in AL', res.al === 120, JSON.stringify(res));
    check('emu8086 hi-world halts cleanly at ret', res.halted === true && res.runErr === null, JSON.stringify(res));
  }

  // --- Test 33: editor linter is quote-aware (mov [0ch], ',' is 2 operands) ---
  {
    const html = fs.readFileSync(path.join(ROOT, 'emulator.html'), 'utf8');
    const grab = (name) => {
      const start = html.indexOf('function ' + name);
      let i = html.indexOf('{', start), depth = 0, end = -1;
      for (let j = i; j < html.length; j++) {
        if (html[j] === '{') depth++;
        else if (html[j] === '}') { depth--; if (depth === 0) { end = j + 1; break; } }
      }
      return html.slice(start, end);
    };
    const validate = vm.runInContext('(function(){' + grab('validateAssemblySyntax') + '\n' + grab('mergeRuleBasedEditorIssues') + '\nreturn validateAssemblySyntax;})()', sandbox);
    const errsComma = validate("mov [0ch], ','");
    const errsMissing = validate('mov ax');
    const errsValid = validate('mov ax, 5');
    check('linter accepts char literal containing a comma', errsComma.filter(e => e.severity === 'error').length === 0, JSON.stringify(errsComma));
    check('linter still flags a missing operand', errsMissing.some(e => e.severity === 'error' && /found 1/.test(e.message)), JSON.stringify(errsMissing));
    check('linter stays clean for valid lines', errsValid.filter(e => e.severity === 'error').length === 0, JSON.stringify(errsValid));
  }

  // --- Test 34: VGA screen paints inline (in Output) while the program waits for a key ---
  {
    const res = await vm.runInContext(`(async()=>{
      getEditorValue=function(){return 'org 100h\\nmov ax, 0b800h\\nmov ds, ax\\nmov [02h], 48h\\nmov ah, 0\\nint 16h\\nret';};
      let resolveInput=null;
      getInput=function(){return new Promise(function(r){resolveInput=r;});};
      const p=runFull();
      await new Promise(function(r){setTimeout(r,200);});
      const vgaShown=document.getElementById('vga-wrap').style.display==='';
      const outActive=document.getElementById('out-output').hasAttribute('hidden')===false;
      resolveInput('x');
      await p;
      getInput=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      return {vgaShown, outActive};
    })()`, sandbox);
    check('screen renders while program waits for a key', res.vgaShown === true && res.outActive === true, JSON.stringify(res));
  }

  // --- Test 35: VGA background color uses full 4-bit high nibble (yellow, not brown) ---
  {
    const res = await vm.runInContext(`(async()=>{
      vgaTouched=false;
      renderVgaScreen._switched=false;
      const src=['org 100h','mov ax, 0b800h','mov ds, ax','mov [02h], "H"','mov [03h], 11101100b','ret'].join('\\n');
      let err=null;
      try{assemble(src);}catch(e){err=e.message;}
      halted=false;
      let steps=0,runErr=null;
      try{
        while(!halted&&steps<200){
          const inst=instAtIP();
          if(!inst){halted=true;break;}
          regs.IP=u16(regs.IP+1);
          await execOne(inst);
          steps++;
        }
      }catch(e2){runErr=e2.message;}
      renderVgaScreen();
      const el=document.getElementById('vga-screen');
      const html=el ? el.innerHTML : '';
      return {err,runErr,html};
    })()`, sandbox);
    // attr 0xEC: fg = low nibble 0xC = light red (#ff5555); bg = high nibble 0xE = yellow (#ffff55).
    // The old & 0x07 mask stripped bit 3, turning yellow (14) into brown (6 = #aa5500).
    check('VGA background is yellow (#ffff55), not brown', res.html.includes('#ffff55'), 'html=' + res.html.substring(0,200));
    check('VGA foreground is light red (#ff5555)', res.html.includes('#ff5555'), 'html=' + res.html.substring(0,200));
  }

  // --- Test 36: tutor traffic goes to the same-origin /api/tutor proxy ---
  // These two tests replace the old client-side multi-key rotation tests. The
  // provider key moved server-side (api/_ai.js reads TUTOR_PROVIDER /
  // TUTOR_API_KEY), so there is no per-browser key left to rotate. What is
  // worth pinning now is the contract that replaced it: the browser may only
  // ever talk to the same-origin proxy, and must never hold key material.
  {
    const res = await vm.runInContext(`(async()=>{
      window.SUPABASE_CONFIG={apiBase:'https://api.example.com'};
      localStorage.removeItem('8086_wkey');
      clearTutorCache();clearTutorChat();
      let seenUrl=null,seenBody=null;
      fetch=function(url,opts){
        seenUrl=url;seenBody=JSON.parse(opts.body);
        return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve('{"success":true,"reply":"proxied-reply"}');},json:function(){return Promise.resolve({success:true,reply:'proxied-reply'});}});
      };
      getEditorValue=function(){return 'MOV AX, 5\\nHLT';};
      await sendTutorMessage('What does MOV do?');
      fetch=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      const threadEl=document.getElementById('tutor-thread');
      const html=threadEl.children.map(function(c){return c.innerHTML||'';}).join('');
      const out={seenUrl,bodyKeys:Object.keys(seenBody||{}).sort().join(','),
        body:JSON.stringify(seenBody||{}),
        rendered:html.indexOf('proxied-reply')!==-1,
        storedKey:localStorage.getItem('8086_wkey')};
      delete window.SUPABASE_CONFIG;
      return out;
    })()`, sandbox);
    check('tutor POSTs to the same-origin /api/tutor proxy', res.seenUrl === 'https://api.example.com/api/tutor', 'url=' + res.seenUrl);
    check('proxy request body is {sys,userMsg,maxTokens,jsonMode}', res.bodyKeys === 'jsonMode,maxTokens,sys,userMsg', String(res.bodyKeys));
    // maxTokens legitimately contains "Token", so match key MATERIAL and
    // key-bearing field names rather than that substring.
    check('proxy request body carries no provider key material',
      !/gsk_|sk-[A-Za-z0-9]{16}|AIza[A-Za-z0-9_-]{16}/.test(res.body) && !/"(apiKey|api_key|key|wkey|8086_wkey)"/i.test(res.body),
      res.body.slice(0, 160));
    check('proxied reply renders in the chat thread', res.rendered === true);
    check('no provider key is ever stored in the browser', res.storedKey === null, String(res.storedKey));
  }

  // --- Test 37: the proxy's auth + error envelope drives the chat state ---
  {
    const res = await vm.runInContext(`(async()=>{
      window.supabase={auth:{getSession:async function(){return {data:{session:{access_token:'test-jwt'}}};}}};
      const threadHtml=function(){return document.getElementById('tutor-thread').children.map(function(c){return c.innerHTML||'';}).join('');};
      getEditorValue=function(){return 'MOV AX, 5\\nHLT';};
      let seenAuth=null;
      clearTutorCache();clearTutorChat();
      fetch=function(url,opts){seenAuth=(opts.headers||{}).Authorization||null;return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve('{"success":true,"reply":"signed-reply"}');},json:function(){return Promise.resolve({success:true,reply:'signed-reply'});}});};
      await sendTutorMessage('What does MOV do?');
      const signedIn=threadHtml().indexOf('signed-reply')!==-1;

      clearTutorCache();clearTutorChat();
      fetch=function(){return Promise.resolve({ok:false,status:401,text:function(){return Promise.resolve('');},json:function(){return Promise.resolve({error:'Sign in to use the AI tutor.'});}});};
      await sendTutorMessage('What is the AX register?');
      const bad401=threadHtml();

      clearTutorCache();clearTutorChat();
      fetch=function(){return Promise.resolve({ok:false,status:429,text:function(){return Promise.resolve('');},json:function(){return Promise.resolve({error:'The AI tutor is resting (too many requests).'});}});};
      await sendTutorMessage('What is the BX register?');
      const bad429=threadHtml();

      clearTutorCache();clearTutorChat();
      fetch=function(){return Promise.resolve({ok:true,status:200,text:function(){return Promise.resolve('{}');},json:function(){return Promise.resolve({});}});};
      await sendTutorMessage('What is the CX register?');
      const notOk=threadHtml();

      fetch=undefined;
      try{delete globalThis.getEditorValue;}catch(e){}
      delete window.supabase;
      return {seenAuth,signedIn,
        signIn:bad401.indexOf('Sign in')!==-1,
        resting:bad429.toLowerCase().indexOf('resting')!==-1,
        surfaced:notOk.toLowerCase().indexOf('unavailable')!==-1};
    })()`, sandbox);
    check('signed-in request carries the Supabase JWT', res.seenAuth === 'Bearer test-jwt', String(res.seenAuth));
    check('signed-in reply still renders', res.signedIn === true);
    check('401 renders the sign-in message', res.signIn === true);
    check('429 renders the resting message', res.resting === true);
    check('success!==true is surfaced, not swallowed', res.surfaced === true);
  }

  console.log(failures ? ('\n' + failures + ' FAILURE(S)') : '\nALL PASS');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });