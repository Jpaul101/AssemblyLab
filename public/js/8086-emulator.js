// ═══════════════════════════════════════════════
// CPU STATE
// ═══════════════════════════════════════════════
const MEM_SIZE = 0x100000; // 1MB real-mode space: video text RAM at 0xB8000
let mem = new Uint8Array(MEM_SIZE);
let regs = {AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100,DS:0,ES:0,SS:0,CS:0};
let flags = {ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0,AF:0};
let halted = false, memWrites = {}, stepCount = 0, running = false;
// runCancel is the emergency brake: Reset sets it so a runaway Run
// (infinite loop, long INT 15h waits, pending input) stops promptly.
// runFull checks it every iteration and hands all UI back to resetAll.
let runCancel = false;
let endedNoticeShown = false;
// emu8086-compat state: EQU constants, I/O ports, text cursor, DOS vectors
// and a tiny in-memory DOS file system (reset per program in assemble()).
let equConsts = {};
let ioPorts = {};
let cursorRow = 0, cursorCol = 0;
let dosVectors = {};
let dosFiles = {}, dosHandles = {}, dosNextHandle = 5;

// Tiny in-memory DOS file system: enough for the file examples
// (create/open/read/write/seek/close/delete) with real DOS semantics —
// handles, file positions, EOF short reads, CF + AX error codes —
// without touching the host disk. One flat namespace, reset per program.
function dosNorm(name){
  return String(name||'').toUpperCase().replace(/\//g,'\\').replace(/^([A-Z]:)?\\/,'').split('\\').pop()||'';
}
function dosReadAsciiz(addr){
  let s='';
  for(let k=0;k<128;k++){const c=rd8(u20(addr+k));if(!c)break;s+=String.fromCharCode(c);}
  return dosNorm(s);
}
function dosCreate(nm){dosFiles[nm]={data:[]};const h=dosNextHandle++;dosHandles[h]={f:nm,pos:0};return h;}
function dosOpen(nm){if(!dosFiles[nm])return -1;const h=dosNextHandle++;dosHandles[h]={f:nm,pos:0};return h;}
function dosClose(h){if(!dosHandles[h])return false;delete dosHandles[h];return true;}
function dosRead(h,n,addr){
  const e=dosHandles[h];if(!e||!dosFiles[e.f])return -1;
  const d=dosFiles[e.f].data;let k=0;
  while(k<n&&e.pos<d.length){wr8(u20(addr+k),d[e.pos]);e.pos++;k++;}
  return k;
}
function dosWrite(h,n,addr){
  const e=dosHandles[h];if(!e||!dosFiles[e.f])return -1;
  const d=dosFiles[e.f].data;
  for(let k=0;k<n;k++){const v=rd8(u20(addr+k));if(e.pos<d.length)d[e.pos]=v;else d.push(v);e.pos++;}
  return n;
}
function dosDelete(nm){if(!dosFiles[nm])return false;delete dosFiles[nm];return true;}
function dosSeek(h,method,off){
  const e=dosHandles[h];if(!e||!dosFiles[e.f])return -1;
  const len=dosFiles[e.f].data.length;
  let p=method===0?off:(method===1?e.pos+off:len+off);
  if(p<0)p=0;e.pos=p;return p;
}
let inputResolve = null;
let inputMode = { maxLen: null };
let lastDosTextPrompt = '';
let instructions = [], labels = {}, dataVars = {};
// Data-space label positions (`m1:` before data, `s: db ...`): consulted
// FIRST by evalExpr so `$ - label` size arithmetic measures data like
// emu8086. Kept separate from `labels` (code space, owned by pass 2) so
// the two meanings can't oscillate across fixpoint rounds.
let dataLabels = {};
let emuExpandedLineMap = null;

// ═══════════════════════════════════════════════
// MATH HELPERS
// ═══════════════════════════════════════════════
const u16=n=>((n%65536)+65536)%65536;
const u20=n=>(((n%0x100000)+0x100000)%0x100000); // 20-bit linear addresses
const s16=n=>{n=u16(n);return n>=32768?n-65536:n;};
const u8 =n=>((n%256)+256)%256;
const toH4=n=>u16(n).toString(16).toUpperCase().padStart(4,'0')+'h';
const toH2=n=>u8(n).toString(16).toUpperCase().padStart(2,'0');
const escH=s=>String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const parity=n=>{let b=u8(n),c=0;while(b){c+=b&1;b>>=1;}return c%2===0?1:0;};

function highlightExplainText(text){
  let html=escH(text||'');
  html=html.replace(/\b(AX|BX|CX|DX|SI|DI|SP|BP|IP|AH|AL|BH|BL|CH|CL|DH|DL|ZF|CF|SF|OF|PF|DF)\b/g,'<span class="reg-highlight">$1</span>');
  html=html.replace(/\b(MOV|ADD|SUB|CMP|JMP|CALL|RET|PUSH|POP|MUL|DIV|AND|OR|XOR|TEST|LEA|INC|DEC|LOOP|JZ|JNZ|JE|JNE|JG|JL|JGE|JLE|HLT|INT)\b/g,'<span class="inst-highlight">$1</span>');
  html=html.replace(/\b([0-9A-F]+h|0x[0-9A-F]+|\d+)\b/gi,'<span class="num-highlight">$1</span>');
  return html;
}

function buildChips(items, cls='chip'){
  if(!items || !items.length) return '<span class="chip chip-muted">none</span>';
  return items.map(it=>`<span class="${cls}">${escH(it)}</span>`).join('');
}
function setArithFlags(result,bits=16,a=0,b=0,sub=false){
  const mask=bits===16?0xFFFF:0xFF, sign=bits===16?0x8000:0x80;
  const v=result&mask;
  flags.ZF=v===0?1:0; flags.SF=(v&sign)?1:0; flags.PF=parity(v&0xFF);
  if(sub){flags.CF=u16(a)<u16(b)?1:0; flags.OF=((a^b)&(a^result)&sign)?1:0;}
  else{flags.CF=result>mask?1:0; flags.OF=((~(a^b))&(a^result)&sign)?1:0;}
  flags.AF=sub?((a&0xF)<(b&0xF)?1:0):((a&0xF)+(b&0xF))>0xF?1:0;
  return v;
}

// ═══════════════════════════════════════════════
// REGISTER ACCESS
// ═══════════════════════════════════════════════
const REG16=['AX','BX','CX','DX','SI','DI','SP','BP','IP','DS','ES','SS','CS'];
const REG8=['AH','AL','BH','BL','CH','CL','DH','DL'];
const SEGREGS=['CS','DS','ES','SS'];
function isReg(n){return REG16.includes(n.toUpperCase())||REG8.includes(n.toUpperCase());}
function getReg(n){
  n=n.toUpperCase();
  if(n==='AH')return(regs.AX>>8)&0xFF; if(n==='AL')return regs.AX&0xFF;
  if(n==='BH')return(regs.BX>>8)&0xFF; if(n==='BL')return regs.BX&0xFF;
  if(n==='CH')return(regs.CX>>8)&0xFF; if(n==='CL')return regs.CX&0xFF;
  if(n==='DH')return(regs.DX>>8)&0xFF; if(n==='DL')return regs.DX&0xFF;
  if(n==='DS')return regs.DS&0xFFFF; if(n==='ES')return regs.ES&0xFFFF;
  if(n==='SS')return regs.SS&0xFFFF; if(n==='CS')return regs.CS&0xFFFF;
  return regs[n]!==undefined?regs[n]:null;
}
function setReg(n,v){
  n=n.toUpperCase();
  if(n==='AH'){regs.AX=(regs.AX&0x00FF)|(u8(v)<<8);return;}
  if(n==='AL'){regs.AX=(regs.AX&0xFF00)|u8(v);return;}
  if(n==='BH'){regs.BX=(regs.BX&0x00FF)|(u8(v)<<8);return;}
  if(n==='BL'){regs.BX=(regs.BX&0xFF00)|u8(v);return;}
  if(n==='CH'){regs.CX=(regs.CX&0x00FF)|(u8(v)<<8);return;}
  if(n==='CL'){regs.CX=(regs.CX&0xFF00)|u8(v);return;}
  if(n==='DH'){regs.DX=(regs.DX&0x00FF)|(u8(v)<<8);return;}
  if(n==='DL'){regs.DX=(regs.DX&0xFF00)|u8(v);return;}
  if(regs[n]!==undefined)regs[n]=u16(v);
}
const is8=(n)=>REG8.includes(n.toUpperCase());

// ═══════════════════════════════════════════════
// MEMORY
// ═══════════════════════════════════════════════
function rd16(a){a=u20(a);return mem[a]|(mem[(a+1)&0xFFFFF]<<8);}
function wr16(a,v){a=u20(a);v=u16(v);mem[a]=v&0xFF;mem[(a+1)&0xFFFFF]=(v>>8)&0xFF;memWrites[a]=v;vgaTouch(a);vgaTouch((a+1)&0xFFFFF);}
function rd8(a){return mem[u20(a)];}
function wr8(a,v){v=u8(v);a=u20(a);mem[a]=v;memWrites[a]=v;vgaTouch(a);}

// ── CGA text video RAM mirror (0xB8000, 80x25 cells of char+attribute) ──
const VGA_BASE=0xB8000, VGA_COLS=80, VGA_ROWS=25;
let vgaTouched=false;
function vgaTouch(addr){ if(addr>=VGA_BASE && addr<VGA_BASE+VGA_COLS*VGA_ROWS*2) vgaTouched=true; }
const VGA_PALETTE=['#000000','#0000aa','#00aa00','#00aaaa','#aa0000','#aa00aa','#aa5500','#aaaaaa','#555555','#5555ff','#55ff55','#55ffff','#ff5555','#ff55ff','#ffff55','#ffffff'];
function vgaCell(row,col){
  const o=VGA_BASE+(row*VGA_COLS+col)*2;
  return {ch:mem[o]||0x20, attr:(mem[o+1]===undefined?0x07:mem[o+1])};
}

// ═══════════════════════════════════════════════
// OPERAND RESOLVER
// ═══════════════════════════════════════════════
function parseNum(tok){
  if(!tok)return NaN; tok=tok.trim();
  // EQU constants behave like literals everywhere numbers are accepted.
  if(typeof equConsts!=='undefined'){
    const ev=equConsts[tok.toLowerCase()];
    if(ev!==undefined)return ev;
  }
  // emu8086 allows digit separators (`0000_0011_0000_1100b`, traffic_lights).
  // Only when leading with a digit so `_label` names never become numbers.
  let t=/^-?[0-9]/.test(tok)?tok.replace(/_/g,''):tok;
  if(/^0x[0-9a-fA-F]+$/i.test(t))return parseInt(t,16);
  if(/^[0-9a-fA-F]+h$/i.test(t))return parseInt(t.slice(0,-1),16);
  if(/^[01]+b$/i.test(t))return parseInt(t.slice(0,-1),2);
  if(/^-?[0-9]+$/.test(t))return parseInt(t,10);
  const cm=tok.match(/^'(.)'$/);if(cm)return cm[1].charCodeAt(0);
  return NaN;
}

function emitDataValue(value, size, writeByte){
  const stringValue = value.match(/^"((?:[^"\\]|\\.)*)"$/) || value.match(/^'((?:[^'\\]|\\.)*)'$/);
  if(stringValue){
    const text = stringValue[1].replace(/\\n/g,'\n').replace(/\\t/g,'\t');
    for(const ch of text){
      writeByte(ch.charCodeAt(0));
    }
    return;
  }

  // `N dup(x)` repeats (count may be a numeric literal or an EQU/`=` constant).
  const dupMatch = (!/^["']/.test(value)) ? value.match(/^(.+?)\s+dup\((.+)\)$/i) : null;
  if(dupMatch){
    const dc = parseNum(dupMatch[1].trim());
    const count = isNaN(dc) ? 0 : dc;
    const inner = dupMatch[2].trim();
    const innerString = inner.match(/^"((?:[^"\\]|\\.)*)"$/) || inner.match(/^'((?:[^'\\]|\\.)*)'$/);
    if(innerString){
      const text = innerString[1].replace(/\\n/g,'\n').replace(/\\t/g,'\t');
      for(let i=0;i<count;i++){
        for(const ch of text){
          writeByte(ch.charCodeAt(0));
        }
      }
      return;
    }
    if(inner === '?'){
      for(let i=0;i<count*size;i++) writeByte(0);
      return;
    }
    const n = parseNum(inner);
    for(let i=0;i<count;i++){
      if(size===1) writeByte(n & 0xFF);
      else if(size===2){
        writeByte(n & 0xFF);
        writeByte((n >> 8) & 0xFF);
      } else {
        for(let b=0;b<size;b++) writeByte((n >> (8*b)) & 0xFF);
      }
    }
    return;
  }

  const n=parseNum(value);
  if(!isNaN(n)){
    if(size===1) writeByte(n & 0xFF);
    else if(size===2){
      writeByte(n & 0xFF);
      writeByte((n >> 8) & 0xFF);
    } else {
      for(let b=0;b<size;b++) writeByte((n >> (8*b)) & 0xFF);
    }
    return;
  }

  if(value === '?'){
    for(let i=0;i<size;i++) writeByte(0);
  }
}

function evalExpr(expr){
  // Constant/address expressions: registers, labels, data addresses, EQU
  // constants, every literal format, + - * / and parentheses
  // (`size = ($ - x1) / 2`). Unknown atoms contribute 0, as before.
  const s=String(expr||'');
  let pos=0;
  const skipWs=()=>{while(pos<s.length&&(s[pos]===' '||s[pos]==='\t'))pos++;};
  const atomVal=(tok)=>{
    if(!tok)return 0;
    let neg=false;
    if(tok[0]==='-'||tok[0]==='+'){neg=(tok[0]==='-');tok=tok.slice(1);}
    if(!tok)return 0;
    let v=0;
    const rv=getReg(tok);
    if(rv!==null)v=rv;
    else{
      const nv=parseNum(tok);
      if(!isNaN(nv))v=nv;
      else{
        // Data-space positions win over code addresses: `$ - m1` must
        // measure the data image, not the instruction index.
        const dl=(typeof dataLabels!=='undefined')?dataLabels[tok.toLowerCase()]:undefined;
        if(dl!==undefined)v=dl;
        else{
          const lv=labels[tok.toLowerCase()];
          if(lv!==undefined)v=lv;
          else{const dv=dataVars[tok.toLowerCase()];if(dv)v=dv.addr;}
        }
      }
    }
    return neg?-v:v;
  };
  const parseAtom=()=>{
    skipWs();
    if(pos>=s.length)return 0;
    if(s[pos]==='('){pos++;const v=parseSum();skipWs();if(s[pos]===')')pos++;return v;}
    if(s[pos]==='"'||s[pos]==="'"){
      const q=s[pos];let k=pos+1;
      while(k<s.length&&s[k]!==q)k++;
      const tok=s.slice(pos,Math.min(k+1,s.length));pos=Math.min(k+1,s.length);
      return atomVal(tok);
    }
    if(s[pos]==='-'||s[pos]==='+'){const sg=s[pos];pos++;skipWs();const v=parseAtom();return sg==='-'?-v:v;}
    const m=/^[A-Za-z0-9_.$?]+/.exec(s.slice(pos));
    if(!m||!m[0]){pos++;return 0;}
    pos+=m[0].length;
    return atomVal(m[0]);
  };
  const parseTerm=()=>{
    let v=parseAtom();
    for(;;){skipWs();const c=s[pos];
      if(c==='*'){pos++;v=v*parseAtom();}
      else if(c==='/'){pos++;const d=parseAtom();v=d?Math.trunc(v/d):0;}
      else return v;}
  };
  const parseSum=()=>{
    let v=parseTerm();
    for(;;){skipWs();const c=s[pos];
      if(c==='+'){pos++;v=v+parseTerm();}
      else if(c==='-'){pos++;v=v-parseTerm();}
      else return v;}
  };
  const v=parseSum();
  return (typeof v==='number'&&isFinite(v))?Math.trunc(v):0;
}

function segLinear(seg, off){
  const base=((getReg(seg)||0)<<4)>>>0;
  return (base+u20(off))&0xFFFFF;
}

function parseMemRef(tok){
  tok=tok.trim();
  let bits=16, seg=null, explicit=false;
  if(/^byte\s+ptr\s+/i.test(tok)){bits=8;explicit=true;tok=tok.replace(/^byte\s+ptr\s+/i,'');}
  if(/^word\s+ptr\s+/i.test(tok)){bits=16;explicit=true;tok=tok.replace(/^word\s+ptr\s+/i,'');}
  // Segment override: es:[bx], ds:[0300h]
  const ov=tok.match(/^([a-zA-Z]{2})\s*:\s*(.+)$/);
  if(ov && SEGREGS.includes(ov[1].toUpperCase())){ seg=ov[1].toUpperCase(); tok=ov[2].trim(); }
  // arr[SI] style (offset within DS unless overridden)
  const namedIdx=tok.match(/^([a-zA-Z_]\w*)\[([^\]]+)\]$/);
  if(namedIdx){
    const base=dataVars[namedIdx[1].toLowerCase()]?dataVars[namedIdx[1].toLowerCase()].addr:0;
    const off=u16(base+evalExpr(namedIdx[2]));
    if(!seg) seg=/bp/i.test(namedIdx[2])?'SS':'DS';
    return{addr:segLinear(seg,off),off,bits,seg,explicit:true};
  }
  const m=tok.match(/^\[([^\]]+)\]$/);
  if(!m)return null;
  const off=u16(evalExpr(m[1]));
  // Real 8086 default: SS when BP-based, else DS.
  if(!seg) seg=/bp/i.test(m[1])?'SS':'DS';
  return{addr:segLinear(seg,off),off,bits,seg,explicit};
}

function resolveOp(tok,defaultBits=16){
  if(!tok)return null;
  tok=tok.trim();
  const up=tok.toUpperCase();
  if(isReg(up)){
    const b=is8(up)?8:16;
    return{type:'reg',name:up,bits:b,val:()=>getReg(up),set:v=>setReg(up,v)};
  }
  const mr=parseMemRef(tok);
  if(mr){
    return{type:'mem',addr:mr.addr,bits:mr.bits,explicit:mr.explicit,
      val:()=>mr.bits===8?rd8(mr.addr):rd16(mr.addr),
      set:v=>mr.bits===8?wr8(mr.addr,v):wr16(mr.addr,v)};
  }
  // Data var (no brackets = value at the var's memory; DS-relative like [..]).
  const dv=dataVars[tok.toLowerCase()]||dataVars[up.toLowerCase()];
  if(dv){const da=segLinear('DS',dv.addr);return{type:'mem',addr:da,off:dv.addr,bits:dv.size*8,val:()=>dv.size===2?rd16(da):rd8(da),set:v=>dv.size===2?wr16(da,v):wr8(da,v),explicit:true};}
  const n=parseNum(tok);
  if(!isNaN(n))return{type:'imm',bits:defaultBits,val:()=>n,set:()=>{}};
  // Label / offset
  if(tok.toLowerCase().startsWith('offset ')){
    const expr=tok.slice(7).trim();
    const directData=dataVars[expr.toLowerCase()];
    if(directData)return{type:'imm',bits:16,val:()=>directData.addr,set:()=>{}};
    // `offset arr[2]` / `offset s1[bx]`: base address plus index.
    const nm=expr.match(/^([A-Za-z_]\w*)\[([^\]]+)\]$/);
    if(nm&&dataVars[nm[1].toLowerCase()])return{type:'imm',bits:16,val:()=>u16(dataVars[nm[1].toLowerCase()].addr+evalExpr(nm[2])),set:()=>{}};
    return{type:'imm',bits:16,val:()=>u16(evalExpr(expr)),set:()=>{}};
  }
  const lv=labels[tok.toLowerCase()];
  if(lv!==undefined)return{type:'imm',bits:16,val:()=>lv,set:()=>{}};
  if(/[+\-]/.test(tok)){
    return{type:'imm',bits:16,val:()=>u16(evalExpr(tok)),set:()=>{}};
  }
  return{type:'imm',bits:16,val:()=>0,set:()=>{}};
}

function splitArgs(s){
  const args=[];let cur='',depth=0,inq=false,qc='';
  for(const c of s){
    if(inq){cur+=c;if(c===qc)inq=false;continue;}
    if(c==='"'||c==="'"){inq=true;qc=c;cur+=c;continue;}
    if(c==='[')depth++;if(c===']')depth--;
    if(c===','&&depth===0){args.push(cur.trim());cur='';continue;}
    cur+=c;
  }
  if(cur.trim())args.push(cur.trim());
  return args;
}

// ═══════════════════════════════════════════════
// OPCODE CLASSIFICATION .  single source of truth
// ═══════════════════════════════════════════════
// Shared by assemble(), analyzeRuleIssues(), and the inline editor linter in
// emulator.html (via window.EMU_TABLES) so the three can never drift apart.
// RET/RETN/RETF accept 0 or 1 operand and are deliberately absent from the
// count tables; callers enforce that rule themselves.
const VALID_INSTRUCTIONS_RE=/^(mov|xchg|lea|les|lds|add|adc|sub|sbb|cmp|inc|dec|neg|mul|imul|div|idiv|and|or|xor|test|not|shl|sal|shr|sar|rol|ror|rcl|rcr|push|pop|pusha|popa|pushf|popf|jmp|je|jz|jne|jnz|jg|jge|jl|jle|ja|jae|jb|jbe|jo|jno|js|jns|jp|jnp|jc|jnc|jna|jnb|jnae|jnbe|jng|jnge|jnl|jnle|jcxz|loop|loope|loopz|loopne|loopnz|rep|repe|repz|repne|repnz|movsb|movsw|lodsb|lodsw|stosb|stosw|scasb|scasw|cmpsb|cmpsw|aaa|aas|aam|aad|daa|das|cmc|into|call|ret|retn|retf|int|iret|hlt|nop|clc|stc|cld|std|cli|sti|cbw|cwd|xlat|xlatb|in|out|wait|lahf|sahf)$/i;
const TWO_OP_OPS=['MOV','ADD','ADC','SUB','SBB','CMP','TEST','AND','OR','XOR','LEA','LES','LDS','XCHG','SHL','SAL','SHR','SAR','ROL','ROR','RCL','RCR','IN','OUT'];
const ONE_OP_OPS=['PUSH','POP','INC','DEC','NOT','NEG','MUL','IMUL','DIV','IDIV','JMP','CALL','INT','JE','JNE','JZ','JNZ','JG','JL','JGE','JLE','JA','JB','JAE','JBE','JO','JNO','JS','JNS','JP','JNP','JC','JNC','JNA','JNB','JNAE','JNBE','JNG','JNGE','JNL','JNLE','JCXZ','LOOP','LOOPE','LOOPZ','LOOPNE','LOOPNZ','REP','REPE','REPZ','REPNE','REPNZ'];
const ZERO_OP_OPS=['HLT','NOP','IRET','CLI','STI','CLC','STC','CLD','STD','LAHF','SAHF','PUSHF','POPF','WAIT','AAA','AAS','AAM','AAD','DAA','DAS','CMC','PUSHA','POPA','INTO','XLAT','XLATB','MOVSB','MOVSW','LODSB','LODSW','STOSB','STOSW','SCASB','SCASW','CMPSB','CMPSW'];
const RET_FAMILY=['RET','RETN','RETF'];
try{if(typeof window!=='undefined')window.EMU_TABLES={validInstructions:VALID_INSTRUCTIONS_RE,twoOp:TWO_OP_OPS,oneOp:ONE_OP_OPS,zeroOp:ZERO_OP_OPS,retFamily:RET_FAMILY};}catch(e){}

// ═══════════════════════════════════════════════
// RULE-BASED PRECHECK (TUTOR DETECTOR)
// ═══════════════════════════════════════════════
function analyzeRuleIssues(src){
  const issues=[];
  // CRLF sources (every emu8086 example) leave `\r` behind, which defeats
  // the `;` comment strip below and fuses comments into operands.
  const lines=String(src||'').replace(/\r\n?/g,'\n').split('\n');
  const cleaned=lines.map(function(raw){
    return raw.replace(/;.*$/,'').trim();
  });

  const directiveSet=new Set(['INCLUDE','ORG','.MODEL','.STACK','.DATA','.CODE','END','DB','DW','DD','DQ']);
  const twoOpSet=new Set(TWO_OP_OPS);
  const oneOpSet=new Set(ONE_OP_OPS);
  const zeroOpSet=new Set(ZERO_OP_OPS);

  function addIssue(severity, lineNumber, message, rule){
    issues.push({severity:severity, line:lineNumber, message:message, rule:rule});
  }

  function isImmediateLike(token){
    const t=String(token||'').trim();
    return /^-?[0-9_]+$/i.test(t) || /^[0-9A-F_]+H$/i.test(t) || /^0X[0-9A-F_]+$/i.test(t) || /^[01_]+B$/i.test(t) || /^'.'$/i.test(t);
  }

  function isLikelyRegisterTypo(token){
    const t=String(token||'').trim().toUpperCase();
    if(!/^[A-Z]{2}$/.test(t)) return false;
    if(isReg(t)) return false;
    if(directiveSet.has(t)) return false;
    return true;
  }

  let sawMovAhForDos=false;
  let hasLoop=false;
  let hasCxInit=false;

  for(let i=0;i<cleaned.length;i++){
    const line=cleaned[i];
    if(!line) continue;
    // Nothing after `end` is compiled (hello.asm prose) .  don't lint it.
    if(/^end(\s|$)/i.test(line)) break;

    let work=line;
    const labelPrefix=work.match(/^([A-Za-z_]\w*)\s*:\s*(.*)$/);
    if(labelPrefix){
      work=labelPrefix[2].trim();
      if(!work) continue;
    }

    const up=work.toUpperCase();
    const opMatch=up.match(/^([A-Z][A-Z0-9]*)\b/);
    const op=opMatch?opMatch[1]:'';
    const operandText=op?work.slice(op.length).trim():'';
    const args=operandText?splitArgs(operandText):[];

    if(!op) continue;
    if(directiveSet.has(op) || /^DEFINE_/i.test(op)) continue;

    if(twoOpSet.has(op) && args.length!==2){
      addIssue('error', i+1, op+' requires exactly 2 operands.', 'operand-count-two');
    }
    if(oneOpSet.has(op) && args.length!==1){
      addIssue('error', i+1, op+' requires exactly 1 operand.', 'operand-count-one');
    }
    if(zeroOpSet.has(op) && args.length!==0){
      addIssue('error', i+1, op+' takes no operands.', 'operand-count-zero');
    }
    if(RET_FAMILY.includes(op) && args.length>1){
      addIssue('error', i+1, op+' takes 0 or 1 operand.', 'operand-count-ret');
    }

    if(/\bMOV\s+CX\s*,/i.test(work)) hasCxInit=true;
    if(/\bLOOP(E|NE|Z|NZ)?\b/i.test(work)) hasLoop=true;

    if(/\bMOV\s+AH\s*,/i.test(work)){
      sawMovAhForDos=true;
    }

    if(/\b(DIV|IDIV)\s+0(H)?\b/i.test(up)){
      addIssue('error', i+1, 'Division by zero detected in source operand.', 'no-div-zero');
    }

    if(op==='INT' && args.length===1){
      const intArgRaw=String(args[0]||'').trim();
      const intValue=parseNum(args[0]);
      if(Number.isNaN(intValue)){
        addIssue('error', i+1, 'INT argument must be a numeric literal (e.g., 21h).', 'bad-int-argument');
      } else if(intValue<0 || intValue>0xFF){
        addIssue('error', i+1, 'INT argument is out of valid 8-bit range (00h-FFh).', 'int-range');
      } else if(/^\d+$/i.test(intArgRaw)){
        addIssue('warning', i+1, 'INT uses decimal literal "'+intArgRaw+'". If you mean DOS/BIOS, use hex like 21h or 10h.', 'int-hex-typo');
      }
    }

    if(/\bINT\s+21H\b/i.test(up) && !sawMovAhForDos){
      addIssue('warning', i+1, 'INT 21h is used without a nearby AH function setup.', 'dos-service-setup');
    }

    if(/\bINC\s+IP\b|\bDEC\s+IP\b/i.test(up)){
      addIssue('warning', i+1, 'Directly changing IP can cause confusing control flow in beginner labs.', 'ip-direct-change');
    }

    if(op!=='JMP' && op!=='CALL' && op!=='INT'){
      for(const arg of args){
        const cleanedArg=String(arg||'').toUpperCase().replace(/^\s*(BYTE|WORD|DWORD|QWORD)\s+PTR\s+/i,'').replace(/^\s*OFFSET\s+/i,'').trim();
        if(cleanedArg.includes('[') || cleanedArg.includes(']') || isImmediateLike(cleanedArg)) continue;
        if(isLikelyRegisterTypo(cleanedArg)){
          addIssue('error', i+1, 'Invalid register name "'+cleanedArg+'".', 'invalid-register');
        }
      }
    }
  }

  if(hasLoop && !hasCxInit){
    issues.push({
      severity:'warning',
      line:1,
      message:'LOOP is present but CX is never initialized explicitly.',
      rule:'loop-needs-cx'
    });
  }

  const hasHlt=/\bHLT\b/i.test(src);
  const hasDosExit=/\bMOV\s+AX\s*,\s*4C00H\b/i.test(src) && /\bINT\s+21H\b/i.test(src);
  // INT 20h anywhere terminates the program, just like 4Ch.
  const hasInt20=/\bINT\s+20H\b/i.test(src);
  // A top-level RET returns to DOS in .com programs, so it counts as an
  // explicit end when it is the last executable statement (trailing data
  // declarations, DEFINEs and end directives don't count as code).
  const codeLines=cleaned.filter(function(line){
    if(!line) return false;
    if(/^(include|org|\.model|\.stack|\.data|\.code|end\b|define_)/i.test(line)) return false;
    // PROC/ENDP are structural (a proc's inner ret is not program end).
    if(/^([A-Za-z_]\w*\s+)?(proc|endp)\b/i.test(line)) return false;
    const noLabel=line.replace(/^(\.?[A-Za-z_]\w*)\s*:\s*/,'').trim();
    if(!noLabel) return false;
    if(/^([A-Za-z_]\w*\s+)?(db|dw|dd|dq)\b/i.test(noLabel)) return false;
    // EQU/`=` constants are declarations, not executable code.
    if(/^[A-Za-z_]\w*\s+EQU\s+/i.test(noLabel)) return false;
    if(/^[A-Za-z_]\w*\s*=\s*.+$/i.test(noLabel)) return false;
    return true;
  });
  let hasTopRet=false;
  let lastIsLoop=false;
  {
    const last=codeLines.length?codeLines[codeLines.length-1]:'';
    hasTopRet=/^(ret|retn|retf)\b/i.test(last);
    // A trailing unconditional jump back is a deliberate endless loop
    // (device controllers like traffic_lights run forever by design) . 
    // not a forgotten end marker.
    lastIsLoop=/^jmp\s+(\$|[A-Za-z_]\w*)\s*$/i.test(last);
  }
  // An empty editor (or comments/directives/data only) is not a broken
  // program — stay silent instead of demanding an end marker for no code.
  if(codeLines.length&&!hasHlt && !hasDosExit && !hasInt20 && !hasTopRet && !lastIsLoop){
    issues.push({
      severity:'warning',
      line:1,
      message:'Program has no explicit end (HLT or MOV AX,4C00h + INT 21h).',
      rule:'explicit-termination'
    });
  }

  return issues;
}

function reportRuleIssues(issues){
  if(!issues || !issues.length) return true;
  const errors=issues.filter(function(item){ return item.severity==='error'; });
  const warnings=issues.filter(function(item){ return item.severity==='warning'; });

  warnings.forEach(function(item){
    logLine('Rule warning (line '+item.line+'): '+item.message, 'info');
  });

  errors.forEach(function(item){
    logLine('Rule error (line '+item.line+'): '+item.message, 'err');
  });

  return errors.length===0;
}

