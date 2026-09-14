/* AssemblyLab code-io-judge.js — instant 8086 judge for the STUDENT answer
 * box. Runs the real 8086-emulator.js globals against an input queue and
 * compares captured output trim-exact. Only ever sees the visible/sample case:
 * hidden case inputs/outputs live on the server and never reach this page.
 * gradeSample refuses questions without a visible case.
 */
(function (global) {
  'use strict';

  var DEFAULT_MAX_STEPS = 5000;
  var DEFAULT_MAX_OUTPUT = 4096;

  function toInputs(input) {
    var t = String(input == null ? '' : input);
    return t === '' ? [] : t.split('\n');
  }

  function compareOutput(actual, expected) {
    return String(actual || '').trim() === String(expected || '').trim();
  }

  function runProgram(source, opts) {
    opts = opts || {};
    var inputs = toInputs(opts.inputs);
    var maxSteps = Math.max(1, Number(opts.maxSteps) || DEFAULT_MAX_STEPS);
    return (async function () {
      var asmErr = null;
      try { assemble(String(source)); } catch (e) { asmErr = (e && e.message) || 'assemble failed'; }
      if (asmErr) return { asmErr: asmErr, out: '', steps: 0, capped: false };
      getInput = function () { return Promise.resolve(inputs.length ? inputs.shift() : ''); };
      var out = '', guard = 0, inst, r;
      while (guard++ < maxSteps) {
        if (halted) break;
        inst = instructions.find(function (x) { return x.addr === regs.IP; });
        if (!inst) { halted = true; break; }
        regs.IP = (regs.IP + 1) & 0xFFFF;
        r = await execOne(inst);
        out += (r && r.output) || '';
        if (out.length > DEFAULT_MAX_OUTPUT) break;
      }
      return { asmErr: null, out: out, steps: guard, capped: guard >= maxSteps && !halted };
    })();
  }

  function gradeSample(question, source) {
    var cases = Array.isArray(question && question.cases) ? question.cases : [];
    var sample = cases.filter(function (c) { return c.visible; })[0] || cases[0];
    // Fill-in-the-blanks questions carry one expected output (plus an optional
    // input) instead of a case list — treat that as the sample.
    if (!sample && question && String(question.expectedOutput || '') !== '') {
      sample = { input: String(question.sampleInput || ''), output: String(question.expectedOutput) };
    }
    if (!sample) return Promise.resolve(null);
    // Strip the emulator's stdin echo before comparing, so the check and the
    // reported "actual" are pure program output (see judge plan constraints).
    var inputs = toInputs(sample.input);
    return runProgram(source, { inputs: inputs }).then(function (run) {
      var error = run.asmErr || (run.capped ? 'Step limit - possible infinite loop' : null);
      var clean = error ? '' : stripInputEcho(run.out, inputs);
      return {
        pass: !error && compareOutput(clean, sample.output),
        actual: clean,
        expected: String(sample.output == null ? '' : sample.output),
        error: error
      };
    });
  }

  // The emulator echoes stdin (terminal-style): a queued "4" arrives as echoed
  // "4\r\n" before the program's own output. Stripping the exact queue lines
  // lets expected output be pure program output ("8"), not "4\r\n8". The
  // CR/LF terminator is REQUIRED so an output that merely STARTS with an
  // input line (input "0" printing "0", captured "0\r0") survives.
  function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function stripInputEcho(out, inputs) {
    var s = String(out == null ? '' : out);
    var list = Array.isArray(inputs) ? inputs : [];
    for (var i = 0; i < list.length; i++) {
      var line = String(list[i] == null ? '' : list[i]).replace(/[\r\n]/g, '');
      if (!line) continue;
      s = s.replace(new RegExp(escapeRe(line) + '(?:\\r\\n|\\r|\\n)', 'g'), '');
    }
    return s;
  }

  global.AssemblyLabCodeJudge = { runProgram: runProgram, gradeSample: gradeSample, stripInputEcho: stripInputEcho };
})(typeof window !== 'undefined' ? window : globalThis);
