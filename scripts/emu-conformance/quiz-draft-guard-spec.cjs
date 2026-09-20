// scripts/emu-conformance/quiz-draft-guard-spec.cjs — Node battery for the quiz
// builder's unsaved-work protection:
//
//   1. builderItemFromStored round trip — re-editing a saved quiz must not drop
//      the auto-grading payload (gradingKind / cases / expectedOutput / ...).
//      Regression: the old mapping rebuilt each item from a fixed field list and
//      silently stripped them, so a reloaded code question lost its grading.
//   2. The draft / dirty / leave-guard block inside teacherQuiz-create.html,
//      extracted from the real source by marker and evaluated with DOM stubs.
//
// No browser: the inline block only needs document/localStorage/renderQuestionsList.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'public', 'teacherQuiz-create.html');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Stored -> builder round trip keeps every grading field
// ─────────────────────────────────────────────────────────────────────────────
// Load the real hook. window/document/URLSearchParams are stubbed because the
// module only wires up its DOM work inside initializeForProfessor (never called).
const modSandbox = { console, Object, String, Number, Array, JSON, Math, Date, URLSearchParams, setTimeout, clearTimeout };
modSandbox.window = modSandbox;
modSandbox.document = { getElementById: function () { return null; }, querySelector: function () { return null; }, addEventListener: function () {} };
modSandbox.localStorage = { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} };
modSandbox.sessionStorage = modSandbox.localStorage;
modSandbox.globalThis = modSandbox;
vm.createContext(modSandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'js', 'teacher-quiz-create.js'), 'utf8'), modSandbox, { filename: 'teacher-quiz-create.js' });
const fromStored = modSandbox.window.__quizCreateInternals.builderItemFromStored;
check('teacher-quiz-create.js exposes builderItemFromStored for testing', typeof fromStored === 'function');

// A stored item exactly as normalizeQuestionsForSave writes it.
const storedIo = {
  id: 'q1', type: 'code-output', prompt: 'Read a character and print it back.',
  points: 2, code: 'MOV AH, 08h\nINT 21h\nMOV DL, AL\nMOV AH, 02h\nINT 21h',
  starterCode: '', gradingKind: 'io', gradingMode: 'io',
  cases: [{ id: 'c1', input: 'Z', output: 'Z', visible: true }, { id: 'c2', input: 'Q', output: 'Q', visible: false }],
  answer: 'auto: 2 cases', backend: '8086', gradingRule: { mode: 'code-io', passThreshold: 100 },
};
const storedCompletion = {
  id: 'q2', type: 'code-output', prompt: 'Print the letter A.',
  points: 2, code: 'MOV DL, 65\nMOV AH, 02h\nINT 21h',
  starterCode: 'MOV DL, ____\nMOV AH, 02h\nINT 21h', gradingKind: 'completion', gradingMode: 'completion',
  expectedCode: 'MOV DL, 65\nMOV AH, 02h\nINT 21h', expectedOutput: 'A', sampleInput: '', sampleOutput: 'A',
  answer: 'auto: completion', backend: '8086', gradingRule: { mode: 'code-completion', passThreshold: 100 },
};

const backIo = fromStored(storedIo, 0);
check('io item keeps gradingKind + cases through the load mapping',
  backIo.gradingKind === 'io' && backIo.cases.length === 2
  && backIo.cases[0].input === 'Z' && backIo.cases[0].output === 'Z' && backIo.cases[0].visible === true
  && backIo.cases[1].visible === false,
  { gradingKind: backIo.gradingKind, cases: backIo.cases });
check('io item keeps backend and the code-io grading rule',
  backIo.backend === '8086' && backIo.gradingRule.mode === 'code-io' && backIo.gradingMode === 'io',
  { backend: backIo.backend, gradingRule: backIo.gradingRule, gradingMode: backIo.gradingMode });

const backCompletion = fromStored(storedCompletion, 1);
check('completion item keeps expectedOutput/expectedCode/sampleInput',
  backCompletion.gradingKind === 'completion' && backCompletion.expectedOutput === 'A'
  && backCompletion.expectedCode === storedCompletion.code && backCompletion.sampleInput === ''
  && backCompletion.gradingRule.mode === 'code-completion',
  { gradingKind: backCompletion.gradingKind, expectedOutput: backCompletion.expectedOutput, rule: backCompletion.gradingRule });
