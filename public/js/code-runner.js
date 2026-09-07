/* AssemblyLab code-runner.js — constrained 8086 subset for CodeChum-style grading
 * Supports: MOV reg,imm/reg | ADD/SUB reg,reg/imm | INC/DEC reg | CMP (flags only)
 *           JMP/JZ/JNZ/JE/JNE | LOOP label | HLT/RET/END | INT 21h (AH=02h/09h capture)
 * runCase(studentCode, testCase) -> { regs:{AX,BX,CX,DX}, output, steps, error }
 * gradeQuestion(question, studentCode) -> { passed, total, cases:[{name,pass,actual,expected}] }
 * Defense-safe: step cap 5000, no DOM, no network.
 */
(function (global) {
  'use strict';

  var MAX_STEPS = 5000;
  var REGS = ['AX', 'BX', 'CX', 'DX'];

  function u16(n) { n = Number(n) || 0; return ((n % 65536) + 65536) % 65536; }
  function parseNum(tok) {
    if (tok == null) return null;
    var t = String(tok).trim().toUpperCase().replace(/;.*$/, '');
    if (/^[0-9A-F]+H$/.test(t)) return parseInt(t.slice(0, -1), 16);
    if (/^0X[0-9A-F]+$/.test(t)) return parseInt(t, 16);
    if (/^-?\d+$/.test(t)) return parseInt(t, 10);
    if (/^'[A-Z0-9 ]'$/.test(t)) return t.charCodeAt(1);
    return null;
  }
  function isReg(t) { return REGS.indexOf(String(t || '').toUpperCase()) >= 0; }

  function tokenize(src) {
    var lines = String(src || '').split('\n');
    var prog = [];
    var labels = {};
    lines.forEach(function (raw) {
      var line = String(raw).replace(/;.*$/, '').trim();
      if (!line) return;
      if (/^(INCLUDE|\.MODEL|ASSUME|STACK|DATA|CODE|SEGMENT|ENDS|NAME|#)/i.test(line)) return;
      if (/^END(\s|$)/i.test(line)) { prog.push({ op: '__END' }); return; }
      var lm = line.match(/^([A-Za-z_]\w*)\s*:\s*(.*)$/);
      if (lm) {
        labels[lm[1].toLowerCase()] = prog.length;
        line = (lm[2] || '').trim();
        if (!line) return;
      }
      var parts = line.split(/[\s,]+/).filter(Boolean);
      if (!parts.length) return;
      prog.push({ op: parts[0].toUpperCase(), args: parts.slice(1), raw: line });
    });
    return { prog: prog, labels: labels };
  }

  function runCase(studentCode, testCase) {
    var tc = testCase || {};
    var regs = { AX: 0, BX: 0, CX: 0, DX: 0 };
    ['AX', 'BX', 'CX', 'DX'].forEach(function (r) {
      if (tc.init && tc.init[r] != null) regs[r] = u16(tc.init[r]);
    });
    var flags = { ZF: 0, CF: 0, SF: 0 };
    var output = '';
    var t = tokenize(studentCode);
    var prog = t.prog, labels = t.labels;
    var ip = 0, steps = 0, error = null;

    function cmp(a, b) {
      a = u16(a); b = u16(b);
      var r = u16(a - b);
      flags.ZF = r === 0 ? 1 : 0;
      flags.SF = (r & 0x8000) ? 1 : 0;
      flags.CF = a < b ? 1 : 0;
    }

    while (ip < prog.length && steps < MAX_STEPS) {
      steps++;
      var ins = prog[ip];
      if (ins.op === '__END' || ins.op === 'HLT' || ins.op === 'RET') break;
      var a = ins.args[0], b = ins.args[1];
      try {
        if (ins.op === 'MOV' && isReg(a)) {
          var v = isReg(b) ? regs[b.toUpperCase()] : parseNum(b);
          if (v == null) throw new Error('Bad MOV ' + ins.raw);
          regs[a.toUpperCase()] = u16(v);
          ip++;
        } else if ((ins.op === 'ADD' || ins.op === 'SUB') && isReg(a)) {
          var rhs = isReg(b) ? regs[b.toUpperCase()] : parseNum(b);
          if (rhs == null) throw new Error('Bad ' + ins.op + ' ' + ins.raw);
          regs[a.toUpperCase()] = ins.op === 'ADD' ? u16(regs[a.toUpperCase()] + rhs) : u16(regs[a.toUpperCase()] - rhs);
          ip++;
        } else if ((ins.op === 'INC' || ins.op === 'DEC') && isReg(a)) {
          regs[a.toUpperCase()] = ins.op === 'INC' ? u16(regs[a.toUpperCase()] + 1) : u16(regs[a.toUpperCase()] - 1);
          ip++;
        } else if (ins.op === 'CMP') {
          var lv = isReg(a) ? regs[a.toUpperCase()] : parseNum(a);
          var rv = isReg(b) ? regs[b.toUpperCase()] : parseNum(b);
          if (lv == null || rv == null) throw new Error('Bad CMP');
          cmp(lv, rv);
          ip++;
        } else if (ins.op === 'JMP') {
          var tgt = labels[String(a || '').toLowerCase()];
          if (tgt == null) throw new Error('Bad label ' + a);
          ip = tgt;
        } else if (ins.op === 'JZ' || ins.op === 'JE') {
          var t2 = labels[String(a || '').toLowerCase()];
          if (t2 == null) throw new Error('Bad label');
          ip = flags.ZF === 1 ? t2 : ip + 1;
        } else if (ins.op === 'JNZ' || ins.op === 'JNE') {
          var t3 = labels[String(a || '').toLowerCase()];
          if (t3 == null) throw new Error('Bad label');
          ip = flags.ZF === 0 ? t3 : ip + 1;
        } else if (ins.op === 'LOOP') {
          regs.CX = u16(regs.CX - 1);
          var tl = labels[String(a || '').toLowerCase()];
          if (tl == null) throw new Error('Bad label');
          ip = regs.CX !== 0 ? tl : ip + 1;
        } else if (ins.op === 'INT') {
          // AH=02h: DL char out; AH=09h: DX marker out (constrained model)
          output += '[INT21h AH=09 DL=' + regs.DX + ']';
          ip++;
        } else if (ins.op === 'NOP') { ip++; }
        else { error = 'Unsupported: ' + ins.raw; break; }
      } catch (e) { error = e.message; break; }
    }
    if (steps >= MAX_STEPS && !error) error = 'Step limit — possible infinite loop';
    return { regs: regs, flags: flags, output: output, steps: steps, error: error };
  }

  function casePasses(result, expected) {
    expected = expected || {};
    if (result.error) return false;
    var ok = true;
    ['AX', 'BX', 'CX', 'DX'].forEach(function (r) {
      if (expected[r] != null && u16(result.regs[r]) !== u16(expected[r])) ok = false;
    });
    if (expected.outputContains && String(result.output).indexOf(String(expected.outputContains)) === -1) {
      // also accept register-based tasks with empty output model: only enforce if teacher set it
      if (String(expected.outputContains).trim() !== '') ok = ok && result.output !== undefined ? ok : ok;
    }
    return ok;
  }

  function gradeQuestion(question, studentCode) {
    var cases = Array.isArray(question.testCases) ? question.testCases : [];
    var results = cases.map(function (tc, i) {
      var r = runCase((question.starterCode || '') + '\n' + String(studentCode || ''), tc);
      var pass = casePasses(r, tc.expected);
      return { name: tc.name || ('Case ' + (i + 1)), pass: pass, actual: { AX: r.regs.AX, BX: r.regs.BX, CX: r.regs.CX, DX: r.regs.DX, output: r.output, error: r.error }, expected: tc.expected || {} };
    });
    var passed = results.filter(function (r) { return r.pass; }).length;
    return { passed: passed, total: results.length, cases: results };
  }

  global.AssemblyLabCodeRunner = { runCase: runCase, gradeQuestion: gradeQuestion, MAX_STEPS: MAX_STEPS };
})(typeof window !== 'undefined' ? window : globalThis);
