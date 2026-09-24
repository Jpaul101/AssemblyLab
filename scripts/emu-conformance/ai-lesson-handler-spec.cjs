// scripts/emu-conformance/ai-lesson-handler-spec.cjs — Node battery for the
// /api/ai-lesson request handler (api/ai-lesson.js). Mirrors the judge-spec
// pattern: stubs the two sibling modules so every mode is exercised through
// the real handler, real sanitizers and real mode dispatch. No network.
//
// Guards against mode-dispatch drift: a stale or edited handler that drops the
// "quiz" branch is exactly what made the browser silently fall back to offline
// drafts, so it is asserted here.
const Module = require('module');
const path = require('path');

const API_DIR = path.join(__dirname, '..', '..', 'api');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ---- stubs injected for api/ai-lesson.js only ----
let askAIResult = '';
let askAIError = null;
const askAICalls = [];

const stubSupabase = {
  auth: {
    getUser: function () { return Promise.resolve({ data: { user: { id: 'u1' } }, error: null }); },
  },
  from: function () { return makeQuery(); },
};

function makeQuery() {
  const q = {
    select: function () { return q; },
    eq: function () { return q; },
    single: function () {
      return Promise.resolve({ data: { id: 'u1', role: 'teacher', account_status: 'active' }, error: null });
    },
  };
  return q;
}

const stubAi = {
  askAI: function (opts) {
    askAICalls.push(opts);
    if (askAIError) return Promise.reject(askAIError);
    return Promise.resolve(askAIResult);
  },
  aiConfigured: function () { return true; },
  extractJson: require(path.join(API_DIR, '_ai.js')).extractJson,
  resolveProvider: function () { return 'groq'; },
  resolveModel: function () { return 'openai/gpt-oss-120b'; },
};

const stubSupabaseMod = {
  handleOptions: function () { return false; },
  sendJson: function (res, statusCode, data) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
  },
  supabase: stubSupabase,
};

// Route ./_supabase and ./_ai to the stubs, but only for the handler under test.
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent) {
  const from = (parent && parent.filename) || '';
  if (from.indexOf('ai-lesson.js') !== -1) {
    if (request === './_supabase') return 'STUB_SUPABASE_MOD';
    if (request === './_ai') return 'STUB_AI_MOD';
  }
  return origResolve.apply(this, arguments);
};
require.cache.STUB_SUPABASE_MOD = { id: 'STUB_SUPABASE_MOD', filename: 'STUB_SUPABASE_MOD', loaded: true, exports: stubSupabaseMod };
require.cache.STUB_AI_MOD = { id: 'STUB_AI_MOD', filename: 'STUB_AI_MOD', loaded: true, exports: stubAi };

const handler = require(path.join(API_DIR, 'ai-lesson.js'));

function makeRes() {
  const res = { statusCode: 0, headers: {}, body: null };
  res.setHeader = function (k, v) { res.headers[k] = v; };
  res.end = function (chunk) {
    if (typeof chunk === 'string') {
      try { res.body = JSON.parse(chunk); } catch (e) { res.body = chunk; }
    }
  };
  return res;
}

function call(body) {
  const req = {
    method: 'POST',
    headers: { authorization: 'Bearer test-token' },
    body: body,
  };
  const res = makeRes();
  return Promise.resolve(handler(req, res)).then(function () { return res; });
}

const MATERIAL = new Array(60).join('Assembly registers and MOV instruction explained for beginners. ');

// Real, verifiable 8086 programs. The route now runs every generated coding
// item's reference answer through the emulator, so a fixture that does not
// actually print its claimed output is (correctly) dropped.
const PRINT_A_STARTER = 'MOV DL, ____\nMOV AH, 02h\nINT 21h\nMOV AX, 4C00h\nINT 21h';
const PRINT_A_CODE = 'MOV DL, 65\nMOV AH, 02h\nINT 21h\nMOV AX, 4C00h\nINT 21h';
const ECHO_CODE = 'MOV AH, 08h\nINT 21h\nMOV DL, AL\nMOV AH, 02h\nINT 21h\nMOV AX, 4C00h\nINT 21h';

