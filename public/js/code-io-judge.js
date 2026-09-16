/* AssemblyLab code-io-judge.js — instant 8086 judge for the STUDENT answer
 * box. Runs the real 8086-emulator.js globals against an input queue and
 * compares captured output trim-exact. Only ever sees the visible/sample case:
 * hidden case inputs/outputs live on the server and never reach this page.
 * gradeSample refuses questions without a visible case.
 */
(function (global) {
  'use strict';

  var DEFAULT_MAX_STEPS = 5000;

  // Comparison helpers and the run loop come from the shared rule module
  // (js/grading-rules.js) so this browser judge and the server judge agree.
  var SHARED = global.AssemblyLabGrading || {};
  var toInputs = SHARED.toInputs;
  var normalizeInputs = SHARED.normalizeInputs;
  var compareOutput = SHARED.compareOutput;

  // Delegates to the shared loop, which is called directly here: its bare
  // references to the emulator globals resolve in this page's global scope.
  function runProgram(source, opts) {
    opts = opts || {};
    var inputs = normalizeInputs(opts.inputs);
    var maxSteps = Math.max(1, Number(opts.maxSteps) || DEFAULT_MAX_STEPS);
    return SHARED.runLoop(source, inputs, maxSteps);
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
  var stripInputEcho = SHARED.stripInputEcho;

  global.AssemblyLabCodeJudge = { runProgram: runProgram, gradeSample: gradeSample, stripInputEcho: stripInputEcho };
})(typeof window !== 'undefined' ? window : globalThis);
