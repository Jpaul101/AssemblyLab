// ═══════════════════════════════════════════════
// CPU STATE
// ═══════════════════════════════════════════════
const MEM_SIZE = 0x10000;
let mem = new Uint8Array(MEM_SIZE);
let regs = {AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100};
let flags = {ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0,AF:0};
let halted = false, memWrites = {}, stepCount = 0, running = false;
let inputResolve = null;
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
    const vname=tok.slice(7).trim().toLowerCase();
    const dv2=dataVars[vname];
    if(dv2)return{type:'imm',bits:16,val:()=>dv2.addr,set:()=>{}};
  }
  const lv=labels[tok.toLowerCase()];
  if(lv!==undefined)return{type:'imm',bits:16,val:()=>lv,set:()=>{}};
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
// ASSEMBLER
// ═══════════════════════════════════════════════
function assemble(src){
  instructions=[];labels={};dataVars={};memWrites={};
  mem.fill(0);
  regs={AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100};
  flags={ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0,AF:0};
  stepCount=0;halted=false;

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
    if(dataMode){
      const dm=line.match(/^([a-zA-Z_]\w*)\s+(dw|db)\s+(.+)$/i);
      if(dm){
        const name=dm[1].toLowerCase(),sz=dm[2].toLowerCase()==='dw'?2:1;
        dataVars[name]={addr:dataAddr,size:sz};
        for(const v of dm[3].split(',')){
          const vt=v.trim();
          const sm=vt.match(/^'([^']*)'$/);
          if(sm){for(const c of sm[1]){mem[dataAddr++]=c.charCodeAt(0);}if(sz===1)mem[dataAddr++]=0;}
          else if(vt==='?'){dataAddr+=sz;}
          else{const n=parseNum(vt);if(sz===2){wr16(dataAddr,n);dataAddr+=2;}else{wr8(dataAddr,n);dataAddr+=1;}}
        }
      }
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
    const lm=line.match(/^([a-zA-Z_]\w*)\s*:/);
    if(lm){labelName=lm[1];labels[labelName.toLowerCase()]=addr;line=line.slice(lm[0].length).trim();}
    if(!line)continue;
    const tokens=line.match(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+)/g)||[];
    const op=tokens[0].toUpperCase();
    const args=splitArgs(tokens.slice(1).join(' '));
    instructions.push({addr,op,args,raw:line,srcLine:i,label:labelName});
    addr++;
  }
  // Final label pass with real addresses
  for(let i=0;i<instructions.length;i++){
    if(instructions[i].label)labels[instructions[i].label.toLowerCase()]=instructions[i].addr;
  }
  regs.IP=codeAddr;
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
      if(t==='print_num'||t==='print_num_uns'){output+=regs.AX.toString();regs.SP=u16(regs.SP+2);}
      else if(labels[t]!==undefined){regs.IP=labels[t];jumped=true;}
      break;
    }
    case 'RET':case 'RETN':{const r=rd16(regs.SP);regs.SP=u16(regs.SP+2);regs.IP=r;jumped=true;if(!instructions.find(i=>i.addr===regs.IP))halted=true;break;}
    case 'INT':case 'HLT': halted=true; break;
    case 'CBW': regs.AX=(regs.AX&0x80)?u16((regs.AX&0xFF)|0xFF00):(regs.AX&0xFF); break;
    case 'CWD': regs.DX=(regs.AX&0x8000)?0xFFFF:0; break;
    case 'XLAT': regs.AX=(regs.AX&0xFF00)|rd8(u16(regs.BX+(regs.AX&0xFF))); break;
    case 'NOP':case 'CLC':case 'STC':case 'CLD':case 'STD':case 'CLI':case 'STI':
      if(op==='CLC')flags.CF=0;if(op==='STC')flags.CF=1;
      if(op==='CLD')flags.DF=0;if(op==='STD')flags.DF=1;
      break;
    // emu8086 macros
    case 'PRINT':{
      const raw=args.join(',').trim();
      const sm=raw.match(/^"((?:[^"\\]|\\.)*)"$/);
      output+=sm?sm[1].replace(/\\n/g,'\n').replace(/\\t/g,'\t'):raw;
      break;
    }
    case 'PRINTN':{
      const raw=args.join(',').trim();
      const sm=raw.match(/^"((?:[^"\\]|\\.)*)"$/);
      output+=(sm?sm[1].replace(/\\n/g,'\n').replace(/\\t/g,'\t'):raw)+'\n';
      break;
    }
    case 'SCAN_NUM':{
      const val=await getInput('Enter a number:');
      regs.CX=u16(parseInt(val)||0);
      break;
    }
    default: break; // silently skip unknown/define_ etc
  }
  return{jumped,output};
}

