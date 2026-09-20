// scripts/emu-conformance/ai-quiz-plan-spec.cjs — Node battery for the pure
// teacher quiz-plan module (api/_quiz-plan.js). No network, no DOM.
const plan = require('../../api/_quiz-plan.js');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// 1. exports
check('exports all four helpers',
  typeof plan.SYSTEM_QUIZ === 'string'
  && typeof plan.normalizePlan === 'function'
  && typeof plan.buildQuizUserPayload === 'function'
  && typeof plan.sanitizeQuizItems === 'function');

check('system prompt covers all four types',
  plan.SYSTEM_QUIZ.indexOf('"mc"') !== -1 && plan.SYSTEM_QUIZ.indexOf('"tf"') !== -1
  && plan.SYSTEM_QUIZ.indexOf('"sa"') !== -1 && plan.SYSTEM_QUIZ.indexOf('"code"') !== -1);

// 2. normalizePlan: null when nothing is requested
check('normalize null plan -> null', plan.normalizePlan(null) === null);
check('normalize all-zero types -> null', plan.normalizePlan({ total: 5, types: { mc: 0, tf: 0, sa: 0, code: 0 } }) === null);
check('normalize empty object -> null', plan.normalizePlan({}) === null);

// 3. normalizePlan: happy path + topic trimming
const n1 = plan.normalizePlan({
  total: 10,
  types: { mc: 5, tf: 2, sa: 1, code: 2 },
  topics: [{ name: '  Loops  ', count: 3 }, { name: '', count: 4 }]
});
check('normalize keeps requested counts',
  n1 && n1.total === 10 && n1.types.mc === 5 && n1.types.tf === 2 && n1.types.sa === 1 && n1.types.code === 2, n1);
check('normalize trims topic name and drops blank', n1 && n1.topics.length === 1 && n1.topics[0].name === 'Loops' && n1.topics[0].count === 3, n1 && n1.topics);

// 4. normalizePlan: type aliases (short answer + short text)
const alias = plan.normalizePlan({ total: 3, types: { 'multiple-choice': 1, 'true-false': 1, 'short-answer': 1 } });
check('normalize accepts long type aliases',
  alias && alias.types.mc === 1 && alias.types.tf === 1 && alias.types.sa === 1, alias);
const aliasText = plan.normalizePlan({ total: 2, types: { shorttext: 2 } });
check('normalize accepts short/text aliases for short answer', aliasText && aliasText.types.sa === 2, aliasText);

// 5. normalizePlan: caps and derived total
const n2 = plan.normalizePlan({ types: { mc: 99, tf: 0, code: 0 } });
check('normalize clamps per-type count to 30', n2 && n2.types.mc === 30 && n2.total === 30, n2);
const many = [];
for (let i = 0; i < 12; i++) many.push({ name: 'T' + i, count: 99 });
const n3 = plan.normalizePlan({ total: 5, types: { mc: 5 }, topics: many });
check('normalize caps topics at 8 and topic counts at 30', n3 && n3.topics.length === 8 && n3.topics.every(function (t) { return t.count === 30; }), n3 && n3.topics.length);
const n4 = plan.normalizePlan({ total: 99, types: { mc: 1 } });
check('normalize total is the sum of requested types', n4 && n4.total === 1, n4);

// 6. normalizePlan: type counts are trimmed when they exceed the total.
// Priority: coding drops first, then short answer, then true/false, so the
// reliable auto-graded types survive over-asking.
const n5 = plan.normalizePlan({ total: 4, types: { mc: 5, tf: 5, sa: 5, code: 5 } });
check('normalize trims excess (coding, then short answer, then true/false) to the requested total',
  n5 && n5.total === 4 && n5.types.mc === 4 && n5.types.tf === 0 && n5.types.sa === 0 && n5.types.code === 0, n5);
const n6 = plan.normalizePlan({ total: 17, types: { mc: 5, tf: 5, sa: 5, code: 5 } });
check('normalize trims coding first when only a little excess',
  n6 && n6.total === 17 && n6.types.mc === 5 && n6.types.tf === 5 && n6.types.sa === 5 && n6.types.code === 2, n6);
const n7 = plan.normalizePlan({ total: 12, types: { mc: 5, tf: 5, sa: 5, code: 5 } });
check('normalize trims short answer second, keeping multiple choice and true/false',
  n7 && n7.total === 12 && n7.types.mc === 5 && n7.types.tf === 5 && n7.types.sa === 2 && n7.types.code === 0, n7);