(async () => {
  // ---- 1. mode:"quiz" happy path ----
  askAIResult = JSON.stringify({
    questions: [
      { type: 'mc', prompt: 'Which register is the accumulator?', options: ['AX', 'BX', 'CX', 'DX'], correctIndex: 0, topic: 'Registers' },
      { type: 'tf', prompt: 'ZF=1 means the result was zero.', answer: true, topic: 'Flags' },
      { type: 'sa', prompt: 'Which register counts loops?', answer: 'cx, counter', topic: 'Registers' },
      { type: 'code', prompt: 'Print the letter A.', starterCode: PRINT_A_STARTER, code: PRINT_A_CODE, expectedOutput: 'A', topic: 'Output' },
    ],
  });
  let res = await call({ mode: 'quiz', material: MATERIAL, plan: { total: 4, types: { mc: 1, tf: 1, sa: 1, code: 1 } } });
  check('mode:"quiz" answers 200', res.statusCode === 200, res.statusCode);
  check('mode:"quiz" reports success + mode', res.body && res.body.success === true && res.body.mode === 'quiz', res.body && { success: res.body.success, mode: res.body.mode });
  check('mode:"quiz" returns all four sanitized types',
    res.body && Array.isArray(res.body.questions) && res.body.questions.length === 4
    && res.body.questions.map(function (q) { return q.type; }).join(',') === 'mc,tf,sa,code',
    res.body && res.body.questions && res.body.questions.map(function (q) { return q.type; }));
  check('mode:"quiz" exposes the model that answered',
    res.body && res.body.provider === 'groq' && res.body.model === 'openai/gpt-oss-120b',
    res.body && { provider: res.body.provider, model: res.body.model });
  check('mode:"quiz" used the lesson namespace', askAICalls.length === 1 && askAICalls[0].ns === 'lesson', askAICalls[0] && askAICalls[0].ns);

  // ---- 2. plan validation ----
  res = await call({ mode: 'quiz', material: MATERIAL, plan: { total: 0, types: { mc: 0, tf: 0, sa: 0, code: 0 } } });
  check('empty plan is rejected with 400 and a clear message',
    res.statusCode === 400 && /at least one question type/i.test(res.body.error), { status: res.statusCode, error: res.body && res.body.error });

  // ---- 3. short material ----
  res = await call({ mode: 'quiz', material: 'too short', plan: { total: 1, types: { mc: 1 } } });
  check('short material is rejected with 400',
    res.statusCode === 400 && /too short/i.test(res.body.error), { status: res.statusCode, error: res.body && res.body.error });

  // ---- 4. unusable model reply ----
  askAIResult = 'not json at all';
  res = await call({ mode: 'quiz', material: MATERIAL, plan: { total: 2, types: { mc: 2 } } });
  check('unusable model reply yields 502',
    res.statusCode === 502 && /unusable/i.test(res.body.error), { status: res.statusCode, error: res.body && res.body.error });

  // ---- 5. provider failure surfaces as 500 ----
  askAIError = Object.assign(new Error('AI_HTTP_500: boom'), { status: 500 });
  res = await call({ mode: 'quiz', material: MATERIAL, plan: { total: 2, types: { mc: 2 } } });
  check('provider failure surfaces the status and message',
    res.statusCode === 500 && /boom/.test(res.body.error), { status: res.statusCode, error: res.body && res.body.error });
  askAIError = null;

  // ---- 6. unknown mode lists every supported mode (regression guard) ----
  askAIResult = '{"questions":[]}';
  res = await call({ mode: 'nonsense', material: MATERIAL });
  check('unknown mode is rejected with 400 listing all four modes',
    res.statusCode === 400
    && res.body.error.indexOf("'lesson'") !== -1
    && res.body.error.indexOf("'bites'") !== -1
    && res.body.error.indexOf("'questions'") !== -1
    && res.body.error.indexOf("'quiz'") !== -1,
    res.body && res.body.error);

  // ---- 7. existing modes still work (no regression) ----
  askAIResult = JSON.stringify([{ title: 'Registers', points: ['AX is the accumulator.'], code: '', explain: '' }]);
  res = await call({ mode: 'bites', material: MATERIAL });
  check('mode:"bites" still answers 200 with bites',
    res.statusCode === 200 && res.body.bites && res.body.bites.length === 1, { status: res.statusCode, bites: res.body && res.body.bites && res.body.bites.length });

  askAIResult = JSON.stringify([{ type: 'quiz', quizQuestion: 'What does MOV AX, 5 do?', options: ['Copies 5 into AX', 'Adds 5', 'Jumps'], correctIndex: 0 }]);
  res = await call({ mode: 'questions', content: MATERIAL });
  check('mode:"questions" still answers 200 with 3-option questions',
    res.statusCode === 200 && res.body.questions && res.body.questions.length === 1
    && res.body.questions[0].options.length === 3,
    { status: res.statusCode, options: res.body && res.body.questions && res.body.questions[0] && res.body.questions[0].options });

  // Auto-generated code questions must arrive as a fill-in-the-blank, never as
  // a whole instruction line the student would have to retype (that shows the
  // answer in the code tab).
  askAIResult = JSON.stringify([
    { type: 'code', codeTask: 'Write the instruction that loads 10 into BX.', codeExpected: 'MOV BX, 10' },
    { type: 'code', codeTask: 'Complete the move.', codeBlank: 'MOV __, 5', codeExpected: 'AX' },
  ]);
  res = await call({ mode: 'questions', content: MATERIAL });
  const codeQs = (res.body && res.body.questions) || [];
  check('auto-generated code questions become fill-in-the-blank',
    res.statusCode === 200 && codeQs.length === 2
    && codeQs[0].codeBlank === 'MOV __, 10' && codeQs[0].codeExpected === 'BX'
    && codeQs[1].codeBlank === 'MOV __, 5' && codeQs[1].codeExpected === 'AX',
    codeQs.map(function (q) { return { blank: q.codeBlank, answer: q.codeExpected }; }));

  // The model often sends only the missing token. Rebuild the instruction from
  // the lesson material so the student still gets a code line with a gap.
  askAIResult = JSON.stringify([{ type: 'code', codeTask: 'Replace the blank so the addition stores the result in AX.', codeExpected: 'AX' }]);
  res = await call({ mode: 'questions', content: 'MOV AX,5 loads 5 into AX. MOV BX,3 loads 3 into BX. ADD AX,BX adds BX to AX.' });
  const rebuilt = (res.body && res.body.questions) || [];
  check('a bare answer token is rebuilt from the material',
    res.statusCode === 200 && rebuilt.length === 1
    && rebuilt[0].codeBlank === 'ADD __,BX' && rebuilt[0].codeExpected === 'AX',
    rebuilt.map(function (q) { return { blank: q.codeBlank, answer: q.codeExpected }; }));

  // Prose alone must never be read as an instruction ("AX is ..." -> "__ is").
  // With no real line in the prose, the assembly example is what gets blanked.
  askAIResult = JSON.stringify([{ type: 'code', codeTask: 'Complete the instruction that loads 5 into the accumulator register.', codeExpected: 'AX' }]);
  res = await call({
    mode: 'questions',
    content: 'AX is the accumulator, used for most arithmetic and data moves. BX is the base register, often used for addressing memory.',
    code: 'MOV AX, 0005H',
  });
  const prose = (res.body && res.body.questions) || [];
  check('prose is not mistaken for a code line; the example is blanked',
    res.statusCode === 200 && prose.length === 1
    && prose[0].codeBlank === 'MOV __, 0005H' && prose[0].codeExpected === 'AX',
    prose.map(function (q) { return { blank: q.codeBlank, answer: q.codeExpected }; }));

  // ---- 8. auth gate unchanged ----
  const noAuthReq = { method: 'POST', headers: {}, body: { mode: 'quiz', material: MATERIAL, plan: { total: 1, types: { mc: 1 } } } };
  const noAuthRes = makeRes();
  await handler(noAuthReq, noAuthRes);
  check('missing bearer token is still 401',
    noAuthRes.statusCode === 401, noAuthRes.statusCode);

  // ---- 9. mode:"quiz" with codeMode "io" returns io items, not completion ----
  askAIResult = JSON.stringify({
    questions: [
      { type: 'io', prompt: 'Read one character and print it back.', code: ECHO_CODE, cases: [{ input: 'Z', output: 'Z' }, { input: 'Q', output: 'Q' }] },
      { type: 'code', prompt: 'Fill the blank.', starterCode: PRINT_A_STARTER, code: PRINT_A_CODE, expectedOutput: 'A' },
    ],
  });
  res = await call({ mode: 'quiz', material: MATERIAL, plan: { total: 2, types: { code: 2 }, codeMode: 'io' } });
  check('codeMode "io" returns only the io item',
    res.statusCode === 200 && res.body.questions.length === 1 && res.body.questions[0].type === 'io',
    res.body && res.body.questions && res.body.questions.map(function (q) { return q.type; }));
  check('io item carries its cases with one visible',
    res.body.questions[0].cases.length === 2
    && res.body.questions[0].cases[0].visible === true
    && res.body.questions[0].cases[0].output === 'Z',
    res.body && res.body.questions[0] && res.body.questions[0].cases);

  // ---- 10. mode:"quiz" with codeMode "completion" returns only code items ----
  askAIResult = JSON.stringify({
    questions: [
      { type: 'io', prompt: 'Whole program.', code: ECHO_CODE, cases: [{ input: 'Z', output: 'Z' }] },
      { type: 'code', prompt: 'Fill the blank.', starterCode: PRINT_A_STARTER, code: PRINT_A_CODE, expectedOutput: 'A' },
    ],
  });
  res = await call({ mode: 'quiz', material: MATERIAL, plan: { total: 2, types: { code: 2 }, codeMode: 'completion' } });
  check('codeMode "completion" returns only the fill-in-the-blank item',
    res.statusCode === 200 && res.body.questions.length === 1 && res.body.questions[0].type === 'code',
    res.body && res.body.questions && res.body.questions.map(function (q) { return q.type; }));

  // ---- 10b. the safety net: an unpassable coding item is dropped ----
  askAIResult = JSON.stringify({
    questions: [
      { type: 'mc', prompt: 'Which register is the accumulator?', options: ['AX', 'BX', 'CX', 'DX'], correctIndex: 0 },
      { type: 'code', prompt: 'Claims Y but prints A.', starterCode: PRINT_A_STARTER, code: PRINT_A_CODE, expectedOutput: 'Y' },
      { type: 'io', prompt: 'Claims wrong output.', code: ECHO_CODE, cases: [{ input: 'Z', output: 'NOT-Z' }] },
    ],
  });
  res = await call({ mode: 'quiz', material: MATERIAL, plan: { total: 3, types: { mc: 1, code: 2 }, codeMode: 'mixed' } });
  check('items whose reference answer fails are dropped, the good one survives',
    res.statusCode === 200 && res.body.questions.length === 1 && res.body.questions[0].type === 'mc',
    res.body && { types: res.body.questions && res.body.questions.map(function (q) { return q.type; }), dropped: res.body.droppedUnverified });
  check('the response reports how many items were dropped',
    res.body.droppedUnverified === 2, res.body && res.body.droppedUnverified);

  askAIResult = JSON.stringify({
    questions: [{ type: 'code', prompt: 'Only a broken one.', starterCode: PRINT_A_STARTER, code: PRINT_A_CODE, expectedOutput: 'Z' }],
  });
  res = await call({ mode: 'quiz', material: MATERIAL, plan: { total: 1, types: { code: 1 }, codeMode: 'completion' } });
  check('a quiz of only unpassable coding items is a 502, not a broken question',
    res.statusCode === 502 && /reference answers did not work/i.test(res.body.error), { status: res.statusCode, error: res.body && res.body.error });

  // ---- 11. mode:"testcases" ----
  askAIResult = JSON.stringify({ cases: [{ input: 'Z', output: 'Z' }, { input: 'Q', output: 'Q' }] });
  const callsBefore = askAICalls.length;
  res = await call({ mode: 'testcases', code: ECHO_CODE, context: 'Read a character and print it back' });
  const tcCall = askAICalls[askAICalls.length - 1];
  check('mode:"testcases" answers 200 with cases',
    res.statusCode === 200 && res.body.mode === 'testcases' && res.body.cases.length === 2,
    res.body && { status: res.statusCode, mode: res.body && res.body.mode, cases: res.body && res.body.cases });
  check('mode:"testcases" returns a bare array, not questions',
    !res.body.questions && Array.isArray(res.body.cases));
  check('testcases made exactly one call, on the lesson namespace at low temperature',
    askAICalls.length === callsBefore + 1 && tcCall.ns === 'lesson' && tcCall.temperature < 0.4,
    { ns: tcCall.ns, temperature: tcCall.temperature });
  check('test-case payload includes the program and the context',
    tcCall.user.indexOf('MOV AH, 08h') !== -1 && tcCall.user.indexOf('Read a character') !== -1, tcCall.user);

  // ---- 11b. cases the reference program does not satisfy are filtered out ----
  askAIResult = JSON.stringify({ cases: [{ input: 'Z', output: 'Z' }, { input: 'Q', output: 'WRONG' }] });
  res = await call({ mode: 'testcases', code: ECHO_CODE });
  check('only the case the program actually passes is returned',
    res.statusCode === 200 && res.body.cases.length === 1 && res.body.cases[0].input === 'Z',
    res.body && { cases: res.body.cases, dropped: res.body.droppedCases });
  check('the response reports how many cases were dropped',
    res.body.droppedCases === 1, res.body && res.body.droppedCases);

  askAIResult = JSON.stringify({ cases: [{ input: 'Z', output: 'NOPE' }] });
  res = await call({ mode: 'testcases', code: ECHO_CODE });
  check('test cases that all mismatch are a 502, not a broken question',
    res.statusCode === 502 && /did not match what your program actually prints/i.test(res.body.error),
    { status: res.statusCode, error: res.body && res.body.error });

  res = await call({ mode: 'testcases', code: '', context: '' });
  check('mode:"testcases" without a program is 400',
    res.statusCode === 400 && /correct program first/i.test(res.body.error), { status: res.statusCode, error: res.body && res.body.error });

  askAIResult = '{"cases":[{"input":"","output":""}]}';
  res = await call({ mode: 'testcases', code: ECHO_CODE });
  check('mode:"testcases" with no usable case is 502',
    res.statusCode === 502 && /no usable test cases/i.test(res.body.error), { status: res.statusCode, error: res.body && res.body.error });

  askAIResult = 'boom not json';
  res = await call({ mode: 'testcases', code: ECHO_CODE });
  check('mode:"testcases" with an unparsable reply is 502',
    res.statusCode === 502, res.statusCode);

  // ---- 12. unknown mode now lists testcases too ----
  res = await call({ mode: 'nonsense', material: MATERIAL });
  check('unknown mode lists testcases as well',
    res.statusCode === 400 && res.body.error.indexOf("'testcases'") !== -1, res.body && res.body.error);

  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();