// ═══════════════════════════════════════════════
// INPUT DIALOG
// ═══════════════════════════════════════════════
function getInput(prompt){
  return new Promise(resolve=>{
    document.getElementById('input-prompt').textContent=prompt;
    document.getElementById('input-field').value='';
    document.getElementById('input-overlay').classList.add('show');
    inputResolve=resolve;
    setTimeout(()=>document.getElementById('input-field').focus(),50);
  });
}
function resolveInput(){
  const v=document.getElementById('input-field').value;
  document.getElementById('input-overlay').classList.remove('show');
  // Flush pending output (the prompt), append user input on same line, then newline
  termBuffer += v;  // append input to same line as prompt
  termFlush();      // flush the whole line (prompt + input) with newline marker
  // Force a newline so next output starts fresh
  termWrite('','t-out',true);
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
    if(mk.length>20)h+=`<tr><td colspan="3" style="color:var(--text3)">+${mk.length-20} more</td></tr>`;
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

// Steps panel
let stepHistory=[];
function addStepEntry(inst,changed){
  stepHistory.push({inst,changed});
  const el=document.getElementById('step-list');
  if(!el.querySelector('.step-entry'))el.innerHTML='';
  el.querySelectorAll('.step-entry.current').forEach(e=>e.classList.remove('current'));
  const d=document.createElement('div');
  d.className='step-entry current';
  const i=stepHistory.length-1;
  d.innerHTML=`<span class="step-num">[${String(i).padStart(2,'0')}]</span> <span class="step-instr">${escH(inst.raw)}</span>`;
  el.appendChild(d);el.scrollTop=el.scrollHeight;
}

// ═══════════════════════════════════════════════
// AI EXPLANATIONS
// ═══════════════════════════════════════════════
const EXPLAIN_SYS=`You are a friendly 8086 assembly tutor. Given an instruction and what changed, explain it in simple terms. Return RAW JSON ONLY: {"what":"what this instruction does in plain English (1 sentence)","why":"why/how it works at CPU level (1 sentence)","tip":"one helpful beginner tip"}`;

function getApiKey(){return localStorage.getItem('8086_wkey')||'';}
function saveSettings(){
  const k=document.getElementById('settings-worker').value.trim();
  if(k){
    localStorage.setItem('8086_wkey',k);
    logLine('worker URL saved — AI explanations enabled','ok');
  } else {
    localStorage.removeItem('8086_wkey');
    logLine('worker URL cleared','dim');
  }
  document.getElementById('settings-overlay').classList.remove('show');
}
window.addEventListener('DOMContentLoaded',()=>{
  const s=localStorage.getItem('8086_wkey');
  if(s){
    document.getElementById('settings-worker').value=s;
  }
});

function addExplainCard(inst,changed,snap){
  const el=document.getElementById('explain-list');
  if(el.querySelector('span'))el.innerHTML='';
  const cardId='ec-'+Date.now();
  const changedStr=changed.filter(r=>snap[r]!==undefined).map(r=>`${r}=${toH4(snap[r])}`).join('  ')||'—';
  const d=document.createElement('div');
  d.className='step-explain';
  d.innerHTML=`<div class="se-instr">${escH(inst.raw)}</div><div class="se-regs">changed: ${escH(changedStr)}</div><div class="se-loading" id="${cardId}"><span class="spinner"></span>loading explanation...</div>`;
  el.appendChild(d);el.scrollTop=el.scrollHeight;

  const key=getApiKey();
  if(!key){document.getElementById(cardId).textContent='(add worker URL above for AI explanations)';return;}
  const userMsg=`Instruction: ${inst.raw}\nRegisters changed: ${changed.join(',')||'none'}\nFlag changes: ZF=${flags.ZF} CF=${flags.CF} SF=${flags.SF}\nProgram context (first 5 lines): ${document.getElementById('asm-editor').value.split('\n').slice(0,5).join(' | ')}`;
  fetch(key,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({systemPrompt:EXPLAIN_SYS,userMsg})})
    .then(r=>r.json())
    .then(data=>{
      let raw=data.result||'';
      const s=raw.indexOf('{'),e=raw.lastIndexOf('}');
      if(s===-1||e<=s)throw new Error('no json');
      const res=JSON.parse(raw.slice(s,e+1));
      const el2=document.getElementById(cardId);
      if(el2)el2.outerHTML=`<div class="se-what">${escH(res.what||'')}</div><div class="se-why">💡 ${escH(res.why||'')}</div>${res.tip?`<div class="se-why">🔖 ${escH(res.tip)}</div>`:''}`;
    })
    .catch(()=>{const el2=document.getElementById(cardId);if(el2)el2.textContent='(explanation unavailable)';});
}