// 7. buildQuizUserPayload
const payload = plan.buildQuizUserPayload('MOV AX, 5', n1);
check('payload carries totals + per-type counts',
  payload.indexOf('EXACTLY 10') !== -1
  && payload.indexOf('Multiple choice: 5') !== -1
  && payload.indexOf('True/false: 2') !== -1
  && payload.indexOf('Short answer: 1') !== -1
  && payload.indexOf('Coding items: 2') !== -1, payload);
check('payload carries per-topic counts and the material',
  payload.indexOf('Loops: 3') !== -1 && payload.indexOf('MOV AX, 5') !== -1, payload);
const payloadEmpty = plan.buildQuizUserPayload('x', plan.normalizePlan({ total: 2, types: { mc: 2 } }));
check('payload falls back to All lessons when no topics supplied', payloadEmpty.indexOf('All lessons: 2') !== -1, payloadEmpty);

// 8. sanitizeQuizItems: drops malformed items
const dropped = plan.sanitizeQuizItems({
  questions: [
    { type: 'mc', prompt: 'Only one option', options: ['AX'], correctIndex: 0 },
    { type: 'mc', prompt: '', options: ['AX', 'BX'], correctIndex: 0 },
    { type: 'tf', prompt: 'Maybe?', answer: 'maybe' },
    { type: 'sa', prompt: 'No answer given' },
    { type: 'sa', prompt: '', answer: 'ax' },
    { type: 'code', prompt: 'Missing output', starterCode: 'MOV AX, 1\n____', code: 'MOV AX, 1\nMOV AX, 2' },
    { type: 'code', prompt: 'No blank', starterCode: 'MOV AX, 1\nMOV AX, 2', code: 'MOV AX, 1', expectedOutput: 'X' }
  ]
}, plan.normalizePlan({ total: 20, types: { mc: 5, tf: 5, sa: 5, code: 5 } }));
check('sanitize drops every malformed item', dropped.length === 0, dropped);

// 9. sanitizeQuizItems: valid items + topic stamping
const good = plan.sanitizeQuizItems([
  { type: 'mc', prompt: 'Accumulator?', options: ['AX', 'BX', 'CX', 'DX'], correctIndex: 2, topic: 'Registers' },
  { type: 'tf', prompt: 'ZF=1 means zero.', answer: true },
  { type: 'sa', prompt: 'Which register is the accumulator?', answer: 'ax, accumulator', topic: 'Registers' },
  { type: 'code', prompt: 'Print Y.', topic: 'Output', starterCode: 'MOV DL, 88\n____\nMOV AX, 4C00h\nINT 21h', code: 'MOV DL, 89\nMOV AH, 02h\nMOV AX, 4C00h\nINT 21h', expectedOutput: 'Y' }
], plan.normalizePlan({ total: 20, types: { mc: 5, tf: 5, sa: 5, code: 5 } }));
check('sanitize keeps valid mc/tf/sa/code items',
  good.length === 4 && good[0].type === 'mc' && good[1].type === 'tf' && good[2].type === 'sa' && good[3].type === 'code',
  good.map(function (q) { return q.type; }));
check('sanitize keeps mc correctIndex and options',
  good[0].correctIndex === 2 && good[0].options.length === 4, good[0]);
check('sanitize keeps tf boolean answer', good[1].answer === true, good[1]);
check('sanitize keeps the sa keyword answer', good[2].answer === 'ax, accumulator', good[2]);
check('sanitize keeps code starter/code/output', good[3].starterCode.indexOf('____') !== -1 && good[3].expectedOutput === 'Y', good[3]);
check('sanitize stamps topic and falls back to General',
  good[0].topic === 'Registers' && good[1].topic === 'General', good.map(function (q) { return q.topic; }));

// 10. sanitizeQuizItems: per-type caps
const capped = plan.sanitizeQuizItems([
  { type: 'mc', prompt: 'A1', options: ['a', 'b'], correctIndex: 0 },
  { type: 'mc', prompt: 'A2', options: ['a', 'b'], correctIndex: 0 },
  { type: 'tf', prompt: 'B1', answer: false },
  { type: 'tf', prompt: 'B2', answer: true },
  { type: 'sa', prompt: 'C1', answer: 'ax' },
  { type: 'sa', prompt: 'C2', answer: 'bx' },
  { type: 'code', prompt: 'D1', starterCode: 'org 100h\n____\nINT 21h', code: 'org 100h\nMOV AH, 02h\nINT 21h', expectedOutput: 'x' },
  { type: 'code', prompt: 'D2', starterCode: 'org 100h\n____\nINT 21h', code: 'org 100h\nMOV AH, 02h\nINT 21h', expectedOutput: 'y' }
], plan.normalizePlan({ total: 4, types: { mc: 1, tf: 1, sa: 1, code: 1 } }));
check('sanitize enforces each requested per-type cap',
  capped.length === 4
  && capped.filter(function (q) { return q.type === 'mc'; }).length === 1
  && capped.filter(function (q) { return q.type === 'tf'; }).length === 1
  && capped.filter(function (q) { return q.type === 'sa'; }).length === 1
  && capped.filter(function (q) { return q.type === 'code'; }).length === 1, capped.length);

