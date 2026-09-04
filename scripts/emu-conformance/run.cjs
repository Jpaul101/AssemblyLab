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
    focus() {}, querySelector() { return null; },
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
  querySelectorAll() { return []; },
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

  // --- Test 9: menu-choice read must not poison the next digit loop ---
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

  // --- Test 10: terminal keystrokes deliver to pending reads ---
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

  // --- Test 18: mobile view switching state ---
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

  console.log(failures ? ('\n' + failures + ' FAILURE(S)') : '\nALL PASS');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