check('completion item keeps its starter blank distinct from the reference',
  backCompletion.starterCode.indexOf('____') !== -1 && backCompletion.code.indexOf('____') === -1,
  { starterCode: backCompletion.starterCode, code: backCompletion.code });

// MC / TF / SA still behave as before.
const backMc = fromStored({ id: 'q3', type: 'multiple-choice', prompt: 'Accumulator?', points: 1, options: ['AX', 'BX', 'CX', 'DX'], correctIndex: 2, correctAnswer: 'CX', gradingRule: { mode: 'exact', passThreshold: 100 } }, 2);
check('multiple-choice keeps options, correctIndex and answer',
  backMc.options.length === 4 && backMc.correctIndex === 2 && backMc.answer === 'CX' && backMc.gradingMode === 'exact',
  { options: backMc.options, correctIndex: backMc.correctIndex, answer: backMc.answer });
const backTf = fromStored({ id: 'q4', type: 'true-false', prompt: 'ZF=1 means zero.', points: 1, options: ['True', 'False'], answer: 'False', correctIndex: 1 }, 3);
check('true/false keeps its two options and answer', backTf.options.join(',') === 'True,False' && backTf.answer === 'False', backTf.answer);
const backSa = fromStored({ id: 'q5', type: 'short-answer', prompt: 'Which register counts?', points: 1, correctAnswer: 'cx, counter' }, 4);
check('short-answer keeps its keyword reference answer', backSa.answer === 'cx, counter', backSa.answer);
check('missing id/type/prompt fall back safely',
  (function () { var f = fromStored({}, 6); return f.id === 'q7' && f.type === 'short-answer' && f.prompt === '' && f.points === 1; })());

// ─────────────────────────────────────────────────────────────────────────────
// 2. Draft persistence + dirty guard (real inline block, DOM stubbed)
// ─────────────────────────────────────────────────────────────────────────────
const html = fs.readFileSync(PAGE, 'utf8');
const START = '// \u2500\u2500 Unsaved quiz draft';
const END = 'function mountCodeMirrors()';
const s = html.indexOf(START);
const e = html.indexOf(END, s);
if (s === -1 || e === -1) { console.log('FAIL  could not locate the draft block in teacherQuiz-create.html'); failures++; }
const block = html.slice(s, e);
check('draft block extracted from the page', block.length > 500 && block.indexOf('QUIZ_DRAFT_KEY') !== -1, block.length);

function makeSandbox(search) {
  const store = {};
  const els = {};
  function el(id) {
    if (!els[id]) els[id] = { id: id, value: '', hidden: true, textContent: '', addEventListener: function () {}, classList: { contains: function () { return false; }, add: function () {}, remove: function () {} } };
    return els[id];
  }
  el('quizTitleInput').value = 'Untitled Quiz';
  const listeners = {};
  const sb = {
    console, Object, String, Number, Array, JSON, Math, Date, RegExp,
    URLSearchParams, setTimeout, clearTimeout,
    localStorage: {
      getItem: function (k) { return k in store ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; },
    },
    document: {
      getElementById: el,
      addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      querySelector: function () { return null; },
    },
    openQuizDialog: function (opts) { sb.__lastDialog = opts; return true; },
    renderQuestionsList: function () { sb.__renderCalls = (sb.__renderCalls || 0) + 1; },
    location: { search: search || '', href: '' },
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.__store = store;
  sb.__els = els;
  sb.__listeners = listeners;
  sb.addEventListener = function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); };
  sb.removeEventListener = function () {};
  // The shared confirm modal starts closed, i.e. it carries the "hidden" class.
  // (Returning false here would mean "a dialog is already open", and the link
  // guard would correctly refuse to stack a second one.)
  sb.__modalHidden = true;
  // `createdQuestions` is a closure const in the page; expose one per sandbox.
  sb.__questions = [];
  vm.createContext(sb);
  vm.runInContext(
    'var createdQuestions = __questions;\n'
    + 'var quizConfirmModal = { classList: { contains: function (c) { return c === \'hidden\' ? __modalHidden : false; } } };\n'
    + block,
    sb, { filename: 'quiz-draft-block.js' }
  );
  return sb;
}

