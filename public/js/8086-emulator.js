// ═══════════════════════════════════════════════
// CPU STATE
// ═══════════════════════════════════════════════
const MEM_SIZE = 0x10000;
let mem = new Uint8Array(MEM_SIZE);
let regs = {AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100};
let flags = {ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0,AF:0};
let halted = false, memWrites = {}, stepCount = 0, running = false;
let endedNoticeShown = false;
let inputResolve = null;
let inputMode = { maxLen: null };
let lastDosTextPrompt = '';
let instructions = [], labels = {}, dataVars = {};

// ═══════════════════════════════════════════════
// MATH HELPERS
// ═══════════════════════════════════════════════
const u16=n=>((n%65536)+65536)%65536;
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
const REG16=['AX','BX','CX','DX','SI','DI','SP','BP','IP'];
const REG8=['AH','AL','BH','BL','CH','CL','DH','DL'];
function isReg(n){return REG16.includes(n.toUpperCase())||REG8.includes(n.toUpperCase());}
function getReg(n){
  n=n.toUpperCase();
  if(n==='AH')return(regs.AX>>8)&0xFF; if(n==='AL')return regs.AX&0xFF;
  if(n==='BH')return(regs.BX>>8)&0xFF; if(n==='BL')return regs.BX&0xFF;
  if(n==='CH')return(regs.CX>>8)&0xFF; if(n==='CL')return regs.CX&0xFF;
  if(n==='DH')return(regs.DX>>8)&0xFF; if(n==='DL')return regs.DX&0xFF;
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
function rd16(a){a=u16(a);return mem[a]|(mem[(a+1)&0xFFFF]<<8);}
function wr16(a,v){a=u16(a);v=u16(v);mem[a]=v&0xFF;mem[(a+1)&0xFFFF]=(v>>8)&0xFF;memWrites[a]=v;}
function rd8(a){return mem[u16(a)];}
function wr8(a,v){v=u8(v);mem[u16(a)]=v;memWrites[u16(a)]=v;}

// ═══════════════════════════════════════════════
// OPERAND RESOLVER
// ═══════════════════════════════════════════════
function parseNum(tok){
  if(!tok)return NaN; tok=tok.trim();
  if(/^0x[0-9a-fA-F]+$/i.test(tok))return parseInt(tok,16);
  if(/^[0-9a-fA-F]+h$/i.test(tok))return parseInt(tok.slice(0,-1),16);
  if(/^[01]+b$/i.test(tok))return parseInt(tok.slice(0,-1),2);
  if(/^-?[0-9]+$/.test(tok))return parseInt(tok,10);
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

  const dupMatch = value.match(/^(\d+)\s+dup\((.+)\)$/i);
  if(dupMatch){
    const count = parseInt(dupMatch[1], 10) || 0;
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
  // Evaluate register/label/number expressions like BX+2, SI-1, 0200h
  expr=expr.trim();
  const parts=expr.split(/([+\-])/);
  let val=0,sign=1;
  for(let p of parts){
    p=p.trim();
    if(p==='+'){sign=1;continue;} if(p==='-'){sign=-1;continue;} if(!p)continue;
    const rv=getReg(p); if(rv!==null){val+=sign*rv;sign=1;continue;}
    const nv=parseNum(p); if(!isNaN(nv)){val+=sign*nv;sign=1;continue;}
    const lv=labels[p.toLowerCase()]; if(lv!==undefined){val+=sign*lv;sign=1;continue;}
    const dv=dataVars[p.toLowerCase()]; if(dv){val+=sign*dv.addr;sign=1;continue;}
  }
  return val;
}

function parseMemRef(tok){
  tok=tok.trim();
  let bits=16;
  if(/^byte\s+ptr\s+/i.test(tok)){bits=8;tok=tok.replace(/^byte\s+ptr\s+/i,'');}
  if(/^word\s+ptr\s+/i.test(tok)){bits=16;tok=tok.replace(/^word\s+ptr\s+/i,'');}
  // arr[SI] style
  const namedIdx=tok.match(/^([a-zA-Z_]\w*)\[([^\]]+)\]$/);
  if(namedIdx){
    const base=dataVars[namedIdx[1].toLowerCase()]?dataVars[namedIdx[1].toLowerCase()].addr:0;
    return{addr:u16(base+evalExpr(namedIdx[2])),bits};
  }
  const m=tok.match(/^\[([^\]]+)\]$/);
  if(!m)return null;
  return{addr:u16(evalExpr(m[1])),bits};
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
    return{type:'mem',addr:mr.addr,bits:mr.bits,
      val:()=>mr.bits===8?rd8(mr.addr):rd16(mr.addr),
      set:v=>mr.bits===8?wr8(mr.addr,v):wr16(mr.addr,v)};
  }
  // Data var (no brackets = address of var's memory)
  const dv=dataVars[tok.toLowerCase()]||dataVars[up.toLowerCase()];
  if(dv){return{type:'mem',addr:dv.addr,bits:dv.size*8,val:()=>dv.size===2?rd16(dv.addr):rd8(dv.addr),set:v=>dv.size===2?wr16(dv.addr,v):wr8(dv.addr,v)};}
  const n=parseNum(tok);
  if(!isNaN(n))return{type:'imm',bits:defaultBits,val:()=>n,set:()=>{}};
  // Label / offset
  if(tok.toLowerCase().startsWith('offset ')){
    const expr=tok.slice(7).trim();
    const directData=dataVars[expr.toLowerCase()];
    if(directData)return{type:'imm',bits:16,val:()=>directData.addr,set:()=>{}};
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
// RULE-BASED PRECHECK (TUTOR DETECTOR)
// ═══════════════════════════════════════════════
function analyzeRuleIssues(src){
  const issues=[];
  const lines=String(src||'').split('\n');
  const cleaned=lines.map(function(raw){
    return raw.replace(/;.*$/,'').trim();
  });

  const directiveSet=new Set(['INCLUDE','ORG','.MODEL','.STACK','.DATA','.CODE','END','DB','DW','DD','DQ']);
  const twoOpSet=new Set(['MOV','ADD','ADC','SUB','SBB','CMP','TEST','AND','OR','XOR','LEA','XCHG','SHL','SAL','SHR','SAR','ROL','ROR']);
  const oneOpSet=new Set(['PUSH','POP','INC','DEC','NOT','NEG','MUL','IMUL','DIV','IDIV','JMP','CALL','INT','IN','OUT','JE','JNE','JZ','JNZ','JG','JL','JGE','JLE','JA','JB','JAE','JBE','JO','JNO','JS','JNS','JP','JNP','JCXZ','LOOP','LOOPE','LOOPZ','LOOPNE','LOOPNZ']);
  const zeroOpSet=new Set(['HLT','NOP','RET','RETN','IRET','CLI','STI','CLC','STC','CLD','STD','LAHF','SAHF','PUSHF','POPF','WAIT','CBW','CWD','XLAT']);

  function addIssue(severity, lineNumber, message, rule){
    issues.push({severity:severity, line:lineNumber, message:message, rule:rule});
  }

  function isImmediateLike(token){
    const t=String(token||'').trim();
    return /^-?[0-9]+$/i.test(t) || /^[0-9A-F]+H$/i.test(t) || /^0X[0-9A-F]+$/i.test(t) || /^[01]+B$/i.test(t) || /^'.'$/i.test(t);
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
  if(!hasHlt && !hasDosExit){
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

// ═══════════════════════════════════════════════
// ASSEMBLER
// ═══════════════════════════════════════════════
function assemble(src){
  try {
    instructions=[];labels={};dataVars={};memWrites={};
    mem.fill(0);
    regs={AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100};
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
  let dataMode=false;
  for(const raw of lines){
    let line=raw.replace(/;.*$/,'').trim();
    if(!line||/^(include|\.model|define_|end\b)/i.test(line))continue;
    if(/^org\s+/i.test(line)){org=parseNum(line.split(/\s+/)[1])||0x100;codeAddr=org;regs.IP=org;continue;}
    if(/^\.data\b/i.test(line)){dataMode=true;continue;}
    if(/^\.code\b/i.test(line)){dataMode=false;continue;}
    if(/^\.stack\b/i.test(line))continue;
    const lm=line.match(/^([a-zA-Z_]\w*)\s*:/);
    if(lm){line=line.slice(lm[0].length).trim();if(!line)continue;}
    const dm=(dataMode||/^([a-zA-Z_]\w*)\s+(db|dw|dd|dq)\s+(.+)$/i.test(line))
      ? line.match(/^([a-zA-Z_]\w*)\s+(db|dw|dd|dq)\s+(.+)$/i)
      : null;
    if(dm){
      const name=dm[1].toLowerCase();
      const kind=dm[2].toLowerCase();
      const sz=kind==='db'?1:kind==='dw'?2:kind==='dd'?4:8;
      dataVars[name]={addr:dataAddr,size:sz};
      const writeByte = (b)=>{ mem[dataAddr++] = u8(b); };
      for(const v of splitArgs(dm[3])){
        const vt=v.trim();
        emitDataValue(vt, sz, writeByte);
      }
      continue;
    }
  }

  // Pass 2: build instruction list (code only)
  let addr=codeAddr;dataMode=false;
  for(let i=0;i<lines.length;i++){
    let line=lines[i].replace(/;.*$/,'').trim();
    if(!line||/^(include|\.model|define_|end\b)/i.test(line))continue;
    if(/^(org|\.stack)\b/i.test(line))continue;
    if(/^\.data\b/i.test(line)){dataMode=true;continue;}
    if(/^\.code\b/i.test(line)){dataMode=false;continue;}
    if(dataMode)continue;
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
    
    // Check for data declaration (not an instruction)
    const dataDecl = line.match(/^([a-zA-Z_]\w*\s+)?(db|dw|dd|dq)\b/i);
    if(dataDecl) continue; // Skip data declarations in code pass
    
    const tokens=line.match(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+)/g)||[];
    const op=tokens[0].toUpperCase();
    const args=splitArgs(tokens.slice(1).join(' '));
    
    // Validate instruction syntax
    const validInstructions = /^(mov|xchg|lea|add|adc|sub|sbb|cmp|inc|dec|neg|mul|imul|div|idiv|and|or|xor|test|not|shl|sal|shr|sar|rol|ror|push|pop|pushf|popf|jmp|je|jz|jne|jnz|jg|jge|jl|jle|ja|jae|jb|jbe|jo|jno|js|jns|jp|jnp|jcxz|loop|loope|loopz|loopne|loopnz|call|ret|retn|int|iret|hlt|nop|clc|stc|cld|std|cli|sti|cbw|cwd|xlat|in|out|wait|lahf|sahf)$/i;
    
    if(!validInstructions.test(op)){
      throw new Error(`Line ${i+1}: Unknown instruction "${op}"`);
    }
    
    // Validate operand count
    const twoOp = ['MOV','ADD','ADC','SUB','SBB','CMP','TEST','AND','OR','XOR','LEA','XCHG','SHL','SAL','SHR','SAR','ROL','ROR'];
    const oneOp = ['PUSH','POP','INC','DEC','NOT','NEG','MUL','IMUL','DIV','IDIV','JMP','CALL','INT','IN','OUT','JE','JNE','JZ','JNZ','JG','JL','JGE','JLE','JA','JB','JAE','JBE','JO','JNO','JS','JNS','JP','JNP','JCXZ','LOOP','LOOPE','LOOPZ','LOOPNE','LOOPNZ'];
    
    if(twoOp.includes(op) && args.length!==2){
      throw new Error(`Line ${i+1}: ${op} requires 2 operands, found ${args.length}`);
    }
    if(oneOp.includes(op) && args.length!==1){
      throw new Error(`Line ${i+1}: ${op} requires 1 operand, found ${args.length}`);
    }
    if(op==='RET' && args.length!==0 && args.length!==1){
      throw new Error(`Line ${i+1}: RET requires 0 or 1 operand, found ${args.length}`);
    }
    if(['HLT','NOP','IRET','CLI','STI','CLC','STC','CLD','STD',
        'LAHF','SAHF','PUSHF','POPF','WAIT'].includes(op) && args.length!==0){
      throw new Error(`Line ${i+1}: ${op} takes no operands, found ${args.length}`);
    }
    
    instructions.push({addr,op,args,raw:line,srcLine:i,label:labelName});
    addr++;
  }
  // Final label pass with real addresses
  for(let i=0;i<instructions.length;i++){
    if(instructions[i].label)labels[instructions[i].label.toLowerCase()]=instructions[i].addr;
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
  const dst=a0?resolveOp(a0):null;
  const src=a1?resolveOp(a1):null;
  const dv=dst?dst.val():0;
  const sv=src?src.val():0;
  const bits=dst?dst.bits:16;
  const mask=bits===16?0xFFFF:0xFF;
  const sign=bits===16?0x8000:0x80;

  switch(op){
    case 'MOV': dst.set(sv&mask); break;
    case 'XCHG':{const t=dv;dst.set(sv&mask);src.set(t&mask);break;}
    case 'LEA': if(dst&&src&&src.type==='mem')dst.set(src.addr); break;
    case 'ADD':{const r=dv+sv;dst.set(setArithFlags(r,bits,dv,sv,false)&mask);break;}
    case 'SUB':{const r=dv-sv;dst.set(setArithFlags(r,bits,dv,sv,true)&mask);break;}
    case 'CMP': setArithFlags(dv-sv,bits,dv,sv,true); break;
    case 'ADC':{const r=dv+sv+flags.CF;dst.set(setArithFlags(r,bits,dv,sv+flags.CF,false)&mask);break;}
    case 'SBB':{const r=dv-sv-flags.CF;dst.set(setArithFlags(r,bits,dv,sv+flags.CF,true)&mask);break;}
    case 'MUL':{
      if(bits===16){const r=regs.AX*sv;regs.AX=r&0xFFFF;regs.DX=(r>>16)&0xFFFF;flags.CF=flags.OF=regs.DX?1:0;}
      else{const r=(regs.AX&0xFF)*sv;regs.AX=r&0xFFFF;flags.CF=flags.OF=(r>0xFF)?1:0;}
      break;
    }
    case 'IMUL':{const r=s16(regs.AX)*s16(sv);regs.AX=u16(r);regs.DX=u16(r>>16);flags.CF=flags.OF=(regs.DX!==0&&regs.DX!==0xFFFF)?1:0;break;}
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
        if(func === 0x0E) { // Teletype output
          output += String.fromCharCode(regs.AX & 0xFF);
        }
        break;
      }

      if(intNum === 0x21) { // INT 21h - DOS services
        const func = regs.AX >> 8; // AH = function code
        
        switch(func) {
          case 0x01: // AH=01h: Read single character with echo
            {
              const promptLabel = lastDosTextPrompt || 'DOS AH=01h input';
              const val = await getInput(`${promptLabel} (enter 1 character):`, { maxLen: 1 });
              const ch = val.charAt(0) || '\0';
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
            
          case 0x09: // AH=09h: Write string at DS:DX (ends with '$')
            {
              let addr = regs.DX; // Assuming default DS (we're not tracking DS)
              let str = '';
              while(addr < MEM_SIZE) {
                const ch = rd8(addr);
                if(ch === 0x24 || ch === 0) break; // '$' or null terminator
                str += String.fromCharCode(ch);
                addr = u16(addr + 1);
              }
              const plainPrompt = str.replace(/[\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
              lastDosTextPrompt = plainPrompt;
              output += str;
            }
            break;
            
          case 0x0A: // AH=0Ah: Buffered input at DS:DX
            {
              const maxChars = rd8(regs.DX) || 0;
              const promptLabel = lastDosTextPrompt || 'DOS AH=0Ah input';
              const val = await getInput(`${promptLabel} (max ${maxChars} chars):`);
              const limit = maxChars > 0 ? maxChars : 0;
              const chars = val.slice(0, limit);
              wr8(u16(regs.DX + 1), chars.length);
              let addr = u16(regs.DX + 2);
              for(const ch of chars) {
                wr8(addr, ch.charCodeAt(0));
                addr = u16(addr + 1);
              }
              wr8(addr, 0x0D); // DOS buffered input terminator
              output += chars;
            }
            break;

          case 0x4C: // AH=4Ch: Terminate process with return code in AL
            halted = true;
            break;
            
          default:
            // Unknown DOS function - just continue
            break;
        }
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
    case 'XLAT': regs.AX=(regs.AX&0xFF00)|rd8(u16(regs.BX+(regs.AX&0xFF))); break;
    case 'NOP':case 'CLC':case 'STC':case 'CLD':case 'STD':case 'CLI':case 'STI':
      if(op==='CLC')flags.CF=0;if(op==='STC')flags.CF=1;
      if(op==='CLD')flags.DF=0;if(op==='STD')flags.DF=1;
      break;
    default: break; // silently skip unknown/define_ etc
  }
  return{jumped,output};
}

// ═══════════════════════════════════════════════
// INPUT DIALOG
// ═══════════════════════════════════════════════
function getInput(prompt, opts={}){
  return new Promise(resolve=>{
    document.getElementById('input-prompt').textContent=prompt;
    const input=document.getElementById('input-field');
    input.value='';
    inputMode = { maxLen: typeof opts.maxLen==='number' ? opts.maxLen : null };
    if(inputMode.maxLen){
      input.maxLength = inputMode.maxLen;
    } else {
      input.removeAttribute('maxLength');
    }
    document.getElementById('input-overlay').classList.add('show');
    inputResolve=resolve;
    setTimeout(()=>document.getElementById('input-field').focus(),50);
  });
}
function resolveInput(){
  const input=document.getElementById('input-field');
  let v=input.value;
  if(inputMode.maxLen===1){
    v=v.charAt(0);
    if(!v){
      input.focus();
      return;
    }
  }
  document.getElementById('input-overlay').classList.remove('show');
  input.removeAttribute('maxLength');
  inputMode = { maxLen: null };
  if(inputResolve){inputResolve(v);inputResolve=null;}
}
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&inputResolve)resolveInput();});

// ═══════════════════════════════════════════════
// UI HELPERS
// ═══════════════════════════════════════════════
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
  ['ZF','CF','SF','OF','PF','DF'].forEach(f=>{
    const v=flags[f]||0;
    document.getElementById('fv-'+f).textContent=v;
    document.getElementById('f-'+f).classList.toggle('set',v===1);
  });
  // Only show data/code memory writes (below 0x8000), exclude stack area
  const allMk=Object.keys(memWrites);
  const mk=allMk.filter(k=>+k<0x8000);
  const md=document.getElementById('mem-view');
  if(!mk.length){md.innerHTML='<div class="mem-empty">no writes yet</div>';}
  else{
    let h='<table class="mem-table"><tr><th>addr</th><th>hex</th><th>dec</th></tr>';
    mk.sort((a,b)=>+a-+b).slice(0,20).forEach(k=>{const v=memWrites[k];h+=`<tr class="used"><td>${(+k).toString(16).toUpperCase().padStart(4,'0')}h</td><td>${toH2(v)}</td><td>${v}</td></tr>`;});
    if(mk.length>20)h+=`<tr><td colspan="3" style="color:var(--text-muted)">+${mk.length-20} more</td></tr>`;
    h+='</table>';md.innerHTML=h;
  }
  document.getElementById('sb-steps').textContent=stepCount;
  document.getElementById('sb-mem').textContent=mk.length;
}
function logLine(msg,cls=''){const b=document.getElementById('log');const d=document.createElement('div');d.className='log-line '+cls;d.textContent=msg;b.appendChild(d);b.scrollTop=b.scrollHeight;}
function logClear(){document.getElementById('log').innerHTML='';}
// Terminal uses a simple line buffer approach
let termBuffer = '';
let termCls = 't-out';

function termFlush(){
  if(!termBuffer) return;
  const el=document.getElementById('terminal');
  const sp=document.createElement('span');
  sp.className=termCls;
  sp.textContent=termBuffer;
  el.appendChild(sp);
  termBuffer='';
  termCls='t-out';
  el.scrollTop=el.scrollHeight;
}
function termWrite(text, cls='t-out', newline=false){
  const el=document.getElementById('terminal');
  if(cls!==termCls){ termFlush(); termCls=cls; }
  termBuffer+=text;
  if(newline){ termBuffer+='\n'; termFlush(); }
  else { el.scrollTop=el.scrollHeight; }
}
function termLine(text,cls='t-out'){ termWrite(text,cls,true); }
function termAppend(text,cls='t-out'){ termWrite(text,cls,false); }
function termClear(){
  termFlush();
  document.getElementById('terminal').innerHTML='';
  termBuffer='';
}
function setButtons(d){['btn-run','btn-step','btn-reset'].forEach(id=>document.getElementById(id).disabled=d);}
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
function addStepEntry(inst,changedRegs,beforeRegs,afterRegs,changedFlags,beforeFlags,afterFlags){
  stepHistory.push({
    inst,
    changedRegs:changedRegs||[],
    changedFlags:changedFlags||[]
  });
  const el=document.getElementById('step-list');
  if(!el.querySelector('.step-entry'))el.innerHTML='';
  el.querySelectorAll('.step-entry.current').forEach(e=>e.classList.remove('current'));
  const d=document.createElement('div');
  d.className='step-entry current';
  const i=stepHistory.length-1;
  const regTrace=formatRegisterTrace(changedRegs,beforeRegs,afterRegs);
  const flagTrace=formatFlagTrace(changedFlags,beforeFlags,afterFlags);
  const traceParts=[];
  if(regTrace.length) traceParts.push(`<div class="chip-row">${buildChips(regTrace,'chip chip-reg')}</div>`);
  if(flagTrace.length) traceParts.push(`<div class="chip-row">${buildChips(flagTrace,'chip chip-muted')}</div>`);
  d.innerHTML=`
    <div><span class="step-num">[${String(i).padStart(2,'0')}]</span> <span class="step-instr">${escH(inst.raw)}</span></div>
    ${traceParts.join('')}
  `;
  el.appendChild(d);el.scrollTop=el.scrollHeight;
}

// ═══════════════════════════════════════════════
// AI EXPLANATIONS
// ═══════════════════════════════════════════════
const EXPLAIN_SYS=`You are a friendly 8086 assembly tutor. Explain ONE current instruction only. Never invent values or effects not shown by the instruction. Accuracy rules: CMP compares operand1-operand2 and updates flags only; DIV uses DX:AX as dividend for 16-bit divisor and stores quotient in AX and remainder in DX; JE/JZ jump only when ZF=1; JNE/JNZ jump only when ZF=0; MOV copies data and does not update arithmetic flags; HLT stops execution. INT 21h is DOS interrupt services (not BIOS), INT 10h is BIOS video services. Return RAW JSON ONLY: {"what":"what this instruction does in plain English (1 sentence)","why":"why/how it works at CPU level (1 sentence)","tip":"one helpful beginner tip"}`;

function getApiKey(){return localStorage.getItem('8086_wkey')||'';}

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

function tryParseExplainJson(raw){
  const text=String(raw||'');
  const s=text.indexOf('{');
  const e=text.lastIndexOf('}');
  if(s===-1||e<=s) return null;
  const jsonText=text.slice(s,e+1);
  try{
    return JSON.parse(jsonText);
  }catch(_err){
    // Some models return trailing commas; do one safe cleanup pass.
    try{
      const sanitized=jsonText.replace(/,\s*([}\]])/g,'$1');
      return JSON.parse(sanitized);
    }catch(_err2){
      return null;
    }
  }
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

function shouldForceLocalStepExplain(op){
  return false;
}

function chooseStepExplain(inst, parsedExplain, changedRegs){
  if(parsedExplain) return parsedExplain;
  return {what:'AI explanation unavailable. Configure an API key or check network connectivity.',why:'',tip:''};
}

function localProgramExplain(code){
  const normalizedCode=String(code||'').replace(/;.*$/gm,'').toLowerCase();
  const effectiveLines=normalizedCode
    .split('\n')
    .map(function(line){ return line.trim(); })
    .filter(function(line){ return !!line; })
    .filter(function(line){ return !/^(include|org|end\b|\.model|\.stack|\.data|\.code)/i.test(line); })
    .filter(function(line){ return !/^[a-z_][a-z0-9_]*\s*:\s*$/i.test(line); });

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

  const directiveCount=lines.filter(function(line){
    const noLabel=stripLabel(line);
    if(!noLabel) return false;
    const m=noLabel.match(/^([.]?[a-z][a-z0-9]*)\b/i);
    if(!m) return false;
    return directiveSet.has(m[1].toUpperCase());
  }).length;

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
  summaryParts.push(`This program contains ${opcodes.length} executable instruction${opcodes.length===1?'':'s'}, ${directiveCount} directive${directiveCount===1?'':'s'}, and ${dataDefs} data definition${dataDefs===1?'':'s'}.`);
  if(opcodes.length){
    const topOps=Array.from(new Set(opcodes)).slice(0,6).join(', ');
    summaryParts.push(`Primary instructions used: ${topOps}.`);
  }
  if(behavior.length) summaryParts.push(`It ${behavior.join(', ')}.`);
  if(dataLabels.length) summaryParts.push(`Data labels used include ${dataLabels.join(', ')}.`);
  if(codeLabels.length) summaryParts.push(`Code labels include ${codeLabels.join(', ')}.`);
  summaryParts.push(`Control flow uses ${jumps} jump/branch instruction${jumps===1?'':'s'} and ${endStyle}.`);

  const steps=[];
  const instructionSteps=effectiveLines
    .map(describeInstructionStep)
    .filter(Boolean)
    .slice(0,4);
  instructionSteps.forEach(function(step){ steps.push(step); });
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
        <div class="example-title">${sample.title}</div>
        <div class="example-desc">${label} example</div>
        <textarea style="display:none">${sample.code}</textarea>
      </button>
    `;
  }).join('');
}

function loadExample(element){
  const textarea=element.querySelector('textarea');
  if(textarea && cmEditor){
    cmEditor.setValue(textarea.value);
  }
}

function applySavedTheme(){
  const theme=localStorage.getItem('dashboardTheme')||localStorage.getItem('emulator_theme')||'light';
  const btn=document.getElementById('theme-toggle');
  const icon=document.getElementById('theme-icon');
  const dark=theme==='dark';
  document.body.classList.toggle('dark-mode',dark);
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
  const next=document.body.classList.contains('dark-mode')?'light':'dark';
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
});

function addExplainCard(inst,changed,snap){
  const el=document.getElementById('explain-list');
  if(el.querySelector('.explain-empty'))el.innerHTML='';
  el.querySelectorAll('.step-card.current-explain').forEach(c=>c.classList.remove('current-explain'));
  const cardId='ec-'+Date.now();
  const changedRegs=changed.filter(r=>snap[r]!==undefined).map(r=>`${r}: ${toH4(snap[r])}`);
  const d=document.createElement('div');
  d.className='step-card current-explain';
  d.innerHTML=`<small>Current Instruction</small><h3>${highlightExplainText(inst.raw)}</h3><p><strong>Changed Registers</strong></p><div class="chip-row">${buildChips(changedRegs,'chip chip-reg')}</div><div class="explain-loading" id="${cardId}">Loading explanation...</div>`;
  el.appendChild(d);el.scrollTop=el.scrollHeight;

  const key=getApiKey();
  if(!key){
    const el2=document.getElementById(cardId);
    if(el2) el2.outerHTML=`<div class="explain-error"><p>AI explanations are disabled or no API key is configured. Connect to the internet or set an API key to enable remote explanations.</p></div>`;
    return;
  }
  const userMsg=`Instruction: ${inst.raw}\nRegisters changed: ${changed.join(',')||'none'}\nFlag changes: ZF=${flags.ZF} CF=${flags.CF} SF=${flags.SF}\nProgram context (first 5 lines): ${getEditorValue().split('\n').slice(0,5).join(' | ')}`;
  fetch(key,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({systemPrompt:EXPLAIN_SYS,userMsg})})
    .then(r=>r.json())
    .then(data=>{
      const raw=data.result||'';
      const parsed=tryParseExplainJson(raw);
      const normalized=parsed?normalizeExplainJson(parsed):null;
      const res=chooseStepExplain(inst, normalized, changedRegs);
      const el2=document.getElementById(cardId);
      if(el2)el2.outerHTML=`<p>${highlightExplainText(res.what||'')}</p><ol class="step-list"><li><strong>How it works:</strong> ${highlightExplainText(res.why||'')}</li>${res.tip?`<li><strong>Tip:</strong> ${highlightExplainText(res.tip)}</li>`:''}</ol>`;
    })
    .catch(()=>{
      const el2=document.getElementById(cardId);
      if(!el2) return;
      el2.outerHTML=`<div class="explain-error"><p>AI explanation failed (offline or API error). Connect to the internet or configure an API key to enable remote explanations.</p></div>`;
    });
}

// ═══════════════════════════════════════════════
// FULL PROGRAM EXPLANATION
// ═══════════════════════════════════════════════
async function generateFullExplain(){
  const code=getEditorValue().trim();
  const el=document.getElementById('explain-list');
  el.innerHTML='<div class="step-card"><small>Program Analysis</small><h3>Generating explanation...</h3><p>Please wait while AI analyzes your program.</p></div>';
  const key=getApiKey();
  if(!key){
    el.innerHTML='<div class="step-card explain-error"><p>AI explanations are disabled or no API key is configured. Connect to the internet or set an API key to enable remote explanations.</p></div>';
    return;
  }
  const sys=`You are a friendly 8086 assembly tutor. Explain what this program does in beginner-friendly terms. Return RAW JSON ONLY: {"title":"program title in 5 words","summary":"2-3 sentence plain English explanation of what this program does","steps":["key step 1","key step 2","key step 3"],"concepts":["assembly concept used"]}`;
  try{
    const resp=await fetch(key,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({systemPrompt:sys,userMsg:'Explain this 8086 program:\n'+code.slice(0,2000)})});
    const data=await resp.json();
    const raw=data.result||'';
    const s=raw.indexOf('{'),e=raw.lastIndexOf('}');
    if(s===-1||e<=s) throw new Error('no json');
    const res=JSON.parse(raw.slice(s,e+1));
    el.innerHTML=`
      <div class="step-card">
        <small>Program Explanation</small>
        <h3>${highlightExplainText(res.title||'Program Explanation')}</h3>
        <p>${highlightExplainText(res.summary||'')}</p>
        ${(res.steps||[]).length?`<ol class="step-list">${(res.steps||[]).map(s=>`<li>${highlightExplainText(s)}</li>`).join('')}</ol>`:''}
        ${(res.concepts||[]).length?`<p><strong>Concepts</strong></p><div class="chip-row">${buildChips(res.concepts,'chip chip-concept')}</div>`:''}
      </div>`;
  }catch(e){
    el.innerHTML=`<div class="step-card explain-error"><p>AI explanation failed: ${String(e.message||'unknown error')}. Ensure API key and network are available.</p></div>`;
  }
}

// ═══════════════════════════════════════════════
// RUN / STEP
// ═══════════════════════════════════════════════
async function runFull(){
  if(running)return;
  const src=getEditorValue().trim();
  if(!src){logLine('no code','err');return;}
  running=true;setButtons(true);logClear();termClear();
  if(typeof window.clearExecutionLineHighlight==='function')window.clearExecutionLineHighlight();
  stepHistory=[];document.getElementById('step-list').innerHTML='';
  document.getElementById('explain-list').innerHTML='<div class="step-card"><small>AI Tutor</small><h3>Need a full explanation?</h3><p>Use <strong>Step mode</strong> for per-instruction guidance, or generate a full summary for this code.</p><button class="explain-action" onclick="generateFullExplain()">Generate Program Explanation</button></div>';
  try{
    const precheck=analyzeRuleIssues(src);
    if(!reportRuleIssues(precheck)){
      halted=true;
      running=false;
      setButtons(false);
      return;
    }
    assemble(src);updateUI([]);
    logLine('running...','info');
    let safety=0;
    while(!halted&&safety++<100000){
      const inst=instAtIP();
      if(!inst){halted=true;break;}
      if(typeof window.highlightExecutionLine==='function')window.highlightExecutionLine(inst.srcLine);
      const before={...regs};
      const beforeFlags={...flags};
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
      addStepEntry(inst,changed,before,{...regs},changedFlagKeys,beforeFlags,{...flags});
      stepCount++;
    }
    updateUI([]);
    termFlush();
    logLine('','');
    logLine('✓ done — '+stepCount+' instructions executed','ok');
  }catch(e){logLine('✗ '+e.message,'err');}
  if(typeof window.clearExecutionLineHighlight==='function')window.clearExecutionLineHighlight();
  running=false;setButtons(false);
}

async function stepOnce(){
  if(running)return;
  const src=getEditorValue().trim();
  if(!src){logLine('no code','err');return;}
  // First step — assemble
  if(stepCount===0&&!halted){
    logClear();termClear();stepHistory=[];
    if(typeof window.clearExecutionLineHighlight==='function')window.clearExecutionLineHighlight();
    document.getElementById('step-list').innerHTML='';
    document.getElementById('explain-list').innerHTML='';
    const precheck=analyzeRuleIssues(src);
    if(!reportRuleIssues(precheck)){
      halted=true;
      return;
    }
    assemble(src);updateUI([]);
    logLine('step mode — click step to advance','info');
  }
  if(halted){
    if(!endedNoticeShown){
      logLine('program ended — click reset','dim');
      endedNoticeShown=true;
    }
    return;
  }
  running=true;setButtons(true);
  try{
    const inst=instAtIP();
    if(!inst){
      halted=true;
      endedNoticeShown=true;
      logLine('— end of program —','dim');
      running=false;
      setButtons(false);
      return;
    }
    if(typeof window.highlightExecutionLine==='function')window.highlightExecutionLine(inst.srcLine);
    logLine('▶ '+inst.raw,'step');
    const before={...regs};
    const beforeFlags={...flags};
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
    addStepEntry(inst,changed,before,snap,changedFlagKeys,beforeFlags,{...flags});
    addExplainCard(inst,changed,snap);
    // Auto-switch to explain tab
    document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
    document.querySelectorAll('.tab')[1].classList.add('active');
    ['steps','explain','examples'].forEach(t=>document.getElementById('tab-'+t).style.display=t==='explain'?'':'none');
    if(halted||!instAtIP()){
      halted=true;
      termFlush();
      logLine('— end of program —','dim');
      endedNoticeShown=true;
    }
  }catch(e){logLine('✗ '+e.message,'err');}
  running=false;setButtons(false);
}

function resetAll(){
  halted=false;stepCount=0;stepHistory=[];endedNoticeShown=false;
  if(typeof window.clearExecutionLineHighlight==='function')window.clearExecutionLineHighlight();
  mem.fill(0);memWrites={};
  regs={AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100};
  flags={ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0,AF:0};
  instructions=[];labels={};dataVars={};
  updateUI([]);logClear();termClear();
  document.getElementById('step-list').innerHTML='no execution yet.';
  document.getElementById('explain-list').innerHTML='<div class="step-card explain-empty"><small>AI Tutor</small><h3>Step mode explanations</h3><p>Click <strong>Step</strong> to get per-instruction explanations here.</p></div>';
  logLine('ready.','dim');
}

function switchTab(name,el){
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
  el.classList.add('active');
  ['steps','explain','examples'].forEach(t=>document.getElementById('tab-'+t).style.display=t===name?'':'none');
}

updateUI([]);
logLine('ready — JS 8086 engine loaded. execution is instant.','dim');