// Rule-based tutor diagnosis (js/tutor-rules.js): a second, ADVISORY pass
// over the source. analyzeRuleIssues is the referee (errors block); this is
// the coach — it chains facts into deeper diagnoses (missing '$', SI never
// pointed at data, LOOP with CX=0, ...) and explains its clues in a tutor
// bubble, but never stops the run. No-ops silently when tutor-rules.js is
// not loaded (sandboxed conformance specs, embedded judges).
function runTutorDiagnosis(src, extraFacts){
  try{
    const T=(typeof window!=='undefined')?window.AssemblyLabTutor:null;
    if(!T||!src||typeof T.collectSourceFacts!=='function')return;
    const facts=T.collectSourceFacts(src).concat(extraFacts||[]);
    const html=T.renderFindingsHtml(T.diagnose(facts));
    if(html)addTutorBubble(html,'tutor-note');
  }catch(e){/* The coach must never stop the game. */}
}

// ═══════════════════════════════════════════════
// ASSEMBLER
// ═══════════════════════════════════════════════
// ═══════════════════════════════════════════════
// EMU8086 MACRO PRE-PASS
// Expands the standard emu8086.inc procedures (print_string, print_num,
// print_num_uns, get_string, scan_num, pthis) into plain instructions the
// core already executes, so class activity programs run unchanged. Bodies
// use only INT 21h AH=01h/02h/09h plus core arithmetic .  nothing new to
// verify. Step-through shows the real instructions (better for teaching
// than emu8086's black-box macros).
// ═══════════════════════════════════════════════
const EMU_MACRO_PROCS = {
clear_screen: [
'clear_screen:',
'push ax',
'push bx',
'push cx',
'push dx',
'push di',
'push ds',
'mov ax, 40h',
'mov ds, ax',
'mov ah, 06h',
'mov al, 0',
'mov bh, 07h',
'mov ch, 0',
'mov cl, 0',
'mov dh, [84h]',
'mov dl, [4Ah]',
'int 10h',
'mov ah, 02h',
'mov bh, 0',
'mov dh, 0',
'mov dl, 0',
'int 10h',
'pop ds',
'pop di',
'pop dx',
'pop cx',
'pop bx',
'pop ax',
'ret'
],
print_string: [
'print_string:',
'push ax',
'push si',
'__emu_ps_next:',
'mov al, byte ptr [si]',
'cmp al, 0',
'je __emu_ps_done',
'mov ah, 02h',
'mov dl, al',
'int 21h',
'inc si',
'jmp __emu_ps_next',
'__emu_ps_done:',
'pop si',
'pop ax',
'ret'
],
print_num_uns: [
'print_num_uns:',
'push ax',
'push bx',
'push cx',
'push dx',
'mov bx, 10',
'mov cx, 0',
'__emu_pnu_div:',
'mov dx, 0',
'div bx',
'push dx',
'inc cx',
'cmp ax, 0',
'jne __emu_pnu_div',
'__emu_pnu_print:',
'pop dx',
"add dl, '0'",
'mov ah, 02h',
'int 21h',
'loop __emu_pnu_print',
'pop dx',
'pop cx',
'pop bx',
'pop ax',
'ret'
],
print_num: [
'print_num:',
'push ax',
'push bx',
'push cx',
'push dx',
'cmp ax, 0',
'jge __emu_pn_pos',
'mov dl, 45',
'mov ah, 02h',
'int 21h',
'neg ax',
'__emu_pn_pos:',
'mov bx, 10',
'mov cx, 0',
'__emu_pn_div:',
'mov dx, 0',
'div bx',
'push dx',
'inc cx',
'cmp ax, 0',
'jne __emu_pn_div',
'__emu_pn_out:',
'pop dx',
"add dl, '0'",
'mov ah, 02h',
'int 21h',
'loop __emu_pn_out',
'pop dx',
'pop cx',
'pop bx',
'pop ax',
'ret'
],
get_string: [
'get_string:',
'push ax',
'push bx',
'push cx',
'push dx',
'push si',
'push di',
'mov si, di',
'mov cx, dx',
'mov bx, 0',
'__emu_gs_next:',
'mov ah, 01h',
'int 21h',
'cmp al, 13',
'je __emu_gs_done',
'cmp al, 8',
'je __emu_gs_bs',
'cmp bx, cx',
'jae __emu_gs_next',
'mov byte ptr [si], al',
'inc si',
'inc bx',
'jmp __emu_gs_next',
'__emu_gs_bs:',
'cmp bx, 0',
'je __emu_gs_next',
'dec si',
'dec bx',
'mov dl, 8',
'mov ah, 02h',
'int 21h',
'mov dl, 32',
'int 21h',
'mov dl, 8',
'int 21h',
'jmp __emu_gs_next',
'__emu_gs_done:',
'mov al, 0',
'mov byte ptr [si], al',
'pop di',
'pop si',
'pop dx',
'pop cx',
'pop bx',
'pop ax',
'ret'
],
scan_num: [
'scan_num:',
'push ax',
'push bx',
'push dx',
'mov cx, 0',
'mov bx, 0',
'__emu_sn_next:',
'mov ah, 01h',
'int 21h',
'cmp al, 13',
'je __emu_sn_done',
'cmp al, 45',
'jne __emu_sn_digit',
'cmp cx, 0',
'jne __emu_sn_next',
'mov bx, 1',
'jmp __emu_sn_next',
'__emu_sn_digit:',
"cmp al, '0'",
'jb __emu_sn_next',
"cmp al, '9'",
'ja __emu_sn_next',
"sub al, '0'",
'mov ah, 0',
'push ax',
'mov ax, cx',
'mov dx, 10',
'mul dx',
'mov cx, ax',
'pop ax',
'add cx, ax',
'jmp __emu_sn_next',
'__emu_sn_done:',
'cmp bx, 0',
'je __emu_sn_pos',
'neg cx',
'__emu_sn_pos:',
'pop dx',
'pop bx',
'pop ax',
'ret'
]
};