const fresh = makeSandbox('');
const KEY = 'teacherQuizDraft:v1:new';
check('an empty builder is not dirty',
  fresh.isQuizDirty() === false, { baseline: fresh.__quizMarkBaseline && 'set' });

// Add an item the way renderQuestionsList would, then snapshot.
fresh.__questions.push({ id: 'q1', type: 'multiple-choice', prompt: 'A?', points: 1, options: ['a', 'b'], correctIndex: 0, answer: 'a' });
fresh.writeQuizDraftNow();
check('adding an item marks the builder dirty', fresh.isQuizDirty() === true);
check('the draft is written under the quiz-scoped key',
  typeof fresh.__store[KEY] === 'string' && JSON.parse(fresh.__store[KEY]).questions.length === 1,
  Object.keys(fresh.__store));
check('the draft carries the title and a timestamp',
  JSON.parse(fresh.__store[KEY]).title === 'Untitled Quiz' && !!JSON.parse(fresh.__store[KEY]).at);

// A reload in the same "browser" (shared storage) must bring the item back.
const reloadStore = {};
Object.assign(reloadStore, fresh.__store);
const reloaded = makeSandbox('');
Object.assign(reloaded.__store, reloadStore);
const restored = reloaded.restoreQuizDraft();
check('a reload restores the unsaved item', restored === true && reloaded.__questions.length === 1, reloaded.__questions.length);
check('restoring flags the draft so the edit-mode database load cannot clobber it',
  reloaded.window.__quizDraftRestored === true);
check('restoring re-renders the list and shows a note',
  reloaded.__renderCalls === 1 && reloaded.__els.quizDraftRestoreNote.hidden === false
  && /Restored 1 unsaved item/.test(reloaded.__els.quizDraftRestoreNote.textContent),
  { calls: reloaded.__renderCalls, note: reloaded.__els.quizDraftRestoreNote.textContent });
check('restored items still count as unsaved work',
  reloaded.isQuizDirty() === true);
check('the restored title comes back too',
  reloaded.__els.quizTitleInput.value === 'Untitled Quiz', reloaded.__els.quizTitleInput.value);

// A fresh generation replaces the list and must NOT be clobbered by the draft.
const genStore = {};
Object.assign(genStore, fresh.__store);
const generated = makeSandbox('');
Object.assign(generated.__store, genStore);
generated.__questions.length = 0;
vm.runInContext('quizFreshGeneration = true;', generated);
const genRestored = generated.restoreQuizDraft();
check('a fresh generation is not overwritten by an older draft',
  genRestored === false && generated.__questions.length === 0, generated.__questions.length);
check('a fresh generation rewrites the draft with its own items',
  JSON.parse(generated.__store[KEY]).questions.length === 0, JSON.parse(generated.__store[KEY]).questions);

// Expiry: a draft older than 12h is discarded.
const staleStore = {};
staleStore[KEY] = JSON.stringify({ at: Date.now() - (13 * 60 * 60 * 1000), title: 'Old', questions: [{ id: 'q9', type: 'short-answer', prompt: 'old', points: 1 }] });
const stale = makeSandbox('');
Object.assign(stale.__store, staleStore);
const staleRestored = stale.restoreQuizDraft();
check('an expired draft is discarded, not restored',
  staleRestored === false && stale.__questions.length === 0 && !(KEY in stale.__store),
  { restored: staleRestored, n: stale.__questions.length, stillStored: KEY in stale.__store });

// Corrupt draft must not throw.
const corrupt = makeSandbox('');
corrupt.__store[KEY] = '{not json';
let corruptThrew = false;
try { corrupt.restoreQuizDraft(); } catch (err) { corruptThrew = true; }
check('a corrupt draft is ignored without throwing', corruptThrew === false);

// clearQuizDraft (called after a successful save) removes it.
fresh.clearQuizDraft();
check('clearing the draft removes the stored copy', !(KEY in fresh.__store));

// Guard hookup: the page registers beforeunload + a capture-phase link guard.
const guard = makeSandbox('');
check('the leave guard registers a beforeunload handler',
  (guard.__listeners.beforeunload || []).length === 1, Object.keys(guard.__listeners));
