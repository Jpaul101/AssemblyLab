/* AssemblyLab tutor-rules.js — the rule-based diagnosis engine (the "coach").
 *
 * Three parts, kept strictly separate so rules stay DATA:
 *   1. collectSourceFacts(src) — turns assembly source into plain fact strings
 *      ("clues"), e.g. 'prints-string-ah09', 'cx-zero-init'.
 *   2. RULES — the rulebook: each rule is IF facts / NOT facts THEN derived
 *      facts + an optional finding (title + hint). Editing rules never
 *      touches the engine.
 *   3. diagnose(facts) — the inference engine: repeatedly fires every rule
 *      whose conditions hold, adding its THEN facts, until nothing new fires
 *      (fixpoint). Rules CHAIN: a derived fact like 'si-uninitialized' is
 *      consumed by more specific rules further down the book. Order in RULES
 *      is the conflict-resolution priority: earlier = more specific.
 *
 * Every finding carries its clues, so the tutor can explain itself
 * ("Why I think so: ...") — that trace is the expert-system part.
 *
 * Loaded two ways (same pattern as grading-rules.js), so the browser tutor,
 * the conformance specs and future server-side reports share ONE engine:
 *   - as a <script> tag  -> window.AssemblyLabTutor
 *   - via require()      -> the module exports
 * Nothing here touches the DOM, the filesystem or the network.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.AssemblyLabTutor = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // ── Tiny parsers (self-contained: no dependency on the emulator) ─────────
  // Numeric literal in emu8086 syntax: 21h, 0x21, 33, 'A', 0101b.
  function parseNumLocal(tok) {
    var t = String(tok == null ? '' : tok).trim();
    var m = t.match(/^'(.)'$/) || t.match(/^"(.)"$/);
    if (m) return m[1].charCodeAt(0);
    if (/^-?0X[0-9A-F]+$/i.test(t)) return parseInt(t, 16);
    if (/^-?[0-9A-F]+H$/i.test(t)) return parseInt(t.slice(0, -1), 16);
    if (/^-?[01]+B$/i.test(t)) return parseInt(t.slice(0, -1), 2);
    if (/^-?[0-9]+$/) return parseInt(t, 10);
    return NaN;
  }

  // Quote-aware, bracket-aware operand split (mirrors the emulator's splitArgs).
  function splitArgsLocal(s) {
    var args = [], cur = '', depth = 0, inq = false, qc = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (inq) { cur += c; if (c === qc) inq = false; continue; }
      if (c === '"' || c === "'") { inq = true; qc = c; cur += c; continue; }
      if (c === '[') depth++;
      if (c === ']') depth--;
      if (c === ',' && depth === 0) { args.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    if (cur.trim()) args.push(cur.trim());
    return args;
  }

  // Comment-stripped, END-trimmed code lines (nothing after `end` compiles,
  // exactly like the emulator's own precheck).
  function codeLinesOf(src) {
    var raw = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var line = raw[i].replace(/;.*$/, '').trim();
      if (!line) continue;
      if (/^end(\s|$)/i.test(line)) break;
      out.push(line);
    }
    return out;
  }

  // ── Data declarations: labels + whether any DB text carries a '$' ────────
  function collectData(lines) {
    var labels = {};
    var hasQuoted = false, hasDollar = false;
    lines.forEach(function (line) {
      var text = line.replace(/^\.?[A-Za-z_]\w*\s*:\s*/, '');
      var m = text.match(/^([A-Za-z_]\w*)\s+(DB|DW|DD|DQ)\b\s*(.*)$/i)
           || text.match(/^(DB|DW|DD|DQ)\b\s*(.*)$/i);
      if (!m) return;
      // First form: m[1]=name m[3]=operands. Second: m[1]=DB.., m[2]=operands.
      if (m.length === 4 && m[3] !== undefined) {
        labels[m[1].toLowerCase()] = true;
        if (/['"]/.test(m[3])) hasQuoted = true;
        if (/\$/.test(m[3]) || /24H/i.test(m[3])) hasDollar = true;
      } else {
        if (/['"]/.test(m[2])) hasQuoted = true;
        if (/\$/.test(m[2]) || /24H/i.test(m[2])) hasDollar = true;
      }
    });
    return { labels: labels, noDollar: hasQuoted && !hasDollar };
  }

  var DIRECTIVE_OPS = /^(INCLUDE|ORG|\.MODEL|\.STACK|\.DATA|\.CODE|ENDS|ENDP|ENDM|EQU|ASSUME|PROC|MACRO|LOCAL|TITLE|PAGE|NAME|\.386|\.8086)$/;

  // Parse one source line into {op, args} or null (directives/data/labels).
  function parseInstr(line) {
    var work = line;
    var m = work.match(/^([A-Za-z_]\w*)\s*:\s*(.*)$/);
    if (m) work = m[2].trim();
    if (!work) return null;
    if (/^\.?[A-Za-z_]\w*\s+(DB|DW|DD|DQ)\b/i.test(work)) return null;
    if (/^(DB|DW|DD|DQ)\b/i.test(work)) return null;
    var up = work.toUpperCase();
    var om = up.match(/^([A-Z][A-Z0-9]*)\b/);
    if (!om) return null;
    var op = om[1];
    if (DIRECTIVE_OPS.test(op) || /^DEFINE_/.test(op)) return null;
    var operandText = work.slice(op.length).trim();
    return { op: op, args: operandText ? splitArgsLocal(operandText) : [] };
  }

  // String ops and which index registers they touch implicitly.
  var SI_STRING_OPS = ['MOVSB', 'MOVSW', 'LODSB', 'LODSW', 'CMPSB', 'CMPSW'];
  var DI_STRING_OPS = ['MOVSB', 'MOVSW', 'STOSB', 'STOSW', 'SCASB', 'SCASW', 'CMPSB', 'CMPSW'];
  var ALL_STRING_OPS = ['MOVSB', 'MOVSW', 'STOSB', 'STOSW', 'LODSB', 'LODSW', 'SCASB', 'SCASW', 'CMPSB', 'CMPSW'];
  var REP_PREFIXES = ['REP', 'REPE', 'REPZ', 'REPNE', 'REPNZ'];

  // ── Fact collector: source -> clue strings ───────────────────────────────
  function collectSourceFacts(src) {
    var lines = codeLinesOf(src);
    var data = collectData(lines);
    var facts = [];
    function add(f) { if (facts.indexOf(f) === -1) facts.push(f); }

    var sawInt21 = false, sawAh09 = false;
    var dxAddressLoaded = false, dxBareLabel = false;
    var usesLoop = false, cxZero = false;
    var usesStringOp = false, usesRep = false, dfSet = false;
    var siUsed = false, diUsed = false, siInit = false, diInit = false;
    var pushes = 0, pops = 0, hasCall = false;

    function markStringOp(op) {
      if (ALL_STRING_OPS.indexOf(op) === -1) return;
      usesStringOp = true;
      if (SI_STRING_OPS.indexOf(op) !== -1) siUsed = true;
      if (DI_STRING_OPS.indexOf(op) !== -1) diUsed = true;
    }

    lines.forEach(function (line) {
      var ins = parseInstr(line);
      if (!ins) return;
      var op = ins.op, args = ins.args, i;
      var argText = args.join(',');

      if (op === 'INT' && parseNumLocal(args[0]) === 0x21) sawInt21 = true;
      if (op === 'MOV' && /^AH$/i.test(args[0] || '') && parseNumLocal(args[1]) === 9) sawAh09 = true;

      if ((op === 'LEA' || op === 'LDS' || op === 'LES') && /^DX$/i.test(args[0] || '')) dxAddressLoaded = true;
      if (op === 'MOV' && /^DX$/i.test(args[0] || '')) {
        var srcTok = String(args[1] || '').trim();
        if (/^OFFSET\s+/i.test(srcTok)) dxAddressLoaded = true;
        else if (data.labels[srcTok.toLowerCase()]) dxBareLabel = true;
      }

      if (/^LOOP(E|Z|NE|NZ)?$/.test(op)) usesLoop = true;
      if (op === 'MOV' && /^CX$/i.test(args[0] || '') && parseNumLocal(args[1]) === 0) cxZero = true;

      markStringOp(op);
      if (REP_PREFIXES.indexOf(op) !== -1) {
        usesRep = true;
        if (args[0]) markStringOp(String(args[0]).toUpperCase().replace(/[^A-Z]/g, ''));
      }
      if (op === 'CLD' || op === 'STD') dfSet = true;

      if (/\[\s*SI\b/i.test(argText)) siUsed = true;
      if (/\[\s*DI\b/i.test(argText)) diUsed = true;
      if ((op === 'MOV' || op === 'LEA') && /^SI$/i.test(args[0] || '')) siInit = true;
      if ((op === 'MOV' || op === 'LEA') && /^DI$/i.test(args[0] || '')) diInit = true;

      if (op === 'PUSH') pushes++;
      if (op === 'POP') pops++;
      if (op === 'CALL') hasCall = true;
    });

    if (sawAh09 && sawInt21) add('prints-string-ah09');
    if (dxAddressLoaded) add('dx-address-loaded');
    if (dxBareLabel) add('dx-bare-label-load');
    if (data.noDollar) add('db-string-no-dollar');
    if (usesLoop) add('uses-loop');
    if (cxZero) add('cx-zero-init');
    if (usesStringOp) add('uses-string-op');
    if (usesRep) add('uses-rep-prefix');
    if (dfSet) add('df-set');
    if (siUsed) add('si-used');
    if (diUsed) add('di-used');
    if (siInit) add('si-init-present');
    if (diInit) add('di-init-present');
    if (pushes > pops) add('pushes-exceed-pops');
    if (hasCall) add('has-call');
    return facts;
  }

  // ── The rulebook (DATA — edit here, never in the engine) ─────────────────
  // Order matters: earlier rules are more specific and win conflicts.
  var RULES = [
    {
      id: 'ah09-dx-bare-label',
      if: ['prints-string-ah09', 'dx-bare-label-load'],
      not: ['dx-address-loaded'],
      then: ['print-address-problem', 'dos-print-misconfigured'],
      finding: {
        severity: 'warning',
        title: 'MOV DX, message loads the text, not its address',
        hint: 'A bare label reads memory: MOV DX, MSG copies the first byte(s) of your string into DX. INT 21h AH=09h needs the ADDRESS in DS:DX, so write LEA DX, MSG or MOV DX, OFFSET MSG instead.'
      }
    },
    {
      id: 'ah09-dx-never-loaded',
      if: ['prints-string-ah09'],
      not: ['dx-address-loaded', 'dx-bare-label-load'],
      then: ['print-address-problem', 'dos-print-misconfigured'],
      finding: {
        severity: 'warning',
        title: 'DX never points at your message',
        hint: 'INT 21h AH=09h prints the string whose address is in DS:DX. Nothing loads DX with that address. Add LEA DX, MSG (or MOV DX, OFFSET MSG) before the INT 21h.'
      }
    },
    {
      id: 'ah09-missing-dollar',
      if: ['prints-string-ah09', 'db-string-no-dollar'],
      then: ['print-terminator-problem', 'dos-print-misconfigured'],
      finding: {
        severity: 'warning',
        title: "Your text has no '$' terminator",
        hint: "AH=09h prints characters until it meets a '$'. End the message with one — MSG DB 'Hello$' — or the print runs past your text into whatever follows."
      }
    },
    {
      id: 'ah09-both-halves-missing',
      if: ['print-address-problem', 'print-terminator-problem'],
      then: [],
      finding: {
        severity: 'warning',
        title: 'The print pattern needs BOTH halves',
        hint: "Copy the full pattern in order: MSG DB 'Hello$'  /  LEA DX, MSG  /  MOV AH, 09h  /  INT 21h. The address and the '$' terminator are both required."
      }
    },
    {
      id: 'loop-cx-zero',
      if: ['uses-loop', 'cx-zero-init'],
      then: ['loop-count-misconfigured'],
      finding: {
        severity: 'warning',
        title: 'MOV CX, 0 makes LOOP run 65,536 times',
        hint: 'LOOP counts CX down BEFORE checking for zero, so a start value of 0 wraps around to 65535. Load the number of repeats you actually want into CX (e.g. MOV CX, 10).'
      }
    },
    {
      id: 'string-direction-assumed',
      if: ['uses-string-op'],
      not: ['df-set'],
      then: ['string-direction-assumed']
      // No finding: this only DERIVES the intermediate clue consumed below.
    },
    {
      id: 'rep-needs-cld',
      if: ['string-direction-assumed', 'uses-rep-prefix'],
      then: [],
      finding: {
        severity: 'info',
        title: 'Add CLD before your REP string loop',
        hint: 'MOVSB/STOSB step SI/DI forward only while DF=0. It starts 0 in this emulator so the code works, but a real program writes CLD once before the loop to make the direction explicit.'
      }
    },
    {
      id: 'si-uninitialized',
      if: ['si-used'],
      not: ['si-init-present'],
      then: ['si-uninitialized']
      // No finding: derived clue for the two rules below.
    },
    {
      id: 'si-uninit-string-op',
      if: ['si-uninitialized', 'uses-string-op'],
      then: [],
      finding: {
        severity: 'warning',
        title: 'SI has no start address before your string instruction',
        hint: 'MOVSB/LODSB/CMPSB read through DS:SI, but SI is never loaded. Point it at your data first: LEA SI, data (or MOV SI, OFFSET data).'
      }
    },
    {
      id: 'si-uninit-plain',
      if: ['si-uninitialized'],
      not: ['uses-string-op'],
      then: [],
      finding: {
        severity: 'warning',
        title: 'You read memory through [SI] without pointing SI at data',
        hint: 'SI holds the address to read from. It is never set, so it reads from wherever SI happens to be. Set it first: MOV SI, OFFSET data or LEA SI, data.'
      }
    },
    {
      id: 'di-uninitialized',
      if: ['di-used'],
      not: ['di-init-present'],
      then: ['di-uninitialized']
    },
    {
      id: 'di-uninit-string-op',
      if: ['di-uninitialized', 'uses-string-op'],
      then: [],
      finding: {
        severity: 'warning',
        title: 'DI has no start address before your string instruction',
        hint: 'STOSB/SCASB/MOVSB work through ES:DI, but DI is never loaded. Point it at the destination first: LEA DI, buffer (or MOV DI, OFFSET buffer).'
      }
    },
    {
      id: 'di-uninit-plain',
      if: ['di-uninitialized'],
      not: ['uses-string-op'],
      then: [],
      finding: {
        severity: 'warning',
        title: 'You write/read memory through [DI] without pointing DI at it',
        hint: 'DI holds the address to access. It is never set, so it touches wherever DI happens to be. Set it first: MOV DI, OFFSET buffer or LEA DI, buffer.'
      }
    },
    {
      id: 'stack-imbalance-with-call',
      if: ['has-call', 'pushes-exceed-pops'],
      then: ['stack-imbalance'],
      finding: {
        severity: 'warning',
        title: 'PUSHes outnumber POPs and you use CALL/RET',
        hint: 'CALL pushes a return address and RET pops it back. Unmatched PUSHes sitting under it make RET return to the wrong place. Every PUSH needs a matching POP.'
      }
    },
    {
      id: 'stack-imbalance-alone',
      if: ['pushes-exceed-pops'],
      not: ['has-call'],
      then: ['stack-imbalance'],
      finding: {
        severity: 'info',
        title: 'PUSHes outnumber POPs',
        hint: 'The stack grows and SP ends lower than it started — usually a forgotten POP before the program ends.'
      }
    },
    {
      id: 'run-capped-loop',
      if: ['run-capped', 'uses-loop'],
      then: [],
      finding: {
        severity: 'warning',
        title: 'The run was cut off: your LOOP never exits',
        hint: 'The program was stopped after 100,000 steps. Something inside the loop must change CX (or a jump must break out), otherwise LOOP repeats forever.'
      }
    },
    {
      id: 'run-capped-no-loop',
      if: ['run-capped'],
      not: ['uses-loop'],
      then: [],
      finding: {
        severity: 'warning',
        title: 'The run was cut off: no path reaches an end',
        hint: 'The program was stopped after 100,000 steps. Check your JMP targets — one of them jumps backwards, so no path reaches HLT or the DOS exit.'
      }
    }
  ];

  // Human phrases for the "Why I think so" trace.
  var FACT_LABELS = {
    'uses-int-21h': 'the program calls DOS (INT 21h)',
    'prints-string-ah09': 'a string is printed with INT 21h AH=09h',
    'dx-address-loaded': 'DX is loaded with a message address (LEA/OFFSET)',
    'dx-bare-label-load': 'DX is loaded with a bare label (MOV DX, MSG)',
    'db-string-no-dollar': "no DB text ends with a '$'",
    'uses-loop': 'the program uses LOOP',
    'cx-zero-init': 'CX is set to 0',
    'uses-string-op': 'string instructions (MOVSB/STOSB/…) are used',
    'uses-rep-prefix': 'REP is used with a string instruction',
    'df-set': 'the direction flag is set explicitly (CLD/STD)',
    'si-used': 'SI is used to access memory',
    'di-used': 'DI is used to access memory',
    'si-init-present': 'SI is initialised before use',
    'di-init-present': 'DI is initialised before use',
    'pushes-exceed-pops': 'there are more PUSHes than POPs',
    'has-call': 'the program uses CALL/RET',
    'run-capped': 'the run was cut off after 100,000 steps',
    'print-address-problem': 'the print address is wrong',
    'print-terminator-problem': "the '$' terminator is missing",
    'dos-print-misconfigured': 'the DOS print pattern is incomplete',
    'si-uninitialized': 'SI is never initialised',
    'di-uninitialized': 'DI is never initialised',
    'string-direction-assumed': 'the copy direction is only assumed',
    'loop-count-misconfigured': 'the LOOP count is wrong',
    'stack-imbalance': 'the stack is unbalanced'
  };

  function ruleById(rules, id) {
    for (var i = 0; i < rules.length; i++) if (rules[i].id === id) return rules[i];
    return null;
  }

  // ── The inference engine: fire rules until nothing new fires ─────────────
  function diagnose(factList, rulebook) {
    var rules = rulebook || RULES;
    var known = {};
    var given = [];
    (Array.isArray(factList) ? factList : []).forEach(function (f) {
      if (f && !known[f]) { known[f] = true; given.push(f); }
    });
    var fired = [];
    var firedById = {};
    var factSource = {}; // derived fact -> rule id that produced it
    var findings = [];
    var changed = true, guard = 0, i, j;

    while (changed && guard++ < 25) {
      changed = false;
      for (i = 0; i < rules.length; i++) {
        var r = rules[i];
        if (firedById[r.id]) continue;
        var ok = true;
        for (j = 0; j < (r.if || []).length; j++) if (!known[r.if[j]]) { ok = false; break; }
        if (ok && r.not) for (j = 0; j < r.not.length; j++) if (known[r.not[j]]) { ok = false; break; }
        if (!ok) continue;

        firedById[r.id] = true;
        fired.push({ id: r.id, because: (r.if || []).slice() });
        (r.then || []).forEach(function (f) {
          if (!known[f]) { known[f] = true; factSource[f] = r.id; }
        });
        if (r.finding) {
          var clues = (r.if || []).slice();
          findings.push({
            rule: r.id,
            severity: r.finding.severity,
            title: r.finding.title,
            hint: r.finding.hint,
            clues: clues,
            clueLabels: clues.map(function (c) { return FACT_LABELS[c] || c; }),
            derived: clues.filter(function (c) { return given.indexOf(c) === -1; })
              .map(function (c) { return { fact: c, byRule: factSource[c] }; })
          });
        }
        changed = true;
      }
    }
    return { findings: findings, fired: fired, facts: Object.keys(known), given: given };
  }

  // ── Rendering (pure string building; the caller puts it in a bubble) ─────
  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderFindingsHtml(result, lead) {
    var res = result || {};
    var fs = res.findings || [];
    if (!fs.length) return '';
    var n = fs.length;
    var head = lead || ('Before this run I spotted ' + (n === 1 ? 'one thing' : n + ' things') + ' worth checking:');
    var parts = [];
    fs.forEach(function (f) {
      var why = (f.clueLabels || []).join('; ');
      parts.push(
        '<p><strong>' + escHtml(f.title) + '</strong> — ' + escHtml(f.hint) +
        (why ? '<br><small>Why I think so: ' + escHtml(why) + '.</small>' : '') +
        '</p>'
      );
    });
    return '<small>Rule-based tutor check</small><p>' + escHtml(head) + '</p>' + parts.join('');
  }

  return {
    collectSourceFacts: collectSourceFacts,
    diagnose: diagnose,
    renderFindingsHtml: renderFindingsHtml,
    RULES: RULES,
    FACT_LABELS: FACT_LABELS,
    version: '1.0.0'
  };
});
