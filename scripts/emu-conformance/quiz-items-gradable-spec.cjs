// scripts/emu-conformance/quiz-items-gradable-spec.cjs — Node battery proving
// that generated auto-graded quiz items are PASSABLE BY THEIR OWN REFERENCE
// ANSWER, and that a wrong student answer still fails.
//
// This is the integration guard for AI quiz generation + test-case drafting:
// sanitizeQuizItems (server) -> toBuilderItems (browser) -> the REAL 8086 judge
// engine. A generated item whose reference program does not satisfy its own
// expected output / cases would be unpassable for every student, which is the
// worst possible failure mode for an auto-graded question.
//
// No network: the LLM reply is a fixture.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const server = require(path.join(ROOT, 'api', '_quiz-plan.js'));
const judge = require(path.join(ROOT, 'api', '_judge-engine.js'));

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// The browser mapper runs without a DOM (toBuilderItems needs none).
const sandbox = { console, Date, Math, JSON, Promise };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'js', 'quiz-plan.js'), 'utf8'), sandbox, { filename: 'quiz-plan.js' });
const QP = sandbox.window.AssemblyLabQuizPlan;

// ---- real 8086 programs (emu8086 syntax) ----
// Fill-in-the-blank: DL=65 prints 'A'.
const COMPLETION_STARTER = 'MOV DL, ____\nMOV AH, 02h\nINT 21h\nMOV AX, 4C00h\nINT 21h';
const COMPLETION_CODE = 'MOV DL, 65\nMOV AH, 02h\nINT 21h\nMOV AX, 4C00h\nINT 21h';

// Write-the-whole-program: read one character WITHOUT echo (AH=08h) and print
// it back. AH=01h would echo the keystroke into the captured output, so the
// expected output would have to repeat the input — see SYSTEM_QUIZ.
const IO_CODE = [
  'MOV AH, 08h',
  'INT 21h',
  'MOV DL, AL',
  'MOV AH, 02h',
  'INT 21h',
  'MOV AX, 4C00h',
  'INT 21h',
].join('\n');