// ═══════════════════════════════════════════════
// FULL PROGRAM EXPLANATION
// ═══════════════════════════════════════════════
async function generateFullExplain(){
  const key=getApiKey();
  const code=document.getElementById('asm-editor').value.trim();
  const el=document.getElementById('explain-list');
  el.innerHTML='<div style="color:var(--text3);font-size:12px;font-family:var(--sans)"><span class="spinner"></span>generating explanation...</div>';
  if(!key){
    el.innerHTML='<span style="color:var(--text3);font-size:12px;font-family:var(--sans)">add your Cloudflare Worker URL above to get AI explanations.</span>';
    return;
  }
  const sys=`You are a friendly 8086 assembly tutor. Explain what this program does in beginner-friendly terms. Return RAW JSON ONLY: {"title":"program title in 5 words","summary":"2-3 sentence plain English explanation of what this program does","steps":["key step 1","key step 2","key step 3"],"concepts":["assembly concept used"]}`;
  try{
    const resp=await fetch(key,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({systemPrompt:sys,userMsg:'Explain this 8086 program:\n'+code.slice(0,500)})});
    const data=await resp.json();
    let raw=data.result||'';
    const s=raw.indexOf('{'),e=raw.lastIndexOf('}');
    const res=JSON.parse(raw.slice(s,e+1));
    el.innerHTML=`
      <div class="step-explain">
        <div class="se-instr">${escH(res.title||'Program Explanation')}</div>
        <div class="se-what" style="margin-bottom:8px">${escH(res.summary||'')}</div>
        ${(res.steps||[]).map(s=>`<div class="se-why">▶ ${escH(s)}</div>`).join('')}
        ${(res.concepts||[]).length?`<div class="se-regs" style="margin-top:8px">concepts: ${res.concepts.map(escH).join(', ')}</div>`:''}
      </div>
      <div style="color:var(--text3);font-size:11px;font-family:var(--sans);margin-top:8px">use step mode for per-instruction explanations</div>`;
  }catch(e){
    el.innerHTML='<span style="color:var(--red);font-size:12px">(explanation failed: '+escH(e.message)+')</span>';
  }
}

// ═══════════════════════════════════════════════
// RUN / STEP
// ═══════════════════════════════════════════════
async function runFull(){
  if(running)return;
  const src=document.getElementById('asm-editor').value.trim();
  if(!src){logLine('no code','err');return;}
  running=true;setButtons(true);logClear();termClear();
  stepHistory=[];document.getElementById('step-list').innerHTML='';
  document.getElementById('explain-list').innerHTML='<span style="color:var(--text3);font-size:12px;font-family:var(--sans)">use <b>step mode</b> for per-instruction AI explanations, or click below for a full program summary.</span><br><br><button onclick="generateFullExplain()" style="padding:7px 16px;background:var(--bg3);border:1px solid var(--border2);border-radius:7px;cursor:pointer;font-family:var(--sans);font-size:12px;color:var(--text)">✨ explain this program</button>';
  try{
    assemble(src);updateUI([]);
    logLine('running...','info');
    let safety=0;
    while(!halted&&safety++<100000){
      const inst=instAtIP();
      if(!inst){halted=true;break;}
      const before={...regs};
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
      }
      const changed=getChangedRegs(before);
      addStepEntry(inst,changed);
      stepCount++;
    }
    updateUI([]);
    termLine('');
    termLine('-- program ended --','t-sys');
    logLine('','');
    logLine('✓ done — '+stepCount+' instructions executed','ok');
  }catch(e){logLine('✗ '+e.message,'err');}
  running=false;setButtons(false);
}