// 11. sanitizeQuizItems: alias types + correctIndex remap when options include blanks
const aliased = plan.sanitizeQuizItems([
  { type: 'multiple-choice', prompt: 'P', options: ['', 'BX', 'CX', 'DX'], answer: 'CX' },
  { type: 'true-false', prompt: 'Q', answer: 'false' },
  { type: 'short text', prompt: 'R', correctAnswer: 'lifo' },
  { type: 'code-output', prompt: 'S', starterCode: 'org 100h\n____', code: 'org 100h\nMOV AH, 02h', expectedOutput: 'z' }
], { types: { mc: 5, tf: 5, sa: 5, code: 5 } });
check('sanitize accepts alias type names',
  aliased.length === 4 && aliased[0].type === 'mc' && aliased[1].type === 'tf' && aliased[2].type === 'sa' && aliased[3].type === 'code',
  aliased.map(function (q) { return q.type; }));
check('sanitize remaps correctIndex after compacting blank options',
  aliased[0].options.join(',') === 'BX,CX,DX' && aliased[0].correctIndex === 1, aliased[0]);
check('sanitize accepts string true/false answers', aliased[1].answer === false, aliased[1]);
check('sanitize accepts correctAnswer for short text', aliased[2].answer === 'lifo', aliased[2]);

// 12. coding style: normalizePlan carries codeMode
check('normalize defaults codeMode to completion', plan.normalizePlan({ total: 2, types: { code: 2 } }).codeMode === 'completion');
check('normalize keeps codeMode "io"', plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'io' }).codeMode === 'io');
check('normalize keeps codeMode "mixed"', plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'mixed' }).codeMode === 'mixed');
check('normalize accepts alias codeMode values',
  plan.normalizePlan({ total: 2, types: { code: 2 }, codingMode: 'testcases' }).codeMode === 'io'
  && plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'both' }).codeMode === 'mixed');
check('normalize falls back to completion for junk codeMode',
  plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'nonsense' }).codeMode === 'completion');

// 13. buildQuizUserPayload states the requested coding style
const payloadCompletion = plan.buildQuizUserPayload('x', plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'completion' }));
const payloadIo = plan.buildQuizUserPayload('x', plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'io' }));
const payloadMixed = plan.buildQuizUserPayload('x', plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'mixed' }));
check('payload asks for fill-in-the-blank when codeMode is completion',
  /every coding item must be a "code" fill-in-the-blank/i.test(payloadCompletion)
  && /Do not write any "io" items/.test(payloadCompletion), payloadCompletion.split('\n')[6]);
check('payload asks for io items when codeMode is io',
  /every coding item must be an "io"/i.test(payloadIo) && /Do not write any "code" fill-in-the-blank/.test(payloadIo), payloadIo.split('\n')[6]);
check('payload asks for a mix when codeMode is mixed',
  /split the coding items between/i.test(payloadMixed), payloadMixed.split('\n')[6]);

// 14. sanitizeQuizItems: io items
const ioPlan = plan.normalizePlan({ total: 4, types: { code: 2 }, codeMode: 'io' });
const ioGood = plan.sanitizeQuizItems([
  { type: 'io', prompt: 'Read two digits and print their sum.', code: 'MOV AH, 01h\nINT 21h', cases: [{ input: '4\n5', output: '9' }, { input: '', output: '0' }], topic: 'Arithmetic' },
  { type: 'io', prompt: 'No cases', code: 'INT 21h' },
  { type: 'io', prompt: 'No program', cases: [{ input: '', output: '1' }] },
  { type: 'io', prompt: 'Empty output case only', code: 'INT 21h', cases: [{ input: '', output: '  ' }] }
], ioPlan);
check('sanitize keeps a valid io item and drops the malformed ones',
  ioGood.length === 1 && ioGood[0].type === 'io' && ioGood[0].cases.length === 2, ioGood);