check('the leave guard registers a capture-phase click handler',
  (guard.__listeners.click || []).length === 1, Object.keys(guard.__listeners));

// beforeunload only prompts when there is unsaved work.
function fireBeforeUnload(sb) {
  const ev = { prevented: false, returnValue: '', preventDefault: function () { this.prevented = true; } };
  (sb.__listeners.beforeunload || []).forEach(function (fn) { fn(ev); });
  return ev;
}
const clean = makeSandbox('');
check('beforeunload with no changes does not prompt',
  fireBeforeUnload(clean).prevented === false);
guard.__questions.push({ id: 'q1', type: 'multiple-choice', prompt: 'A?', points: 1, options: ['a', 'b'], correctIndex: 0, answer: 'a' });
check('beforeunload with unsaved work prompts and persists the draft',
  fireBeforeUnload(guard).prevented === true && typeof guard.__store[KEY] === 'string');

// Navigation flag suppresses the prompt during an intentional redirect.
guard.window.__quizNavigatingAway = true;
check('an intentional navigation is not blocked by the guard',
  fireBeforeUnload(guard).prevented === false);
guard.window.__quizNavigatingAway = false;

// The in-page link guard: dirty + internal link => confirm dialog, not navigation.
function clickLink(sb, href) {
  const anchor = {
    getAttribute: function () { return href; },
    target: '', closest: null,
  };
  const ev = {
    prevented: false, stopped: false, button: 0,
    defaultPrevented: false, target: anchor,
    preventDefault: function () { this.prevented = true; },
    stopPropagation: function () { this.stopped = true; },
  };
  ev.target.closest = function () { return anchor; };
  (sb.__listeners.click || []).forEach(function (fn) { fn(ev); });
  return ev;
}
const navEv = clickLink(guard, 'teacherQuiz.html');
check('leaving via a link with unsaved work asks first',
  navEv.prevented === true && guard.__lastDialog && guard.__lastDialog.mode === 'confirm'
  && /unsaved/i.test(guard.__lastDialog.title), guard.__lastDialog && guard.__lastDialog.title);
check('the confirm dialog is destructive and counts the items',
  guard.__lastDialog.danger === true && /1 unsaved item/.test(guard.__lastDialog.body),
  guard.__lastDialog && guard.__lastDialog.body);
check('confirming the dialog navigates and clears the draft',
  (function () {
    guard.__lastDialog.onConfirm();
    return guard.location.href === 'teacherQuiz.html' && guard.quizNavigatingAway === true && !(KEY in guard.__store);
  })(), { href: guard.location.href, navigating: guard.quizNavigatingAway, draftLeft: KEY in guard.__store });
const cleanNav = clickLink(clean, 'teacherQuiz.html');
check('a clean builder navigates without a dialog', cleanNav.prevented === false);
const hashNav = clickLink(guard, '#');
check('hash-only links are ignored', hashNav.prevented === false);

// While a dialog is open the navigation is blocked, so the teacher finishes
// with the dialog instead of navigating out from under it.
const modalOpen = makeSandbox('');
modalOpen.__questions.push({ id: 'q1', type: 'multiple-choice', prompt: 'A?', points: 1, options: ['a', 'b'], correctIndex: 0, answer: 'a' });
modalOpen.__modalHidden = false;
const modalNav = clickLink(modalOpen, 'teacherQuiz.html');
check('a link is blocked while a dialog is already open',
  modalNav.prevented === true && modalOpen.__lastDialog === undefined,
  { prevented: modalNav.prevented, dialog: !!modalOpen.__lastDialog });

// Modifier-clicks (new tab) must never be hijacked.
guard.quizNavigatingAway = false;
function clickWithModifiers() {
  const anchor = { getAttribute: function () { return 'teacherQuiz.html'; }, target: '' };
  const ev = {
    prevented: false, button: 0, defaultPrevented: false, ctrlKey: true,
    target: { closest: function () { return anchor; } },
    preventDefault: function () { this.prevented = true; }, stopPropagation: function () {},
  };
  (guard.__listeners.click || []).forEach(function (fn) { fn(ev); });
  return ev;
}
check('ctrl/cmd-click (open in new tab) is not intercepted', clickWithModifiers().prevented === false);

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