async function stepOnce(){
  if(running)return;
  const src=document.getElementById('asm-editor').value.trim();
  if(!src){logLine('no code','err');return;}
  // First step — assemble
  if(stepCount===0&&!halted){
    logClear();termClear();stepHistory=[];
    document.getElementById('step-list').innerHTML='';
    document.getElementById('explain-list').innerHTML='';
    assemble(src);updateUI([]);
    logLine('step mode — click step to advance','info');
  }
  if(halted){logLine('program ended — click reset','dim');return;}
  running=true;setButtons(true);
  try{
    const inst=instAtIP();
    if(!inst){halted=true;logLine('— end of program —','dim');running=false;setButtons(false);return;}
    logLine('▶ '+inst.raw,'step');
    const before={...regs};
    regs.IP=u16(regs.IP+1);
    const {jumped,output}=await execOne(inst);
    if(output){
      const parts=output.split('\n');
      for(let pi=0;pi<parts.length;pi++){
        const isLast=pi===parts.length-1;
        if(isLast){ if(parts[pi]) termAppend(parts[pi]); }
        else{ if(parts[pi]) termLine(parts[pi]); else termLine(''); }
      }
    }
    const changed=getChangedRegs(before);
    const snap={...regs};
    stepCount++;
    updateUI(changed);
    addStepEntry(inst,changed);
    addExplainCard(inst,changed,snap);
    // Auto-switch to explain tab
    document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
    document.querySelectorAll('.tab')[1].classList.add('active');
    ['steps','explain','examples'].forEach(t=>document.getElementById('tab-'+t).style.display=t==='explain'?'':'none');
    if(halted||!instAtIP()){halted=true;logLine('— end of program —','dim');termLine('');termLine('-- program ended --','t-sys');}
  }catch(e){logLine('✗ '+e.message,'err');}
  running=false;setButtons(false);
}

function resetAll(){
  halted=false;stepCount=0;stepHistory=[];
  mem.fill(0);memWrites={};
  regs={AX:0,BX:0,CX:0,DX:0,SI:0,DI:0,SP:0xFFFE,BP:0,IP:0x100};
  flags={ZF:0,CF:0,SF:0,OF:0,PF:0,DF:0,AF:0};
  instructions=[];labels={};dataVars={};
  updateUI([]);logClear();termClear();
  document.getElementById('step-list').innerHTML='no execution yet.';
  document.getElementById('explain-list').innerHTML='<span style="color:var(--text3);font-size:12px;font-family:var(--sans)">use step mode to get AI explanations for each instruction.</span>';
  logLine('ready.','dim');
}

function switchTab(name,el){
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
  el.classList.add('active');
  ['steps','explain','examples'].forEach(t=>document.getElementById('tab-'+t).style.display=t===name?'':'none');
}