check('sanitize marks only the first io case visible',
  ioGood[0].cases[0].visible === true && ioGood[0].cases[1].visible === false,
  ioGood[0].cases.map(function (c) { return c.visible; }));
check('sanitize keeps io input/output verbatim',
  ioGood[0].cases[0].input === '4\n5' && ioGood[0].cases[0].output === '9' && ioGood[0].code.indexOf('INT 21h') !== -1, ioGood[0]);

// 15. sanitizeQuizItems: codeMode gates which coding flavour survives
const bothKinds = [
  { type: 'code', prompt: 'Fill it', starterCode: 'org 100h\n____\nINT 21h', code: 'org 100h\nMOV AH, 02h\nINT 21h', expectedOutput: 'A' },
  { type: 'io', prompt: 'Whole program', code: 'org 100h\nMOV AH, 02h\nINT 21h', cases: [{ input: '', output: 'A' }] }
];
const onlyCompletion = plan.sanitizeQuizItems(bothKinds, plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'completion' }));
const onlyIo = plan.sanitizeQuizItems(bothKinds, plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'io' }));
const mixedMode = plan.sanitizeQuizItems(bothKinds, plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'mixed' }));
check('codeMode "completion" drops io items',
  onlyCompletion.length === 1 && onlyCompletion[0].type === 'code', onlyCompletion.map(function (q) { return q.type; }));
check('codeMode "io" drops fill-in-the-blank items',
  onlyIo.length === 1 && onlyIo[0].type === 'io', onlyIo.map(function (q) { return q.type; }));
check('codeMode "mixed" keeps both',
  mixedMode.length === 2 && mixedMode.map(function (q) { return q.type; }).sort().join(',') === 'code,io',
  mixedMode.map(function (q) { return q.type; }));

// 16. coding items share one budget (code + io together)
const sharedBudget = plan.sanitizeQuizItems([
  { type: 'code', prompt: 'c1', starterCode: 'a ____ b', code: 'a 1 b', expectedOutput: '1' },
  { type: 'io', prompt: 'i1', code: 'INT 21h', cases: [{ input: '', output: '1' }] },
  { type: 'io', prompt: 'i2', code: 'INT 21h', cases: [{ input: '', output: '2' }] }
], plan.normalizePlan({ total: 2, types: { code: 2 }, codeMode: 'mixed' }));
check('sanitize caps code + io against one coding budget',
  sharedBudget.length === 2, sharedBudget.map(function (q) { return q.type; }));

// 17. sanitizeCases: standalone test-case drafting
const casesGood = plan.sanitizeCases({ cases: [{ input: '3\n4', output: '7' }, { input: '', output: '' }, { input: '0', output: '0' }] }, 5);
check('sanitizeCases drops empty outputs and keeps the rest',
  casesGood.length === 2 && casesGood[1].output === '0', casesGood);
check('sanitizeCases sets visible on the first case only',
  casesGood[0].visible === true && casesGood[1].visible === false, casesGood.map(function (c) { return c.visible; }));
check('sanitizeCases caps at the requested count',
  plan.sanitizeCases([{ output: 'a' }, { output: 'b' }, { output: 'c' }], 2).length === 2);
check('sanitizeCases accepts a bare array and alias fields',
  plan.sanitizeCases([{ stdin: '1', expectedOutput: 'ONE' }], 3)[0].output === 'ONE',
  plan.sanitizeCases([{ stdin: '1', expectedOutput: 'ONE' }], 3));

// 18. buildTestCasesUserPayload
const tcPayload = plan.buildTestCasesUserPayload('MOV AX, 2\nADD AX, 3', 'Add two numbers', 3);
check('test-case payload carries the program, context and count',
  tcPayload.indexOf('exactly 3') !== -1 && tcPayload.indexOf('Add two numbers') !== -1
  && tcPayload.indexOf('MOV AX, 2') !== -1, tcPayload);
check('test-case system prompt asks for exact traced output',
  /trace/i.test(plan.SYSTEM_TESTCASES) && /exactly what the correct program prints/i.test(plan.SYSTEM_TESTCASES));
check('quiz system prompt describes both coding flavours',
  /"io"/.test(plan.SYSTEM_QUIZ) && /FILL-IN-THE-BLANK/.test(plan.SYSTEM_QUIZ) && /WRITE-THE-WHOLE-PROGRAM/.test(plan.SYSTEM_QUIZ));

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