function expandEmu8086Macros(src){
  // emu8086 ships CRLF files; `/;.*$/` cannot match past a stray `\r`, so
  // without this every commented line misassembles (the `;` survives as an
  // "instruction", and trailing comments fuse into operands as imm 0).
  const lines=String(src||'').replace(/\r\n?/g,'\n').split('\n');
  const out=[];
  // expandedIdx -> originalIdx so editor highlighting stays on the user's
  // lines even when expansion inserts code (read by assemble() below).
  const lineMap=[];
  const pushMapped=function(text, origIdx){
    lineMap.push(origIdx);
    out.push(text);
  };
  const defined=new Set();
  const firstUse={};
  let pthisCount=0;
  let printCount=0;

  const splitLabelPrefix=function(line){
    const m=line.match(/^([A-Za-z_]\w*\s*:\s*)(.*)$/);
    // A bare db/dw line is data, not a label prefix (handled by callers).
    if(m && !/^(db|dw|dd|dq)\b/i.test(m[2])) return {label:m[1].trim(), rest:m[2]};
    return {label:null, rest:line};
  };

  const callTarget=function(line){
    const parts=splitLabelPrefix(line);
    const m=parts.rest.match(/^call\s+([A-Za-z_]\w*)\s*(?:;.*)?$/i);
    return m?{label:parts.label, name:m[1].toLowerCase()}:null;
  };

  // User-defined macros (`name macro params ... name endm`) are collected
  // up front with their `local` labels, erased from the output, and expanded
  // at each invocation (print_char_by_char's `print_new_line`, mouse.asm's
  // `print_space`, user-supplied `putc`/`print` variants, ...). Expanded
  // bodies flow back through this same loop, so nested user macros and
  // builtin lowerings inside bodies just work (with a recursion cut-out).
  const userMacros={};
  const macroSkip=new Set();
  for(let mi=0;mi<lines.length;mi++){
    const mc=lines[mi].replace(/;.*$/,'').trim();
    const mm=mc.match(/^([A-Za-z_]\w*)\s+macro\b(.*)$/i);
    if(!mm)continue;
    const mname=mm[1].toLowerCase();
    const params=(mm[2]||'').split(',').map(s=>s.trim()).filter(Boolean);
    const mbody=[];const mlocals=new Set();
    let mj=mi+1;
    while(mj<lines.length){
      const bc=lines[mj].replace(/;.*$/,'').trim();
      if(new RegExp('^('+mname+'\\s+)?endm\\b','i').test(bc))break;
      const lm=bc.match(/^local\s+(.+)$/i);
      if(lm)lm[1].split(',').forEach(x=>{x=x.trim();if(x)mlocals.add(x.toLowerCase());});
      else mbody.push(lines[mj]);
      mj++;
    }
    userMacros[mname]={params,locals:mlocals,body:mbody};
    for(let mk=mi;mk<=Math.min(mj,lines.length-1);mk++)macroSkip.add(mk);
    mi=mj;
  }
  let userMacroCount=0;
  const escRe=s=>String(s||'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const expandUserMacro=(mname,argTexts,invOrig,depth)=>{
    const def=userMacros[mname];
    const tag='__m'+(++userMacroCount);
    const ren={};
    def.body.forEach(bl=>{
      const c=bl.replace(/;.*$/,'').trim();
      const lm=c.match(/^([A-Za-z_]\w*)\s*:/)||c.match(/^([A-Za-z_]\w*)\s+(db|dw|dd|dq)\s+/i);
      if(lm)ren[lm[1].toLowerCase()]=lm[1]+tag;
    });
    def.locals.forEach(l=>{ren[l]=l+tag;});
    return def.body.map(bl=>{
      const ci=bl.indexOf(';');let t=ci>=0?bl.slice(0,ci):bl;const cmt=ci>=0?bl.slice(ci):'';
      Object.keys(ren).forEach(k=>{t=t.replace(new RegExp('\\b'+escRe(k)+'\\b','gi'),ren[k]);});
      def.params.forEach((p,pi)=>{const a=(argTexts[pi]!==undefined?argTexts[pi]:'');t=t.replace(new RegExp('\\b'+escRe(p)+'\\b','gi'),a);});
      return {text:t+cmt,orig:invOrig,depth:depth+1};
    });
  };

  const work=lines.map((t,idx)=>({text:t,orig:idx,depth:0}));
  // Multi-value EQU (`new_line equ 0Dh,0Ah, '$'`) is textual in MASM:
  // substitute whole-word uses outside string literals and comments.
  // (Single values stay numeric via equConsts in assemble().)
  {
    const equTextDefs=[];
    lines.forEach((ln,idx)=>{
      const m=ln.replace(/;.*$/,'').trim().match(/^([A-Za-z_]\w*)\s+EQU\s+(.+)$/i);
      if(m&&/,/.test(m[2]))equTextDefs.push({name:m[1],text:m[2].trim(),at:idx});
    });
    if(equTextDefs.length){
      const defAt=new Set(equTextDefs.map(e=>e.at));
      for(let k=0;k<lines.length;k++){
        if(defAt.has(k))continue;
        const ln=lines[k];const ci=ln.indexOf(';');
        let code=ci>=0?ln.slice(0,ci):ln;const cmt=ci>=0?ln.slice(ci):'';
        const parts=code.split(/("[^"]*"|'[^']*')/g);
        for(let p=0;p<parts.length;p+=2){
          for(const e of equTextDefs)parts[p]=parts[p].replace(new RegExp('\\b'+escRe(e.name)+'\\b','gi'),e.text);
        }
        lines[k]=parts.join('')+cmt;
        work[k].text=lines[k];
      }
    }
  }
  for(let wi=0;wi<work.length;wi++){
    const item=work[wi];
    const i=item.orig;
    const raw=item.text;
    const code=raw.replace(/;.*$/,'').trim();
    if(macroSkip.has(i))continue;
    // User-macro invocation. A same-named PROC/MACRO/ENDP/ENDM/ENDS line is
    // structural (e.g. bin2dec's `print PROC`), not a call .  leave it.
    {
      const parts=splitLabelPrefix(code);
      const wm=parts.rest.match(/^([A-Za-z_]\w*)\b(.*)$/);
      const wname=wm?wm[1].toLowerCase():null;
      if(wname&&userMacros[wname]&&!/\b(proc|macro|endm|endp|ends)\b/i.test(parts.rest)){
        if(item.depth>=8)throw new Error('Line '+(i+1)+': macro expansion too deep (recursive macro `'+wname+'`?).');
        const argTexts=(wm[2]||'').trim()?splitArgs(wm[2]):[];
        const want=userMacros[wname].params.length;
        if(argTexts.length!==want)throw new Error('Line '+(i+1)+': macro `'+wname+'` expects '+want+' argument(s), found '+argTexts.length+'.');
        if(parts.label)pushMapped(parts.label,i);
        const items=expandUserMacro(wname,argTexts,i,item.depth);
        for(let k=items.length-1;k>=0;k--)work.splice(wi+1,0,items[k]);
        continue;
      }
    }

    // DEFINE_X becomes the real procedure body (internal labels are already
    // per-proc unique, so repeated DEFINEs stay behaviorally identical).
    const def=code.match(/^DEFINE_(PRINT_STRING|PRINT_NUM_UNS|PRINT_NUM|GET_STRING|SCAN_NUM|PTHIS|CLEAR_SCREEN)\b/i);
    if(def){
      const name=def[1].toLowerCase();
      defined.add(name);
      if(name!=='pthis') EMU_MACRO_PROCS[name].forEach(function(t){ pushMapped(t, i); });
      continue;
    }

    // (Macro definitions were collected and erased above; invocations
    // expand through the worklist at the top of this loop.)

    // putc / gotoxy / cursoroff / cursoron (emu8086.inc direct macros):
    // lowered to plain INT 10h BIOS calls so examples run unchanged.
    // (A user procedure literally named `putc`/`gotoxy` .  `putc proc`,
    //  `putc macro`, `putc endm`, `putc endp` — is left alone.)
    {
      const parts=splitLabelPrefix(code);
      if(/\b(proc|macro|endm|endp|ends)\b/i.test(parts.rest)){ pushMapped(raw, i); }
      else {
      const putm=parts.rest.match(/^putc\s+(.+?)\s*$/i);
      if(putm){
        if(parts.label) pushMapped(parts.label, i);
        pushMapped('push ax', i);
        pushMapped('mov al, '+putm[1].trim(), i);
        pushMapped('mov ah, 0Eh', i);
        pushMapped('int 10h', i);
        pushMapped('pop ax', i);
        continue;
      }
      const gxm=parts.rest.match(/^gotoxy\s+(.+?)\s*$/i);
      if(gxm){
        const ga=gxm[1].split(',').map(function(s){return s.trim();});
        if(ga.length!==2||!ga[0]||!ga[1]){
          throw new Error('Line '+(i+1)+': gotoxy needs "col, row" (e.g. gotoxy 10, 5).');
        }
        if(parts.label) pushMapped(parts.label, i);
        pushMapped('push ax', i);
        pushMapped('push bx', i);
        pushMapped('push dx', i);
        pushMapped('mov dl, '+ga[0], i);
        pushMapped('mov dh, '+ga[1], i);
        pushMapped('mov bh, 0', i);
        pushMapped('mov ah, 02h', i);
        pushMapped('int 10h', i);
        pushMapped('pop dx', i);
        pushMapped('pop bx', i);
        pushMapped('pop ax', i);
        continue;
      }
      const curm=parts.rest.match(/^(cursoroff|cursoron)\s*$/i);
      if(curm){
        const off=curm[1].toLowerCase()==='cursoroff';
        if(parts.label) pushMapped(parts.label, i);
        pushMapped('push ax', i);
        pushMapped('push cx', i);
        pushMapped('mov ah, 01h', i);
        pushMapped('mov ch, '+(off?'28h':'08h'), i);
        pushMapped('mov cl, 09h', i);
        pushMapped('int 10h', i);
        pushMapped('pop cx', i);
        pushMapped('pop ax', i);
        continue;
      }
      } // end proc/macro/endm guard
    }

    // print "..." / printn "..." text macros (emu8086.inc): jump over an
    // inline $-terminated string, then print it with INT 21h/09h, AX/DX
    // preserved exactly like the real macros. printn appends CR LF.
    // (A user procedure named `print` .  `print proc`, `print macro`,
    //  `print endm`, `print endp` — is left alone for the assembler.)
    {
      const parts=splitLabelPrefix(code);
      if(/\b(proc|macro|endm|endp|ends)\b/i.test(parts.rest)){ pushMapped(raw, i); }
      else {
      const pmm=parts.rest.match(/^(print)(n?)\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*$/i);
      if(pmm || /^printn?\b/i.test(parts.rest)){
        if(!pmm){
          throw new Error('Line '+(i+1)+': print "text" requires a quoted string.');
        }
        const isN=pmm[2].toLowerCase()==='n';
        printCount++;
        const tag='__emu_pr_'+printCount;
        if(parts.label) pushMapped(parts.label, i);
        pushMapped('jmp '+tag+'_code', i);
        pushMapped(tag+'_data db '+pmm[3]+(isN?', 13, 10':'')+", '$'", i);
        pushMapped(tag+'_code:', i);
        pushMapped('push ax', i);
        pushMapped('push dx', i);
        pushMapped('mov dx, offset '+tag+'_data', i);
        pushMapped('mov ah, 09h', i);
        pushMapped('int 21h', i);
        pushMapped('pop dx', i);
        pushMapped('pop ax', i);
        continue;
      }
      } // end proc/macro/endm guard
    }

    // call pthis + following unlabeled db line(s) -> print inline string.
    // (A labelled db line starts a new declaration and is left alone.
    // Consumed from the worklist itself so macro-expanded pthis blocks,
    // whose db lines are spliced items rather than source neighbors, work.)
    const call=callTarget(code);
    if(call && call.name==='pthis'){
      const block=[];
      let wj=wi+1;
      while(wj<work.length){
        const nxt=work[wj].text.replace(/;.*$/,'').trim();
        if(!nxt) break;
        if(!/^(db|dw)\b/i.test(nxt)) break;
        if(/^[A-Za-z_]\w*\s+(db|dw|dd|dq)\b/i.test(nxt)) break;
        block.push(work[wj].text);
        wj++;
      }
      if(!block.length){
        throw new Error('Line '+(i+1)+': "call pthis" must be followed by a db line with the string to print.');
      }
      pthisCount++;
      const tag='__emu_pthis_'+pthisCount;
      if(call.label) pushMapped(call.label, i);
      // AX is preserved (real PTHIS is register-preserving: the sample
      // program does `mov ax, cx` then prints AX *after* several pthis
      // calls, so clobbering AH here would corrupt its value).
      pushMapped('push ax', i);
      pushMapped('mov dx, offset '+tag, i);
      pushMapped('mov ah, 09h', i);
      pushMapped('int 21h', i);
      pushMapped('pop ax', i);
      pushMapped('jmp '+tag+'_end', i);
      block.forEach(function(dbLine, k){
        const m=dbLine.replace(/;.*$/,'').trim().match(/^(db|dw)\b\s*(.+)$/i);
        pushMapped((k===0?tag:tag+'_c'+k)+' '+m[1].toLowerCase()+' '+m[2], i);
      });
      pushMapped(tag+'_end:', i);
      work.splice(wi+1, wj-(wi+1)); // consume the inlined db lines
      continue;
    }

    if(call && EMU_MACRO_PROCS[call.name] && firstUse[call.name]===undefined){
      firstUse[call.name]=i;
    }
    pushMapped(raw, i);
  }

  // Friendliness beyond emu8086: a called-but-never-DEFINED macro is
  // auto-appended (emu8086 would error); the log notes it. Bodies are
  // inserted before any `end` directive (code after END never assembles),
  // and skipped entirely when the program defines the procedure itself
  // (e.g. string.asm ships its own get_string/print_string).
  let endAt=out.length;
  for(let k=0;k<out.length;k++){
    if(/^end(\s|$)/i.test(out[k].replace(/;.*$/,'').trim())){endAt=k;break;}
  }
  const userProc=function(name){
    return new RegExp('^\\s*'+name+'\\s+(proc\\b|:)','im').test(src);
  };
  Object.keys(firstUse).forEach(function(name){
    if(!defined.has(name) && !userProc(name)){
      const body=EMU_MACRO_PROCS[name];
      for(let b=0;b<body.length;b++){lineMap.splice(endAt+b,0,firstUse[name]);out.splice(endAt+b,0,body[b]);}
      endAt+=body.length;
      try{ logLine('note: auto-included '+name+' (no DEFINE_'+name.toUpperCase()+' found)','info'); }catch(e){}
    }
  });

  emuExpandedLineMap=lineMap;
  return out.join('\n');
}

// Expanded-index -> original 1-based editor line for assembly errors
// (macro expansion inserts code; without this errors drift like highlights).
function emuSrcLine(expandedIdx){
  if(Array.isArray(emuExpandedLineMap) && emuExpandedLineMap[expandedIdx]!==undefined) return emuExpandedLineMap[expandedIdx]+1;
  return expandedIdx+1;
}

// Initial register state of the current run (captured at assemble/reset) . 
// more reliable than the first step record, which long runs evict via the
// STEP_RECORD_CAP splice.
let runStartRegs=null;
// Segment names declared with `name segment` — legal symbol values in EXE
// templates (`mov ax, data`). Reset per assemble alongside the other tables.
const asmSegmentNames=new Set();
// Pass-2 symbol audit: throws on any identifier the assembler cannot
// resolve. evalExpr contributes 0 for unknown atoms (its lenient rule exists
// for pass-1 fixpointing, where forward references resolve in later rounds),
// so without this `jmp nowhere` would silently assemble as a jump to 0 —
// emu8086 reports "undefined symbol" and refuses to compile instead.
function auditInstructionSymbols(args, lineIdx){
  const SYM_REGS=/^(ax|bx|cx|dx|si|di|sp|bp|ip|ah|al|bh|bl|ch|cl|dh|dl|ds|es|ss|cs|flags)$/i;
  const SYM_KEYWORDS=/^(byte|word|dword|qword|ptr|offset|short|near|far|seg|dup|rep|repe|repz|repne|repnz|not|and|or|xor|mod|shl|shr)$/i;
  for(const rawArg of args){
    // Quoted spans ('Hello' / "chars") are data, never symbols.
    let arg=String(rawArg||'').replace(/'[^']*'/g,"''").replace(/"[^"]*"/g,'""');
    // emu8086 size prefixes: `b.temp` / `w. week` / `w.[0072h]` mean a
    // byte/word access to the operand that follows.
    arg=arg.replace(/^[bwd]\s*\.\s*/i,'');
    const refPattern=/(^|[^0-9A-Za-z_$.])([A-Za-z_]\w*)/g;
    let m;
    while((m=refPattern.exec(arg))!==null){
      const name=m[2], lower=name.toLowerCase();
      if(m[1]==='@')continue; // @data/@code segment constants resolve in the core
      if(SYM_REGS.test(name))continue;
      if(SYM_KEYWORDS.test(name))continue;
      if(asmSegmentNames.has(lower))continue; // `mov ax, data` (segment value)
      if(labels[lower]!==undefined)continue;
      if(dataLabels[lower]!==undefined)continue;
      if(dataVars[lower]!==undefined)continue;
      if(equConsts[lower]!==undefined)continue;
      throw new Error(`Line ${emuSrcLine(lineIdx)}: Undefined symbol "${name}"`);
    }
  }
}

function assemble(src){
  try {
    lastAssembledSrc=String(src||'');
    // Fresh program (not a time-travel replay): drop history, inputs and
    // furthest-step bookkeeping. (Playback is stopped by its callers . 
    // Run/Reset/manual-step — never here, or autoplay would die on its
    // very first tick when stepOnce assembles.)
    if(!replaying){
      stepRecords=[];inputLog=[];totalExecuted=0;maxStep=0;haltStep=null;
    }
    emuExpandedLineMap=null;
    consoleTypeahead='';
    consoleLine='';
    src=expandEmu8086Macros(src);
    instructions=[];labels={};dataVars={};memWrites={};asmSegmentNames.clear();
    equConsts={};ioPorts={};dosFiles={};dosHandles={};dosNextHandle=5;dosVectors={};
    cursorRow=0;cursorCol=0;
    mem.fill(0);
    regs={AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100,DS:0,ES:0,SS:0,CS:0};
    runStartRegs={...regs};
    vgaTouched=false;
    
    flags={ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0,AF:0};
    stepCount=0;halted=false;
    endedNoticeShown=false;

  const lines=src.split('\n');
  let org=0x100;

  // Detect if there is a .data section
  const hasDataSection=/\.data\b/i.test(src);
  // Data goes at 0x200 to avoid overlapping with code at org (0x100)
  let dataAddr=hasDataSection?0x200:org;
  let codeAddr=org;

  // Pass 1: collect data variables and labels
  // (Assembly stops at the `end` directive like emu8086: hello.asm ships
  // prose explanations after `end` that must never assemble.)
  // Constants may reference labels/data defined LATER in the file
  // (`size = ($ - x1) / 2`), so collection runs to a fixpoint: repeat
  // until constant values (and therefore the layout) stop changing.
  const equDefs=[];
  const upsertEquDef=(name,expr,dollar,kind)=>{
    const ex=String(expr||'').trim();
    const hit=equDefs.find(d=>d.name===name);
    if(hit){hit.expr=ex;hit.dollar=dollar;hit.kind=kind;}
    else equDefs.push({name,expr:ex,dollar,kind});
  };
  let dataMode=false, sawEnd=false, endPoint=null;
  // Data collection and code building repeat until constants stop changing.
  // `labels` intentionally survives across rounds: pass 2 refreshes code
  // labels to identical values every round (code layout never depends on
  // constants), so round 1+ can resolve forward code-label references like
  // `size = $ - label`. `instructions`/`dataVars` rebuild from scratch.
  for(let round=0;round<6;round++){
    dataVars={};dataLabels={};instructions=[];dataAddr=hasDataSection?0x200:org;
    dataMode=false;sawEnd=false;endPoint=null;
  for(let li=0;li<lines.length;li++){
    const raw=lines[li];
    let line=raw.replace(/;.*$/,'').trim();
    if(!line)continue;
    if(/^end(\s|$)/i.test(line)){
      const em=line.match(/^end\s+([A-Za-z_]\w*)\s*$/i);
      if(em)endPoint=em[1].toLowerCase();
      sawEnd=true;continue;
    }
    if(sawEnd)continue;
    // `#REG=hh#` loader presets (e.g. `#AX=12#` in BIN templates): apply them.
    // (Checked before the `#`-directive skip below, which ignores the rest.)
    const preset=line.match(/^#([A-Za-z]{2})=([0-9A-Fa-f]+)#$/);
    if(preset&&isReg(preset[1].toUpperCase())){ try{setReg(preset[1],parseInt(preset[2],16));}catch(e){} continue; }
    // emu8086 project meta-lines: `name "hi-world"` header and `#make_COM#`-style
    // compiler directives. Neither is real code .  skip them or every emu8086
    // example fails with `Unknown instruction "NAME"`.
    if(/^(include|\.model|define_|end\b|name(\s+["']|\s*$)|#)/i.test(line))continue;
    // EXE-template structure: `stack segment` / `data segment` / `ends` /
    // `assume cs:code,...` carry no executable meaning in flat emulation —
    // but the segment NAME is a legal symbol value (`mov ax, data`).
    const segDecl=line.match(/^([A-Za-z_]\w*)\s+(?:SEGMENT|ENDS)\b/i);
    if(segDecl){asmSegmentNames.add(segDecl[1].toLowerCase());continue;}
    if(/^(SEGMENT|ENDS)\b/i.test(line))continue;
    if(/^ASSUME\b/i.test(line))continue;
    // `NAME = value` constants assemble anywhere a literal is accepted.
    const equm=line.match(/^([A-Za-z_]\w*)\s+EQU\s+(.+)$/i);
    if(equm){ upsertEquDef(equm[1].toLowerCase(),equm[2],dataAddr,'equ'); equConsts[equm[1].toLowerCase()]=u16(evalExpr(equm[2].trim())); continue; }
    // `NAME = expr` constants (`size = $ - offset buffer`): `$` is the
    // current location counter, `offset` is a no-op here.
    const eqm=line.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/i);
    if(eqm){
      upsertEquDef(eqm[1].toLowerCase(),eqm[2],dataAddr,'eq');
      const ex=eqm[2].replace(/\$/g,String(dataAddr)).replace(/offset\s+/gi,'');
      equConsts[eqm[1].toLowerCase()]=u16(evalExpr(ex.trim()));
      continue;
    }
    if(/^org\s+/i.test(line)){org=parseNum(line.split(/\s+/)[1])||0x100;codeAddr=org;regs.IP=org;continue;}
    if(/^\.data\b/i.test(line)){dataMode=true;continue;}
    if(/^\.code\b/i.test(line)){dataMode=false;continue;}
    if(/^\.stack\b/i.test(line))continue;
    const lm=line.match(/^([a-zA-Z_]\w*)\s*:/);
    let lineLabel=null;
    if(lm){
      lineLabel=lm[1].toLowerCase();line=line.slice(lm[0].length).trim();
      // A bare label heading a DATA run also marks the data position, so
      // `$ - label` size arithmetic (palindrome.asm's `s_size = $ - m1`)
      // measures data like emu8086. (Code meaning still comes from pass 2;
      // the separate map keeps the two from oscillating across rounds.)
      if(!line){
        let dataCtx=false;
        for(let k=li+1;k<lines.length;k++){
          const nl=lines[k].replace(/;.*$/,'').trim();
          if(!nl)continue;
          if(/^[A-Za-z_]\w*\s*:\s*$/.test(nl))continue;
          if(/^([A-Za-z_]\w*\s+)?(db|dw|dd|dq)\b/i.test(nl))dataCtx=true;
          break;
        }
        if(dataCtx)dataLabels[lineLabel]=dataAddr;
        continue;
      }
    }
    const dm=(dataMode||/^([a-zA-Z_]\w*)\s+(db|dw|dd|dq)\s+(.+)$/i.test(line))
      ? line.match(/^([a-zA-Z_]\w*)\s+(db|dw|dd|dq)\s+(.+)$/i)
      : null;
    if(dm){
      const name=dm[1].toLowerCase();
      const kind=dm[2].toLowerCase();
      const sz=kind==='db'?1:kind==='dw'?2:kind==='dd'?4:8;
      dataVars[name]={addr:dataAddr,size:sz};
      dataLabels[name]=dataAddr;
      const writeByte = (b)=>{ mem[dataAddr++] = u8(b); };
      for(const v of splitArgs(dm[3])){
        const vt=v.trim();
        emitDataValue(vt, sz, writeByte);
      }
      continue;
    }
    // Bare `db/dw/...` with no name (e.g. palindrome.asm's `db 0Dh,0Ah,'$'`
    // after an `=` line): still allocates and advances `$` like emu8086.
    // A `label:` prefix on such a line names its address (MASM allows it).
    const dmBare=line.match(/^(db|dw|dd|dq)\s+(.+)$/i);
    if(dmBare){
      const kind=dmBare[1].toLowerCase();
      const sz=kind==='db'?1:kind==='dw'?2:kind==='dd'?4:8;
      if(lineLabel&&!dataVars[lineLabel])dataVars[lineLabel]={addr:dataAddr,size:sz};
      if(lineLabel)dataLabels[lineLabel]=dataAddr;
      const writeByte = (b)=>{ mem[dataAddr++] = u8(b); };
      for(const v of splitArgs(dmBare[2])){
        const vt=v.trim();
        emitDataValue(vt, sz, writeByte);
      }
      continue;
    }
  } // end pass-1 sweep

  // Pass 2: build instruction list (code only)
  let addr=codeAddr;dataMode=false;
  // emu8086 jump/call size aliases resolve to the plain forms (flat model
  // has no near/far distinction); XLATB/RETF are spelling variants of XLAT/RETN.
  const JMP_ALIAS={JC:'JB',JNC:'JAE',JNA:'JBE',JNAE:'JB',JNB:'JAE',JNBE:'JA',JNG:'JLE',JNGE:'JL',JNL:'JGE',JNLE:'JG'};
  let sawEnd2=false;
  for(let i=0;i<lines.length;i++){
    let line=lines[i].replace(/;.*$/,'').trim();
    // emu8086 project meta-lines: `name "hi-world"` header and `#`-directives.
    if(!line||/^(include|\.model|define_|end\b|name(\s+["']|\s*$)|#)/i.test(line)){
      if(/^end(\s|$)/i.test(line))sawEnd2=true;
      continue;
    }
    if(sawEnd2)continue;
    const segDecl2=line.match(/^([A-Za-z_]\w*)\s+(?:SEGMENT|ENDS)\b/i);
    if(segDecl2){asmSegmentNames.add(segDecl2[1].toLowerCase());continue;}
    if(/^(SEGMENT|ENDS)\b/i.test(line))continue;
    if(/^ASSUME\b/i.test(line))continue;
    if(/^[A-Za-z_]\w*\s+EQU\s+/i.test(line))continue;
    if(/^[A-Za-z_]\w*\s*=\s*.+$/i.test(line))continue;
    if(/^\.(exit|startup)\b/i.test(line))continue;
    if(/^(org|\.stack)\b/i.test(line))continue;
    if(/^\.data\b/i.test(line)){dataMode=true;continue;}
    if(/^\.code\b/i.test(line)){dataMode=false;continue;}
    if(dataMode)continue;
    // emu8086 user procedures: `name PROC` marks the entry address (like a
    // label), `name ENDP` (or bare ENDP) just closes the block.
    const procDef=line.match(/^([A-Za-z_]\w*)\s+PROC\b/i);
    if(procDef){ labels[procDef[1].toLowerCase()]=addr; continue; }
    if(/^(?:[A-Za-z_]\w*\s+)?ENDP\b/i.test(line)) continue;
    let labelName=null;
    const lm=line.match(/^([\.]?[a-zA-Z_]\w*)\s*:/);
    if(lm){
      labelName=lm[1];
      labels[labelName.toLowerCase()]=addr;
      // Normalize local labels starting with '.' so references without dot also resolve
      if(labelName.startsWith('.')) labels[labelName.slice(1).toLowerCase()] = addr;
      line=line.slice(lm[0].length).trim();
    }
    if(!line)continue;
    
    // Check for data declaration (not an instruction). A `label:` prefix on
    // one keeps pointing at the DATA (pass 1 recorded it there), so `$ - s`
    // style arithmetic stays exact instead of landing mid-code.
    const dataDecl = line.match(/^([a-zA-Z_]\w*\s+)?(db|dw|dd|dq)\b/i);
    if(dataDecl){
      if(labelName){
        const dl=labelName.toLowerCase();
        if(dataVars[dl]!==undefined)labels[dl]=dataVars[dl].addr;
      }
      continue; // Skip data declarations in code pass
    }
    
    const tokens=line.match(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+)/g)||[];
    let op=tokens[0].toUpperCase();
    let args=splitArgs(tokens.slice(1).join(' '));
    // Size/address prefixes emu8086 accepts: `jmp short done`,
    // `call far ptr target`. They carry no meaning here .  drop them.
    while(args.length&&/^(short|near|far|ptr)$/i.test(args[0]))args=args.slice(1);
    // `rep movsb` style: fold the repeat prefix into the string instruction.
    let rep=null;
    if(/^(REP|REPE|REPZ|REPNE|REPNZ)$/i.test(op)&&args.length===1){
      const inner=args[0].toUpperCase();
      if(/^(MOVSB|MOVSW|LODSB|LODSW|STOSB|STOSW|SCASB|SCASW|CMPSB|CMPSW)$/.test(inner)){
        const ru=op.toUpperCase();
        rep=(ru==='REPE'||ru==='REPZ')?'REPE':(ru==='REPNE'||ru==='REPNZ')?'REPNE':'REP';
        op=inner;args=[];
      }
    }
    if(JMP_ALIAS[op])op=JMP_ALIAS[op];
    if(op==='XLATB')op='XLAT';
    if(op==='RETF')op='RETN';
    
    // Validate instruction syntax
    if(!VALID_INSTRUCTIONS_RE.test(op)){
      throw new Error(`Line ${emuSrcLine(i)}: Unknown instruction "${op}"`);
    }

    // Validate operand count (IN/OUT take port + accumulator: two operands).
    if(TWO_OP_OPS.includes(op) && args.length!==2){
      throw new Error(`Line ${emuSrcLine(i)}: ${op} requires 2 operands, found ${args.length}`);
    }
    if(ONE_OP_OPS.includes(op) && args.length!==1){
      throw new Error(`Line ${emuSrcLine(i)}: ${op} requires 1 operand, found ${args.length}`);
    }
    if(op==='RET' && args.length!==0 && args.length!==1){
      throw new Error(`Line ${emuSrcLine(i)}: RET requires 0 or 1 operand, found ${args.length}`);
    }
    if(ZERO_OP_OPS.includes(op) && args.length!==0){
      throw new Error(        `Line ${emuSrcLine(i)}: ${op} takes no operands, found ${args.length}`);
    }
    
    instructions.push({addr,op,args,rep,raw:line,srcLine:i,label:labelName});
    addr++;
  }
  // Final label pass with real addresses
  for(let i=0;i<instructions.length;i++){
    if(instructions[i].label)labels[instructions[i].label.toLowerCase()]=instructions[i].addr;
  }
  // Symbol audit — runs AFTER all labels are final (forward references like
  // `jmp done` on line 2 with `done:` on line 10 resolve only once the whole
  // pass-2 sweep has run). See auditInstructionSymbols.
  for(let i=0;i<instructions.length;i++){
    auditInstructionSymbols(instructions[i].args, instructions[i].srcLine);
  }
  // `end <label>` names the entry point like emu8086 (default: origin).
  if(endPoint&&labels[endPoint]!==undefined)codeAddr=labels[endPoint];
  // Re-evaluate every constant against the now-complete tables (code
  // labels included); a changed value can shift the data layout
  // (e.g. `buf db SIZE dup(?)`), so the whole round repeats.
  let constChanged=false;
  for(const d of equDefs){
    const ex=d.kind==='equ'?d.expr:d.expr.replace(/\$/g,String(d.dollar)).replace(/offset\s+/gi,'');
    const v=u16(evalExpr(ex.trim()));
    if(equConsts[d.name]!==v){equConsts[d.name]=v;constChanged=true;}
  }
  if(!constChanged)break;
  } // end assemble rounds
  // Remap step-highlight lines back to the user's original source lines
  // (macro expansion inserts code; without this the gutter drifts).
  if(Array.isArray(emuExpandedLineMap)){
    for(let i=0;i<instructions.length;i++){
      const m=emuExpandedLineMap[instructions[i].srcLine];
      if(m!==undefined)instructions[i].srcLine=m;
    }
  }
  regs.IP=codeAddr;
  } catch(err) {
    logLine('✗ Assembly error: ' + err.message, 'err');
    halted = true;
    throw err;
  }
}

function instAtIP(){return instructions.find(i=>i.addr===regs.IP)||null;}

// ═══════════════════════════════════════════════
// EXECUTE ONE INSTRUCTION
// ═══════════════════════════════════════════════
async function execOne(inst){
  const {op,args}=inst;
  let output='',jumped=false;
  
  const a0=args[0]||'', a1=args[1]||'';
  let dst=a0?resolveOp(a0):null;
  let src=a1?resolveOp(a1):null;
  // MASM-style size inference: a bare (untyped) memory operand takes its
  // width from an 8-bit register on the other side, so `mov [di], al` and
  // `add [si], bl` are BYTE ops instead of smearing a word over the
  // neighbor byte. (Immediates keep the existing byte-fitting heuristic.)
  if(dst&&dst.type==='mem'&&dst.explicit!==true&&src&&src.type==='reg'&&src.bits===8){
    const a=dst.addr;
    dst={type:'mem',addr:a,off:dst.off,bits:8,explicit:true,val:()=>rd8(a),set:v=>wr8(a,v)};
  }
  if(src&&src.type==='mem'&&src.explicit!==true&&dst&&dst.type==='reg'&&dst.bits===8){
    const a=src.addr;
    src={type:'mem',addr:a,off:src.off,bits:8,explicit:true,val:()=>rd8(a),set:v=>wr8(a,v)};
  }
  let dv=dst?dst.val():0;
  let sv=src?src.val():0;
  let bits=dst?dst.bits:16;
  let mask=bits===16?0xFFFF:0xFF;
  const sign=bits===16?0x8000:0x80;

  switch(op){
    case 'MOV': {
      // emu8086 semantics: `mov [addr], imm` with a bare (untyped) memory
      // destination and a byte-fitting immediate assembles as a BYTE move
      // (e.g. the classic VGA "hi-world" example writes chars at even and
      // color attributes at odd addresses). Defaulting to a word write
      // smears the immediate's zero high byte over the neighbor byte.
      if(dst&&src&&dst.type==='mem'&&src.type==='imm'&&dst.explicit!==true&&sv>=-128&&sv<=0xFF){wr8(dst.addr,sv&0xFF);}
      else dst.set(sv&mask);
      break;
    }
    case 'XCHG':{const t=dv;dst.set(sv&mask);src.set(t&mask);break;}
    case 'LEA': if(dst&&src&&src.type==='mem')dst.set(src.off!==undefined?src.off:src.addr); break;
    case 'ADD':{const r=dv+sv;dst.set(setArithFlags(r,bits,dv,sv,false)&mask);break;}
    case 'SUB':{const r=dv-sv;dst.set(setArithFlags(r,bits,dv,sv,true)&mask);break;}
    case 'CMP': setArithFlags(dv-sv,bits,dv,sv,true); break;
    case 'ADC':{const r=dv+sv+flags.CF;dst.set(setArithFlags(r,bits,dv,sv+flags.CF,false)&mask);break;}
    case 'SBB':{const r=dv-sv-flags.CF;dst.set(setArithFlags(r,bits,dv,sv+flags.CF,true)&mask);break;}
    case 'MUL':{
      // Single-operand form: AX (or AL) is the implicit multiplicand, the
      // operand is the multiplier (dv). (Previously used sv, which is 0 for
      // single-operand form and zeroed every MUL .  e.g. Factorial gave 0.)
      if(bits===16){const r=regs.AX*dv;regs.AX=r&0xFFFF;regs.DX=(r>>16)&0xFFFF;flags.CF=flags.OF=regs.DX?1:0;}
      else{const r=(regs.AX&0xFF)*dv;regs.AX=r&0xFFFF;flags.CF=flags.OF=(r>0xFF)?1:0;}
      break;
    }
    case 'IMUL':{const r=s16(regs.AX)*s16(dv);regs.AX=u16(r);regs.DX=u16(r>>16);flags.CF=flags.OF=(regs.DX!==0&&regs.DX!==0xFFFF)?1:0;break;}
    case 'DIV':{
      // DIV uses args[0] as divisor (dv), not args[1]
      const d=dv&mask;
      if(!d){termLine('Divide by zero error','t-err');halted=true;break;}
      if(bits===16){const dd=((regs.DX<<16)|regs.AX)>>>0;regs.AX=Math.floor(dd/d)&0xFFFF;regs.DX=dd%d&0xFFFF;}
      else{const dd=regs.AX;regs.AX=Math.floor(dd/d)&0xFF;regs.AX=(regs.AX&0xFF)|((dd%d)<<8);}
      break;
    }
    case 'IDIV':{
      const d=s16(dv);if(!d){termLine('Divide by zero','t-err');halted=true;break;}
      const dd=s16(regs.DX)*65536+regs.AX;regs.AX=u16(Math.trunc(dd/d));regs.DX=u16(dd%d);break;
    }
    case 'INC':{const r=dv+1;flags.OF=(dv===sign-1)?1:0;flags.AF=((dv&0xF)===0xF)?1:0;dst.set(r&mask);flags.ZF=(r&mask)===0?1:0;flags.SF=(r&mask&sign)?1:0;flags.PF=parity(r&0xFF);break;}
    case 'DEC':{const r=dv-1;flags.OF=(dv===sign)?1:0;flags.AF=((dv&0xF)===0)?1:0;dst.set(u16(r)&mask);flags.ZF=(u16(r)&mask)===0?1:0;flags.SF=(u16(r)&mask&sign)?1:0;flags.PF=parity(u16(r)&0xFF);break;}
    case 'NEG':{const r=(~dv+1)&mask;flags.CF=dv!==0?1:0;flags.ZF=r===0?1:0;flags.SF=(r&sign)?1:0;flags.OF=dv===sign?1:0;flags.PF=parity(r&0xFF);dst.set(r);break;}
    case 'AND':case 'TEST':{const r=dv&sv;flags.CF=0;flags.OF=0;flags.ZF=r===0?1:0;flags.SF=(r&sign)?1:0;flags.PF=parity(r&0xFF);if(op==='AND')dst.set(r&mask);break;}
    case 'OR':{const r=dv|sv;flags.CF=0;flags.OF=0;flags.ZF=r===0?1:0;flags.SF=(r&sign)?1:0;flags.PF=parity(r&0xFF);dst.set(r&mask);break;}
    case 'XOR':{const r=dv^sv;flags.CF=0;flags.OF=0;flags.ZF=r===0?1:0;flags.SF=(r&sign)?1:0;flags.PF=parity(r&0xFF);dst.set(r&mask);break;}
    case 'NOT': dst.set((~dv)&mask); break;
    case 'SHL':case 'SAL':{let c=(sv||1)&0x1F,v=dv;for(let i=0;i<c;i++){flags.CF=(v>>(bits-1))&1;v=(v<<1)&mask;}flags.ZF=v===0?1:0;flags.SF=(v&sign)?1:0;flags.PF=parity(v&0xFF);flags.OF=flags.CF^((v>>((bits-1)))&1);dst.set(v);break;}
    case 'SHR':{let c=(sv||1)&0x1F,v=dv;for(let i=0;i<c;i++){flags.CF=v&1;v=(v>>>1)&mask;}flags.ZF=v===0?1:0;flags.SF=(v&sign)?1:0;flags.PF=parity(v&0xFF);dst.set(v);break;}
    case 'SAR':{let c=(sv||1)&0x1F,v=bits===16?s16(dv):((dv&0x80)?dv-256:dv);for(let i=0;i<c;i++){flags.CF=v&1;v=Math.floor(v/2);}const r=u16(v)&mask;flags.ZF=r===0?1:0;flags.SF=(r&sign)?1:0;flags.PF=parity(r&0xFF);dst.set(r);break;}
    case 'ROL':{let v=dv,c=(sv||1)%bits;for(let i=0;i<c;i++){const msb=(v>>(bits-1))&1;v=((v<<1)&mask)|msb;flags.CF=msb;}dst.set(v);break;}
    case 'ROR':{let v=dv,c=(sv||1)%bits;for(let i=0;i<c;i++){const lsb=v&1;v=((v>>1)&mask)|(lsb<<(bits-1));flags.CF=lsb;}dst.set(v);break;}
    case 'PUSH': regs.SP=u16(regs.SP-2);wr16(regs.SP,dv);break;
    case 'POP':{const v=rd16(regs.SP);regs.SP=u16(regs.SP+2);dst.set(v);break;}
    case 'PUSHF': regs.SP=u16(regs.SP-2);wr16(regs.SP,(flags.CF|(flags.PF<<2)|(flags.AF<<4)|(flags.ZF<<6)|(flags.SF<<7)|(flags.OF<<11)));break;
    case 'POPF':{const f=rd16(regs.SP);regs.SP=u16(regs.SP+2);flags.CF=f&1;flags.PF=(f>>2)&1;flags.AF=(f>>4)&1;flags.ZF=(f>>6)&1;flags.SF=(f>>7)&1;flags.OF=(f>>11)&1;break;}
    case 'JMP':case 'JE':case 'JZ':case 'JNE':case 'JNZ':case 'JG':case 'JGE':case 'JL':case 'JLE':
    case 'JA':case 'JAE':case 'JB':case 'JBE':case 'JS':case 'JNS':case 'JO':case 'JNO':
    case 'JP':case 'JNP':case 'JCXZ':{
      let take=false;
      switch(op){
        case 'JMP':take=true;break;case 'JE':case 'JZ':take=flags.ZF===1;break;
        case 'JNE':case 'JNZ':take=flags.ZF===0;break;
        case 'JG':take=flags.ZF===0&&flags.SF===flags.OF;break;
        case 'JGE':take=flags.SF===flags.OF;break;case 'JL':take=flags.SF!==flags.OF;break;
        case 'JLE':take=flags.ZF===1||flags.SF!==flags.OF;break;
        case 'JA':take=flags.CF===0&&flags.ZF===0;break;case 'JAE':take=flags.CF===0;break;
        case 'JB':take=flags.CF===1;break;case 'JBE':take=flags.CF===1||flags.ZF===1;break;
        case 'JS':take=flags.SF===1;break;case 'JNS':take=flags.SF===0;break;
        case 'JO':take=flags.OF===1;break;case 'JNO':take=flags.OF===0;break;
        case 'JP':take=flags.PF===1;break;case 'JNP':take=flags.PF===0;break;
        case 'JCXZ':take=regs.CX===0;break;
      }
      if(take){const t=args[0].toLowerCase().trim();if(labels[t]!==undefined){regs.IP=labels[t];jumped=true;}}
      break;
    }
    case 'LOOP':{regs.CX=u16(regs.CX-1);if(regs.CX!==0){const t=args[0].toLowerCase();if(labels[t]!==undefined){regs.IP=labels[t];jumped=true;}}break;}
    case 'LOOPE':case 'LOOPZ':{regs.CX=u16(regs.CX-1);if(regs.CX!==0&&flags.ZF===1){const t=args[0].toLowerCase();if(labels[t]!==undefined){regs.IP=labels[t];jumped=true;}}break;}
    case 'LOOPNE':case 'LOOPNZ':{regs.CX=u16(regs.CX-1);if(regs.CX!==0&&flags.ZF===0){const t=args[0].toLowerCase();if(labels[t]!==undefined){regs.IP=labels[t];jumped=true;}}break;}
    case 'CALL':{
      regs.SP=u16(regs.SP-2);wr16(regs.SP,regs.IP);
      const t=args[0].toLowerCase().trim();
      if(labels[t]!==undefined){regs.IP=labels[t];jumped=true;}
      break;
    }
    case 'RET':case 'RETN':{const r=rd16(regs.SP);regs.SP=u16(regs.SP+2);regs.IP=r;jumped=true;if(!instructions.find(i=>i.addr===regs.IP))halted=true;break;}
    
    case 'INT':{
      // Handle BIOS/DOS interrupts used by common 8086 lessons
      const intNum = args[0] ? parseNum(args[0]) : 0;
      
      if(intNum === 0x10) { // INT 10h - BIOS video services
        const func = regs.AX >> 8; // AH = function code
        if(func === 0x00){ termClear(); vgaTouched=false; } // set video mode: fresh screen
        else if(func === 0x01){ /* cursor shape: no visible cursor here */ }
        else if(func === 0x02){ cursorRow=(regs.DX>>8)&0xFF; cursorCol=regs.DX&0xFF; }
        else if(func === 0x03){ regs.DX=((cursorRow&0xFF)<<8)|(cursorCol&0xFF); regs.CX=0x0607; }
        else if(func === 0x05){ /* active display page */ }
        else if(func === 0x06 || func === 0x07){ // scroll window / clear
          const n=regs.AX&0xFF;
          if(n===0) termClear();
          else output+='\n'.repeat(Math.min(n,25));
        }
        else if(func === 0x08){ regs.AX=0x0720; } // read char at cursor: space
        else if(func === 0x09 || func === 0x0A){ // write char CX times
          const cnt=Math.min(Math.max(regs.CX||1,1),2000);
          output+=String.fromCharCode(regs.AX&0xFF).repeat(cnt);
        }
        else if(func === 0x0C){ /* plot pixel: no graphics plane in text mode */ }
        else if(func === 0x0D){ regs.AX=(regs.AX&0xFF00)|0; }
        else if(func === 0x0E){ output += String.fromCharCode(regs.AX & 0xFF); } // teletype
        else if(func === 0x13){ // write string at ES:BP, CX chars
          const len=Math.min(regs.CX,2000);
          const base=segLinear('ES',regs.BP);
          let s='';
          for(let k=0;k<len;k++)s+=String.fromCharCode(rd8(u20(base+k)));
          output+=s;
        }
        else if(regs.AX===0x1003){ /* blink/intensity select */ }
        break;
      }

      if(intNum === 0x16) { // INT 16h - BIOS keyboard services
        const func = regs.AX >> 8; // AH = function code
        if(func === 0x00 || func === 0x10) { // AH=00h/10h: wait for any key press
          // Exactly one key is consumed; the rest stays buffered like real
          // type-ahead (get_string-style loops read a line one key at a time).
          const ch = await readConsoleChar('press any key');
          regs.AX = ch.charCodeAt(0); // AL = ASCII code, AH = scan code (0)
        }
        else if(func === 0x01 || func === 0x11){ // peek: ZF=0 + key if waiting
          if(consoleTypeahead&&consoleTypeahead.length){
            regs.AX=consoleTypeahead.charCodeAt(0); flags.ZF=0;
          } else flags.ZF=1;
        }
        else if(func === 0x02){ regs.AX=(regs.AX&0xFF00)|0; } // shift flags: none
        break;
      }

      if(intNum === 0x21) { // INT 21h - DOS services
        let func = regs.AX >> 8; // AH = function code
        // AH=0Ch re-dispatches to 01h/06h/07h/08h/0Ah after flushing input.
        let again=true;
        while(again){
          again=false;
        switch(func) {
          case 0x00: // AH=00h: terminate (same as 4Ch)
            halted = true;
            break;
          case 0x01: // AH=01h: Read single character with echo
          {
            // DOS type-ahead: a submitted line feeds this read and the ones
            // after it; an empty submit is the Enter key itself (0Dh).
            const ch = await readConsoleChar(lastDosTextPrompt || 'DOS AH=01h input');
            regs.AX = (regs.AX & 0xFF00) | ch.charCodeAt(0);
            output += ch;
          }
            break;
            
          case 0x02: // AH=02h: Write single character (DL = char)
            {
              const ch = String.fromCharCode(regs.DX & 0xFF);
              output += ch;
            }
            break;

          case 0x06: // AH=06h: direct console (DL out, or FFh = non-blocking in)
            {
              const dl=regs.DX&0xFF;
              if(dl===0xFF){
                if(consoleTypeahead&&consoleTypeahead.length){
                  regs.AX=(regs.AX&0xFF00)|(consoleTypeahead.charCodeAt(0)&0xFF);
                  flags.ZF=0;
                } else flags.ZF=1;
              } else output+=String.fromCharCode(dl);
            }
            break;

          case 0x07: // AH=07h: stdin, no echo
          case 0x08: // AH=08h: stdin, no echo (Ctrl-C checked on real DOS)
            {
              const ch = await readConsoleChar('DOS input');
              regs.AX = (regs.AX & 0xFF00) | ch.charCodeAt(0);
            }
            break;

          case 0x0B: // AH=0Bh: input status -> AL=FFh if a key waits
            regs.AX=(regs.AX&0xFF00)|((consoleTypeahead&&consoleTypeahead.length)?0xFF:0x00);
            break;

          case 0x0C: // AH=0Ch: flush input, then run the function in AL
            consoleTypeahead=''; consoleLine='';
            {
              const sub=regs.AX&0xFF;
              if(sub===0x01||sub===0x06||sub===0x07||sub===0x08||sub===0x0A){func=sub;again=true;}
            }
            break;

          case 0x0E: // AH=0Eh: select drive -> AL = drive count
            regs.AX=(regs.AX&0xFF00)|0x02;
            break;

          case 0x19: // AH=19h: current drive -> AL (0 = A:)
            regs.AX=(regs.AX&0xFF00)|0x00;
            break;

          case 0x25: // AH=25h: set interrupt vector AL = DS:DX
            dosVectors[regs.AL]=u16(regs.DX); flags.CF=0;
            break;

          case 0x2A: // AH=2Ah: system date from the host clock
            {
              const d=new Date();
              regs.CX=d.getFullYear();
              regs.DX=(((d.getMonth()+1)&0xFF)<<8)|(d.getDate()&0xFF);
              regs.AX=(regs.AX&0xFF00)|(d.getDay()&0xFF);
              flags.CF=0;
            }
            break;

          case 0x2C: // AH=2Ch: system time from the host clock
            {
              const d=new Date();
              regs.CX=((d.getHours()&0xFF)<<8)|(d.getMinutes()&0xFF);
              regs.DX=((d.getSeconds()&0xFF)<<8)|0;
              flags.CF=0;
            }
            break;

          case 0x30: // AH=30h: DOS version -> 5.0
            regs.AX=0x0005;
            break;

          case 0x35: // AH=35h: get vector AL -> ES:BX
            regs.ES=0; regs.BX=dosVectors[regs.AL]||0;
            break;

          case 0x39: // AH=39h: mkdir (accepted, directories not modeled)
          case 0x3A: // AH=3Ah: rmdir
          case 0x3B: // AH=3Bh: chdir
          case 0x47: // AH=47h: get cwd
          case 0x56: // AH=56h: rename
            flags.CF=0; regs.AX=(regs.AX&0xFF00)|0;
            break;

          case 0x3C: // AH=3Ch: create/truncate file DS:DX -> AX handle
            regs.AX=dosCreate(dosReadAsciiz(segLinear('DS',regs.DX)));
            flags.CF=0;
            break;

          case 0x3D: // AH=3Dh: open file DS:DX -> AX handle
            {
              const h=dosOpen(dosReadAsciiz(segLinear('DS',regs.DX)));
              if(h<0){flags.CF=1;regs.AX=0x0002;}else{regs.AX=h;flags.CF=0;}
            }
            break;

          case 0x3E: // AH=3Eh: close handle BX
            if(dosClose(u16(regs.BX))){flags.CF=0;}else{flags.CF=1;regs.AX=0x0006;}
            break;

          case 0x3F: // AH=3Fh: read CX bytes from BX into DS:DX -> AX count
            {
              const n=dosRead(u16(regs.BX),regs.CX,segLinear('DS',regs.DX));
              if(n<0){flags.CF=1;regs.AX=0x0006;}else{regs.AX=u16(n);flags.CF=0;}
            }
            break;

          case 0x40: // AH=40h: write CX bytes from DS:DX to BX -> AX count
            {
              const n=dosWrite(u16(regs.BX),regs.CX,segLinear('DS',regs.DX));
              if(n<0){flags.CF=1;regs.AX=0x0006;}else{regs.AX=u16(n);flags.CF=0;}
            }
            break;

          case 0x41: // AH=41h: delete file DS:DX
            if(dosDelete(dosReadAsciiz(segLinear('DS',regs.DX)))){flags.CF=0;regs.AX=(regs.AX&0xFF00)|0;}
            else{flags.CF=1;regs.AX=0x0002;}
            break;

          case 0x42: // AH=42h: seek BX by method AL -> DX:AX new position
            {
              const p=dosSeek(u16(regs.BX),regs.AL,(((regs.CX&0xFFFF)<<16)|(regs.DX&0xFFFF))>>>0);
              if(p<0){flags.CF=1;regs.AX=0x0006;}
              else{regs.DX=(p>>>16)&0xFFFF;regs.AX=p&0xFFFF;flags.CF=0;}
            }
            break;
            
          case 0x09: // AH=09h: Write string at DS:DX (ends with '$')
          {
            let addr = segLinear('DS', regs.DX);
            let str = '';
            while(addr < MEM_SIZE) {
              const ch = rd8(addr);
              if(ch === 0x24 || ch === 0) break; // '$' or null terminator
              str += String.fromCharCode(ch);
              addr = u20(addr + 1);
            }
              const plainPrompt = str.replace(/[\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
              lastDosTextPrompt = plainPrompt;
              output += str;
            }
            break;
            
          case 0x0A: // AH=0Ah: Buffered input at DS:DX
          {
            // A line read starts fresh: drop any char-level type-ahead so a
            // previous line's Enter can't leak into this one.
            consoleTypeahead='';
            consoleLine='';
            const base = segLinear('DS', regs.DX);
            const maxChars = rd8(base) || 0;
            const limit = maxChars > 0 ? maxChars : 0;
            // Keystroke line editing with live echo, exactly like a console:
            // characters accumulate visibly, Backspace erases, Enter ends.
            let line='';
            // Replay-log base: a cancel mid-line discards the whole line, so
            // truncate the chars this line already logged .  otherwise resume
            // re-logs them and time-travel replay would diverge. Type-ahead
            // and the open line belong to the discarded line too.
            const inputLogBase=inputLog.length;
            try{
            while(line.length<limit){
              const key = await readConsoleChar(lastDosTextPrompt || 'DOS AH=0Ah input');
              if(key==='\r') break;
              if(key==='\x08'){
                if(line.length){ line=line.slice(0,-1); output+='\x08'; }
                continue;
              }
              line+=key;
              output+=key;
            }
            }catch(lineErr){
              if(typeof isInputCancelled==='function'&&isInputCancelled(lineErr)){
                try{inputLog.length=inputLogBase;}catch(_){}
                consoleTypeahead='';
                consoleLine='';
              }
              throw lineErr;
            }
            output+='\r\n';
            // Anything typed past the limit is discarded (DOS ignores it),
            // and the finished line no longer shows as "so far".
            consoleTypeahead='';
            consoleLine='';
            const chars = line;
              wr8(u20(base + 1), chars.length);
              let addr = u20(base + 2);
              for(const ch of chars) {
                wr8(addr, ch.charCodeAt(0));
                addr = u20(addr + 1);
              }
              wr8(addr, 0x0D); // DOS buffered input terminator
            }
            break;

          case 0x4C: // AH=4Ch: Terminate process with return code in AL
            halted = true;
            break;
            
          default:
            // Unknown DOS function - just continue
            break;
        }
        } // end AH=0Ch re-dispatch loop
      } else if(intNum===0x20 || intNum===0x27) {
        halted = true; // INT 20h terminate / INT 27h TSR-exit
      } else if(intNum===0x11) {
        regs.AX=rd16(0x410); // equipment word from the BIOS data area
      } else if(intNum===0x12) {
        regs.AX=rd16(0x413); // installed RAM (KB) from the BIOS data area
      } else if(intNum===0x1A) {
        if((regs.AX>>8)===0x00){ // midnight tick count (~18.2 ticks/sec)
          const n=new Date();
          const ticks=Math.floor(((n.getHours()*3600+n.getMinutes()*60+n.getSeconds())*182+n.getMilliseconds()*182/1000)/10);
          regs.CX=(ticks>>>16)&0xFFFF;regs.DX=ticks&0xFFFF;regs.AX=(regs.AX&0xFF00)|0;
        }
      } else if(intNum===0x15) {
        if((regs.AX>>8)===0x86){ // microsecond wait (capped so code can't hang)
          const us=(((regs.CX&0xFFFF)*65536+(regs.DX&0xFFFF))>>>0);
          // Small slices so Reset (runCancel) breaks a long wait promptly
          // instead of sleeping through it.
          let left=Math.min(Math.floor(us/1000),2000);
          while(left>0){
            if(typeof runCancel!=='undefined'&&runCancel)break;
            const chunk=Math.min(50,left);
            await new Promise(function(r){setTimeout(r,chunk);});
            left-=chunk;
          }
        }
      } else if(intNum===0x33) {
        regs.AX=0; // no mouse driver installed (mouse examples can't point)
      } else if(intNum===0x19) {
        termLine('INT 19h reboot requested .  halting instead.','t-err');
        halted = true;
      } else {
        // Other interrupt numbers are unsupported in this teaching emulator.
        termLine('Unsupported interrupt: INT ' + args[0] + '. Use hex form (e.g., 21h or 10h).', 't-err');
        halted = true;
      }
      break;
    }
    case 'HLT': halted=true; break;
    case 'CBW': regs.AX=(regs.AX&0x80)?u16((regs.AX&0xFF)|0xFF00):(regs.AX&0xFF); break;
    case 'CWD': regs.DX=(regs.AX&0x8000)?0xFFFF:0; break;
    case 'XLAT': regs.AX=(regs.AX&0xFF00)|rd8(segLinear('DS',u16(regs.BX+(regs.AX&0xFF)))); break;
    case 'NOP':case 'CLC':case 'STC':case 'CLD':case 'STD':case 'CLI':case 'STI':
      if(op==='CLC')flags.CF=0;if(op==='STC')flags.CF=1;
      if(op==='CLD')flags.DF=0;if(op==='STD')flags.DF=1;
      break;
    // ── String instructions (emu8086 §string ops). The assembler folds a
    // `rep/repe/repne` prefix into inst.rep; CX=0 repeats nothing, DF picks
    // the direction, destination is ES:DI and source DS:SI like the hardware.
    case 'MOVSB':case 'MOVSW':case 'LODSB':case 'LODSW':case 'STOSB':case 'STOSW':
    case 'SCASB':case 'SCASW':case 'CMPSB':case 'CMPSW':{
      const isW=/W$/.test(op), n=isW?2:1;
      const usesSI=(op==='MOVSB'||op==='MOVSW'||op==='LODSB'||op==='LODSW'||op==='CMPSB'||op==='CMPSW');
      const usesDI=(op!=='LODSB'&&op!=='LODSW');
      const delta=flags.DF?-n:n;
      let count=inst.rep?u16(regs.CX):1, guard=0;
      while(count-->0&&guard++<2000000){
        const siA=segLinear('DS',regs.SI), diA=segLinear('ES',regs.DI);
        if(op==='MOVSB')wr8(diA,rd8(siA));
        else if(op==='MOVSW')wr16(diA,rd16(siA));
        else if(op==='LODSB')regs.AX=(regs.AX&0xFF00)|rd8(siA);
        else if(op==='LODSW')regs.AX=rd16(siA);
        else if(op==='STOSB')wr8(diA,regs.AX&0xFF);
        else if(op==='STOSW')wr16(diA,regs.AX);
        else if(op==='SCASB'||op==='SCASW'){const v=isW?regs.AX:(regs.AX&0xFF);const m=isW?rd16(diA):rd8(diA);setArithFlags(v-m,isW?16:8,v,m,true);}
        else{const s=isW?rd16(siA):rd8(siA);const d=isW?rd16(diA):rd8(diA);setArithFlags(s-d,isW?16:8,s,d,true);}
        if(usesSI)regs.SI=u16(regs.SI+delta);
        if(usesDI)regs.DI=u16(regs.DI+delta);
        if(inst.rep){
          regs.CX=u16(regs.CX-1);
          if(inst.rep==='REPE'&&flags.ZF!==1)break;
          if(inst.rep==='REPNE'&&flags.ZF!==0)break;
        }
      }
      break;
    }
    // ── BCD / ASCII-adjust (emu8086 bcd_*.asm examples).
    case 'AAA':{let al=regs.AX&0xFF,ah=(regs.AX>>8)&0xFF;if((al&0x0F)>9||flags.AF){al=u8(al+6);ah=u8(ah+1);flags.AF=1;flags.CF=1;}else{flags.AF=0;flags.CF=0;}al&=0x0F;regs.AX=(ah<<8)|al;flags.ZF=al===0?1:0;flags.SF=(al&0x80)?1:0;flags.PF=parity(al);break;}
    case 'AAS':{let al=regs.AX&0xFF,ah=(regs.AX>>8)&0xFF;if((al&0x0F)>9||flags.AF){al=u8(al-6);ah=u8(ah-1);flags.AF=1;flags.CF=1;}else{flags.AF=0;flags.CF=0;}al&=0x0F;regs.AX=(ah<<8)|al;flags.ZF=al===0?1:0;flags.SF=(al&0x80)?1:0;flags.PF=parity(al);break;}
    case 'AAM':{const q=Math.floor((regs.AX&0xFF)/10),r=(regs.AX&0xFF)%10;regs.AX=((q&0xFF)<<8)|(r&0xFF);flags.ZF=r===0?1:0;flags.SF=(r&0x80)?1:0;flags.PF=parity(r);break;}
    case 'AAD':{const v=((((regs.AX>>8)&0xFF)*10)+(regs.AX&0xFF))&0xFF;regs.AX=v;flags.ZF=v===0?1:0;flags.SF=(v&0x80)?1:0;flags.PF=parity(v);break;}
    case 'DAA':{let al=regs.AX&0xFF;const oc=flags.CF;if((al&0x0F)>9||flags.AF){al=u8(al+6);flags.AF=1;}else flags.AF=0;if(al>0x9F||oc){al=u8(al+0x60);flags.CF=1;}else flags.CF=0;regs.AX=(regs.AX&0xFF00)|al;flags.ZF=al===0?1:0;flags.SF=(al&0x80)?1:0;flags.PF=parity(al);break;}
    case 'DAS':{let al=regs.AX&0xFF;const oc=flags.CF;if((al&0x0F)>9||flags.AF){al=u8(al-6);flags.AF=1;}else flags.AF=0;if(al>0x9F||oc){al=u8(al-0x60);flags.CF=1;}else flags.CF=0;regs.AX=(regs.AX&0xFF00)|al;flags.ZF=al===0?1:0;flags.SF=(al&0x80)?1:0;flags.PF=parity(al);break;}
    // ── Far-pointer loads, flag transfers, block stack ops, rotates.
    case 'LES':case 'LDS':{
      const m=parseMemRef(a1);
      // Far pointer: word at [addr] -> register, word at [addr+2] -> segment.
      if(m&&dst&&dst.type==='reg'){dst.set(rd16(m.addr));setReg(op==='LES'?'ES':'DS',rd16(u20(m.addr+2)));}
      break;
    }
    case 'CMC':flags.CF=flags.CF?0:1;break;
    case 'PUSHA':{const vs=[regs.AX,regs.CX,regs.DX,regs.BX,regs.SP,regs.BP,regs.SI,regs.DI];for(const v of vs){regs.SP=u16(regs.SP-2);wr16(regs.SP,v);}break;}
    case 'POPA':{const vs=[];for(let k=0;k<8;k++){vs.push(rd16(regs.SP));regs.SP=u16(regs.SP+2);}regs.DI=vs[0];regs.SI=vs[1];regs.BP=vs[2];regs.BX=vs[4];regs.DX=vs[5];regs.CX=vs[6];regs.AX=vs[7];break;}
    case 'RCL':case 'RCR':{
      const c=(sv||1)&0x1F;let v=dv;
      for(let k=0;k<c;k++){
        if(op==='RCL'){const msb=(v>>(bits-1))&1;const cf=flags.CF;flags.CF=msb;v=((v<<1)&mask)|cf;}
        else{const lsb=v&1;const cf=flags.CF;flags.CF=lsb;v=((v>>>1)&mask)|(cf<<(bits-1));}
      }
      dst.set(v&mask);break;
    }
    case 'LAHF':regs.AX=(regs.AX&0x00FF)|((((flags.SF<<7)|(flags.ZF<<6)|(flags.AF<<4)|(flags.PF<<2)|0x02|flags.CF)&0xFF)<<8);break;
    case 'SAHF':{const ah=(regs.AX>>8)&0xFF;flags.SF=(ah>>7)&1;flags.ZF=(ah>>6)&1;flags.AF=(ah>>4)&1;flags.PF=(ah>>2)&1;flags.CF=ah&1;break;}
    case 'IRET':{
      const nip=rd16(regs.SP);regs.SP=u16(regs.SP+2);
      const nf=rd16(regs.SP);regs.SP=u16(regs.SP+2);
      regs.IP=nip;jumped=true;
      flags.CF=nf&1;flags.PF=(nf>>2)&1;flags.AF=(nf>>4)&1;flags.ZF=(nf>>6)&1;flags.SF=(nf>>7)&1;flags.DF=(nf>>10)&1;flags.OF=(nf>>11)&1;
      if(!instructions.find(x=>x.addr===regs.IP))halted=true;
      break;
    }
    case 'INTO':if(flags.OF){termLine('INTO: overflow is set, but this emulator has no interrupt vector table.','t-err');halted=true;}break;
    case 'IN':{dst.set(ioPorts[u16(sv)]||0);break;}
    // OUT keeps the source width: `out 4, ax` writes a word (traffic
    // lights), `out 7, al` a byte (stepper motor). dst.set would mask.
    case 'OUT':{ioPorts[u16(dv)]=(src&&src.bits===16)?u16(sv):u8(sv);break;}
    default: break; // silently skip unknown/define_ etc
  }
  return{jumped,output};
}

// ═══════════════════════════════════════════════
// INPUT DIALOG
// ═══════════════════════════════════════════════
// DOS-style console type-ahead buffer. A dialog delivers EXACTLY what was
// typed (no auto-Enter): "paul" answers this read with 'p' and queues "aul"
// for following reads; only an explicitly empty submit is the Enter key.
// (Auto-injecting CR after every submit poisoned menu-then-input flows: the
// dialog's own submit Enter leaked into the next read as phantom input.)
// consoleLine mirrors the open line so the dialog can show it.
let consoleTypeahead='';
let consoleLine='';
async function readConsoleChar(promptLabel){
  let ch;
  if(consoleTypeahead.length){
    ch=consoleTypeahead.charAt(0);
    consoleTypeahead=consoleTypeahead.slice(1);
  } else {
    // The program is about to block on input. Refresh the UI NOW so the
    // VGA screen paints (and auto-switches to the Screen tab on first
    // touch) while we wait .  during Run the loop is record-only and never
    // calls updateUI mid-flight, so without this the screen stays blank
    // until the read resolves.
    try{updateUI([]);}catch(e){}
    const val=await getInput(promptLabel);
    // Cancel (button/Esc) unwinds without delivering input: the run/step
    // catch blocks rewind IP to the waiting instruction and pause. This
    // throw happens BEFORE the inputLog push and consoleLine update below,
    // so replay stays deterministic and no phantom input is recorded.
    if(val===INPUT_CANCELLED) throw makeInputCancelled();
    if(!val) ch='\r';
    else if(val.length===1) ch=val;
    else { consoleTypeahead+=val.slice(1); ch=val.charAt(0); }
  }
  // Log every delivered console char for time-travel replay (skipped while
  // replaying .  the replay itself consumes this log in order).
  if(!replaying){
    try{inputLog.push(ch);}catch(e){}
  }
  if(ch==='\r') consoleLine='';
  else consoleLine+=ch;
  return ch;
}
function refreshInputLineState(){
  // Static caption while waiting. The program's own prompt text (menus,
  // questions) is printed on the screen itself .  echoing it here too is
  // what produced the runaway caption.
  try{
    const cap=document.getElementById('terminal-caption');
    if(cap && cap.dataset.waiting==='1'){
      cap.textContent='\u25b6 Program Output \u2014 '+(consoleLine?('line so far "'+consoleLine+'" \u2014 keep typing or press Enter'):'waiting for input: click below and type');
    }
  }catch(e){}
}
// Keystroke console: the dialog behaves like emu8086's screen, not a form.
// Every keypress is delivered to the pending read immediately (the field is
// cleared on each input event, so it never accumulates); Enter delivers CR
// and Backspace delivers BS. No OK-click is ever required to send text,
// which also removes the phantom-Enter problem of submit-based dialogs.
let inputSession=0;
let inputHideTimer=null;
// Cancellation sentinel: resolving the pending input promise with this value
// (via cancelPendingInput, the Cancel button, or Esc) aborts the wait WITHOUT
// delivering input. readConsoleChar turns it into a cancellation throw;
// the run/step catch blocks rewind IP to the waiting instruction and pause.
// Registers, flags, memory, stepCount and the input replay log are untouched,
// so cancellation pauses the program and never corrupts machine state.
// A Symbol can never collide with pasted text; the string is a fallback.
const INPUT_CANCELLED=(typeof Symbol==='function')?Symbol('emu-input-cancelled'):'__emu_input_cancelled__';
function isInputWaiting(){return typeof inputResolve!=='undefined'&&!!inputResolve;}
function isInputCancelled(e){return !!e&&(e===INPUT_CANCELLED||e.__emuInputCancelled===true);}
function makeInputCancelled(){const e=new Error('input cancelled');e.__emuInputCancelled=true;return e;}
// Screen-reader announcements for the input-wait lifecycle (waiting, paused).
// The terminal caption is visual-only; this live region carries the message.
function announceInputWait(msg){
  try{
    const el=document.getElementById('input-wait-status');
    if(!el)return;
    el.textContent='';
    const text=String(msg||'');
    // Clear-then-set so repeated cancels re-announce instead of coalescing.
    setTimeout(function(){try{el.textContent=text;}catch(_){}},30);
  }catch(e){}
}
// Focus return for input-wait cancellation: the editor owns focus again so
// keyboard users land back in their program, not in a dead terminal.
function focusEmuEditorAfterCancel(){
  try{
    if(typeof window.focusEmuEditor==='function'){window.focusEmuEditor();return;}
    if(typeof cmEditor!=='undefined'&&cmEditor&&typeof cmEditor.focus==='function'){cmEditor.focus();return;}
  }catch(e){}
  try{const b=document.getElementById('btn-step');if(b)b.focus();}catch(_){}
}
// Escape hatch for a program blocked on input (unexpected INPUT/INT 21h wait):
// pause at the waiting instruction with machine state intact. Returns true
// when a pending wait was actually released.
function cancelPendingInput(){
  if(!isInputWaiting())return false;
  // Autoplay would otherwise re-step straight back into the same wait.
  try{if(typeof stopPlayback==='function')stopPlayback();}catch(e){}
  try{settleInputResolve(INPUT_CANCELLED);}catch(e){return false;}
  // The awaiting run/step continuation unwinds on a microtask and finishes
  // the pause (IP rewind, announce, editor focus) in its cancel branch.
  return true;
}
function getInput(prompt, opts={}){
  // Silent replay feeding time travel: serve recorded console inputs in
  // order, with no dialog, no waiting chrome, no logging.
  if(replaying){
    const v=replayIdx<inputLog.length?inputLog[replayIdx++]:'';
    return Promise.resolve(v);
  }
  return new Promise(resolve=>{
    bindConsoleTerm();
    inputSession++;
    if(inputHideTimer){clearTimeout(inputHideTimer);inputHideTimer=null;}
    setTermWaitingUI(true);
    paintMachState('waiting');
    inputResolve=resolve;
  });
}
function setTermWaitingUI(on){
  try{
    const term=document.getElementById('terminal');
    const cap=document.getElementById('terminal-caption');
    if(on){
      if(term){
        term.classList.add('term-waiting');
        term.setAttribute('aria-label','Program output. Waiting for input .  click here and type.');
        try{term.focus({preventScroll:false});}catch(e){try{term.focus();}catch(_){}}
      }
      if(cap)cap.dataset.waiting='1';
      refreshInputLineState();
      // Escape hatch visibility: show once per wait (multi-key line reads
      // re-enter this function per keystroke .  only announce the transition
      // so screen readers are not spammed).
      try{
        const row=document.getElementById('input-wait-actions');
        if(row&&row.hasAttribute('hidden')){
          row.removeAttribute('hidden');
          announceInputWait('Program is waiting for input. Type in the output console, or press Cancel or Escape to pause .  the program stays paused with no state lost.');
        }
      }catch(_){}
    } else {
      if(term){
        term.classList.remove('term-waiting');
        term.setAttribute('aria-label','Program output');
      }
      if(cap){delete cap.dataset.waiting;cap.textContent='▶ Program Output';}
      try{
        const row=document.getElementById('input-wait-actions');
        if(row&&!row.hasAttribute('hidden'))row.setAttribute('hidden','');
      }catch(_){}
    }
  }catch(e){}
}
// Idle auto-clear: when reads stop arriving, the waiting chrome fades shortly
// after .  unless another read arrives first (input loops reuse the state
// with no flicker).
function settleInputResolve(value){
  const r=inputResolve; inputResolve=null;
  paintMachState(machBase);
  const gen=inputSession;
  if(inputHideTimer)clearTimeout(inputHideTimer);
  inputHideTimer=setTimeout(()=>{
    inputHideTimer=null;
    if(gen===inputSession && !inputResolve) setTermWaitingUI(false);
  },350);
  if(r)r(value);
}
function bindConsoleTerm(){
  let term=null;
  try{term=document.getElementById('terminal');}catch(e){return;}
  if(!term||term.dataset.consoleBound)return;
  term.dataset.consoleBound='1';
  term.addEventListener('keydown',(e)=>{
    if(!inputResolve)return;
    if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    // Documented exit for an unexpected wait: Esc pauses at the waiting
    // instruction with registers/IP intact (never delivered as input).
    if(e.key==='Escape'||e.key==='Esc'){e.preventDefault();cancelPendingInput();return;}
    if(e.key==='Enter'){e.preventDefault();settleInputResolve('\r');}
    else if(e.key==='Backspace'){e.preventDefault();settleInputResolve('\x08');}
    else if(e.key&&e.key.length===1){e.preventDefault();settleInputResolve(e.key);}
    // Other keys (arrows, Tab, …) keep default behavior for accessibility.
  });
  term.addEventListener('paste',(e)=>{
    if(!inputResolve)return;
    let t='';
    try{
      if(e.clipboardData)t=e.clipboardData.getData('text');
      else if(window.clipboardData)t=window.clipboardData.getData('Text');
    }catch(_){}
    if(!t)return;
    e.preventDefault();
    settleInputResolve(t);
  });
}
function resolveInput(){
  // Legacy popup button (overlay retired): still sends Enter if ever shown.
  settleInputResolve('\r');
}
// Explicit Enter key: submits an empty line, which readConsoleChar delivers
// as the CR terminator .  no typing needed to finish a line.
function resolveInputEnter(){
  settleInputResolve('\r');
}

// ═══════════════════════════════════════════════
// UI HELPERS
// ═══════════════════════════════════════════════
// Output tabs (Output / Screen / Log): one console card instead of three
// stacked boxes. Namespaced (.otab) so nothing else queries '.tab' globally.
function switchOutTab(name,el){
  const target=(name==='log')?name:'output';
  try{
    document.querySelectorAll('.out-tabs [role="tab"]').forEach(function(t){
      const on=t.dataset.otab===target;
      t.classList.toggle('active',on);
      t.setAttribute('aria-selected',on?'true':'false');
      t.tabIndex=on?0:-1;
    });
    ['output','log'].forEach(function(k){
      const p=document.getElementById('out-'+k);
      if(!p)return;
      if(k===target)p.removeAttribute('hidden');
      else p.setAttribute('hidden','');
    });
  }catch(e){}
}
try{
  const outBar=document.querySelector('.out-tabs');
  if(outBar&&!outBar.dataset.tabsBound){
    outBar.dataset.tabsBound='true';
    outBar.addEventListener('keydown',function(e){
      const tabs=Array.from(this.querySelectorAll('[role="tab"]'));
      if(!tabs.length)return;
      const cur=tabs.indexOf(document.activeElement);
      if(cur<0)return;
      let nxt=null;
      if(e.key==='ArrowRight'||e.key==='ArrowDown')nxt=(cur+1)%tabs.length;
      else if(e.key==='ArrowLeft'||e.key==='ArrowUp')nxt=(cur-1+tabs.length)%tabs.length;
      else if(e.key==='Home')nxt=0;
      else if(e.key==='End')nxt=tabs.length-1;
      else return;
      e.preventDefault();
      const target=tabs[nxt];
      if(target){
        try{target.focus();}catch(_e){}
        const nm=target.getAttribute('data-otab');
        if(nm)switchOutTab(nm);
      }
    });
  }
}catch(e){}
// Collapsible output console: hides the panes and gives the room back to
// the editor. Pure view state .  execution and logging continue underneath.
function toggleOutPanes(){
  try{
    const wrap=document.querySelector('.editor-wrap');
    const btn=document.getElementById('btn-out-collapse');
    if(!wrap)return;
    const collapsed=wrap.classList.toggle('out-collapsed');
    if(btn){
      btn.setAttribute('aria-pressed',collapsed?'true':'false');
      btn.title=collapsed?'Expand output panel':'Collapse output panel';
      btn.setAttribute('aria-label',btn.title);
    }
    if(typeof refreshEmuEditor==='function'){refreshEmuEditor();setTimeout(refreshEmuEditor,120);}
  }catch(e){}
}
function updateUI(changed=[]){
  ['AX','BX','CX','DX','SI','DI','SP','BP'].forEach(r=>{
    const v=regs[r]||0;
    document.getElementById('v-'+r).textContent=toH4(v);
    document.getElementById('r-'+r).classList.toggle('changed',changed.includes(r));
    const sub=document.getElementById('s-'+r);
    if(sub){const l=r[0];sub.textContent=`${l}H=${toH2((v>>8)&0xFF)} ${l}L=${toH2(v&0xFF)}`;}
  });
  const ip=regs.IP||0;
  document.getElementById('ip-display').textContent='IP: '+toH4(ip);
  document.getElementById('sb-ip').textContent=toH4(ip);
  ['ZF','CF','SF','OF','PF','DF','AF'].forEach(f=>{
    const v=flags[f]||0;
    document.getElementById('fv-'+f).textContent=v;
    document.getElementById('f-'+f).classList.toggle('set',v===1);
  });
  // Only show data/code memory writes (below 0x8000), exclude stack area
  const allMk=Object.keys(memWrites);
  const mk=allMk.filter(k=>+k<0x8000);
  const md=document.getElementById('mem-view');
  if(!mk.length){md.innerHTML='<div class="empty-teach"><div class="empty-teach-title"><i class="fa-solid fa-microchip"></i> No memory writes yet</div><div class="empty-teach-body">Stores appear here after a store runs. Press Step (F10) - watch AX and ZF update first.</div></div>';}
  else{
    let h='<table class="mem-table"><tr><th>addr</th><th>hex</th><th>dec</th></tr>';
    mk.sort((a,b)=>+a-+b).slice(0,20).forEach(k=>{const v=memWrites[k];h+=`<tr class="used"><td>${(+k).toString(16).toUpperCase().padStart(4,'0')}h</td><td>${toH2(v)}</td><td>${v}</td></tr>`;});
    if(mk.length>20)h+=`<tr><td colspan="3" style="color:var(--text-muted)">+${mk.length-20} more</td></tr>`;
    h+='</table>';md.innerHTML=h;
  }
  document.getElementById('sb-steps').textContent=stepCount;
  document.getElementById('sb-mem').textContent=mk.length;
  // Glanceable progress on the Steps tab (hidden until the first step).
  try{
    const badge=document.getElementById('tab-badge-steps');
    if(badge){
      if(stepCount>0){badge.hidden=false;badge.textContent=stepCount>999?'999+':String(stepCount);}
      else badge.hidden=true;
    }
  }catch(e){}
  ['DS','ES','SS','CS'].forEach(r=>{
    const vEl=document.getElementById('v-'+r);
    if(vEl)vEl.textContent=toH4(regs[r]||0);
    const rEl=document.getElementById('r-'+r);
    if(rEl)rEl.classList.toggle('changed',changed.includes(r));
  });
  renderVgaScreen();
}
// Render CGA text video RAM (80x25 char+attribute cells) into the screen
// panel. Hidden until the program actually writes to video memory.
function renderVgaScreen(){
  const wrap=document.getElementById('vga-wrap');
  const el=document.getElementById('vga-screen');
  if(!wrap||!el)return;
  // The screen lives inside the Output pane now (no separate Screen tab):
  // it simply appears below the terminal on first video-memory touch.
  const show=!!vgaTouched;
  wrap.style.display=show?'':'none';
  if(!show)return;
  let lastRow=0;
  for(let r=VGA_ROWS-1;r>=0;r--){
    let blank=true;
    for(let c=0;c<VGA_COLS;c++){const cell=vgaCell(r,c);if(cell.ch!==0x20&&cell.ch!==0x00){blank=false;break;}}
    if(!blank){lastRow=r;break;}
  }
  let h='';
  const textLines=[];
  for(let r=0;r<=lastRow;r++){
    let plain='';
    h+='<div class="vga-row" aria-hidden="true">';
    for(let c=0;c<VGA_COLS;c++){
      const cell=vgaCell(r,c);
      const fg=VGA_PALETTE[cell.attr&0x0F]||'#aaaaaa';
      const bg=VGA_PALETTE[(cell.attr>>4)&0x0F]||'#000000';
      // 0x00 = cleared cell (space); other control codes have no CGA glyph
      // here, so show a middle dot rather than nothing.
      const ch=cell.ch===0x00?' ':(cell.ch<32||cell.ch>126?'&#183;':escH(String.fromCharCode(cell.ch)));
      h+='<span style="color:'+fg+';background:'+bg+'">'+ch+'</span>';
      const code=cell.ch===0x00?0x20:cell.ch;
      plain+=(code>=32&&code<=126)?String.fromCharCode(code):' ';
    }
    h+='</div>';
    textLines.push(plain.replace(/\s+$/,''));
  }
  el.innerHTML=h||'<div class="mem-empty" aria-hidden="true">screen empty</div>';
  try{
    const nonBlank=textLines.filter(function(l){return l.trim().length>0;});
    let summary='Video screen empty';
    if(nonBlank.length){
      let preview=nonBlank.slice(0,3).map(function(l){return l.trim().slice(0,60);}).join(' / ');
      if(preview.length>160) preview=preview.slice(0,157)+'...';
      summary='Video screen: '+preview;
      if(nonBlank.length>3) summary+=' (+'+(nonBlank.length-3)+' more lines)';
    }
    el.setAttribute('aria-label',summary);
  }catch(e){}
}
function logLine(msg,cls=''){const b=document.getElementById('log');if(!b)return;const d=document.createElement('div');d.className='log-line '+cls;d.textContent=msg;b.appendChild(d);b.scrollTop=b.scrollHeight;}
function logClear(){document.getElementById('log').innerHTML='';}
// Terminal uses a live-span line model: the current line stays editable so
// backspace (from line-editing input like get_string) deletes visibly,
// exactly like the emu8086 screen. Newlines materialize the line.
let termBuffer = '';
let termCls = 't-out';
let termLive = null;
const TERM_MAX_NODES = 400;
// Typewriter reveal: program output draws char-by-char like a real console
// instead of appearing in bulk. Long backlogs flush instantly (catch-up) so
// big dumps never crawl; reduced-motion users get instant output.
let termQueue = [];
let termPumpTimer = null;
let termTypewriterOn = true;
try{ termTypewriterOn = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }catch(e){}
const TYPEWRITER_MS = 14;
const TYPEWRITER_CATCHUP = 240;

function termTrimNodes(el){
  while(el.children.length>TERM_MAX_NODES){
    if(el.firstChild===termLive) break;
    el.removeChild(el.firstChild);
  }
  if(termLive && !termLive.parentNode) termLive=null;
  el.scrollTop=el.scrollHeight;
}
function termPaint(){
  const el=document.getElementById('terminal');
  if(!termLive){
    termLive=document.createElement('span');
    termLive.className=termCls;
    el.appendChild(termLive);
  }
  termLive.textContent=termBuffer;
  termTrimNodes(el);
}
function termNewline(){
  const el=document.getElementById('terminal');
  if(termLive){ termLive.textContent=termBuffer+'\n'; termLive=null; }
  else{
    const sp=document.createElement('span');
    sp.className=termCls;
    sp.textContent='\n';
    el.appendChild(sp);
  }
  termBuffer='';
  termTrimNodes(el);
}
function termWrite(text, cls='t-out', newline=false){
  try{
    var termEl=document.getElementById('terminal');
    if(termEl&&termEl.querySelector('.empty-teach')){termEl.innerHTML='';termBuffer='';termLive=null;}
  }catch(e){}
  text=String(text==null?'':text).replace(/\x07/g,'').replace(/\r\n?/g,'\n');
  if(!termTypewriterOn){
    if(cls!==termCls){ termLive=null; termBuffer=''; termCls=cls; }
    for(const ch of text){
      if(ch==='\b'){ termBuffer=termBuffer.slice(0,-1); }
      else if(ch==='\n'){ termNewline(); }
      else termBuffer+=ch;
    }
    if(newline) termNewline(); else termPaint();
    return;
  }
  for(const ch of text){
    if(ch==='\b'){ termBackspace(); }
    else if(ch==='\n'){ termQueue.push({nl:true}); }
    else termQueue.push({ch, cls});
  }
  if(newline) termQueue.push({nl:true});
  pumpTypewriter();
}
// A backspace cancels the newest not-yet-shown character first; only when
// the queue is empty does it delete from the visible line.
function termBackspace(){
  while(termQueue.length){
    const last=termQueue.pop();
    if(last.nl){ termQueue.push(last); return; }
    return;
  }
  termBuffer=termBuffer.slice(0,-1);
  termPaint();
}
function termRevealOne(item){
  if(item.nl){ termNewline(); return; }
  if(item.cls!==termCls){ termLive=null; termBuffer=''; termCls=item.cls; }
  termBuffer+=item.ch;
  termPaint();
}
function revealAllQueued(){
  while(termQueue.length) termRevealOne(termQueue.shift());
}
function termPumpTick(){
  if(!termQueue.length){
    if(termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
    return;
  }
  if(termQueue.length>TYPEWRITER_CATCHUP) revealAllQueued();
  else termRevealOne(termQueue.shift());
  if(!termQueue.length && termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
}
function pumpTypewriter(){
  if(termPumpTimer||!termQueue.length) return;
  termPumpTimer=setInterval(termPumpTick, TYPEWRITER_MS);
}
function termFlush(){
  pumpTypewriter();
}
function termLine(text,cls='t-out'){ termWrite(text,cls,true); }
function termAppend(text,cls='t-out'){ termWrite(text,cls,false); }
function termClear(){
  termQueue=[];
  if(termPumpTimer){clearInterval(termPumpTimer);termPumpTimer=null;}
  document.getElementById('terminal').innerHTML='<div class="empty-teach"><div class="empty-teach-title"><i class="fa-solid fa-terminal"></i> No output yet</div><div class="empty-teach-body">Program output appears here. Run the sample, then press Step (F10) to watch it work.</div></div>';
  termBuffer='';
  termLive=null;
}
function setButtons(d){
  // Reset is NEVER disabled: it is the emergency brake for runaway runs
  // (infinite loops, long waits). Everything else locks during execution.
  ['btn-run','btn-step','btn-back','btn-play','btn-speed'].forEach(id=>{try{const b=document.getElementById(id);if(b)b.disabled=d;}catch(e){}});
  try{const r=document.getElementById('btn-reset');if(r)r.disabled=false;}catch(e){}
}
// ── Autoplay: steps on a timer; naturally yields at input prompts because
// stepOnce stays `running` while awaiting console input. ──
let playTimer=null, playStepping=false;
// Playback speeds (ms per step): 1x, 2x, 4x. Persisted like panel layout.
const PLAY_SPEEDS=[{label:'1×',ms:300},{label:'2×',ms:140},{label:'4×',ms:60}];
let playSpeedIdx=1;
try{
  const saved=parseInt(localStorage.getItem('emulatorPlaySpeed')||'',10);
  if(saved>=0&&saved<PLAY_SPEEDS.length)playSpeedIdx=saved;
}catch(e){}
function playDelay(){return PLAY_SPEEDS[playSpeedIdx].ms;}
function isPlaying(){return playTimer!==null;}
function startPlayTimer(){
  if(playTimer)clearInterval(playTimer);
  playTimer=setInterval(()=>{playTick().catch(()=>stopPlayback());},playDelay());
}
function cyclePlaySpeed(){
  playSpeedIdx=(playSpeedIdx+1)%PLAY_SPEEDS.length;
  try{localStorage.setItem('emulatorPlaySpeed',String(playSpeedIdx));}catch(e){}
  paintSpeedButton();
  // A live playback picks the new pace immediately.
  if(isPlaying())startPlayTimer();
}
function paintSpeedButton(){
  try{
    const b=document.getElementById('btn-speed');
    if(!b)return;
    b.textContent=PLAY_SPEEDS[playSpeedIdx].label;
    b.title='Playback speed: '+PLAY_SPEEDS[playSpeedIdx].label+' (click to change)';
    b.setAttribute('aria-label','Playback speed '+PLAY_SPEEDS[playSpeedIdx].label+'. Activate to change.');
  }catch(e){}
}
function paintPlayButton(){
  try{
    const b=document.getElementById('btn-play');
    if(!b)return;
    const playing=isPlaying();
    b.innerHTML=playing?'<i class="fa-solid fa-pause"></i> Pause':'<i class="fa-solid fa-play"></i> Play';
    b.setAttribute('aria-pressed',playing?'true':'false');
  }catch(e){}
}
function stopPlayback(){
  if(playTimer){clearInterval(playTimer);playTimer=null;}
  paintPlayButton();
}
async function playTick(){
  if(!isPlaying())return;
  if(running)return;
  if(halted){stopPlayback();return;}
  playStepping=true;
  try{await stepOnce({scroll:false});}
  catch(e){stopPlayback();return;}
  finally{playStepping=false;}
  if(halted)stopPlayback();
}
function togglePlay(){
  if(isPlaying()){stopPlayback();return;}
  // emu8086-style pre-gate: never start autoplay on a program the editor
  // linter rejects, or on a stale image after mid-run source edits. (When
  // halted, Play first resets — the fresh run assembles from the editor.)
  if(blockOnEditorErrors('Play'))return;
  if(!halted&&stepCount>0&&lastAssembledSrc&&typeof getEditorValue==='function'&&getEditorValue().trim()!==lastAssembledSrc){
    logLine('✗ Program changed since this run started. Press Reset, then Play again.','err');
    setMachState('error');
    return;
  }
  // At the end of a program, Play restarts from the top like Run does.
  if(halted){resetAll();}
  startPlayTimer();
  paintPlayButton();
  paintSpeedButton();
}
// Live machine state for the statusbar pill: READY / RUNNING / WAITING /
// HALTED / ERROR. machBase is the resting state; input waits paint WAITING
// and restore the base on resolve.
let machBase='ready';
function paintMachState(s){
  try{
    const el=document.getElementById('mach-state');
    if(!el)return;
    el.dataset.state=s;
    el.textContent=String(s||'ready').toUpperCase();
  }catch(e){}
}
function setMachState(s){machBase=s;paintMachState(s);}
// Phones: after a run, bring the console into view (it sits far below the
// editor in the stacked layout). Desktop keeps focus where it is.
function revealEmuOutput(){
  try{
    const narrow=window.matchMedia&&window.matchMedia('(max-width: 768px)').matches;
    if(!narrow)return;
    if(typeof setEmuMobileView==='function')setEmuMobileView('code');
    if(typeof switchOutTab==='function')switchOutTab('output');
    const term=document.getElementById('terminal');
    if(!term||typeof term.scrollIntoView!=='function')return;
    const reduceMotion=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    term.scrollIntoView({behavior:reduceMotion?'auto':'smooth',block:'nearest'});
  }catch(e){}
}
// Keyboard shortcuts: Ctrl+Enter = run, F10 = step. Ignored while the
// program waits for console input (keystrokes belong to the program then).
document.addEventListener('keydown',e=>{
  try{
    if(typeof inputResolve!=='undefined'&&inputResolve){
      // Esc is the documented exit from an unexpected input wait even when
      // focus has moved off the terminal (e.g. tabbed to Cancel). IME-safe:
      // composition Escape must keep its editing behavior.
      if((e.key==='Escape'||e.key==='Esc')&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
        e.preventDefault();
        if(typeof cancelPendingInput==='function')cancelPendingInput();
      }
      return;
    }
    const mod=e.ctrlKey||e.metaKey;
    if(mod&&(e.key==='Enter'||e.key==='Return')){e.preventDefault();if(typeof runFull==='function')runFull();}
    else if(e.key==='F10'){e.preventDefault();if(typeof stepOnce==='function')stepOnce();}
  }catch(_){}
});
function getChangedRegs(before){return Object.keys(regs).filter(r=>regs[r]!==before[r]);}
function getChangedFlags(before){return Object.keys(flags).filter(f=>flags[f]!==before[f]);}

function formatRegisterTrace(changed,before,after){
  return (changed||[]).map(function(r){
    return `${r}: ${toH4(before[r])} -> ${toH4(after[r])}`;
  });
}

function formatFlagTrace(changed,before,after){
  return (changed||[]).map(function(f){
    return `${f}: ${before[f]} -> ${after[f]}`;
  });
}

// Steps panel
let stepHistory=[];
let lastStepEl=null;
const STEP_RENDER_CAP=150;
// ── Scroll-follow helpers: Steps/Explain panels only stick to the latest
// entry while the user is already near the bottom. If the user has scrolled
// up to read an earlier step, new entries append quietly without yanking
// the view away to the latest step. ──
function getPanelScroller(listId, tabId){
  // The actual scrollable element is the .right-content wrapper
  // (#tab-steps), not the inner list itself.
  return document.getElementById(tabId) || document.getElementById(listId);
}
function isNearBottom(scroller, threshold){
  try{
    if(!scroller) return true;
    // A hidden tab (display:none) has no meaningful scroll position —
    // report "not following" so background appends never yank it; the
    // user's position is preserved for when they open the tab.
    const style=(window.getComputedStyle)?window.getComputedStyle(scroller):null;
    if(style && style.display==='none') return false;
    if(scroller.scrollHeight<=scroller.clientHeight+1) return true;
    return (scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight)<=(threshold||80);
  }catch(e){ return true; }
}
function stickToBottomIfFollowing(scroller, wasNearBottom){
  try{
    if(!scroller||!wasNearBottom) return;
    scroller.scrollTop=scroller.scrollHeight;
  }catch(e){}
}
// ── Time travel: full display records (capped), consumed-input log for
// deterministic replay, and furthest-step bookkeeping. ──
let stepRecords=[];
const STEP_RECORD_CAP=2000;
let inputLog=[];
let replaying=false, replayIdx=0;
let totalExecuted=0, maxStep=0, haltStep=null;
let lastAssembledSrc='';
function pushStepRecord(o){
  o.idx=replaying?stepRecords.length:totalExecuted;
  stepRecords.push(o);
  if(stepRecords.length>STEP_RECORD_CAP)stepRecords.splice(0,stepRecords.length-STEP_RECORD_CAP);
  if(!replaying){totalExecuted++;if(totalExecuted>maxStep)maxStep=totalExecuted;}
}
function addStepEntry(inst,changedRegs,beforeRegs,afterRegs,changedFlags,beforeFlags,afterFlags,output){
  stepHistory.push({
    inst,
    changedRegs:changedRegs||[],
    changedFlags:changedFlags||[]
  });
  pushStepRecord({inst:{raw:inst.raw,srcLine:inst.srcLine,addr:inst.addr},
    changedRegs:changedRegs||[],beforeRegs,afterRegs,
    changedFlags:changedFlags||[],beforeFlags,afterFlags,output:output||''});
  const el=document.getElementById('step-list');
  const stepScroller=getPanelScroller('step-list','tab-steps');
  const stepFollow=isNearBottom(stepScroller);
  if(!el.querySelector('.step-entry')){el.innerHTML='';el.dataset.renderCount='0';lastStepEl=null;}
  if(lastStepEl&&lastStepEl.parentNode===el)lastStepEl.classList.remove('current');
  const d=renderStepRecord(stepRecords[stepRecords.length-1]);
  el.appendChild(d);lastStepEl=d;
  // Cap rendered entries so long runs (loops!) can't flood the DOM; the full
  // trace stays in stepHistory. A counter note keeps the numbering honest.
  let n=parseInt(el.dataset.renderCount||'0',10)+1;
  const over=n-STEP_RENDER_CAP;
  if(over>0){
    for(let k=0;k<over;k++){const first=el.querySelector('.step-entry');if(first)el.removeChild(first);}
    n=STEP_RENDER_CAP;
    let note=el.querySelector('.step-cap-note');
    if(!note){note=document.createElement('div');note.className='step-cap-note';el.insertBefore(note,el.firstChild);}
    note.textContent='showing latest '+STEP_RENDER_CAP+' of '+stepHistory.length+' steps';
  }
  el.dataset.renderCount=String(n);
  stickToBottomIfFollowing(stepScroller, stepFollow);
}
// Build (but do not attach) a step-list entry from a stored record. The
// entry jumps to its step when clicked .  the scrubber for time travel.
function renderStepRecord(rec){
  const d=document.createElement('div');
  d.className='step-entry current';
  d.style.cursor='pointer';
  d.title='Jump to step '+rec.idx;
  const regTrace=formatRegisterTrace(rec.changedRegs,rec.beforeRegs,rec.afterRegs);
  const flagTrace=formatFlagTrace(rec.changedFlags,rec.beforeFlags,rec.afterFlags);
  const traceParts=[];
  if(regTrace.length) traceParts.push(`<div class="chip-row">${buildChips(regTrace,'chip chip-reg')}</div>`);
  if(flagTrace.length) traceParts.push(`<div class="chip-row">${buildChips(flagTrace,'chip chip-muted')}</div>`);
  // Fold the one-line "what this instruction did" explanation into the step
  // list (it used to duplicate in the AI Tutor as a "Step note" bubble).
  let explainHtml='';
  try{
    const local=localStepExplain(rec.inst,[]);
    if(local&&local.what) explainHtml=`<div class="step-explain">${escH(local.what)}</div>`;
  }catch(e){}
    const instrText=escH(rec.inst.raw);
  const instrSpan=`<span class="step-instr">${instrText}</span>`;
  d.innerHTML=`
    <div class="step-row">
      <span class="step-num">[${String(rec.idx).padStart(2,'0')}]</span>
      <span class="step-instr-cell">${instrSpan}</span>
      <button class="step-explain-btn" title="Explain this step" aria-label="Explain this step" onclick="explainStepRecord(${rec.idx})">
        <i class="fa-solid fa-circle-question"></i>
      </button>
    </div>
    ${explainHtml}
    ${traceParts.join('')}
  `;
  // Clicking the body (not the explain button) jumps to the step.
  d.addEventListener('click',function(e){
    // Don't jump if the explain button (or its icon) was clicked.
    if(e.target.closest && e.target.closest('.step-explain-btn')) return;
    gotoStep(rec.idx);
  });
  return d;
}
function rebuildStepList(){
  const el=document.getElementById('step-list');
  const stepScroller=getPanelScroller('step-list','tab-steps');
  const stepFollow=isNearBottom(stepScroller);
  el.innerHTML='';el.dataset.renderCount='0';lastStepEl=null;
  const start=Math.max(0,stepRecords.length-STEP_RENDER_CAP);
  stepRecords.slice(start).forEach(rec=>{
    const d=renderStepRecord(rec);
    el.appendChild(d);lastStepEl=d;
  });
  el.dataset.renderCount=String(stepRecords.length-start);
  if(start>0){
    const note=document.createElement('div');
    note.className='step-cap-note';
    note.textContent='showing latest '+STEP_RENDER_CAP+' of '+stepCount+' steps';
    el.insertBefore(note,el.firstChild);
  }
  stickToBottomIfFollowing(stepScroller, stepFollow);
}
// (resetTutorThread lives in the AI TUTOR CHAT module below.)
// Jump to an earlier step by silently replaying from scratch with the
// recorded console inputs (deterministic core ⇒ identical states).
// Forward motion after a jump continues live .  no replay needed.
async function gotoStep(k){
  k=Math.max(0,Math.min(Math.floor(k)||0,maxStep));
  if(replaying)return;
  if(isPlaying())stopPlayback();
  if(typeof running!=='undefined'&&running)return;
  if(typeof inputResolve!=='undefined'&&inputResolve){logLine('program is waiting for input .  press Esc or Cancel below the output to pause first','info');return;}
  if(k===stepCount&&stepRecords.length)return;
  if(!lastAssembledSrc){logLine('nothing to rewind to yet','info');return;}
  // Same cooperative pattern as runFull: Reset sets runCancel as its
  // emergency brake, so arm it false here and watch for it mid-replay.
  runCancel=false;
  replaying=true; replayIdx=0;
  try{
    consoleTypeahead='';consoleLine='';
    assemble(lastAssembledSrc);
    stepRecords=[];
    let count=0, guard=0;
    const REPLAY_YIELD_EVERY=500;
    while(count<k&&!halted&&guard++<200000){
      // A Reset during a yield owns the UI now .  stand down without painting.
      if(runCancel)return;
      const inst=instAtIP();
      if(!inst){halted=true;break;}
      regs.IP=u16(regs.IP+1);
      const before={...regs},beforeFlags={...flags};
      const r=await execOne(inst);
      pushStepRecord({inst:{raw:inst.raw,srcLine:inst.srcLine,addr:inst.addr},
        changedRegs:getChangedRegs(before),beforeRegs:before,afterRegs:{...regs},
        changedFlags:getChangedFlags(beforeFlags),beforeFlags,afterFlags:{...flags},
        output:(r&&r.output)||''});
      count++;
      // Replay otherwise runs on microtasks only .  yield periodically so
      // long replays never freeze the tab.
      if(count%REPLAY_YIELD_EVERY===0)await new Promise(function(resolve){setTimeout(resolve,0);});
    }
    if(runCancel)return;
    stepCount=count;
    // Continue the global step numbering from the jumped-to position so live
    // steps after the jump keep timeline-consistent idx values.
    totalExecuted=count;
    renderTimeTravelState();
  }finally{replaying=false;}
}
function renderTimeTravelState(){
  updateUI([]);
  // Rebuild the console transcript from recorded outputs (animation off).
  const wasTW=termTypewriterOn;
  termTypewriterOn=false;
  try{
    termClear();
    let text='';
    for(const r of stepRecords)text+=r.output||'';
    if(text)termAppend(text);
  }finally{termTypewriterOn=wasTW;}
  rebuildStepList();
  resetTutorThread('Time travel reset the AI tutor thread .  ask anything about the step you jumped to.');
  const inst=instAtIP();
  if(inst&&typeof window.highlightExecutionLine==='function')window.highlightExecutionLine(inst.srcLine);
  halted=(haltStep!==null&&stepCount>=haltStep);
  endedNoticeShown=halted;
  if(halted){logLine('.  jumped to step '+stepCount+' (halted) . ','dim');setMachState('halted');}
  else{logLine('.  jumped to step '+stepCount+' . ','dim');setMachState('ready');}
}

// ═══════════════════════════════════════════════
// AI EXPLANATIONS
// ═══════════════════════════════════════════════

// ── Server proxy ─────────────────────────────────────────────────────────────
// The AI tutor is a same-origin proxy: POST /api/tutor (also mounted on the
// local Express backend at backend/server.js). The provider API key lives ONLY
// in the server environment (AI_PROVIDER / AI_API_KEY / AI_MODEL), so it never
// appears in DevTools .  not in Network headers, not in localStorage — and every
// signed-in visitor uses the same shared server key, exactly like /api/ai-lesson.
function tutorApiUrl(){
  return ((window.SUPABASE_CONFIG&&window.SUPABASE_CONFIG.apiBase)||'')+'/api/tutor';
}
// Send the signed-in user's Supabase JWT so /api/tutor can authorize and
// per-user rate-limit the request. Signed-out guests get a clear "sign in"
// bubble from the server's 401 instead of an opaque failure.
async function tutorAuthToken(){
  try{
    if(window.supabase&&window.supabase.auth&&typeof window.supabase.auth.getSession==='function'){
      const r=await window.supabase.auth.getSession();
      const s=r&&r.data&&r.data.session;
      return s?s.access_token:null;
    }
  }catch(e){}
  return null;
}

// Localhost diagnostic: Live Server pages (port 5500+) reach the Express
// backend on :3000. If that backend isn't running, fetch throws
// "TypeError: Failed to fetch" — surface the fix instead of a cryptic error.
function tutorIsLocalhost(){
  try{
    const h=String(window.location&&window.location.hostname||'').toLowerCase();
    return h==='localhost'||h==='127.0.0.1';
  }catch(e){return false;}
}

function normalizeExplainText(text){
  return String(text||'')
    .replace(/BIOS\s+interrupt\s+21h/gi,'DOS interrupt 21h')
    .replace(/INT\s*21h\s+(is|as)\s+BIOS/gi,'INT 21h is DOS');
}

function normalizeExplainJson(res){
  if(!res || typeof res!=='object') return res;
  if(typeof res.what==='string') res.what=normalizeExplainText(res.what);
  if(typeof res.why==='string') res.why=normalizeExplainText(res.why);
  if(typeof res.tip==='string') res.tip=normalizeExplainText(res.tip);
  if(typeof res.title==='string') res.title=normalizeExplainText(res.title);
  if(typeof res.summary==='string') res.summary=normalizeExplainText(res.summary);
  if(Array.isArray(res.steps)) res.steps=res.steps.map(s=>normalizeExplainText(s));
  if(Array.isArray(res.concepts)) res.concepts=res.concepts.map(c=>normalizeExplainText(c));
  return res;
}

function stripExplainFences(text){
  return String(text||'').replace(/```(?:json)?\s*/gi,'').replace(/```\s*/g,'');
}
// Balanced {...} span honoring "..." and '...' strings plus backslash
// escapes — trailing prose like "hope this helps {AX}" can't poison it,
// unlike first-{/last-} slicing.
function extractJsonSpan(text){
  const t=String(text||'');
  let start=-1, depth=0, instr=null, esc=false;
  for(let i=0;i<t.length;i++){
    const c=t[i];
    if(instr){
      if(esc){esc=false;continue;}
      if(c==='\\'){esc=true;continue;}
      if(c===instr){instr=null;continue;}
      continue;
    }
    if(c==='"'||c==="'"){instr=c;continue;}
    if(c==='{'){if(start===-1)start=i;depth++;}
    else if(c==='}'){
      if(depth>0){depth--;if(depth===0&&start!==-1)return t.slice(start,i+1);}
    }
  }
  return null;
}
function fixTrailingCommas(s){return String(s).replace(/,\s*([}\]])/g,'$1');}
// {what: "..."} -> {"what": "..."} — string-aware so braces inside values
// don't false-trigger.
function quoteBareKeys(s){
  let out='',inStr=null,esc=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(inStr){
      out+=c;
      if(esc)esc=false;
      else if(c==='\\')esc=true;
      else if(c===inStr)inStr=null;
      continue;
    }
    if(c==='"'||c==="'"){inStr=c;out+=c;continue;}
    const m=/^([\{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)/.exec(s.slice(i));
    if(m){out+=m[1]+'"'+m[2]+'"'+m[3];i+=m[0].length-1;continue;}
    out+=c;
  }
  return out;
}
// '...' regions -> "..." (inner " escaped, stray ' encoded). Double-quoted
// regions pass through byte-identical, so valid JSON is untouched.
function singleToDoubleQuotes(s){
  let out='',i=0;
  const n=s.length;
  while(i<n){
    const c=s[i];
    if(c==='"'){
      out+=c;i++;
      let esc=false;
      while(i<n){
        const d=s[i];
        out+=d;
        if(esc)esc=false;
        else if(d==='\\')esc=true;
        else if(d==='"'){i++;break;}
        i++;
      }
      continue;
    }
    if(c==="'"){
      // Only treat as a string delimiter right after structural chars —
      // a lone apostrophe in prose (don't) must not open a region.
      const prev=out.replace(/\s+$/,'').slice(-1);
      if(prev!=='{'&&prev!==','&&prev!==':'&&prev!=='['){
        out+=c;i++;continue;
      }
      out+='"';i++;
      let esc=false;
      while(i<n){
        const d=s[i];
        if(esc){
          if(d==='n'||d==='t'||d==='r'||d==='b'||d==='f'||d==='u'||d==='/'||d==='\\'||d==='"')out+='\\'+d;
          else if(d==="'")out+='\\u0027';
          else out+=d;
          esc=false;i++;continue;
        }
        if(d==='\\'){esc=true;i++;continue;}
        if(d==="'"){i++;break;}
        if(d==='"'){out+='\\"';i++;continue;}
        out+=d;i++;
      }
      out+='"';
      continue;
    }
    out+=c;i++;
  }
  return out;
}
function tryParseExplainJson(raw){
  const text=stripExplainFences(raw);
  const span=extractJsonSpan(text);
  if(!span) return null;
  const attempts=[span];
  attempts.push(fixTrailingCommas(span));
  attempts.push(quoteBareKeys(fixTrailingCommas(span)));
  attempts.push(singleToDoubleQuotes(quoteBareKeys(fixTrailingCommas(span))));
  for(const cand of attempts){
    try{return JSON.parse(cand);}catch(e){}
  }
  return null;
}

function localStepExplain(inst, changedRegs){
  const op=(inst.raw||'').trim().split(/\s+/)[0]?.toUpperCase()||'INSTRUCTION';
  const changedText=changedRegs.length?changedRegs.join(', '):'no registers';
  const map={
    MOV:{what:'Copies data from source to destination.',why:'The control unit reads the source operand and writes the value to the destination operand.',tip:'MOV does not change arithmetic flags.'},
    ADD:{what:'Adds source value to destination.',why:'The ALU performs binary addition and updates status flags like ZF and CF.',tip:'Watch CF for carry and OF for signed overflow.'},
    SUB:{what:'Subtracts source from destination.',why:'The ALU performs subtraction and updates flags for branch decisions.',tip:'Use CMP when you only need flags and not the result.'},
    CMP:{what:'Compares two values without storing a result.',why:'CMP is like SUB internally and only updates flags.',tip:'JZ/JE after CMP checks equality.'},
    DIV:{what:'Divides DX:AX by the operand and stores quotient in AX and remainder in DX.',why:'The CPU performs unsigned division using DX:AX as the dividend in 16-bit form.',tip:'Set DX correctly and ensure divisor is not zero before DIV.'},
    IDIV:{what:'Performs signed division of DX:AX by the operand.',why:'The CPU uses signed arithmetic and writes quotient to AX and remainder to DX.',tip:'Use CWD before IDIV when dividing a signed word in AX.'},
    JE:{what:'Jumps to the target label only if ZF is 1.',why:'JE checks the Zero Flag set by a previous compare/test instruction.',tip:'Pair JE with CMP/TEST so the branch condition is intentional.'},
    JZ:{what:'Jumps to the target label only if ZF is 1.',why:'JZ branches when the Zero Flag indicates an equal/zero result.',tip:'Use JZ after CMP or TEST to branch on equality/zero.'},
    JNE:{what:'Jumps to the target label only if ZF is 0.',why:'JNE checks that the Zero Flag is clear from a previous compare/test.',tip:'Use JNE when you want the not-equal path.'},
    JNZ:{what:'Jumps to the target label only if ZF is 0.',why:'JNZ branches when the Zero Flag is clear.',tip:'JNZ is equivalent to JNE.'},
    JMP:{what:'Jumps to another instruction address.',why:'IP is replaced with the target address so execution continues there.',tip:'Use labels to keep jump targets readable.'},
    PUSH:{what:'Pushes a word onto the stack.',why:'SP moves down by 2 and the value is stored at the new top of stack.',tip:'Every PUSH needs a matching POP.'},
    POP:{what:'Pops a word off the stack.',why:'The top stack value is loaded into the destination and SP moves up by 2.',tip:'POP order reverses PUSH order.'},
    INC:{what:'Adds 1 to the operand.',why:'The ALU increments the value and updates flags except CF.',tip:'INC is the idiomatic loop-counter step.'},
    DEC:{what:'Subtracts 1 from the operand.',why:'The ALU decrements the value and updates flags except CF.',tip:'LOOP combines DEC CX with a conditional jump.'},
    NEG:{what:'Negates the operand (two\u2019s complement).',why:'The CPU computes 0 minus the value and sets CF unless the result is zero.',tip:'NEG flips the sign of signed numbers.'},
    MUL:{what:'Multiplies AL or AX by the operand.',why:'Byte form widens AL into AX; word form widens AX into DX:AX, setting CF/OF on overflow.',tip:'Check DX after word MUL .  the high half hides there.'},
    AND:{what:'Bitwise AND of destination with source.',why:'Each result bit is 1 only if both input bits are 1; CF and OF are cleared.',tip:'Use TEST instead when you only need the flags.'},
    OR:{what:'Bitwise OR of destination with source.',why:'Each result bit is 1 if either input bit is 1; CF and OF are cleared.',tip:'OR with 0FFh forces all bits on.'},
    XOR:{what:'Bitwise XOR of destination with source.',why:'Each result bit is 1 when the input bits differ; CF and OF are cleared.',tip:'XOR AX,AX is the classic zeroing idiom.'},
    TEST:{what:'ANDs operands to set flags without storing.',why:'Like AND, but the destination keeps its value.',tip:'TEST AL,1 is the standard odd/even check.'},
    NOT:{what:'Flips every bit of the operand.',why:'Each 1 becomes 0 and vice versa; flags are unchanged.',tip:'NOT is one\u2019s complement .  pair with INC for two\u2019s complement.'},
    SHL:{what:'Shifts bits left, filling with zero.',why:'Each shift doubles unsigned values; the last shifted-out bit lands in CF.',tip:'SHL by 1 is a fast multiply-by-2.'},
    SAL:{what:'Shifts bits left, filling with zero.',why:'SAL is identical to SHL on 8086.',tip:'Use SAL/SHL for unsigned doubling.'},
    SHR:{what:'Shifts bits right, filling with zero.',why:'Each shift halves unsigned values; the last shifted-out bit lands in CF.',tip:'SHR treats the value as unsigned .  see SAR for signed.'},
    SAR:{what:'Shifts bits right, preserving the sign bit.',why:'The top bit is duplicated so negative numbers stay negative.',tip:'SAR by 1 is a fast signed divide-by-2.'},
    CALL:{what:'Calls a procedure or labeled routine.',why:'The return address is pushed on the stack and IP jumps to the target.',tip:'RET at the end returns to the instruction after CALL.'},
    RET:{what:'Returns from a procedure to the caller.',why:'The return address is popped off the stack into IP.',tip:'Every CALL needs its RET.'},
    LEA:{what:'Loads the effective address of a memory operand.',why:'The address computation runs but no memory is read.',tip:'LEA SI,msg is how strings get their address.'},
    XCHG:{what:'Swaps two operands.',why:'Values exchange places with no temporary register needed.',tip:'XCHG is handy but slower than MOV on real hardware.'},
    JG:{what:'Jumps if greater (signed).',why:'Taken when ZF is 0 and SF equals OF, i.e. a signed greater-than.',tip:'Use JG after CMP for signed comparisons.'},
    JL:{what:'Jumps if less (signed).',why:'Taken when SF differs from OF after a signed compare.',tip:'Use JL after CMP for signed comparisons.'},
    JGE:{what:'Jumps if greater-or-equal (signed).',why:'Taken when SF equals OF.',tip:'JGE is the signed counterpart of JAE.'},
    JLE:{what:'Jumps if less-or-equal (signed).',why:'Taken when ZF is 1 or SF differs from OF.',tip:'JLE is the signed counterpart of JBE.'},
    JA:{what:'Jumps if above (unsigned).',why:'Taken when CF is 0 and ZF is 0.',tip:'Use JA after CMP for unsigned comparisons.'},
    JB:{what:'Jumps if below (unsigned).',why:'Taken when CF is 1, i.e. a borrow happened.',tip:'JB is equivalent to JC.'},
    JAE:{what:'Jumps if above-or-equal (unsigned).',why:'Taken when CF is 0.',tip:'JAE is equivalent to JNC.'},
    JBE:{what:'Jumps if below-or-equal (unsigned).',why:'Taken when CF is 1 or ZF is 1.',tip:'Use JBE for unsigned range checks.'},
    JCXZ:{what:'Jumps if CX is zero.',why:'Checks CX directly without touching any flags.',tip:'JCXZ guards loops against a zero count.'},
    PUSHF:{what:'Pushes the flags register onto the stack.',why:'All status flags are saved as one word for later restore.',tip:'Pair PUSHF with POPF.'},
    POPF:{what:'Restores flags from the stack.',why:'Pops one word back into the flags register.',tip:'Useful for saving flag state across calls.'},
    CBW:{what:'Extends AL into AX preserving the sign.',why:'AH becomes 00h or FFh depending on AL\u2019s top bit.',tip:'CBW prepares byte dividends for word DIV.'},
    CWD:{what:'Extends AX into DX:AX preserving the sign.',why:'DX becomes 0000h or FFFFh depending on AX\u2019s top bit.',tip:'CWD prepares word dividends for 16-bit DIV.'},
    NOP:{what:'Does nothing for one instruction.',why:'IP simply advances; flags and registers are untouched.',tip:'NOP pads timing and alignment.'},
    CLC:{what:'Clears the Carry Flag.',why:'CF becomes 0 directly.',tip:'CLC before ADC starts a clean multi-word add.'},
    STC:{what:'Sets the Carry Flag.',why:'CF becomes 1 directly.',tip:'STC before SBB borrows into the subtraction.'},
    CLD:{what:'Clears the Direction Flag.',why:'String operations then move forward (SI/DI increment).',tip:'CLD is the normal state for string ops.'},
    STD:{what:'Sets the Direction Flag.',why:'String operations then move backward (SI/DI decrement).',tip:'Remember CLD afterwards or later code walks backward.'},
    HLT:{what:'Stops CPU execution in this emulator.',why:'HLT sets the processor to halt state until execution is reset.',tip:'Use HLT as an explicit end marker for simple programs.'},
    INT:{what:'Calls an interrupt service routine identified by the interrupt number.',why:'The CPU transfers control to the interrupt handler for that vector.',tip:'For DOS services, set AH then use INT 21h.'},
    LOOP:{what:'Decrements CX and loops while CX is not zero.',why:'The CPU subtracts 1 from CX and branches if CX != 0.',tip:'Initialize CX before entering LOOP.'}
  };
  const item=map[op]||{what:`Executes ${op} in the current context.`,why:`The CPU decodes ${op} and updates registers/memory/flags as needed.`,tip:'Step through slowly to observe each register change.'};
  return {
    what:item.what,
    why:item.why,
    tip:`Changed: ${changedText}. ${item.tip}`
  };
}

function getInstructionOp(inst){
  return (inst && inst.raw ? String(inst.raw).trim().split(/\s+/)[0] : '').toUpperCase();
}


// Actual-run summary shared by the AI walkthrough prompt and the built-in
// fallback analysis: real step counts, final registers/flags, output, and
// per-source-line execution counts + values (for loop annotations).
function summarizeRun(){
  if(!stepRecords||!stepRecords.length)return null;
  const counts={},lastAfter={};
  let output='';
  stepRecords.forEach(function(rec){
    if(!rec||!rec.inst||rec.inst.srcLine===undefined||rec.inst.srcLine===null)return;
    counts[rec.inst.srcLine]=(counts[rec.inst.srcLine]||0)+1;
    lastAfter[rec.inst.srcLine]=rec.afterRegs;
    output+=rec.output||'';
  });
  // Sparse arrays (time travel / tests) can hold null slots .  only real
  // records count toward the summary.
  const real=stepRecords.filter(function(r){return r&&r.inst;});
  if(!real.length)return null;
  const first=real[0],last=real[real.length-1];
  output=output.replace(/\s+/g,' ').trim();
  // True executed count: the record array is capped (front-spliced at
  // STEP_RECORD_CAP), so trust the global counter once it has advanced
  // further than the surviving records.
  const steps=(typeof totalExecuted==='number'&&totalExecuted>real.length)?totalExecuted:real.length;
  // DOS termination: last instruction INT 21h preceded by MOV AX,4C00h /
  // MOV AH,4Ch (the emulator's other supported program end).
  let dosExit=false;
  if(getInstructionOp(last.inst)==='INT'&&/21h/i.test(String(last.inst.raw||''))){
    for(let j=real.length-2;j>=Math.max(0,real.length-8);j--){
      const rw=String((real[j].inst&&real[j].inst.raw)||'');
      if(/\bmov\s+(ax|ah)\s*,\s*4c(00)?h\b/i.test(rw)){dosExit=true;break;}
      if(getInstructionOp(real[j].inst)==='INT')break;
    }
  }
  return {
    steps:steps,
    initialRegs:(runStartRegs&&Object.keys(runStartRegs).length)?runStartRegs:(first.beforeRegs||{}),
    finalRegs:last.afterRegs||{},
    finalFlags:last.afterFlags||{},
    halted:getInstructionOp(last.inst)==='HLT',
    dosExit:dosExit,
    output:output.slice(0,400),
    counts:counts,
    lastAfter:lastAfter
  };
}
// Render the run summary as a grounding block for the AI walkthrough prompt.
function runSummaryBlock(run){
  if(!run)return '';
  const regLine=['AX','BX','CX','DX','SI','DI','BP','SP'].map(r=>r+'='+toH4(run.finalRegs[r]||0)).join(' ');
  const flagLine='ZF='+Number(run.finalFlags.ZF||0)+' CF='+Number(run.finalFlags.CF||0)+' SF='+Number(run.finalFlags.SF||0)+' OF='+Number(run.finalFlags.OF||0);
  const parts=['Steps executed: '+run.steps,'Final registers: '+regLine,'Final flags: '+flagLine];
  if(run.halted)parts.push('Execution ended with HLT.');
  else if(run.dosExit)parts.push('Execution ended by returning to DOS (INT 21h, AH=4Ch).');
  if(run.output)parts.push('Program output: '+run.output);
  return 'Execution results (from the actual run):\n'+parts.join('\n');
}
function localProgramExplain(code,run){
  const normalizedCode=String(code||'').replace(/;.*$/gm,'').toLowerCase();

  const rawLines=code.split('\n');
  const lines=rawLines.map(l=>l.replace(/;.*$/,'').trim()).filter(Boolean);
  const lower=normalizedCode;
  const directiveSet=new Set(['INCLUDE','ORG','END','DB','DW','DD','DQ','.MODEL','.STACK','.DATA','.CODE']);
  const stripLabel=function(line){
    return line.replace(/^[a-z_][a-z0-9_]*\s*:\s*/i,'').trim();
  };
  const describeInstructionStep=function(line){
    const noLabel=stripLabel(line);
    const m=noLabel.match(/^([a-z][a-z0-9]*)\b\s*(.*)$/i);
    if(!m) return null;
    const op=m[1].toUpperCase();
    const argText=(m[2]||'').trim();
    const args=argText?splitArgs(argText):[];
    if(['INCLUDE','ORG','END','DB','DW','DD','DQ','.MODEL','.STACK','.DATA','.CODE'].includes(op)) return null;
    switch(op){
      case 'MOV':
        return args.length===2 ? `Load ${args[0].toUpperCase()} with ${args[1].toUpperCase()}.` : 'Copy a value into the destination register/memory.';
      case 'ADD':
        return args.length===2 ? `Compute ${args[0].toUpperCase()} = ${args[0].toUpperCase()} + ${args[1].toUpperCase()}.` : 'Perform addition and store the result in the destination operand.';
      case 'SUB':
        return args.length===2 ? `Compute ${args[0].toUpperCase()} = ${args[0].toUpperCase()} - ${args[1].toUpperCase()}.` : 'Perform subtraction and update flags.';
      case 'CMP':
        return args.length===2 ? `Compare ${args[0].toUpperCase()} with ${args[1].toUpperCase()} to set flags for branching.` : 'Compare operands and update flags only.';
      case 'INT':
        return args.length ? `Call interrupt ${args[0].toUpperCase()} with the current register setup.` : 'Call an interrupt service routine.';
      case 'HLT':
        return 'Stop execution with HLT.';
      case 'LOOP':
        return args.length ? `Decrement CX and jump to ${args[0]} while CX is not zero.` : 'Decrement CX and continue looping while CX is not zero.';
      default:
        return `Execute ${op}${argText?` ${argText.toUpperCase()}`:''}.`;
    }
  };
  const opcodes=lines
    .map(function(line){
      const noLabel=stripLabel(line);
      if(!noLabel) return null;
      const m=noLabel.match(/^([.]?[a-z][a-z0-9]*)\b/i);
      if(!m) return null;
      const op=m[1].toUpperCase();
      if(directiveSet.has(op)) return null;
      return op;
    })
    .filter(Boolean);

  const selfAddRegs=[];
  lines.forEach(function(line){
    const noLabel=stripLabel(line);
    const m=noLabel.match(/^add\s+([a-z]{2})\s*,\s*\1\b/i);
    if(m) selfAddRegs.push(m[1].toUpperCase());
  });

  const opSet=new Set(opcodes);
  const hasBitwise=['AND','OR','XOR','NOT','TEST'].some(function(op){ return opSet.has(op); });
  const hasShiftRotate=['SHL','SAL','SHR','SAR','ROL','ROR'].some(function(op){ return opSet.has(op); });
  const hasMath=['ADD','SUB','ADC','SBB','MUL','IMUL','DIV','IDIV','INC','DEC','NEG'].some(function(op){ return opSet.has(op); });
  const hasBranch=['JMP','JE','JZ','JNE','JNZ','JG','JL','JGE','JLE','JA','JB','JAE','JBE','JO','JNO','JS','JNS','JP','JNP','JCXZ','LOOP','LOOPE','LOOPZ','LOOPNE','LOOPNZ','CALL','RET','RETN'].some(function(op){ return opSet.has(op); });

  const hasInt21=/\bint\s+21h\b/i.test(code);
  const hasInt10=/\bint\s+10h\b/i.test(code);
  const hasReadChar=/\bmov\s+ah\s*,\s*0?1h\b/i.test(code);
  const hasPrintStr=/\bmov\s+ah\s*,\s*0?9h\b/i.test(code);
  const hasBufferedInput=/\bmov\s+ah\s*,\s*0?ah\b/i.test(code);
  const hasDosExit=/\bmov\s+ax\s*,\s*4c00h\b/i.test(code)&&/\bint\s+21h\b/i.test(code);
  const hasHlt=/\bhlt\b/i.test(code);
  const hasParityTest=/\btest\s+\w+\s*,\s*1\b/i.test(code);
  const hasOddLabel=/\bodd\b/i.test(lower);
  const hasEvenLabel=/\beven\b/i.test(lower);
  const dataDefs=lines.filter(l=>/^\w+\s+(db|dw|dd|dq)\b/i.test(l)).length;
  const jumps=lines.filter(l=>/^j\w+\b/i.test(l)).length;
  const dataLabels=lines
    .map(l=>{const m=l.match(/^(\w+)\s+db\b/i);return m?m[1]:null;})
    .filter(Boolean)
    .slice(0,6);
  const codeLabels=lines
    .map(l=>{const m=l.match(/^(\w+):$/);return m?m[1]:null;})
    .filter(Boolean)
    .slice(0,6);

  let title='8086 program analysis';
  if(opSet.has('ADD') && opSet.has('MOV') && !hasBranch && opSet.size<=3) title='Simple arithmetic (ADD)';
  else if(opSet.has('CMP') && hasBranch) title='Conditional comparison branch';
  else if(opSet.has('DIV') && hasBranch) title='Division-based loop routine';
  if(hasParityTest&&hasOddLabel&&hasEvenLabel) title='Odd/Even decision program';
  else if(hasBufferedInput&&hasPrintStr) title='DOS input/output program';
  else if(hasInt10) title='BIOS text output program';
  else if(hasBitwise||hasShiftRotate) title='Bitwise and shift operations';
  else if(hasMath&&!hasBranch) title='Register arithmetic sequence';
  else if(hasBranch) title='Control-flow register program';

  const behavior=[];
  if(hasBitwise) behavior.push('applies bitwise logic operations (AND/OR/XOR/TEST)');
  if(hasShiftRotate) behavior.push('uses shift/rotate operations to transform bit patterns');
  if(hasMath&&!hasBitwise) behavior.push('performs arithmetic updates on register values');
  if(selfAddRegs.length) behavior.push(`uses self-add to double register values (${selfAddRegs.join(', ')})`);
  if(hasPrintStr) behavior.push('prints text using DOS service AH=09h');
  if(hasReadChar) behavior.push('reads one character using DOS service AH=01h');
  if(hasBufferedInput) behavior.push('reads buffered input using DOS service AH=0Ah');
  if(hasParityTest) behavior.push('checks odd/even by testing bit 0');
  if(hasInt10) behavior.push('uses BIOS video interrupt INT 10h');
  const endStyle=hasDosExit?'terminates with DOS AH=4Ch':(hasHlt?'halts with HLT':'ends when instructions run out');

  const summaryParts=[];
  const topOps=opcodes.length?Array.from(new Set(opcodes)).slice(0,6).join(', '):'';
  if(run){
    if(behavior.length) summaryParts.push(`It ${behavior.join(', ')}.`);
    const initial=run.initialRegs||{};
    const changedFinal=['AX','BX','CX','DX','SI','DI','BP','SP'].filter(r=>run.finalRegs[r]!==undefined&&initial[r]!==undefined&&run.finalRegs[r]!==initial[r]);
    let runSentence=`The run completed ${run.steps} step${run.steps===1?'':'s'}`;
    if(changedFinal.length)runSentence+=`, leaving ${changedFinal.map(r=>r+' = '+toH4(run.finalRegs[r])).join(', ')}`;
    summaryParts.push(runSentence+'.');
    if(run.output) summaryParts.push(`It printed "${run.output}".`);
    summaryParts.push(run.halted?'It ended by halting with HLT.':(run.dosExit?'It ended by returning to DOS with INT 21h (AH=4Ch).':'It ended when its instructions ran out.'));
    if(topOps) summaryParts.push(`Instructions used: ${topOps}.`);
  }else{
    if(behavior.length) summaryParts.push(`It ${behavior.join(', ')}.`);
    if(topOps) summaryParts.push(`Primary instructions used: ${topOps}.`);
    if(dataLabels.length) summaryParts.push(`Data labels used include ${dataLabels.join(', ')}.`);
    if(codeLabels.length) summaryParts.push(`Code labels include ${codeLabels.join(', ')}.`);
    summaryParts.push(`Control flow uses ${jumps} jump/branch instruction${jumps===1?'':'s'} and ${endStyle}.`);
  }

  const steps=[];
  rawLines.forEach(function(raw,i){
    const trimmed=raw.replace(/;.*$/,'').trim();
    if(!trimmed)return;
    if(/^[a-z_][a-z0-9_]*\s*:\s*$/i.test(trimmed))return;
    const noLabel=stripLabel(trimmed);
    const m=noLabel.match(/^([.]?[a-z][a-z0-9]*)\b/i);
    if(!m)return;
    if(directiveSet.has(m[1].toUpperCase()))return;
    let step=describeInstructionStep(trimmed);
    if(!step)return;
    step=step.replace(/\.$/,'');
    const count=run&&run.counts?run.counts[i]:0;
    const after=run&&run.lastAfter?run.lastAfter[i]:null;
    if(after){
      const dm=noLabel.match(/^([a-z]+)\s+([a-z]{2})\s*,/i);
      if(dm&&/^(ax|bx|cx|dx|si|di|bp|sp)$/i.test(dm[2])){
        const reg=dm[2].toUpperCase();
        step+=' ('+reg+' = '+toH4(after[reg]||0)+')';
      }
    }
    if(count>1)step+=' .  ran '+count+' times';
    steps.push(step+'.');
  });
  const instCap=run?5:4;
  if(steps.length>instCap)steps.length=instCap;
  if(!run){
    if(hasBitwise||hasShiftRotate) steps.push('Initialize working registers with constants or prior results before bit-level operations.');
    if(hasBitwise) steps.push('Use AND/OR/XOR/TEST to mask, combine, or compare bits in registers.');
    if(hasShiftRotate) steps.push('Apply SHL/SHR (or rotate) to scale values or move bit fields.');
    if(selfAddRegs.length) steps.push(`Use ADD reg, reg as a fast doubling pattern (here: ${selfAddRegs.join(', ')}).`);
    if(hasMath&&!hasBranch) steps.push('Update arithmetic results register-by-register and observe resulting flags.');
    if(hasPrintStr) steps.push('Load AH=09h and DX=offset string, then call INT 21h to print messages ending with $.');
    if(hasReadChar) steps.push('Read one key with AH=01h, then post-process AL (for example ASCII to numeric conversion).');
    if(hasBufferedInput) steps.push('Use AH=0Ah with a DOS input buffer: max length byte, count byte, then data bytes.');
    if(hasParityTest) steps.push('Apply TEST reg,1 and conditional jump to choose odd/even output path.');
    if(hasBranch&&!hasParityTest) steps.push('Compare or test values, then use conditional jumps (JG, JE, JL, etc.) to branch logic paths.');
  }
  if(!steps.length) steps.push('Execute instructions in order while updating registers, flags, and memory.');
  if(!steps.some(function(s){ return /hlt/i.test(s); })){
    steps.push(hasDosExit?'End with MOV AX,4C00h / INT 21h to return to DOS.':'End with HLT (or natural end) to stop execution.');
  }

  const concepts=['Registers','Instruction execution flow'];
  if(hasBitwise) concepts.push('Bitwise logic (AND/OR/XOR/NOT)');
  if(hasShiftRotate) concepts.push('Bit shifting and rotation');
  if(hasMath) concepts.push('Arithmetic operations and flags');
  if(hasBranch) concepts.push('Conditional branching and jumps');
  if(hasInt21) concepts.push('DOS interrupt services (INT 21h)');
  if(hasInt10) concepts.push('BIOS video services (INT 10h)');
  if(hasParityTest) concepts.push('Bitwise parity check (TEST reg,1)');
  if(hasBufferedInput) concepts.push('DOS buffered keyboard input');
  if(dataDefs) concepts.push('String/data memory layout');
  if(codeLabels.length) concepts.push('Label-based program structure');

  return {
    deterministic:true,
    title,
    summary:summaryParts.join(' '),
    steps:steps.slice(0,6),
    concepts:Array.from(new Set(concepts))
  };
}

function sanitizeProgramExplain(code, res){
  const output=res&&typeof res==='object'?res:{};
  if(typeof output.summary!=='string') return output;

  const hasKeyboardInput = /\bin\b/i.test(code)
    || /\bmov\s+ah\s*,\s*0?1h\b/i.test(code)
    || /\bmov\s+ah\s*,\s*0?ah\b/i.test(code);

  if(!hasKeyboardInput){
    output.summary = output.summary
      .replace(/takes\s+two\s+numbers\s+as\s+input/gi,'uses two initial values')
      .replace(/takes\s+input/gi,'uses initial register values')
      .replace(/as\s+input/gi,'as initial values');
  }

  return output;
}

function generateSamplePrograms(){
  return [
    {
      title: 'Basic Arithmetic',
      difficulty: 'beginner',
      code: `MOV AX, 0Ah
MOV BX, 05h
ADD AX, BX
MOV CX, AX
SUB CX, 03h
CMP AX, BX
HLT`
    },
    {
      title: 'Counting Loop',
      difficulty: 'beginner',
      code: `MOV CX, 05h
MOV AX, 00h
top:
  ADD AX, CX
  LOOP top
MOV BX, AX
HLT`
    },
    {
      title: 'Compare and Jump',
      difficulty: 'intermediate',
      code: `MOV AX, 10h
MOV BX, 08h
CMP AX, BX
JG greater
MOV DX, 00h
JMP done
greater:
  MOV DX, 01h
done:
  HLT`
    },
    {
      title: 'Stack Operations',
      difficulty: 'intermediate',
      code: `MOV AX, 1234h
MOV BX, 5678h
PUSH AX
PUSH BX
POP CX
POP DX
HLT`
    },
    {
      title: 'Bitwise Logic',
      difficulty: 'intermediate',
      code: `MOV AX, 0F0h
MOV BX, 3Ch
AND AX, BX
MOV CX, 0F0h
OR  CX, 0Fh
MOV DX, 0FFh
XOR DX, 55h
SHL AX, 1
SHR DX, 2
HLT`
    },
    {
      title: 'Memory Access',
      difficulty: 'intermediate',
      code: `MOV AX, 42h
MOV [0300h], AX
MOV BX, 0100h
MOV [0302h], BX
MOV CX, [0300h]
MOV DX, [0302h]
HLT`
    },
    {
      title: 'Factorial 5!',
      difficulty: 'advanced',
      code: `org 100h
.data
  msg db 'Factorial(5) = 120 (AX=0078h)$'
.code
start:
  MOV CX, 05h
  MOV AX, 01h
fact_loop:
  MUL CX
  LOOP fact_loop
  MOV DX, offset msg
  MOV AH, 09h
  INT 21h
  HLT
end start`
    },
    {
      title: 'Fibonacci F(8)',
      difficulty: 'advanced',
      code: `org 100h
.data
  msg db 'Fibonacci(8) = 21 (BX=0015h)$'
.code
start:
  MOV AX, 00h
  MOV BX, 01h
  MOV CX, 07h
fib_loop:
  MOV DX, BX
  ADD DX, AX
  MOV AX, BX
  MOV BX, DX
  LOOP fib_loop
  MOV DX, offset msg
  MOV AH, 09h
  INT 21h
  HLT
end start`
    },
    {
      title: 'Odd or Even Check',
      difficulty: 'intermediate',
      code: `org 100h
.data
  oddmsg db '7 is an odd number$'
  evenmsg db '7 is an even number$'
.code
start:
  mov al, 7
  test al, 1
  jz even_label
  mov dx, offset oddmsg
  mov ah, 09h
  int 21h
  jmp done
even_label:
  mov dx, offset evenmsg
  mov ah, 09h
  int 21h
done:
  hlt
end start`
    },
    {
      title: 'User Input',
      difficulty: 'intermediate',
      code: `org 100h
.data
  prompt db 'Enter a digit (0-9): $'
  invalidmsg db 13,10,'Invalid input. Enter 0-9 only.$'
  oddmsg db ' is odd$'
  evenmsg db ' is even$'
.code
start:
  mov dx, offset prompt
  mov ah, 09h
  int 21h

  mov ah, 01h
  int 21h
  cmp al, '0'
  jb invalid_input
  cmp al, '9'
  ja invalid_input
  sub al, '0'
  test al, 1
  jz is_even
  mov dx, offset oddmsg
  mov ah, 09h
  int 21h
  jmp done
is_even:
  mov dx, offset evenmsg
  mov ah, 09h
  int 21h
  jmp done
invalid_input:
  mov dx, offset invalidmsg
  mov ah, 09h
  int 21h
done:
  hlt
end start`
    },
    {
      title: 'Multiplication',
      difficulty: 'intermediate',
      code: `org 100h
.data
  msg db '6 x 7 = 42 (AX=002Ah)$'
.code
start:
  MOV AX, 00h
  MOV BX, 06h
  MOV CX, 07h
mul_loop:
  ADD AX, BX
  LOOP mul_loop
  MOV DX, offset msg
  MOV AH, 09h
  INT 21h
  HLT
end start`
    },
    {
      title: 'GCD (48, 18)',
      difficulty: 'advanced',
      code: `org 100h
.data
  msg db 'GCD(48,18) = 6 (AX=0006h)$'
.code
start:
  MOV AX, 30h
  MOV BX, 12h
gcd_loop:
  CMP BX, 00h
  JE gcd_done
  MOV DX, 00h
  DIV BX
  MOV AX, BX
  MOV BX, DX
  JMP gcd_loop
gcd_done:
  MOV DX, offset msg
  MOV AH, 09h
  INT 21h
  HLT
end start`
    },
    {
      title: 'String Length',
      difficulty: 'advanced',
      code: `org 100h
.data
  msg db 'HELLO', 00h
  outmsg db 'Length = 5 (CX=0005h)$'
.code
start:
  mov si, offset msg
  mov cx, 00h
len_loop:
  mov al, [si]
  cmp al, 00h
  je len_done
  inc cx
  inc si
  jmp len_loop
len_done:
  mov dx, offset outmsg
  mov ah, 09h
  int 21h
  hlt
end start`
    },
    {
      title: 'Bubble Sort',
      difficulty: 'advanced',
      code: `org 100h
.data
  arr dw 05h, 03h, 08h, 01h, 09h
  outmsg db 'Sorted: 1,3,5,8,9 (in arr)$'
.code
start:
  mov cx, 04h
outer:
  push cx
  mov si, 0
  mov cx, 04h
inner:
  mov ax, arr[si]
  mov bx, arr[si+2]
  cmp ax, bx
  jle no_swap
  mov arr[si], bx
  mov arr[si+2], ax
no_swap:
  add si, 2
  loop inner
  pop cx
  loop outer
  mov dx, offset outmsg
  mov ah, 09h
  int 21h
  hlt
end start`
    },
    {
      title: 'Odd/Even Input (Interactive)',
      difficulty: 'beginner',
      code: `org 100h
start:
  mov ah, 09h
  mov dx, offset prompt
  int 21h

  mov ah, 01h
  int 21h
  sub al, '0'
  mov cl, al

  test cl, 1
  jnz .odd
  mov ah, 09h
  mov dx, offset even_msg
  int 21h
  jmp .done
.odd:
  mov ah, 09h
  mov dx, offset odd_msg
  int 21h
.done:
  hlt

prompt db 'Enter a digit (0-9): $'
odd_msg db 'The number is odd$'
even_msg db 'The number is even$'
end start`
    },
    {
      title: 'Name & Number I/O (emu8086 macros)',
      difficulty: 'intermediate',
      code: `include 'emu8086.inc'
org 100h


lea si, msgName
call print_string


mov di, offset nameBuffer   ; destination buffer
mov dx, 30                  ; max size
call get_string


lea si, msgNum
call print_string
call scan_num               ; input number into CX
mov ax, cx                  ; copy number into AX



call pthis
db 13,10,'',0

call pthis
db 13,10,'   Hello, ',0

lea si, nameBuffer
call print_string

call pthis
db 13,10,'   Welcome to EMU8086! ',0

call pthis
db 13,10,'   You have entered number : ',0

call print_num

call pthis
db 13,10,'   Thank you and God Bless... ',0

ret


msgName db 'Enter your name: ',0
msgNum  db 13,10,'Enter a number: ',0
nameBuffer db 30 dup(0)


DEFINE_PRINT_STRING
DEFINE_PRINT_NUM
DEFINE_PRINT_NUM_UNS
DEFINE_GET_STRING
DEFINE_SCAN_NUM
DEFINE_PTHIS

end`
    }
  ];
}

function populateExamplesTab(){
  const examplesList=document.getElementById('example-list');
  if(!examplesList) return;

  const samples=generateSamplePrograms();
  examplesList.innerHTML=samples.map(function(sample){
    const difficulty=(sample.difficulty||'beginner');
    const label=difficulty.charAt(0).toUpperCase()+difficulty.slice(1);
    return `
      <button class="example-btn" type="button" onclick="loadExample(this)">
        <div class="example-title">${escH(sample.title)}</div>
        <div class="example-desc">${escH(label)} example</div>
        <textarea style="display:none">${escH(sample.code)}</textarea>
      </button>
    `;
  }).join('');
  // Class programs merge async; fetch-on-click keeps code out of the DOM.
  try{renderClassExampleGroup().catch(function(){});}catch(e){}
}

function loadExample(element){
  const textarea=element.querySelector('textarea');
  if(textarea && cmEditor){
    cmEditor.setValue(textarea.value);
  }
  // It's a picker, not a persistent workspace .  close it after loading.
  try{toggleExamplesPanel(false);}catch(e){}
}

// Class-assigned sample programs (Program Library): merged above the
// hardcoded samples. Titles render via textContent; code is fetched on
// click so it never sits in the DOM. RLS scopes rows to enrollment.
// Class selector: one option per enrolled class (programLinks carries
// class_id); picking a class filters the list to that class only.
var _classExampleCache={programs:[],programLinks:[],classes:[],selectedClassId:'builtin'};
async function renderClassExampleGroup(){
  const host=document.getElementById('class-example-list');
  if(!host) return;
  host.innerHTML='';
  hideClassExampleFilter();
  let programs=[],programLinks=[],classes=[],hasClassMeta=false;
  try{
    if(!(window.supabase&&window.supabase.auth&&typeof window.supabase.auth.getSession==='function'))return;
    const sess=await window.supabase.auth.getSession();
    const sessUser=sess&&sess.data&&sess.data.session&&sess.data.session.user;
    if(!sessUser||!sessUser.id)return;
    if(window.AssemblyLabSections&&typeof window.AssemblyLabSections.myAssignments==='function'){
      const data=await window.AssemblyLabSections.myAssignments(sessUser.id);
      programs=(data&&data.programs)||[];
      programLinks=(data&&data.programLinks)||[];
      classes=(data&&data.classes)||[];
      hasClassMeta=true;
    }else{
      const sb=window.supabase;
      const pl=await sb.from('program_assignments').select('program_id');
      if(pl.error)return;
      const ids=[...new Set((pl.data||[]).map(function(x){return x&&x.program_id;}).filter(Boolean))];
      if(!ids.length)return;
      const pr=await sb.from('sample_programs').select('id,title,difficulty').in('id',ids).eq('status','published');
      if(pr.error)return;
      programs=pr.data||[];
    }
  }catch(e){return;}
  _classExampleCache={programs:programs,programLinks:programLinks,classes:classes,selectedClassId:'builtin'};
  if(hasClassMeta&&classes.length){
    buildClassExampleFilter();
    renderFilteredClassExamples();
    return;
  }
  if(programs.length){
    // Degraded path (class metadata unavailable): merged list, old behavior.
    updateBuiltinSamplesVisibility('builtin');
    const label=document.createElement('div');
    label.className='example-group-label';
    label.textContent='From your class ('+programs.length+')';
    host.appendChild(label);
    programs.forEach(function(p){
      if(!p||!p.id)return;
      const btn=document.createElement('button');
      btn.className='example-btn';
      btn.type='button';
      btn.setAttribute('data-program-id',String(p.id));
      btn.setAttribute('onclick','loadClassProgram(this)');
      const t=document.createElement('div');
      t.className='example-title';
      t.textContent=p.title||'Untitled program';
      const d=document.createElement('div');
      d.className='example-desc';
      const diff=String(p.difficulty||'beginner');
      d.textContent=diff.charAt(0).toUpperCase()+diff.slice(1)+' \u2022 from your class';
      btn.appendChild(t);
      btn.appendChild(d);
      host.appendChild(btn);
    });
    return;
  }
  updateBuiltinSamplesVisibility('builtin');
}
function classExampleClassMap(){
  const map={};
  (_classExampleCache.classes||[]).forEach(function(c){
    if(c&&c.id)map[String(c.id)]=c.title||'Class';
  });
  return map;
}
function classExampleClassesForProgram(pid){
  const out=[];
  (_classExampleCache.programLinks||[]).forEach(function(l){
    if(l&&String(l.program_id)===String(pid)&&l.class_id)out.push(String(l.class_id));
  });
  return out;
}
function buildClassExampleFilter(){
  const sel=document.getElementById('class-example-filter');
  const wrap=document.getElementById('class-example-filter-wrap');
  if(!sel||!wrap)return;
  const cls=_classExampleCache.classes||[];
  const links=_classExampleCache.programLinks||[];
  // Fallback path (no class metadata): keep merged list, no selector.
  if(!cls.length||!links.length){
    wrap.hidden=true;
    sel.innerHTML='';
    _classExampleCache.selectedClassId='all';
    return;
  }
  sel.innerHTML='';
  const addOpt=function(val,label){
    const o=document.createElement('option');
    o.value=val;
    o.textContent=label;
    sel.appendChild(o);
  };
  // Single-view switcher: built-ins by default, one class at a time after.
  // The two lists are never shown together.
  let builtinCount=0;
  try{builtinCount=(generateSamplePrograms()||[]).length;}catch(e){}
  addOpt('builtin','Built-in samples ('+builtinCount+')');
  cls.forEach(function(c){
    if(!c||!c.id)return;
    const count=_classExampleCache.programs.filter(function(p){
      return classExampleClassesForProgram(p.id).indexOf(String(c.id))!==-1;
    }).length;
    addOpt(String(c.id),String(c.title||'Class')+' ('+count+')');
  });
  _classExampleCache.selectedClassId='builtin';
  sel.value='builtin';
  wrap.hidden=false;
}
function hideClassExampleFilter(){
  const wrap=document.getElementById('class-example-filter-wrap');
  if(wrap)wrap.hidden=true;
}
function filterClassExamples(value){
  _classExampleCache.selectedClassId=String(value||'builtin');
  renderFilteredClassExamples();
}
// Single-view rule: exactly one list is visible. A specific class shows
// only that class's programs; built-in view shows only the hardcodes.
function updateBuiltinSamplesVisibility(selectedClassId){
  const builtins=document.getElementById('example-list');
  if(!builtins)return;
  builtins.style.display=(selectedClassId&&selectedClassId!=='builtin')?'none':'';
}
function renderFilteredClassExamples(){
  const host=document.getElementById('class-example-list');
  if(!host)return;
  host.innerHTML='';
  const selectedClassId=_classExampleCache.selectedClassId||'builtin';
  updateBuiltinSamplesVisibility(selectedClassId);
  if(selectedClassId==='builtin'){
    host.style.display='none';
    return;
  }
  host.style.display='';
  const classMap=classExampleClassMap();
  const list=(_classExampleCache.programs||[]).filter(function(p){
    return classExampleClassesForProgram(p.id).indexOf(selectedClassId)!==-1;
  });
  const label=document.createElement('div');
  label.className='example-group-label';
  if(classMap[selectedClassId]){
    label.textContent='From '+classMap[selectedClassId]+' ('+list.length+')';
  }else{
    label.textContent='From your class ('+list.length+')';
  }
  host.appendChild(label);
  if(!list.length){
    const empty=document.createElement('div');
    empty.className='example-desc';
    empty.textContent='No sample programs in this class yet — ask your teacher.';
    host.appendChild(empty);
    return;
  }
  list.forEach(function(p){
    if(!p||!p.id)return;
    const cids=classExampleClassesForProgram(p.id);
    const primaryCid=(cids.indexOf(selectedClassId)!==-1)?selectedClassId:(cids[0]||selectedClassId);
    const btn=document.createElement('button');
    btn.className='example-btn';
    btn.type='button';
    btn.setAttribute('data-program-id',String(p.id));
    btn.setAttribute('data-class-id',String(primaryCid==='all'?'':primaryCid));
    btn.setAttribute('onclick','loadClassProgram(this)');
    const t=document.createElement('div');
    t.className='example-title';
    t.textContent=p.title||'Untitled program';
    const d=document.createElement('div');
    d.className='example-desc';
    const diff=String(p.difficulty||'beginner');
    const fromName=(primaryCid&&classMap[primaryCid])?classMap[primaryCid]:'your class';
    d.textContent=diff.charAt(0).toUpperCase()+diff.slice(1)+' \u2022 from '+fromName;
    btn.appendChild(t);
    btn.appendChild(d);
    host.appendChild(btn);
  });
}

// Fetch-on-click single program load (RLS enforces enrollment).
async function loadClassProgram(elOrId){
  let id='';
  try{
    if(typeof elOrId==='string')id=elOrId;
    else if(elOrId&&typeof elOrId.getAttribute==='function')id=elOrId.getAttribute('data-program-id')||'';
  }catch(e){}
  id=String(id||'').trim();
  if(!id)return;
  try{
    const sb=window.supabase;
    if(!sb||typeof sb.from!=='function')return;
    const r=await sb.from('sample_programs').select('id,title,code').eq('id',id).maybeSingle();
    if(r.error||!r.data||!r.data.code){
      try{logLine('program unavailable \u2014 check your class enrollment.','err');}catch(e){}
      return;
    }
    const code=String(r.data.code);
    if(typeof setEditorValue==='function')setEditorValue(code);
    else if(typeof cmEditor!=='undefined'&&cmEditor)cmEditor.setValue(code);
    try{logLine('loaded '+(r.data.title||'program')+' from your class.','ok');}catch(e){}
    try{toggleExamplesPanel(false);}catch(e){}
  }catch(e){
    try{logLine('program unavailable \u2014 check your class enrollment.','err');}catch(e2){}
  }
}

// ?program=<uuid> deep-link: load one class program on boot. Runs on window
// load (not DOMContentLoaded) so cmEditor/setEditorValue from emulator.html
// are initialized before the fetched code lands in the editor.
async function bootProgramDeepLink(){
  let v='';
  try{v=new URLSearchParams(location.search).get('program')||'';}catch(e){return;}
  v=String(v).trim();
  if(!/^[0-9a-fA-F-]{32,36}$/.test(v))return;
  await loadClassProgram(v);
}
if(document.readyState==='complete'){
  bootProgramDeepLink().catch(function(){});
}else{
  window.addEventListener('load',function(){bootProgramDeepLink().catch(function(){});},{once:true});
}

function applySavedTheme(){
  const theme=localStorage.getItem('dashboardTheme')||localStorage.getItem('emulator_theme')||'light';
  const btn=document.getElementById('theme-toggle');
  const icon=document.getElementById('theme-icon');
  const dark=theme==='dark';
  document.documentElement.classList.toggle('dark-mode',dark);
  localStorage.setItem('dashboardTheme',dark?'dark':'light');
  localStorage.setItem('emulator_theme',dark?'dark':'light');
  if(icon)icon.textContent=dark?'☀':'🌙';
  if(btn){
    const text=dark?'Switch to light mode':'Switch to dark mode';
    btn.title=text;
    btn.setAttribute('aria-label',text);
  }
  // Update CodeMirror theme
  if(cmEditor){
    cmEditor.setOption('theme', 'eclipse');
  }
}

function toggleDarkMode(){
  const btn=document.getElementById('theme-toggle');
  if(btn){
    btn.classList.add('animating');
    setTimeout(()=>btn.classList.remove('animating'),220);
  }
  // Smooth cross-fade (body.is-theming rule lives in dashboard.css).
  try{
    const reduceMotion=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!reduceMotion){
      document.body.classList.add('is-theming');
      setTimeout(()=>document.body.classList.remove('is-theming'),400);
    }
  }catch(e){/* ignore */}
  const next=document.documentElement.classList.contains('dark-mode')?'light':'dark';
  localStorage.setItem('dashboardTheme',next);
  localStorage.setItem('emulator_theme',next);
  applySavedTheme();
  // Update CodeMirror theme
  if(cmEditor){
    cmEditor.setOption('theme', 'eclipse');
  }
}

window.addEventListener('DOMContentLoaded',()=>{
  applySavedTheme();
  tutorPanelInitSize();
});

// ═══════════════════════════════════════════════
// AI TUTOR CHAT
// ═══════════════════════════════════════════════
let tutorHistory=[];      // {role:'user'|'ai', text} .  transcript sent for context
let tutorBusy=false;
let tutorController=null;
const TUTOR_CACHE_KEY='8086_tutor_cache_v2';
const TUTOR_CACHE_TTL=24*60*60*1000;
const TUTOR_TIMEOUT_MS=30000;
// Conversation persistence: the chat survives Refresh and Reset. The key is
// namespaced by account id and holds {t, uid, turns:[{role,text}]} with a
// 7-day TTL and a 50-turn cap; the eraser (Clear) button is the only true
// wipe. The namespace is essential on shared browsers: a single global key
// handed the previous account's transcript to whoever signed in next.
const TUTOR_CHAT_KEY='8086_tutor_chat_v1';
const TUTOR_CHAT_TTL=7*24*60*60*1000;
const TUTOR_CHAT_MAX_TURNS=50;
let tutorChatUid='';
function tutorChatStorageKey(){
  return tutorChatUid?TUTOR_CHAT_KEY+':'+tutorChatUid:'';
}
function tutorRememberTurn(role,text){
  tutorHistory.push({role:role,text:String(text==null?'':text)});
  if(tutorHistory.length>60)tutorHistory.splice(0,tutorHistory.length-50);
  tutorHistoryPersist();
}
function tutorUndoTurn(){
  tutorHistory.pop();
  tutorHistoryPersist();
}
function tutorHistoryPersist(){
  // No resolved account yet: keep the transcript in memory for this page view
  // rather than writing into a bucket shared by every signed-out visitor.
  const key=tutorChatStorageKey();
  if(!key)return;
  try{localStorage.setItem(key,JSON.stringify({t:Date.now(),uid:tutorChatUid,turns:tutorHistory.slice(-TUTOR_CHAT_MAX_TURNS)}));}catch(e){}
}
function tutorHistoryLoadPersisted(){
  const key=tutorChatStorageKey();
  if(!key)return null;
  try{
    const data=JSON.parse(localStorage.getItem(key)||'null');
    if(!data||!Array.isArray(data.turns))return null;
    // Belt and braces: a key collision or hand-edited marker must never
    // resurrect another account's conversation.
    if(String(data.uid||'')!==tutorChatUid)return null;
    if(Date.now()-(data.t||0)>TUTOR_CHAT_TTL)return null;
    return data.turns.filter(function(t){return t&&(t.role==='user'||t.role==='ai')&&typeof t.text==='string';}).slice(-TUTOR_CHAT_MAX_TURNS);
  }catch(e){return null;}
}
function tutorHistoryClearPersisted(){
  const key=tutorChatStorageKey();
  if(!key)return;
  try{localStorage.removeItem(key);}catch(e){}
}
// The pre-scoping key held one transcript for the whole browser. It belonged
// to whoever used this device last, so it is dropped rather than adopted.
function tutorHistoryClearLegacyPersisted(){try{localStorage.removeItem(TUTOR_CHAT_KEY);}catch(e){}}
async function tutorChatResolveUid(){
  try{
    if(window.supabase&&window.supabase.auth&&typeof window.supabase.auth.getSession==='function'){
      const r=await window.supabase.auth.getSession();
      const u=r&&r.data&&r.data.session&&r.data.session.user;
      if(u&&u.id)return String(u.id);
    }
  }catch(e){}
  return '';
}
// Resolve the account id, drop the legacy transcript, then rebuild the thread.
async function tutorChatInit(){
  tutorChatUid=await tutorChatResolveUid();
  tutorHistoryClearLegacyPersisted();
  tutorPanelRestoreChat();
  refreshTutorKeyState();
}
// This script is parsed before supabase-config.js, which creates
// window.supabase synchronously when it runs, so wait for the document to
// finish parsing before asking for the session.
function tutorChatBoot(){
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',function(){tutorChatInit().catch(function(){});},{once:true});
  }else{
    tutorChatInit().catch(function(){});
  }
}

// Tutor persona: a general 8086 chat tutor. It answers anything about
// assembly, and only leans on the live machine snapshot when the question is
// actually about the current run/step (see isStateQuestion in the chat
// module). Accuracy rules still hold for every answer.
//
// ── Emulator facts for the tutor prompt (derived, never hand-typed) ──
// The tutor's examples are executed by assemble() below, so the instructions it
// may use have to BE that assembler's instructions. Hand-copying the list into
// the prompt is how the tutor came to suggest mnemonics this emulator rejects
// ("Unknown instruction") and to warn students off ones it accepts. Everything
// here is generated from VALID_INSTRUCTIONS_RE / TWO_OP_OPS / ONE_OP_OPS /
// ZERO_OP_OPS / EMU_MACRO_PROCS, TUTOR_SYS embeds it, and the conformance spec
// scripts/emu-conformance/tutor-prompt-contract-spec.cjs pins it, so prompt
// drift fails a test instead of a student hitting an assembler error.
// The denylist names are verified against the real assembler by that same spec.
const EMU_MNEMONICS=VALID_INSTRUCTIONS_RE.source.replace(/^\^\((.*)\)\$$/,'$1').split('|');
const TUTOR_EMU_CONTRACT=' Instructions that run in the student\'s emulator — this is the complete set;'
 +' any other mnemonic fails to assemble ("Unknown instruction"), so never emit one'
 +' (.386, MOVZX/MOVSX, ENTER/LEAVE, SETcc, CMOVcc, BT, XADD, PUSHAD, INVOKE, or 32-bit registers such as EAX).'
 +' Mnemonics: '+EMU_MNEMONICS.join(',')+'.'
 +' Operand counts are enforced exactly: two operands for '+TWO_OP_OPS.join(',')+';'
 +' one for '+ONE_OP_OPS.join(',')+';'
 +' none for '+ZERO_OP_OPS.join(',')+';'
 +' RET/RETN/RETF take none or one.'
 +' I/O must use these emu8086 macro forms: print "text", printn "text" (quoted string only),'
 +' putc, gotoxy col,row, cursoroff, cursoron, "call pthis" followed by a db line, and'
 +' call '+Object.keys(EMU_MACRO_PROCS).join('/')+' — each call needs its matching DEFINE_ line.'
 +' Never write print 13,10, get_num or read_num, or PRINT_NUM as a bare instruction.';
const TUTOR_SYS='You are a friendly, knowledgeable 8086 assembly tutor chatbot inside an 8086 emulator. You can help with anything: what instructions do (MOV, ADD, CMP, JMP, CALL, INT, LOOP and so on), registers and flags, jumps and branching, loops, the stack, PUSH/POP, interrupts (DOS INT 21h vs BIOS INT 10h), addressing modes, two\'s complement, hex/dec/bin conversions, debugging code, and general questions about how the CPU works. Greet the student warmly and then guide them. If the student writes in another language, reply in that language. Chat naturally and keep it beginner-friendly — 2-4 sentences for a quick answer, a bit more for how-to or concept questions. Plain text (no markdown) except code blocks: when you show example code, wrap the code in a single fenced block with ```asm. If the request includes a "Machine context" block AND the student is asking about the current run (this instruction, these registers, these flags, why did X change, would a jump branch right now), ground your answer strictly in that context: the line labeled "Current step (last executed)" is the instruction that JUST ran and whose results the registers/flags show .  explain IT and its register/flag changes, never a neighboring line and never the separately labeled "Next up:" line. If no step has executed yet, the block labels the upcoming instruction "Current instruction (next to execute)" — describe what it will do without claiming it already changed the registers. regs.IP always points at the NEXT instruction to execute, never the one to explain. If the student is NOT asking about the current run, that context block is just background — answer directly from your general 8086 knowledge. Accuracy rules that always hold: CMP compares operand1-operand2 and updates flags only; DIV uses DX:AX as dividend for a 16-bit divisor and stores quotient in AX and remainder in DX; JE/JZ jump only when ZF=1; JNE/JNZ jump only when ZF=0; MOV copies data and does not update arithmetic flags; HLT stops execution. CALL pushes ONLY the return address (IP) — it never saves AX, BX, CX, DX, SI, DI, BP or SP; procedures preserve registers with their own PUSH/POP. LEA loads the offset (address) of its memory operand into the destination register without reading memory. Register changes happen because of the instruction executed, not because of later ones. Value grounding: when explaining a step or the current run, only state register/flag values that appear in the provided data (machine context, recorded step data, or execution results) — never invent or guess values. Brevity: if an instruction changed nothing (e.g. HLT, NOP), say so in one short sentence; never enumerate unchanged registers one by one. Code-output rules: when a student asks for example code or a full program (e.g. "write a program that asks for a name"), reply with a complete, runnable emu8086-style .COM program using `org 100h`, at most ~60 lines, wrapped in a single ```asm fenced block. Never truncate the code: if the program would go over ~60 lines, end the program with the comment `; ...continued -- ask "continue"` instead of cutting off mid-instruction, and keep any explanation brief (before or after the block).'+TUTOR_EMU_CONTRACT;
function tutorThreadEl(){return document.getElementById('tutor-thread');}
function tutorScrollerEl(){return document.getElementById('tutor-thread');}
function hashStr(s){let h=5381;for(let i=0;i<s.length;i++){h=((h<<5)+h+s.charCodeAt(i))|0;}return 'h'+(h>>>0).toString(36);}
// Reply cache: identical (system prompt + full request) pairs never re-hit
// the AI endpoint .  protects the Workers AI free neuron quota in classrooms.
function tutorCacheGet(k){
  try{
    const all=JSON.parse(localStorage.getItem(TUTOR_CACHE_KEY)||'{}');
    const hit=all[k];
    if(hit&&Date.now()-hit.t<TUTOR_CACHE_TTL)return hit.r;
    if(hit){delete all[k];localStorage.setItem(TUTOR_CACHE_KEY,JSON.stringify(all));}
  }catch(e){}
  return null;
}
function tutorCacheSet(k,r){
  try{
    const all=JSON.parse(localStorage.getItem(TUTOR_CACHE_KEY)||'{}');
    all[k]={t:Date.now(),r:r};
    const keys=Object.keys(all);
    if(keys.length>100){keys.slice(0,keys.length-100).forEach(x=>{delete all[x];});}
    localStorage.setItem(TUTOR_CACHE_KEY,JSON.stringify(all));
  }catch(e){}
}
function clearTutorCache(){try{localStorage.removeItem(TUTOR_CACHE_KEY);}catch(e){}}
function refreshTutorKeyState(){
  // Chat is always available: the provider API key lives on the server
  // (POST /api/tutor), so there is no per-browser key to gate the input on.
  const input=document.getElementById('tutor-input');
  const send=document.getElementById('tutor-send');
  if(input){input.disabled=false;input.placeholder='Ask the AI tutor…';}
  if(send)send.disabled=false;
}
// Append one bubble. Follow-state is captured BEFORE mutating so reading an
// earlier bubble is never yanked to the bottom by a new one.
function addTutorBubble(html,cls){
  const el=tutorThreadEl();if(!el)return null;
  if(!el.__tutorActions){
    el.__tutorActions=true;
    el.addEventListener('click',function(ev){
      const t=ev.target;
      if(!t||!t.classList)return;
      if(t.classList.contains('tutor-continue')){
        sendTutorMessage('Continue the code from where you stopped.');
        ev.preventDefault();
        return;
      }
      if(!t.classList.contains('tutor-mini'))return;
      const id=(t.getAttribute('data-copy')||t.getAttribute('data-insert')||'');
      if(!id)return;
      if(t.hasAttribute('data-copy'))copyTutorCode(id,t);
      else if(t.hasAttribute('data-insert'))insertTutorCode(id);
      ev.preventDefault();
    });
  }
  const scroller=tutorScrollerEl();
  const follow=isNearBottom(scroller);
  const empty=el.querySelector('.tutor-empty');if(empty)empty.remove();
  const d=document.createElement('div');
  d.className='tutor-bubble '+(cls||'tutor-ai');
  d.innerHTML=html;
  el.appendChild(d);
  stickToBottomIfFollowing(scroller,follow);
  return d;
}
function addTutorWelcome(){
  addTutorBubble('<small>AI Tutor</small><h3>Welcome!</h3><p>Tap the ? on any step in the Steps panel for an instant explanation, or ask me anything below .  registers, flags, jumps, or the whole program.</p>','tutor-note');
}
function resetTutorThread(note){
  const el=tutorThreadEl();
  if(el)el.innerHTML='';
  if(note)addTutorBubble('<p>'+escH(note)+'</p>','tutor-note');
  else addTutorWelcome();
  try{
    const scroller=tutorScrollerEl();
    if(scroller)scroller.scrollTop=0;
  }catch(e){}
}
// Live machine snapshot sent with every chat message so answers are grounded
// in actual values. "Current step" is the LAST instruction that actually
// executed (its results are in the registers/flags): every execution path
// records it in stepRecords, while regs.IP has already advanced to the NEXT
// instruction, so instAtIP() alone would make the tutor explain the wrong line.
function buildTutorContext(){
  const last=stepRecords&&stepRecords.length?stepRecords[stepRecords.length-1].inst:null;
  const next=instAtIP();
  const target=last||next;
  const regLine=['AX','BX','CX','DX','SI','DI','BP','SP'].map(r=>r+'='+toH4(regs[r]||0)).join(' ');
  const flagLine='ZF='+flags.ZF+' CF='+flags.CF+' SF='+flags.SF+' OF='+flags.OF+' PF='+flags.PF+' DF='+flags.DF;
  const lines=getEditorValue().trim().split('\n');
  const at=target?target.srcLine:-1;
  const from=Math.max(0,at-4);
  const around=lines.slice(from,Math.max(0,at+6)).map((l,i)=>((from+i)===at?'--> ':'    ')+l).join('\n');
  let anchor='';
  if(target){
    const local=localStepExplain(target,[]);
    if(local&&local.what)anchor='\nVerified analysis of the current step (ground truth for this exact step):\nwhat: '+local.what+'\nwhy: '+(local.why||'');
  }
  const head=last
    ? 'Current step (last executed): '+(last.raw||'(none)')
      +((next&&next.raw)?'\nNext up: '+next.raw:'')
    : 'Current instruction (next to execute): '+(next?next.raw:'(none)');
  return 'IP: '+toH4(regs.IP)+' (points to the next instruction to execute)\nRegisters: '+regLine+'\nFlags: '+flagLine+'\n'+head+'\nCode around IP (--> marks the current step):\n'+around+anchor;
}
function tutorTranscript(){
  const turns=tutorHistory.slice(-10);
  if(!turns.length)return '';
  return 'Conversation so far:\n'+turns.map(t=>(t.role==='user'?'Student: ':'Tutor: ')+String(t.text||'').slice(0,800)).join('\n')+'\n\n';
}
// Read an AI envelope robustly: the body must be JSON. A misconfigured
// endpoint URL typically returns HTML here .  surfacing that (instead of a
// bare SyntaxError) tells the user the endpoint, not the model, is wrong.
async function readAiEnvelope(resp){
  let bodyText='';
  try{ bodyText=await resp.text(); }
  catch(e){ throw new Error('empty response from AI endpoint'); }
  try{ return {data:JSON.parse(bodyText), rawText:bodyText}; }
  catch(e){
    const preview=bodyText.trim().slice(0,120);
    throw new Error('endpoint did not return JSON'
      + (preview?(' (starts with: '+preview+(bodyText.trim().length>120?'…':'')+')'):' (empty body)')
      + ' .  check the API endpoint URL');
  }
}
// Collapsible raw-reply viewer for fallback cards, so a malformed model
// reply can actually be diagnosed instead of guessed at.
function stringifyAiRaw(raw){
  try{
    if(raw===null||raw===undefined) return '';
    if(typeof raw==='string') return raw.slice(0,800);
    return JSON.stringify(raw,null,2).slice(0,800);
  }catch(e){ try{return String(raw).slice(0,800);}catch(_){return '';} }
}
function aiRawDetails(raw){
  const text=stringifyAiRaw(raw);
  if(!text.trim()) return '';
  try{ console.warn('[AssemblyLab] AI raw reply:', stringifyAiRaw(raw).slice(0,1200)); }catch(e){}
  return `<details class="explain-raw"><summary>View raw AI reply</summary><pre>${escH(text)}</pre></details>`;
}
// The AI endpoint has returned `result` as both a JSON string and an
// already-parsed object (which String() turns into "[object Object]" and
// can never parse). Accept either, plus common alternate envelope keys.
function parseAiPayload(payload){
  if(payload!==null&&typeof payload==='object') return payload;
  if(typeof payload==='string') return tryParseExplainJson(payload);
  return null;
}
function renderTutorResting(bubble,message){
  if(bubble){
    bubble.classList.add('tutor-error');
    bubble.innerHTML='<p><strong>'+(message?escH(message):'The AI tutor is resting until midnight UTC (free-tier limit reached).')+'</strong> Built-in step explanations keep working .  try again later.</p>';
  }
}
// Shared renderer for {title,summary,steps,concepts} program cards, used by
// both the chat reply path and the whole-program walkthrough (which appends
// the malformed-reply hint) so the two cards can never drift apart.
function programCardHtml(res){
  return `<h3>${highlightExplainText(res.title||'Program Explanation')}</h3><p>${highlightExplainText(res.summary||'')}</p>${(res.steps||[]).length?`<ol class="step-list">${(res.steps||[]).map(s=>`<li>${highlightExplainText(s)}</li>`).join('')}</ol>`:''}${(res.concepts||[]).length?`<p><strong>Concepts</strong></p><div class="chip-row">${buildChips(res.concepts,'chip chip-concept')}</div>`:''}`;
}
// Plain-prose replies render with a small markdown-lite formatter: fenced
// code blocks become <pre><code> with Copy + Insert buttons, **bold** and
// * lists survive, and newlines map to paragraphs / <br>. Escape-first so
// code like `mov dx, <end>` can never become HTML.
let tutorCodeSeq=0;
const tutorCodeStore={};
function tutorIsTruncatedCode(text){
  const t=String(text||'');
  const fences=(t.match(/```/g)||[]).length;
  if(fences%2===1)return true;
  return /^[^`]*```(?:asm|assembly|8086)?[^`]*$/.test(t)&&t.indexOf('```')>-1;
}
function tutorProseHtml(seg){
  let html=highlightExplainText(seg);
  html=html.replace(/\*\*([^*<>]+)\*\*/g,'<strong>$1</strong>');
  const lines=html.split('\n');
  let out='',inList=false;
  for(const ln of lines){
    if(/^\s*(?:[*\-]|\d+\.)\s+/.test(ln.replace(/<[^>]*>/g,''))){
      if(!inList){out+='<ul class="tutor-list">';inList=true;}
      out+='<li>'+ln.replace(/^\s*(?:[*\-]|\d+\.)\s+/,'')+'</li>';
    }else{
      if(inList){out+='</ul>';inList=false;}
      if(ln.trim()==='')out+='';
      else out+='<p>'+ln.replace(/  $/,'<br>')+'</p>';
    }
  }
  if(inList)out+='</ul>';
  return out.replace(/<p><\/p>/g,'').replace(/<\/p><p>/g,'<br>');
}
function tutorCodeBlockHtml(code,lang){
  tutorCodeSeq+=1;
  const id='tc'+(tutorCodeSeq);
  tutorCodeStore[id]=String(code==null?'':code);
  if(Object.keys(tutorCodeStore).length>20)delete tutorCodeStore[Object.keys(tutorCodeStore)[0]];
  return `<div class="tutor-codeblock" data-code-id="${id}"><div class="tutor-codebar"><span>${escH(lang||'asm')}</span><span class="tutor-codebtns"><button type="button" class="tutor-mini" data-copy="${id}">Copy</button><button type="button" class="tutor-mini" data-insert="${id}">Insert into editor</button></span></div><pre><code>${escH(String(code==null?'':code))}</code></pre></div>`;
}
function renderTutorMarkdownLite(text){
  const src=String(text||'').slice(0,8000);
  const parts=src.split(/```/);
  // Even index = prose; odd index = code (fence language prefix stripped).
  let html='';
  for(let i=0;i<parts.length;i++){
    if(i%2===0){
      html+=tutorProseHtml(parts[i]);
    }else{
      const m=parts[i].match(/^(asm|assembly|8086|nasm|masm)?\s*\n?([\s\S]*)$/i);
      html+=tutorCodeBlockHtml(m?m[2].replace(/\n$/,''):'',m&&m[1]?m[1].toLowerCase():'asm');
    }
  }
  if(parts.length<=1&&!/[*_`#]|\n/.test(src)){
    return `<p>${highlightExplainText(src)}</p>`;
  }
  return html||`<p>${highlightExplainText(src)}</p>`;
}
function copyTutorCode(id,btn){
  const code=tutorCodeStore[id];
  if(code==null)return;
  const done=function(){if(btn){const o=btn.textContent;btn.textContent='Copied';setTimeout(function(){btn.textContent=o;},1200);}};
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(code).then(done,done);
    }else{
      const ta=document.createElement('textarea');
      ta.value=code;document.body.appendChild(ta);ta.select();
      try{document.execCommand('copy');}catch(e){}
      document.body.removeChild(ta);done();
    }
  }catch(e){done();}
}
function insertTutorCode(id){
  const code=tutorCodeStore[id];
  if(code==null||typeof setEditorValue!=='function'||typeof getEditorValue!=='function')return;
  try{
    const cur=getEditorValue();
    if(cur&&cur.trim()&&!window.confirm('Replace the editor code with this AI example?'))return;
    setEditorValue(code.replace(/^\s*\n/,''));
    toggleTutorPanel(false);
  }catch(e){}
}
// Structured replies ({what,why,tip} or {title,summary,steps,concepts}) render
// rich; anything else renders as plain prose so the tutor can still converse.
function renderTutorReply(bubble,raw,opts){
  let text=typeof raw==='string'?raw:JSON.stringify(raw);
  let html=null;
  const parsed=parseAiPayload(raw);
  if(parsed&&typeof parsed==='object'){
    const n=normalizeExplainJson(parsed);
    if(typeof n.what==='string'){
      html=`<p>${highlightExplainText(n.what||'')}</p><ol class="step-list"><li><strong>How it works:</strong> ${highlightExplainText(n.why||'')}</li>${n.tip?`<li><strong>Tip:</strong> ${highlightExplainText(n.tip)}</li>`:''}</ol>`;
    } else if(typeof n.summary==='string'){
      html=programCardHtml(n);
    }
  }
  if(html===null)html=renderTutorMarkdownLite(text);
  if(bubble){
    bubble.innerHTML=html+(tutorIsTruncatedCode(text)
      ?'<button type="button" class="tutor-chip tutor-continue">Continue →<span class="tutor-continue-hint"> finish the code</span></button>'
      :'');
  }
  if(!(opts&&opts.skipHistory))tutorRememberTurn('ai',String(text||'').slice(0,8000));
}
// Shared request core: cache check → same-origin POST /api/tutor (30s timeout) →
// renderer. Returns true when a reply was rendered into the thread.
// The server owns the provider API key, auth, and rate limits; the browser
// only sends the question (plus the session token when signed in).
// opts: {maxTokens, jsonMode, validate(raw)} .  validate gates caching so a
// truncated/garbled structured reply is never replayed from the 24h cache.
async function tutorRequest(sys,userMsg,renderFn,opts){
  opts=opts||{};
  const send=document.getElementById('tutor-send');
  tutorBusy=true;
  if(send){send.disabled=true;send.textContent='…';}
  const bubble=addTutorBubble('<p class="tutor-thinking">Thinking…</p>','tutor-ai');
  const cacheKey=hashStr(sys+'|'+userMsg);
  const cached=tutorCacheGet(cacheKey);
  tutorController=(typeof AbortController==='function')?new AbortController():null;
  const timeout=setTimeout(function(){try{if(tutorController)tutorController.abort();}catch(e){}},TUTOR_TIMEOUT_MS);
  let ok=false;
  try{
    let raw;
    if(cached!==null){raw=cached;}
    else{
      const headers={'Content-Type':'application/json'};
      const token=await tutorAuthToken();
      if(token)headers['Authorization']='Bearer '+token;
      let resp=await fetch(tutorApiUrl(),{
        method:'POST',
        headers:headers,
        body:JSON.stringify({sys:sys,userMsg:userMsg,maxTokens:opts.maxTokens||1500,jsonMode:!!opts.jsonMode}),
        signal:tutorController?tutorController.signal:undefined
      });
      if(resp.status===429){
        let data=null;
        try{data=await resp.json();}catch(e){}
        renderTutorResting(bubble,data&&data.error?data.error:null);
        return false;
      }
      if(resp.status===401){
        if(bubble){
          bubble.classList.add('tutor-error');
          bubble.innerHTML='<p><strong>Sign in to use the AI tutor.</strong> The tutor uses your class account .  the API key stays on the server. Built-in step explanations still work without signing in.</p>';
        }
        return false;
      }
      const env=await readAiEnvelope(resp);
      const data=(env&&env.data)||{};
      if(resp.status===501||!resp.ok||data.success!==true){
        const err=new Error(String(data.error||('AI tutor request failed ('+resp.status+')')).slice(0,300));
        if(data.code==='not_configured')err.code='not_configured';
        throw err;
      }
      raw=data.reply;
      if(raw===undefined||raw===null||String(raw).trim()===''){
        throw new Error('AI tutor returned an empty reply.');
      }
      if(!opts.validate||opts.validate(raw)===true){
        tutorCacheSet(cacheKey,typeof raw==='string'?raw:JSON.stringify(raw));
      }
    }
    renderFn(bubble,raw);
    ok=true;
  }catch(e){
    const aborted=e&&e.name==='AbortError';
    if(bubble){
      bubble.classList.add('tutor-error');
      if(e&&e.code==='not_configured'){
        bubble.innerHTML='<p><strong>The AI tutor is not configured on the server yet.</strong> Built-in step explanations still work .  ask a teacher to add AI_PROVIDER + AI_API_KEY to the server environment.</p>';
      }else if(aborted){
        bubble.innerHTML='<p>The AI tutor took too long to reply .  try again.</p>';
      }else if(/failed? to fetch|unable to fetch|load failed/i.test(String((e&&e.message)||''))){
        bubble.innerHTML=tutorIsLocalhost()
          ? '<p><strong>Can\'t reach the local tutor server.</strong> Make sure <code>npm run dev</code> is running (localhost:3000), then try again. Built-in step explanations still work without it.</p>'
          : '<p>The AI tutor could not be reached .  check your internet connection and try again.</p>';
      }else{
        bubble.innerHTML='<p>AI tutor unavailable right now ('+escH(String((e&&e.message)||'error'))+'). Built-in step explanations still work.</p>';
      }
    }
  }finally{
    clearTimeout(timeout);tutorController=null;tutorBusy=false;
    if(send){send.textContent='Send';refreshTutorKeyState();}
  }
  return ok;
}

// ═══════════════════════════════════════════════
// CHAT SEND / QUICK ACTIONS / PROGRAM WALKTHROUGH
// ═══════════════════════════════════════════════
// Chat-bot routing: greetings get an instant local reply (zero AI cost),
// questions about the current run get the live machine snapshot attached,
// and everything else flows to the model as a general 8086 conversation.
function isGreeting(text){
  const t=String(text||'').trim().toLowerCase().replace(/[!?.]+$/,'');
  return /^(hi|hii+|hello|hey+|hiya|yo|howdy|sup|hola|good (morning|afternoon|evening))$/.test(t)
    || /^(thanks|thank you|thx|ty)\b/.test(t);
}
function isStateQuestion(text){
  const t=String(text||'').toLowerCase();
  const regOrFlag=/\b(ax|bx|cx|dx|si|di|sp|bp|ip|ah|al|bh|bl|ch|cl|dh|dl|zf|cf|sf|of|pf|df|flags?|register)\b/.test(t);
  const runWord=/\b(current|now|step|this (instruction|line|code)|executed|execute|running|halt|halted|next|continue)\b/.test(t);
  const asksAboutRun=/\b(why|what happened|what changed|did it|changed|change|branch right now|jump right now)\b/.test(t);
  return regOrFlag||runWord||asksAboutRun;
}
async function sendTutorMessage(presetText,opts){
  opts=opts||{};
  if(tutorBusy)return;
  const input=document.getElementById('tutor-input');
  const text=String(presetText!==undefined&&presetText!==null?presetText:(input?input.value:'')).trim();
  if(!text)return;
  if(input)input.value='';
  addTutorBubble('<strong>You</strong><p>'+highlightExplainText(text)+'</p>','tutor-user');
  tutorRememberTurn('user',text);
  // Chat-bot behavior: greetings/thanks get a warm local reply .  instant,
  // zero AI quota, and no machine-context noise.
  if(isGreeting(text)){
    addTutorBubble('<small>AI Tutor</small><p><strong>Hello!</strong> I am your 8086 assembly tutor. Ask me anything; what an instruction does, registers and flags, jumps, loops, interrupts, or how to debug your code. Step or Run your code and I will ground my answers in your live machine state.</p>','tutor-note');
    tutorRememberTurn('ai','Hello! I am your 8086 assembly tutor .  ask me anything about 8086 assembly, or step through your code and I will explain what happens.');
    return;
  }
  // Only questions about the current run need the live machine snapshot;
  // general questions go to the model as plain chat so it can converse freely.
  // opts.contextOverride replaces the snapshot entirely (per-step questions
  // bring their own recorded data instead of the current/final state).
  let context='';
  if(opts.contextOverride!==undefined)context=opts.contextOverride;
  else if(isStateQuestion(text))context='Machine context:\n'+buildTutorContext()+'\n\n';
  const userMsg=tutorTranscript()+context+'Student question: '+(opts.promptText||text);
  const ok=await tutorRequest(TUTOR_SYS,userMsg,renderTutorReply,{
    maxTokens:1500,
    validate:function(raw){
      return !tutorIsTruncatedCode(raw);
    }
  });
  if(!ok)tutorUndoTurn();
}
function tutorQuick(kind){
  if(tutorBusy)return;
  if(kind==='step'){
    const last=stepRecords&&stepRecords.length?stepRecords[stepRecords.length-1]:null;
    const changed=last&&(last.changedRegs||[]).length||(last&&(last.changedFlags||[]).length);
    sendTutorMessage(changed
      ?'Explain the current step (the last instruction I executed) and why the registers changed the way they did.'
      :'Explain the current step (the last instruction I executed) and what it did. If nothing changed, say so in one short sentence .  do not list every unchanged register.');
  }
  else if(kind==='program')tutorProgramExplain();
}
// Explain a specific step record (selected from the Steps panel) in the AI tutor.
// Opens the tutor panel and grounds the answer in the step's RECORDED
// before→after register/flag values instead of the live (final) machine state,
// so historical steps can't invite hallucinated values.
async function explainStepRecord(stepIdx){
  if(tutorBusy)return;
  // Open the floating tutor panel (and close Examples if it's open).
  toggleTutorPanel(true);
  // Look up by idx, not array position: the record array is capped at
  // STEP_RECORD_CAP and spliced from the front, so positions drift from the
  // global step numbers the step list renders.
  const rec=stepRecords.find(function(r){return r&&r.idx===stepIdx;});
  if(!rec){
    addTutorBubble('<p class="tutor-note"><strong>Step not found.</strong> Step forward again to repopulate the list, then click the ? icon on that step.</p>','tutor-note');
    return;
  }
  const regText=rec.changedRegs.length ? (' changed: ' + rec.changedRegs.join(', ')) : '';
  const displayText='Explain this specific instruction from my step list: "'+rec.inst.raw+'" (step '+stepIdx+').'+regText;
  // Ground the answer in this step's RECORDED before→after values .  the live
  // machine context shows the current (possibly final) state, which is the
  // wrong snapshot for a historical step and invites hallucinated values.
  const regTrace=formatRegisterTrace(rec.changedRegs,rec.beforeRegs,rec.afterRegs);
  const flagTrace=formatFlagTrace(rec.changedFlags,rec.beforeFlags,rec.afterFlags);
  const changeLines=regTrace.concat(flagTrace);
  const changesBlock=changeLines.length
    ?'Changes recorded at this step (before -> after):\n'+changeLines.map(l=>'  '+l).join('\n')
    :'No registers or flags changed at this step.';
  const local=localStepExplain(rec.inst,rec.changedRegs);
  let stepBlock='Recorded step data (captured when this step executed, not the current machine state):\nInstruction: '+rec.inst.raw+'\n'+changesBlock;
  if(local&&local.what)stepBlock+='\nVerified analysis of this instruction (ground truth):\nwhat: '+local.what+'\nwhy: '+(local.why||'');
  return sendTutorMessage(displayText,{
    promptText:displayText+' Use only the recorded values in the step data .  never guess register contents.',
    contextOverride:stepBlock+'\n\n'
  });
}
// Full-program walkthrough (replaces the old Explain tab's program card).
async function tutorProgramExplain(){
  if(tutorBusy)return;
  const code=getEditorValue().trim();
  if(!code)return;
  addTutorBubble('<strong>You</strong><p>Explain my whole program.</p>','tutor-user');
  tutorRememberTurn('user','Explain my whole program.');
  const run=summarizeRun();
  const runBlock=runSummaryBlock(run);
  const sys='You are a friendly 8086 assembly tutor. Explain what this program does in beginner-friendly terms. Return RAW JSON ONLY, no markdown fences, no commentary, double quotes only: {"title":"short program title (6 words max)","summary":"2-sentence plain English explanation of what this program does","steps":["3 to 5 short steps, 15 words or fewer each, in execution order"],"concepts":["2 to 4 assembly concepts this program demonstrates"]}. If Execution results are provided, use those actual values (for example final register contents) in the summary — never invent values.';
  const userMsg='Explain this 8086 program:\n'+code.slice(0,2000)+(runBlock?'\n\n'+runBlock:'');
  const ok=await tutorRequest(sys,userMsg,function(bubble,raw){
    const parsed=parseAiPayload(raw);
    const normalized=parsed?normalizeExplainJson(parsed):null;
    const res=sanitizeProgramExplain(code,normalized||localProgramExplain(code,run));
    if(bubble){
      bubble.innerHTML=programCardHtml(res)+(normalized?'':'<p class="explain-hint">AI reply was malformed; showing built-in analysis.</p>'+aiRawDetails(typeof raw==='string'?raw:JSON.stringify(raw)));
    }
    tutorRememberTurn('ai',(res.title||'')+' .  '+(res.summary||''));
  },{maxTokens:1024,jsonMode:true,validate:function(raw){
    const p=parseAiPayload(raw);
    return !!(p&&typeof p==='object'&&typeof p.summary==='string'&&p.summary.trim());
  }});
  if(!ok)tutorUndoTurn();
}
function clearTutorChat(){
  tutorHistory=[];
  tutorHistoryClearPersisted();
  const el=tutorThreadEl();
  if(el)el.innerHTML='';
  addTutorWelcome();
  refreshTutorKeyState();
}
// Conversation persistence: rebuild the thread from the saved transcript on
// page load. Falls back to the welcome bubble when nothing fresh is stored.
function tutorPanelRestoreChat(){
  const turns=tutorHistoryLoadPersisted();
  if(!turns||!turns.length){addTutorWelcome();return;}
  tutorHistory=turns.slice();
  addTutorBubble('<small>AI Tutor</small><p>Restored your previous conversation.</p>','tutor-note');
  for(let i=0;i<turns.length;i++){
    const t=turns[i];
    if(t.role==='user'){
      addTutorBubble('<strong>You</strong><p>'+highlightExplainText(t.text)+'</p>','tutor-user');
    }else{
      const b=addTutorBubble('<p class="tutor-thinking">Thinking…</p>','tutor-ai');
      renderTutorReply(b,t.text,{skipHistory:true});
    }
  }
}
// Floating AI Tutor panel: toggle with the FAB (no arg) or force open/close.
function toggleTutorPanel(force){
  const panel=document.getElementById('tutor-panel');
  const fab=document.getElementById('fab-tutor');
  if(!panel)return;
  const open=(typeof force==='boolean')?force:!panel.classList.contains('open');
  panel.classList.toggle('open',open);
  panel.setAttribute('aria-hidden',open?'false':'true');
  if(fab)fab.setAttribute('aria-expanded',open?'true':'false');
  if(open){
    const scroller=tutorScrollerEl();
    if(scroller)scroller.scrollTop=scroller.scrollHeight;
    const input=document.getElementById('tutor-input');
    if(input&&!input.disabled){try{input.focus();}catch(e){}}
  }
  refreshTutorKeyState();
}
// Tutor panel size helpers: the user can drag-resize (CSS resize:both) or
// hit the ⤢ expand toggle. Both are persisted in localStorage and re-applied
// on load. Mobile keeps the full-width sheet regardless.
const TUTOR_SIZE_KEY='8086_tutor_panel_size';
const TUTOR_EXPAND_KEY='8086_tutor_panel_expanded';
function tutorPanelApplySize(){
  const panel=document.getElementById('tutor-panel');
  if(!panel)return;
  let expanded=false;
  try{expanded=localStorage.getItem(TUTOR_EXPAND_KEY)==='1';}catch(e){}
  panel.classList.toggle('tutor-expanded',expanded);
  // Inline drag-resize styles would override the .tutor-expanded class rule,
  // so clear them either way and let apply/save logic handle the base size.
  panel.style.width='';panel.style.height='';
  if(!expanded){
    let saved=null;
    try{saved=JSON.parse(localStorage.getItem(TUTOR_SIZE_KEY)||'null');}catch(e){}
    if(saved&&saved.w&&saved.h){
      panel.style.width=Math.max(320,Math.min(860,saved.w))+'px';
      panel.style.height=Math.max(400,Math.min(Math.round(window.innerHeight*0.9),saved.h))+'px';
    }
  }
  const btn=document.getElementById('tutor-expand');
  if(btn){
    const expandedNow=panel.classList.contains('tutor-expanded');
    btn.title=expandedNow?'Shrink tutor window':'Expand tutor window';
    btn.setAttribute('aria-label',btn.title);
    btn.innerHTML=expandedNow?'<i class="fa-solid fa-compress"></i>':'<i class="fa-solid fa-expand"></i>';
  }
}
function toggleTutorPanelExpand(){
  const panel=document.getElementById('tutor-panel');
  if(!panel)return;
  const expanded=!panel.classList.contains('tutor-expanded');
  panel.classList.toggle('tutor-expanded',expanded);
  if(!expanded){panel.style.width='';panel.style.height='';}
  try{localStorage.setItem(TUTOR_EXPAND_KEY,expanded?'1':'0');}catch(e){}
  tutorPanelApplySize();
  const scroller=tutorScrollerEl();
  if(scroller)scroller.scrollTop=scroller.scrollHeight;
}
function tutorPanelInitSize(){
  const panel=document.getElementById('tutor-panel');
  if(!panel)return;
  tutorPanelApplySize();
  // Drag-resize writes inline width/height (resize:both). Watch for that and
  // persist it so a reload keeps the custom size.
  let t=null,saving=false;
  const save=function(){
    if(saving)return; saving=true;
    const w=parseInt(panel.style.width||'',10);
    const h=parseInt(panel.style.height||'',10);
    if(w&&h){
      try{localStorage.setItem(TUTOR_SIZE_KEY,JSON.stringify({w:w,h:h}));}catch(e){}
    }
    setTimeout(function(){saving=false;},500);
  };
  try{
    if(typeof MutationObserver==='function'){
      new MutationObserver(function(){if(t)clearTimeout(t);t=setTimeout(save,700);})
        .observe(panel,{attributes:true,attributeFilter:['style'],attributeOldValue:true});
    }
  }catch(e){}
}
// Floating Examples panel: toggle with the book icon (no arg) or force
// open/close. The Examples and AI Tutor panels are mutually exclusive so
// they can never overlap in the same bottom-right corner.
function toggleExamplesPanel(force){
  const panel=document.getElementById('examples-panel');
  const btn=document.getElementById('toggle-examples');
  if(!panel)return;
  const open=(typeof force==='boolean')?force:!panel.classList.contains('open');
  panel.classList.toggle('open',open);
  panel.setAttribute('aria-hidden',open?'false':'true');
  if(btn)btn.setAttribute('aria-expanded',open?'true':'false');
  if(open)try{toggleTutorPanel(false);}catch(e){}
}

// ═══════════════════════════════════════════════
// RUN / STEP
// ═══════════════════════════════════════════════
// emu8086-style compile gate: refuse to run/step while the editor shows
// hard syntax errors. The live validator already computed them; this just
// enforces them like emu8086's compiler does before emulating.
function editorBlockingErrors(){
  try{
    if(typeof validateAssemblySyntax!=='function')return [];
    if(typeof getEditorValue!=='function')return [];
    const list=validateAssemblySyntax(getEditorValue())||[];
    return list.filter(function(e){return e&&(e.severity==='error');});
  }catch(e){return [];}
}
function blockOnEditorErrors(where){
  const bad=editorBlockingErrors();
  if(!bad.length)return false;
  logLine('✗ '+where+' blocked: fix the '+bad.length+' error'+(bad.length===1?'':'s')+' in the editor first (see the error console above the output).','err');
  setMachState('error');
  try{
    if(typeof updateErrorConsole==='function')updateErrorConsole(bad);
  }catch(e){}
  return true;
}
async function runFull(){
  if(running)return;
  if(replaying)return;
  if(typeof isPlaying==='function'&&isPlaying())stopPlayback();
  const src=getEditorValue().trim();
  if(!src){logLine('no code','err');return;}
  if(blockOnEditorErrors('Run'))return;
  runCancel=false;
  running=true;setButtons(true);logClear();termClear();
  setMachState('running');
  if(typeof window.clearExecutionLineHighlight==='function')window.clearExecutionLineHighlight();
  stepHistory=[];document.getElementById('step-list').innerHTML='';
  let runFailed=false, runCapped=false, pendingInst=null;
  try{
    const precheck=analyzeRuleIssues(src);
    if(!reportRuleIssues(precheck)){
      halted=true;
      running=false;
      setButtons(false);
      setMachState('error');
      return;
    }
    runTutorDiagnosis(src);
    assemble(src);updateUI([]);
    logLine('running...','info');
    let safety=0;
    // Cooperative run: record silently and yield to the event loop every
    // chunk. The old code touched the DOM (step list + CodeMirror highlight)
    // on EVERY instruction, so a loop of a few thousand steps blocked the
    // main thread long enough for the browser to show "page unresponsive".
    // Rendering once at the end keeps even 100k-step runs fluid.
    const RUN_YIELD_EVERY=500;
    while(!halted&&!runCancel&&safety++<100000){
      const inst=instAtIP();
      if(!inst){halted=true;break;}
      // No per-step editor highlight during Run: invisible at full speed,
      // and each CodeMirror line-class change forces an editor re-render.
      const before={...regs};
      const beforeFlags={...flags};
      // Tracked so an input-wait cancel can rewind IP to this instruction.
      pendingInst=inst;
      regs.IP=u16(regs.IP+1);
      const {jumped,output}=await execOne(inst);
      if(!jumped){/* IP already advanced */}
      if(output){
        // Split on newlines; segments before \n go on same line, \n starts new line
        const parts=output.split('\n');
        for(let pi=0;pi<parts.length;pi++){
          const isLast=pi===parts.length-1;
          if(isLast){
            // Last segment - no trailing newline in source
            if(parts[pi]) termAppend(parts[pi]);
          } else {
            // Has a newline after it
            if(parts[pi]) termLine(parts[pi]);
            else termLine(''); // blank line
          }
        }
        // Show interrupt output immediately, even without trailing newline.
        termFlush();
      }
      const changed=getChangedRegs(before);
      const changedFlagKeys=getChangedFlags(beforeFlags);
      // Record-only (no DOM): the visible step list renders once after the
      // loop via rebuildStepList(). Same data as addStepEntry() produced.
      stepHistory.push({inst,changedRegs:changed,changedFlags:changedFlagKeys});
      pushStepRecord({inst:{raw:inst.raw,srcLine:inst.srcLine,addr:inst.addr},
        changedRegs:changed,beforeRegs:before,afterRegs:{...regs},
        changedFlags:changedFlagKeys,beforeFlags,afterFlags:{...flags},output:output||''});
      stepCount++;
      pendingInst=null;
      if(safety%RUN_YIELD_EVERY===0){
        // Let the browser paint + handle input so the tab never goes
        // "unresponsive"; keep the progress number alive while running.
        try{document.getElementById('sb-steps').textContent=stepCount;}catch(e){}
        await new Promise(r=>setTimeout(r,0));
        if(runCancel)break;
      }
    }
    if(runCancel){
      // Reset was pressed mid-run: it owns the UI now (fresh log, ready
      // state). Just stand down .  but release the buttons first, or they
      // stay disabled forever with nothing running.
      running=false;setButtons(false);
      return;
    }
    if(!halted){
      // Safety cap hit without HLT/end = almost certainly an infinite loop
      // (e.g. JMP to self, LOOP with a huge CX). Previously this silently
      // reported success after freezing the tab to get there.
      halted=true;
      runCapped=true;
      logLine('⚠ stopped after 100000 steps; possible infinite loop (check JMP/LOOP targets, or Step instead of Run to watch it)','err');
    }
    rebuildStepList();
    if(halted&&haltStep===null)haltStep=stepCount;
    updateUI([]);
    termFlush();
    revealEmuOutput();
    logLine('','');
    if(!runCapped) logLine('✓ done .  '+stepCount+' instructions executed','ok');
    // Runtime facts for the rule-based tutor: an infinite-loop diagnosis
    // chains the run-capped clue with what the source contains (LOOP vs JMP).
    if(runCapped)runTutorDiagnosis(src,['run-capped']);
    // Only now is the run actually complete (blocked runs and mid-run resets
    // return above), so the walkthrough invitation belongs here.
    addTutorBubble('<small>AI Tutor</small><p>Run complete. Tap <strong>Explain my whole program</strong> below for a full walkthrough, or ask anything about the run.</p>','tutor-note');
  }catch(e){
    // Input-wait cancel: pause at the waiting instruction, never corrupt.
    // IP was advanced before execOne awaited input, and input INTs only
    // mutate AX/memory AFTER the await resolves .  so rewinding IP to the
    // waiting instruction restores the exact pre-instruction machine state.
    // No step was recorded and no input was logged (the throw precedes both).
    if(typeof isInputCancelled==='function'&&isInputCancelled(e)&&pendingInst){
      const addr=pendingInst.addr, raw=pendingInst.raw;
      pendingInst=null;
      regs.IP=u16(addr);
      running=false;setButtons(false);
      try{if(typeof stopPlayback==='function')stopPlayback();}catch(_){}
      try{setTermWaitingUI(false);}catch(_){}
      try{updateUI([]);}catch(_){}
      setMachState('ready');
      try{termFlush();}catch(_){}
      logLine('Input cancelled .  paused at '+raw+' (IP '+toH4(addr)+'). Registers, flags and memory unchanged; Step retries the input, Run continues.','info');
      try{announceInputWait('Input cancelled. Program stays paused at '+raw+'. No state lost.');}catch(_){}
      try{focusEmuEditorAfterCancel();}catch(_){}
      return;
    }
    logLine('✗ '+e.message,'err');setMachState('error');runFailed=true;}
  // A reset mid-run already rebuilt the UI (ready state, clear log):
  // never paint halted/error over it from the dying run .  buttons,
  // however, must always be released.
  if(runCancel){running=false;setButtons(false);return;}
  if(typeof window.clearExecutionLineHighlight==='function')window.clearExecutionLineHighlight();
  running=false;setButtons(false);
  if(halted&&haltStep===null)haltStep=stepCount;
  if(!runFailed)setMachState('halted');
}

async function stepOnce(opts){
  if(running)return;
  if(replaying)return;
  // A manual step pauses autoplay (but not the autoplay tick itself, which
  // sets playStepping around its own call).
  if(typeof isPlaying==='function'&&isPlaying()&&!playStepping)stopPlayback();
  // Autoplay passes {scroll:false}: the gutter mark still tracks, but the
  // editor never steals the user's scroll position mid-play.
  const doScroll=!opts||opts.scroll!==false;
  const src=getEditorValue().trim();
  if(!src){logLine('no code','err');return;}
  // Staleness gate: the machine executes the ASSEMBLED image, so editing the
  // source mid-run and pressing Step would silently run the OLD program.
  // emu8086-style: refuse until the user resets.
  if(stepCount>0&&!halted&&lastAssembledSrc&&src!==lastAssembledSrc){
    logLine('✗ Program changed since this run started. Press Reset, then Step again.','err');
    setMachState('error');
    return;
  }
  // First step .  assemble
  if(stepCount===0&&!halted){
    logClear();termClear();stepHistory=[];
    if(typeof window.clearExecutionLineHighlight==='function')window.clearExecutionLineHighlight();
    document.getElementById('step-list').innerHTML='';
    addTutorBubble('<p>.  new run started;</p>','tutor-note');
    // Editor errors block without latching `halted`: fixing the code and
    // pressing Step again must simply retry (no Reset dance).
    if(blockOnEditorErrors('Step'))return;
    const precheck=analyzeRuleIssues(src);
    if(!reportRuleIssues(precheck)){
      halted=true;
      return;
    }
    runTutorDiagnosis(src);
    assemble(src);updateUI([]);
    logLine('step mode .  click step to advance','info');
  }
  if(halted){
    if(!endedNoticeShown){
      logLine('program ended .  click reset','dim');
      endedNoticeShown=true;
    }
    return;
  }
  running=true;setButtons(true);
  // Tracked so an input-wait cancel can rewind IP to this instruction.
  // (Declared outside try: catch cannot see try-block bindings.)
  let waitInst=null;
  try{
    const inst=instAtIP();
    if(!inst){
      halted=true;
      endedNoticeShown=true;
      logLine('.  end of program;','dim');
      running=false;
      setButtons(false);
      setMachState('halted');
      return;
    }
    if(typeof window.highlightExecutionLine==='function')window.highlightExecutionLine(inst.srcLine, doScroll);
    logLine('▶ '+inst.raw,'step');
    const before={...regs};
    const beforeFlags={...flags};
    waitInst=inst;
    regs.IP=u16(regs.IP+1);
    const {jumped,output}=await execOne(inst);
    if(output){
      const parts=output.split('\n');
      for(let pi=0;pi<parts.length;pi++){
        const isLast=pi===parts.length-1;
        if(isLast){ if(parts[pi]) termAppend(parts[pi]); }
        else{ if(parts[pi]) termLine(parts[pi]); else termLine(''); }
      }
      // Show interrupt output immediately, even without trailing newline.
      termFlush();
    }
    const changed=getChangedRegs(before);
    const changedFlagKeys=getChangedFlags(beforeFlags);
    const snap={...regs};
    stepCount++;
    updateUI(changed);
    addStepEntry(inst,changed,before,snap,changedFlagKeys,beforeFlags,{...flags},output);
    // Stay on the user's current side-panel tab: stepping appends to Steps
    // in the background but never yanks the user's position in the panel.
    if(halted||!instAtIP()){
      halted=true;
      termFlush();
      logLine('.  end of program;','dim');
      endedNoticeShown=true;
    }
  }catch(e){
    // Input-wait cancel: pause at the waiting instruction, never corrupt.
    // IP was advanced before execOne awaited input, and input INTs only
    // mutate AX/memory AFTER the await resolves .  so rewinding IP restores
    // the exact pre-instruction machine state. No step recorded, no input
    // logged, stepCount untouched.
    if(typeof isInputCancelled==='function'&&isInputCancelled(e)&&waitInst){
      const addr=waitInst.addr, raw=waitInst.raw;
      waitInst=null;
      regs.IP=u16(addr);
      running=false;setButtons(false);
      try{if(typeof stopPlayback==='function')stopPlayback();}catch(_){}
      try{setTermWaitingUI(false);}catch(_){}
      try{updateUI([]);}catch(_){}
      setMachState('ready');
      try{termFlush();}catch(_){}
      logLine('Input cancelled .  paused at '+raw+' (IP '+toH4(addr)+'). Registers, flags and memory unchanged; Step retries the input.','info');
      try{announceInputWait('Input cancelled. Program stays paused at '+raw+'. No state lost.');}catch(_){}
      try{focusEmuEditorAfterCancel();}catch(_){}
      return;
    }
    logLine('✗ '+e.message,'err');setMachState('error');}
  running=false;setButtons(false);
  if(halted&&haltStep===null)haltStep=stepCount;
  setMachState(halted?'halted':'ready');
}

function resetAll(){
  // Emergency brake first: a live run loop (or INT 15h wait) sees this on
  // its next check and stands down without touching the fresh UI below.
  runCancel=true;
  // Release a program stuck waiting for a keystroke: the pending read
  // resolves immediately, notices the flag, and exits.
  try{if(typeof settleInputResolve==='function')settleInputResolve('');}catch(e){}
  halted=false;stepCount=0;stepHistory=[];endedNoticeShown=false;
  stepRecords=[];inputLog=[];totalExecuted=0;maxStep=0;haltStep=null;
  if(typeof stopPlayback==='function')stopPlayback();
  consoleTypeahead='';
  consoleLine='';
  if(typeof window.clearExecutionLineHighlight==='function')window.clearExecutionLineHighlight();
  mem.fill(0);memWrites={};
  regs={AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100,DS:0,ES:0,SS:0,CS:0};
  runStartRegs={...regs};
  vgaTouched=false;
  
  flags={ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0,AF:0};
  instructions=[];labels={};dataVars={};
  updateUI([]);logClear();termClear();
  setMachState('ready');
  document.getElementById('step-list').innerHTML='<div class="empty-teach"><div class="empty-teach-title"><i class="fa-solid fa-list-check"></i> No steps yet</div><div class="empty-teach-body">Each Step runs one instruction and explains it here. Start with the sample MOV/ADD program.</div></div>';
  // The conversation survives machine resets (and reloads); just note the
  // reset so grounded answers know the machine state restarted.
  if(tutorHistory.length>0){
    try{addTutorBubble('<small>AI Tutor</small><p>Machine reset. Registers and memory are back to their start state; ask me about the fresh run.</p>','tutor-note');}catch(e){}
  }
  try{
    const rs=getPanelScroller('step-list','tab-steps');
    if(rs)rs.scrollTop=0;
  }catch(e){}
  // Buttons always come back enabled .  Reset itself included. (A dying
  // run's epilogue does the same; whichever runs last, the outcome agrees.)
  setButtons(false);
  logLine('ready.','dim');
}


updateUI([]);
logLine('ready .  JS 8086 engine loaded. execution is instant.','dim');
try{tutorChatBoot();}catch(e){}

// ═══════════════════════════════════════════════
// COLLAPSIBLE SIDE PANELS (editor-first layout)
// Minimized side panels hide entirely so the editor owns the screen.
// Choice persists in localStorage; editor-header buttons work on mobile
// too, where collapsed panels hide entirely (see emulator.html CSS).
// ═══════════════════════════════════════════════
const EMU_PANEL_KEY='emulatorPanelState';
function readEmuPanelState(){
  try{
    const s=JSON.parse(localStorage.getItem(EMU_PANEL_KEY)||'{}');
    return{hideLeft:!!s.hideLeft,hideRight:!!s.hideRight};
  }catch(e){return{hideLeft:false,hideRight:false};}
}
function applyEmuPanels(){
  const layout=document.getElementById('emuLayout');
  const st=readEmuPanelState();
  if(layout){
    layout.classList.toggle('hide-left',st.hideLeft);
    layout.classList.toggle('hide-right',st.hideRight);
  }
  [['toggle-left',!st.hideLeft,'Toggle CPU state panel'],
   ['toggle-right',!st.hideRight,'Toggle steps panel']].forEach(function(pair){
    try{
      const btn=document.getElementById(pair[0]);
      if(btn)btn.setAttribute('aria-pressed',pair[1]?'true':'false');
    }catch(e){}
  });
  return st;
}
function toggleEmuPanel(side){
  const st=readEmuPanelState();
  if(side==='left')st.hideLeft=!st.hideLeft;
  else st.hideRight=!st.hideRight;
  try{localStorage.setItem(EMU_PANEL_KEY,JSON.stringify(st));}catch(e){}
applyEmuPanels();
paintPlayButton();
paintSpeedButton();
  // Panel widths changed: let CodeMirror remeasure now and after the
  // column animation settles, or it keeps a stale (sometimes 1-char) width.
  refreshEmuEditor();
  setTimeout(refreshEmuEditor,280);
}
applyEmuPanels();
// Phones use a bottom tab bar (Code / CPU / Steps) instead of stacked
// panels. Views are pure CSS (body[data-mview]); this only flips state,
// persists it, and remeasures the editor when Code returns.
const EMU_MVIEW_KEY='emulatorMobileView';
function setEmuMobileView(view){
  const v=(view==='cpu'||view==='side')?view:'code';
  try{document.body.dataset.mview=v;}catch(e){}
  try{
    document.querySelectorAll('.m-viewbar [data-mview-btn]').forEach(function(b){
      const on=b.dataset.mviewBtn===v;
      b.setAttribute('aria-selected',on?'true':'false');
      b.tabIndex=on?0:-1;
    });
  }catch(e){}
  try{localStorage.setItem(EMU_MVIEW_KEY,v);}catch(e){}
  if(v==='code'){refreshEmuEditor();setTimeout(refreshEmuEditor,120);}
  return v;
}
try{
  const mviewBar=document.querySelector('.m-viewbar');
  if(mviewBar&&!mviewBar.dataset.tabsBound){
    mviewBar.dataset.tabsBound='true';
    mviewBar.addEventListener('keydown',function(e){
      const tabs=Array.from(this.querySelectorAll('[role="tab"]'));
      if(!tabs.length)return;
      const cur=tabs.indexOf(document.activeElement);
      if(cur<0)return;
      let nxt=null;
      if(e.key==='ArrowRight'||e.key==='ArrowDown')nxt=(cur+1)%tabs.length;
      else if(e.key==='ArrowLeft'||e.key==='ArrowUp')nxt=(cur-1+tabs.length)%tabs.length;
      else if(e.key==='Home')nxt=0;
      else if(e.key==='End')nxt=tabs.length-1;
      else return;
      e.preventDefault();
      const target=tabs[nxt];
      if(target){
        try{target.focus();}catch(_e){}
        const mv=target.getAttribute('data-mview-btn');
        if(mv)setEmuMobileView(mv);
      }
    });
  }
}catch(e){}
(function initEmuMobileView(){
  let v='code';
  try{v=localStorage.getItem(EMU_MVIEW_KEY)||'code';}catch(e){}
  setEmuMobileView(v);
})();
// CodeMirror measures its container once; viewport/orientation changes leave
// it squeezed until refresh() reruns (the phone 1-char-wide editor bug).
function refreshEmuEditor(){
  try{
    if(typeof cmEditor!=='undefined'&&cmEditor&&typeof cmEditor.refresh==='function')cmEditor.refresh();
  }catch(e){}
}
let emuResizeTimer=null;
try{
  window.addEventListener('resize',()=>{
    if(emuResizeTimer)clearTimeout(emuResizeTimer);
    emuResizeTimer=setTimeout(refreshEmuEditor,150);
  });
  window.addEventListener('orientationchange',()=>{setTimeout(refreshEmuEditor,300);});
}catch(e){}