// ═══════════════════════════════════════════════
// EXAMPLES
// ═══════════════════════════════════════════════
const EXAMPLES=[
  {name:'basic arithmetic',desc:'MOV ADD SUB CMP',code:`MOV AX, 0Ah\nMOV BX, 05h\nADD AX, BX\nMOV CX, AX\nSUB CX, 03h\nCMP AX, BX\nHLT`},
  {name:'counting loop',desc:'sum 1 to 5 = 15',code:`MOV CX, 05h\nMOV AX, 00h\ntop:\n  ADD AX, CX\n  LOOP top\nMOV BX, AX\nHLT`},
  {name:'compare & jump',desc:'CMP JG JMP branching',code:`MOV AX, 10h\nMOV BX, 08h\nCMP AX, BX\nJG greater\nMOV DX, 00h\nJMP done\ngreater:\n  MOV DX, 01h\ndone:\n  HLT`},
  {name:'stack operations',desc:'PUSH POP SP tracking',code:`MOV AX, 1234h\nMOV BX, 5678h\nPUSH AX\nPUSH BX\nPOP CX\nPOP DX\nHLT`},
  {name:'bitwise logic',desc:'AND OR XOR SHL SHR',code:`MOV AX, 0F0h\nMOV BX, 3Ch\nAND AX, BX\nMOV CX, 0F0h\nOR  CX, 0Fh\nMOV DX, 0FFh\nXOR DX, 55h\nSHL AX, 1\nSHR DX, 2\nHLT`},
  {name:'memory access',desc:'read write memory',code:`MOV AX, 42h\nMOV [0300h], AX\nMOV BX, 0100h\nMOV [0302h], BX\nMOV CX, [0300h]\nMOV DX, [0302h]\nHLT`},
  {name:'factorial 5!',desc:'5! = 120 = 78h',code:`MOV CX, 05h\nMOV AX, 01h\nfact_loop:\n  MUL CX\n  LOOP fact_loop\nHLT`},
  {name:'fibonacci F(8)',desc:'result = 21 = 15h',code:`MOV AX, 00h\nMOV BX, 01h\nMOV CX, 07h\nfib_loop:\n  MOV DX, BX\n  ADD DX, AX\n  MOV AX, BX\n  MOV BX, DX\n  LOOP fib_loop\nHLT`},
  {name:'odd / even check',desc:'emu8086 print macros',code:`include 'emu8086.inc'\norg 100h\n.data\n  num dw 7h\n.code\nstart:\n  mov ax, num\n  test ax, 1\n  jz even_label\nodd_label:\n  mov ax, num\n  call print_num\n  printn " is an odd number"\n  jmp done\neven_label:\n  mov ax, num\n  call print_num\n  printn " is an even number"\ndone:\n  hlt\nend start`},
  {name:'user input',desc:'scan_num ask user',code:`include 'emu8086.inc'\norg 100h\nstart:\n  print "Enter a number: "\n  scan_num\n  mov ax, cx\n  test ax, 1\n  jz is_even\n  call print_num\n  printn " is odd"\n  jmp done\nis_even:\n  call print_num\n  printn " is even"\ndone:\n  hlt\nend start`},
  {name:'multiplication',desc:'6x7=42 by addition',code:`MOV AX, 00h\nMOV BX, 06h\nMOV CX, 07h\nmul_loop:\n  ADD AX, BX\n  LOOP mul_loop\nHLT`},
  {name:'GCD (48, 18)',desc:'Euclidean algorithm = 6',code:`MOV AX, 30h\nMOV BX, 12h\ngcd_loop:\n  CMP BX, 00h\n  JE gcd_done\n  MOV DX, 00h\n  DIV BX\n  MOV AX, BX\n  MOV BX, DX\n  JMP gcd_loop\ngcd_done:\n  HLT`},
  {name:'string length',desc:'count HELLO = 5',code:`org 100h\n.data\n  msg db 'HELLO', 00h\n.code\nstart:\n  mov si, offset msg\n  mov cx, 00h\nlen_loop:\n  mov al, [si]\n  cmp al, 00h\n  je len_done\n  inc cx\n  inc si\n  jmp len_loop\nlen_done:\n  hlt\nend start`},
  {name:'bubble sort',desc:'sort 5 numbers',code:`org 100h\n.data\n  arr dw 05h, 03h, 08h, 01h, 09h\n.code\nstart:\n  mov cx, 04h\nouter:\n  push cx\n  mov si, 0\n  mov cx, 04h\ninner:\n  mov ax, arr[si]\n  mov bx, arr[si+2]\n  cmp ax, bx\n  jle no_swap\n  mov arr[si], bx\n  mov arr[si+2], ax\nno_swap:\n  add si, 2\n  loop inner\n  pop cx\n  loop outer\n  hlt\nend start`},
];

// add interactive odd/even example for the HTML emulator examples tab
EXAMPLES.push({
  name: 'odd/even input (interactive)',
  desc: 'Prompt for a single digit and print whether it is odd or even',
  code: `org 100h
start:
  mov ah, 09h
  mov dx, offset prompt
  int 21h

  mov ah, 01h
  int 21h
  sub al, '0'    ; convert ASCII to numeric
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
});

(function buildExamples(){
  const el=document.getElementById('example-list');
  EXAMPLES.forEach(ex=>{
    const b=document.createElement('button');
    b.className='example-btn';
    b.innerHTML=`<div class="example-title">${escH(ex.name)}</div><div class="example-desc">${escH(ex.desc)}</div>`;
    b.onclick=()=>{
      document.getElementById('asm-editor').value=ex.code;
      resetAll();
      logLine('loaded: '+ex.name,'info');
      document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
      document.querySelectorAll('.tab')[0].classList.add('active');
      ['steps','explain','examples'].forEach(t=>document.getElementById('tab-'+t).style.display=t==='steps'?'':'none');
    };
    el.appendChild(b);
  });
})();

updateUI([]);
logLine('ready — JS 8086 engine loaded. execution is instant.','dim');
logLine('add your Cloudflare Worker URL above for AI step explanations.','dim');