(async () => {
  // ---- 1. the fixtures themselves must behave as documented ----
  const ioRun = await judge.runProgram(IO_CODE, { inputs: ['Z'] });
  check('io fixture assembles without error', !ioRun.asmErr, ioRun.asmErr);
  check('io fixture prints the character it read, with no input echo',
    judge.stripInputEcho(ioRun.out, ['Z']).trim() === 'Z',
    { raw: ioRun.out, stripped: judge.stripInputEcho(ioRun.out, ['Z']) });
  const echoRun = await judge.runProgram(IO_CODE.replace('MOV AH, 08h', 'MOV AH, 01h'), { inputs: ['Z'] });
  check('AH=01h really does pollute the output (why the prompt bans it)',
    judge.stripInputEcho(echoRun.out, ['Z']).trim() === 'ZZ', echoRun.out);
  const cRun = await judge.runProgram(COMPLETION_CODE, { inputs: [] });
  check('completion fixture prints A', !cRun.asmErr && cRun.out.trim() === 'A', { err: cRun.asmErr, out: cRun.out });

  // ---- 2. a model-shaped reply for both coding flavours ----
  const modelReply = {
    questions: [
      { type: 'mc', prompt: 'Which register is the accumulator?', options: ['AX', 'BX', 'CX', 'DX'], correctIndex: 0 },
      { type: 'tf', prompt: 'ZF=1 means the result was zero.', answer: true },
      { type: 'sa', prompt: 'Which register is the counter?', answer: 'cx, counter' },
      { type: 'code', prompt: 'Print the letter A.', starterCode: COMPLETION_STARTER, code: COMPLETION_CODE, expectedOutput: 'A' },
      { type: 'io', prompt: 'Read one character and print it back.', code: IO_CODE, cases: [{ input: 'Z', output: 'Z', visible: true }, { input: 'Q', output: 'Q' }] },
    ],
  };
  const plan = server.normalizePlan({ total: 5, types: { mc: 1, tf: 1, sa: 1, code: 2 }, codeMode: 'mixed' });
  check('plan keeps both coding items in mixed mode', plan.total === 5 && plan.types.code === 2, plan);

  const sanitized = server.sanitizeQuizItems(modelReply, plan);
  check('server sanitizer keeps all five items',
    sanitized.length === 5 && sanitized.filter(function (q) { return q.type === 'code' || q.type === 'io'; }).length === 2,
    sanitized.map(function (q) { return q.type; }));

  const mapped = QP.toBuilderItems(sanitized);
  check('browser mapper keeps all five with none skipped',
    mapped.items.length === 5 && mapped.skipped === 0, { n: mapped.items.length, skipped: mapped.skipped });

  const items = mapped.items.filter(function (i) { return i.type === 'code-output'; });
  check('two code-output items survived', items.length === 2, items.map(function (i) { return i.gradingKind; }));

  // ---- 3. every generated auto-graded item must pass its own reference ----
  for (const item of items) {
    if (item.gradingKind === 'completion') {
      const res = await judge.gradeCompletion({
        source: item.code,
        expectedCode: item.expectedCode,
        expectedOutput: item.expectedOutput,
        input: item.sampleInput,
      });
      check('completion item: reference program passes its own expected output',
        res.passed === 1 && res.total === 1 && res.outputOk === true,
        { passed: res.passed, total: res.total, outputOk: res.outputOk, codeMatch: res.codeMatch });
      // A blank left as-is must fail, or the question is trivial.
      const bad = await judge.gradeCompletion({
        source: item.starterCode,
        expectedCode: item.expectedCode,
        expectedOutput: item.expectedOutput,
        input: item.sampleInput,
      });
      check('completion item: the unfilled starter fails', bad.passed === 0, bad.passed);
    } else if (item.gradingKind === 'io') {
      const res = await judge.gradeIO({ source: item.code, cases: item.cases });
      check('io item: reference program passes every case',
        res.passed === res.total && res.total === item.cases.length,
        { passed: res.passed, total: res.total });
      // Swapping the printed character for a fixed wrong one must fail.
      const wrong = IO_CODE.replace('MOV DL, AL', 'MOV DL, 88');
      const badRes = await judge.gradeIO({ source: wrong, cases: item.cases });
      check('io item: a program printing the wrong character fails the cases',
        badRes.passed === 0, { passed: badRes.passed, total: badRes.total });
    }
  }

  // ---- 3b. the server-side verifier agrees, and rejects bad items ----
  const verdict = await judge.verifyCodingItems(sanitized);
  check('verifyCodingItems keeps every fixture item',
    verdict.items.length === sanitized.length && verdict.dropped.length === 0,
    { kept: verdict.items.length, dropped: verdict.dropped.map(function (d) { return d.reason; }) });

  const badIo = { type: 'io', prompt: 'p', code: IO_CODE, cases: [{ input: 'Z', output: 'WRONG' }] };
  const badIoVerdict = await judge.verifyCodingItem(badIo);
  check('verifyCodingItems rejects an io item whose reference fails its case',
    badIoVerdict.ok === false && /failed 1\/1/.test(badIoVerdict.reason), badIoVerdict);

  const badCode = { type: 'code', prompt: 'p', starterCode: 'x ____ y', code: COMPLETION_CODE, expectedOutput: 'ZZZ' };
  const badCodeVerdict = await judge.verifyCodingItem(badCode);
  check('verifyCodingItems rejects a completion item whose output is wrong',
    badCodeVerdict.ok === false && /does not print its own expected output/.test(badCodeVerdict.reason), badCodeVerdict);

  const brokenAsm = { type: 'code', prompt: 'p', starterCode: 'x ____', code: 'THIS IS NOT ASM', expectedOutput: 'A' };
  const brokenVerdict = await judge.verifyCodingItem(brokenAsm);
  check('verifyCodingItems rejects code that does not assemble',
    brokenVerdict.ok === false && /does not assemble/.test(brokenVerdict.reason), brokenVerdict);

  const mixedVerdict = await judge.verifyCodingItems([
    { type: 'mc', prompt: 'q', options: ['a', 'b'], correctIndex: 0 },
    badIo,
    { type: 'io', prompt: 'good', code: IO_CODE, cases: [{ input: 'Z', output: 'Z' }] },
  ]);
  check('verifyCodingItems passes non-coding items through and drops only the bad one',
    mixedVerdict.items.length === 2 && mixedVerdict.dropped.length === 1,
    { kept: mixedVerdict.items.map(function (i) { return i.type; }), dropped: mixedVerdict.dropped.length });

  // ---- 4. the student-side visible case survives the round trip ----
  const ioItem = items.filter(function (i) { return i.gradingKind === 'io'; })[0];
  const visible = ioItem.cases.filter(function (c) { return c.visible; });
  check('io item exposes exactly one visible case to students',
    visible.length === 1 && visible[0].input === 'Z' && visible[0].output === 'Z',
    visible);
  const gradedVisible = await judge.gradeIO({ source: ioItem.code, cases: visible });
  check('the visible case alone is enough for the client-side sample judge to pass',
    gradedVisible.passed === 1 && gradedVisible.total === 1, gradedVisible);

  // ---- 5. every non-coding item is storable and scorable ----
  const mc = mapped.items.filter(function (i) { return i.type === 'multiple-choice'; })[0];
  const tf = mapped.items.filter(function (i) { return i.type === 'true-false'; })[0];
  const sa = mapped.items.filter(function (i) { return i.type === 'short-answer'; })[0];
  check('mc item has a scorable answer at correctIndex',
    mc && mc.options.length >= 2 && !!mc.options[mc.correctIndex] && mc.answer === mc.options[mc.correctIndex], mc);
  check('tf item has True/False options and a matching answer',
    tf && tf.options.join(',') === 'True,False' && tf.answer === 'True' && tf.correctIndex === 0, tf);
  check('sa item carries a keyword reference answer', sa && !!String(sa.answer).trim(), sa && sa.answer);

  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();
