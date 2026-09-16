/* AssemblyLab grading-rules.js — the rule-based scoring algorithm.
 *
 * Every quiz question carries a rule. Grading asks how fully an answer satisfied
 * that rule; the rule returns a satisfaction ratio in [0,1] and toPoints() turns
 * a ratio into marks. That makes the whole algorithm one table of small pure
 * functions with a single rounding site, instead of a branch per mode each doing
 * its own arithmetic.
 *
 * Loaded two ways, so the browser and the Node judge share ONE implementation:
 *   - as a <script> tag  -> window.AssemblyLabGrading
 *   - via require()      -> the module exports (api/judge.js, api/_judge-engine.js)
 * Nothing here touches the DOM, the filesystem or the network.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.AssemblyLabGrading = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // A percentage at or above which an attempt counts as passing. One constant so
  // the student result screen and every teacher view agree.
  var PASS_MARK = 75;

  // How much of the expected keywords must appear for a "keyword" rule to earn
  // full marks. This is a scoring parameter of one rule, NOT the pass mark.
  var DEFAULT_KEYWORD_THRESHOLD = 70;

  // ── Rules ────────────────────────────────────────────────────────────────
  // Only two short-answer rules exist, because only two are authorable: "exact"
  // (the answer must match the reference) and "keyword" (enough of the reference
  // keywords must appear).
  var OBJECTIVE_RULES = {
    exact: function (rule, answer) {
      return answer === rule.expected ? 1 : 0;
    },
    keyword: function (rule, answer) {
      return keywordCoverage(answer, rule.keywords) >= rule.threshold ? 1 : 0;
    }
  };

  function normalizeAnswerText(value) {
    return String(value == null ? "" : value).trim().toLowerCase();
  }

  // Fraction of the expected keywords present, 0..1.
  function keywordCoverage(answerText, keywords) {
    if (!keywords || !keywords.length) {
      return 0;
    }
    var matched = keywords.reduce(function (count, keyword) {
      return answerText.indexOf(keyword) !== -1 ? count + 1 : count;
    }, 0);
    return matched / keywords.length;
  }

  function toKeywords(list, fallbackText) {
    if (Array.isArray(list) && list.length) {
      return list.map(function (k) { return normalizeAnswerText(k); }).filter(Boolean);
    }
    return String(fallbackText == null ? "" : fallbackText).split(",")
      .map(function (k) { return normalizeAnswerText(k); })
      .filter(Boolean);
  }

  // The question's rule, or null when it is not one this scorer can honour. A
  // question with no usable rule is left out of the attempt total rather than
  // scored 0, so a data problem cannot cost a student marks.
  function resolveRule(question) {
    if (!question) {
      return null;
    }
    var raw = question.gradingRule || {};
    // A missing rule defaults to keyword, never "manual": an ungradable question
    // would need a human. Multiple choice is always exact.
    var mode = normalizeAnswerText(raw.mode) || (question.type === "multiple-choice" ? "exact" : "keyword");
    if (!OBJECTIVE_RULES[mode]) {
      return null;
    }
    var expected = normalizeAnswerText(question.correctValue);
    var threshold = Number(raw.passThreshold);
    if (!isFinite(threshold) || threshold <= 0) {
      threshold = DEFAULT_KEYWORD_THRESHOLD;
    }
    return {
      mode: mode,
      expected: expected,
      keywords: toKeywords(raw.keywords, expected),
      threshold: Math.max(0, Math.min(1, threshold / 100))   // stored as 0-100
    };
  }

  // The ONLY place a satisfaction ratio becomes marks: one rounding, one clamp.
  function toPoints(ratio, points) {
    var max = Math.max(1, Number(points) || 1);
    var safe = Number(ratio);
    if (!isFinite(safe)) {
      safe = 0;
    }
    return Math.round(max * Math.max(0, Math.min(1, safe)) * 100) / 100;
  }

  // Multiple choice: by stored index, else by option text/value, else raw text.
  function scoreMultipleChoice(question, answerValue, rule) {
    if (question.correctIndex != null) {
      return Number(answerValue) === Number(question.correctIndex) ? 1 : 0;
    }
    var answer = normalizeAnswerText(answerValue);
    if (!rule.expected) {
      return 0;
    }
    var options = Array.isArray(question.options) ? question.options : [];
    if (options.length && /^\d+$/.test(answer)) {
      var selected = options[Number(answer)];
      if (selected
        && (normalizeAnswerText(selected.text) === rule.expected
          || normalizeAnswerText(selected.value) === rule.expected)) {
        return 1;
      }
    }
    return answer === rule.expected ? 1 : 0;
  }

  // Points for one non-code question, or null when unanswered or ungradable.
  function scoreObjective(question, answerValue) {
    if (answerValue == null || String(answerValue).trim() === "") {
      return null;
    }
    var rule = resolveRule(question);
    if (!rule) {
      return null;
    }
    if (question.type === "multiple-choice") {
      return toPoints(scoreMultipleChoice(question, answerValue, rule), question.points);
    }
    if (!rule.expected) {
      return 0;
    }
    return toPoints(OBJECTIVE_RULES[rule.mode](rule, normalizeAnswerText(answerValue)), question.points);
  }

  // Can this question be graded at all? Drives the attempt denominator, so it
  // must agree with the scorer — both go through resolveRule.
  function hasScorableAnswer(question) {
    if (!question) {
      return false;
    }
    if (question.type === "code-output") {
      if (question.gradingKind === "io") return Number(question.caseCount) > 0;
      if (question.gradingKind === "completion") return Boolean(String(question.expectedOutput || "").trim());
      // A code item with no grading kind has no grader: the legacy register
      // runner was removed and the server judge only understands io/completion.
      // Ungradable, so it is left out of the attempt total rather than scored 0.
      return false;
    }
    if (!resolveRule(question)) {
      return false;
    }
    if (question.type === "multiple-choice") {
      return question.correctIndex != null || Boolean(String(question.correctValue || "").trim());
    }
    return Boolean(String(question.correctValue || "").trim());
  }

  // Percent -> verdict. One place, so every screen agrees.
  function isPass(percent) {
    return Number(percent) >= PASS_MARK;
  }

  // ── Code-output comparison ───────────────────────────────────────────────
  // Shared by the browser judge and the server judge so both decide "same
  // output" identically.

  // Splits a case input into queue lines; '' -> empty queue (Enter-only).
  function toInputs(input) {
    var t = String(input == null ? '' : input);
    return t === '' ? [] : t.split('\n');
  }

  // Accepts a case's input either as a raw string or as an already-split array.
  // Both callers must use this: the browser judge used to re-split an array,
  // which turned ['a','b'] into the single line 'a,b' because String() joins with
  // a comma, so multi-line sample inputs were fed to the emulator as one line.
  function normalizeInputs(input) {
    if (Array.isArray(input)) {
      return input.map(String);
    }
    return toInputs(input);
  }

  // ── The run loop ─────────────────────────────────────────────────────────
  // Runs an assembled program against an input queue and captures its output.
  //
  // References the emulator's globals BY NAME (assemble, regs, instructions,
  // execOne, halted, getInput) rather than through an object, because those are
  // declared with `let` and so are NOT properties of window/globalThis — only
  // lexical globals. A name-based body resolves correctly in whatever realm it is
  // evaluated in, which is what lets the server reuse it:
  //
  //   browser -> called directly, names resolve in the page's global scope
  //   server  -> api/_judge-engine.js instantiates runLoop.toString() INSIDE its
  //              VM context, because execOne must see live REP-prefixed
  //              instructions in that realm. Calling it across realms would run
  //              the program against the wrong emulator state.
  //
  // So this function must stay SELF-CONTAINED: no references to other helpers in
  // this module, or the server's copy would be missing them.
  function runLoop(source, inputs, maxSteps) {
    var queue = (Array.isArray(inputs) ? inputs : []).slice();
    var steps = Math.max(1, Number(maxSteps) || 5000);
    return (async function () {
      var asmErr = null;
      try {
        assemble(String(source));
      } catch (e) {
        asmErr = (e && e.message) || 'assemble failed';
      }
      if (asmErr) {
        return { asmErr: asmErr, out: '', steps: 0, capped: false };
      }
      getInput = function () { return Promise.resolve(queue.length ? queue.shift() : ''); };
      var out = '', guard = 0, inst, r;
      while (guard++ < steps) {
        if (halted) break;
        inst = instructions.find(function (x) { return x.addr === regs.IP; });
        if (!inst) { halted = true; break; }
        regs.IP = (regs.IP + 1) & 0xFFFF;
        r = await execOne(inst);
        out += (r && r.output) || '';
        if (out.length > 4096) break;
      }
      return { asmErr: null, out: out, steps: guard, capped: guard >= steps && !halted };
    })();
  }

  function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // The emulator echoes provided stdin into captured stdout, so expected output
  // is pure program output ("8"), not the echoed input ("4\r\n8"). The CR/LF
  // terminator is REQUIRED: with an optional terminator, a real output equal to
  // an input line (input "0" printing "0") would be over-stripped.
  function stripInputEcho(out, inputs) {
    var s = String(out == null ? '' : out);
    var lines = Array.isArray(inputs) ? inputs : [];
    for (var i = 0; i < lines.length; i++) {
      var line = String(lines[i] == null ? '' : lines[i]).replace(/[\r\n]/g, '');
      if (!line) continue;
      s = s.replace(new RegExp(escapeRe(line) + '(?:\\r\\n|\\r|\\n)', 'g'), '');
    }
    return s;
  }

  function compareOutput(actual, expected) {
    return String(actual || '').trim() === String(expected || '').trim();
  }

  // Lowercase, drop comments, collapse whitespace/commas -> tolerant code compare.
  function normalizeSourceText(s) {
    return String(s || '').split('\n').map(function (l) {
      return l.replace(/;.*$/, '').trim().toLowerCase();
    }).filter(Boolean).join('\n').replace(/[\s,]+/g, ' ').trim();
  }

  // ── Code-output points ───────────────────────────────────────────────────

  // Per-case marks: proportional to the cases passed.
  function scoreFromCases(maxPoints, passed, total) {
    if (!total) {
      return 0;
    }
    return toPoints(Number(passed) / Number(total), maxPoints);
  }

  // Fill-in-the-blanks is all-or-nothing on the output.
  function scoreFromCompletion(maxPoints, passed) {
    return toPoints(Number(passed) === 1 ? 1 : 0, maxPoints);
  }

  return {
    PASS_MARK: PASS_MARK,
    DEFAULT_KEYWORD_THRESHOLD: DEFAULT_KEYWORD_THRESHOLD,
    OBJECTIVE_RULES: OBJECTIVE_RULES,
    normalizeAnswerText: normalizeAnswerText,
    keywordCoverage: keywordCoverage,
    toKeywords: toKeywords,
    resolveRule: resolveRule,
    toPoints: toPoints,
    scoreMultipleChoice: scoreMultipleChoice,
    scoreObjective: scoreObjective,
    hasScorableAnswer: hasScorableAnswer,
    isPass: isPass,
    toInputs: toInputs,
    normalizeInputs: normalizeInputs,
    runLoop: runLoop,
    escapeRe: escapeRe,
    stripInputEcho: stripInputEcho,
    compareOutput: compareOutput,
    normalizeSourceText: normalizeSourceText,
    scoreFromCases: scoreFromCases,
    scoreFromCompletion: scoreFromCompletion
  };
});
