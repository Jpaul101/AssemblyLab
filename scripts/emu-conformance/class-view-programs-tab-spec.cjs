// scripts/emu-conformance/class-view-programs-tab-spec.cjs — the sample-programs
// list must be a tab beside Lessons/Quizzes, not a panel stacked under the list.
//
// Why this exists: sample programs used to render into their own card below the
// whole tabbed manager, so they sat outside the tab bar that organised the rest
// of the class (and the search box above it still claimed to search only
// "lessons and quizzes"). Moving them into a Programs tab means the tab
// switching, the count badge and the search filter all have to know about them,
// which is exactly the kind of wiring that silently rots.
//
// Node only, no browser: asserts the real markup, then runs the page's own
// inline tab script against a DOM stub built from that markup.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'public', 'student-class-view.html');
const html = fs.readFileSync(PAGE, 'utf8');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ── 1. Markup ─────────────────────────────────────────────────────────────
const tabBar = html.slice(html.indexOf('<div class="tab-bar"'), html.indexOf('</div>\n        <div class="tab-panels"'));
const tabOrder = (html.match(/data-filter="(\w+)"/g) || []).map((m) => m.replace(/.*"(\w+)"/, '$1'));
check('the tab bar lists All, Lessons, Quizzes, Programs in order',
  tabOrder.join(',') === 'all,lesson,quiz,program', tabOrder);
check('the Programs tab sits directly beside Quizzes',
  /data-filter="quiz"[\s\S]{0,400}?data-filter="program"/.test(tabBar), tabOrder.join(','));
check('the Programs tab is a real tab button with a count badge',
  /<button class="tab-btn"[^>]*data-filter="program"[^>]*>Programs <span class="tab-count" id="tabCountPrograms">/.test(html));
check('the Programs tab is not selected by default',
  /<button[^>]*data-filter="program"[^>]*>/.test(html)
  && !/aria-selected="true"[^>]*data-filter="program"/.test(html)
  && !/data-filter="program"[^>]*aria-selected="true"/.test(html)
  && /aria-selected="true"[^>]*data-filter="all"/.test(html));

// The programs list must live INSIDE the tabbed card, as a hidden panel.
const cardStart = html.indexOf('<section class="tabbed-manager-card"');
const cardEnd = html.indexOf('</section>', html.indexOf('id="classPrograms"'));
const card = html.slice(cardStart, cardEnd);
check('#classPrograms is inside the tabbed manager card', card.indexOf('id="classPrograms"') !== -1);
check('#classPrograms sits in its own tab panel',
  /<div class="tab-panel"[^>]*data-panel="programs"[^>]*>\s*<div id="classPrograms"/.test(card),
  (card.match(/<div class="tab-panel"[^>]*>/) || []).join(' '));
check('the programs panel is hidden on load while the work panel is shown',
  /data-panel="programs"[^>]*style="display:none;"/.test(card) && /data-panel="work"[^>]*style="display:block;"/.test(card));

// The old stacked panel must be gone, markup and dead styles alike.
check('the bottom "Sample programs" section is removed',
  html.indexOf('class="programs-panel"') === -1 && html.indexOf('Sample programs</h2>') === -1);
check('the dead .programs-panel / .programs-title styles are removed',
  html.indexOf('.programs-panel') === -1 && html.indexOf('.programs-title') === -1);

check('the search box now names programs too',
  /placeholder="Search lessons, quizzes and programs"/.test(html));
check('program card styling is retained',
  html.indexOf('.program-card-full {') !== -1 && html.indexOf('.program-preview pre {') !== -1);
check('the class view script still targets #classPrograms',
  fs.readFileSync(path.join(ROOT, 'public', 'js', 'student-class-view.js'), 'utf8').indexOf("el('classPrograms')") !== -1);

// ── 2. Behaviour: run the page's own inline tab script ─────────────────────
// Minimal element model: enough for the selectors the inline script uses.
function makeEl(tag, opts) {
  const o = opts || {};
  const el = {
    tagName: String(tag).toUpperCase(),
    id: o.id || '',
    className: o.className || '',
    attrs: o.attrs || {},
    style: {},
    dataset: {},
    innerHTML: '',
    children: [],
    parent: null,
    _text: '',
    _listeners: {},
    classList: {
      add: (c) => { if (!el.className.split(/\s+/).includes(c)) el.className = (el.className + ' ' + c).trim(); },
      remove: (c) => { el.className = el.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
      contains: (c) => el.className.split(/\s+/).includes(c),
      toggle(c, on) { if (on === undefined) on = !this.contains(c); if (on) this.add(c); else this.remove(c); return on; },
    },
    getAttribute(k) { return this.attrs[k] !== undefined ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
    dispatch(t) { (this._listeners[t] || []).slice().forEach((fn) => fn({ preventDefault() {}, target: this })); },
    click() { this.dispatch('click'); },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    get textContent() {
      return this._text + this.children.map((c) => c.textContent).join(' ');
    },
    set textContent(v) { this._text = String(v); this.children = []; },
  };
  // Selector support: '.class', '[attr]', '[attr="value"]' and combinations.
  el.matches = function (sel) {
    const cls = (sel.match(/\.([\w-]+)/g) || []).map((s) => s.slice(1));
    const attrs = (sel.match(/\[([\w-]+)(?:="([^"]*)")?\]/g) || []);
    if (!cls.every((c) => el.classList.contains(c))) return false;
    return attrs.every((a) => {
      const m = a.match(/\[([\w-]+)(?:="([^"]*)")?\]/);
      if (el.getAttribute(m[1]) === null) return false;
      return m[2] === undefined || el.getAttribute(m[1]) === m[2];
    });
  };
  el.querySelectorAll = function (sel) {
    const out = [];
    (function walk(n) {
      n.children.forEach((c) => { if (c.matches(sel)) out.push(c); walk(c); });
    })(el);
    return out;
  };
  el.querySelector = function (sel) { return el.querySelectorAll(sel)[0] || null; };
  return el;
}

function findById(node, id) {
  if (node.id === id) return node;
  for (const c of node.children) { const hit = findById(c, id); if (hit) return hit; }
  return null;
}

function buildDom() {
  const root = makeEl('body');
  const workList = makeEl('div', { id: 'classWorkList', className: 'myclass-work' });
  const programs = makeEl('div', { id: 'classPrograms', className: 'myclass-work' });
  const workPanel = makeEl('div', { className: 'tab-panel', attrs: { 'data-panel': 'work' } });
  const programsPanel = makeEl('div', { className: 'tab-panel', attrs: { 'data-panel': 'programs' } });
  const search = makeEl('input', { id: 'classWorkSearchInput' });
  const tabBar = makeEl('div', { className: 'tab-bar' });

  const tabs = {};
  ['all', 'lesson', 'quiz', 'program'].forEach((f) => {
    const t = makeEl('button', { className: 'tab-btn' + (f === 'all' ? ' is-active' : ''), attrs: { 'data-filter': f } });
    tabs[f] = t;
    tabBar.appendChild(t);
  });
  ['All', 'Lessons', 'Quizzes', 'Programs'].forEach((label, i) => {
    const span = makeEl('span', { id: 'tabCount' + ['All', 'Lessons', 'Quizzes', 'Programs'][i], className: 'tab-count' });
    span.textContent = '0';
    tabBar.children[i].appendChild(span);
  });

  workPanel.appendChild(workList);
  programsPanel.appendChild(programs);
  const panels = makeEl('div', { className: 'tab-panels' });
  panels.appendChild(workPanel);
  panels.appendChild(programsPanel);
  const cardEl = makeEl('section', { className: 'tabbed-manager-card' });
  cardEl.appendChild(tabBar);
  cardEl.appendChild(panels);
  root.appendChild(search);
  root.appendChild(cardEl);

  // One lesson + two quizzes, as the class in the report shows.
  [['lesson', 'Untitled Topic'], ['quiz', 'Untitled Quiz'], ['quiz', 'Untitled Quiz 2']].forEach(([kind, title]) => {
    const row = makeEl('div', { className: 'work-row' });
    const sr = makeEl('span', { className: 'sr-only' });
    sr.textContent = kind;
    const strong = makeEl('strong');
    strong.textContent = title;
    row.appendChild(sr);
    row.appendChild(strong);
    workList.appendChild(row);
  });
  const program = makeEl('div', { className: 'program-card-full' });
  const ptitle = makeEl('strong');
  ptitle.textContent = 'Binary convert';
  program.appendChild(ptitle);
  programs.appendChild(program);

  return { root, search, workList, programs, workPanel, programsPanel, tabs };
}

function runScript(dom) {
  // Extract the page's trailing inline module (the tab filter) and run it.
  const scripts = html.match(/<script>[\s\S]*?<\/script>/g) || [];
  const inline = scripts[scripts.length - 1].replace(/^<script>/, '').replace(/<\/script>$/, '');

  const observers = [];
  const observedTargets = [];
  function MutationObserverStub(cb) {
    this.cb = cb;
    observers.push(cb);
    this.observe = function (target) { observedTargets.push(target && target.id); };
  }

  const sandbox = {
    console,
    document: {
      getElementById: (id) => findById(dom.root, id),
      querySelector: (sel) => dom.root.querySelector(sel),
      querySelectorAll: (sel) => dom.root.querySelectorAll(sel),
    },
    MutationObserver: MutationObserverStub,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(inline, sandbox, { filename: 'student-class-view-inline.js' });
  return { observers, observedTargets };
}

const dom = buildDom();
const { observers, observedTargets } = runScript(dom);
dom.observedTargets = observedTargets;

const count = (id) => {
  const n = findById(dom.root, id);
  return n ? n.textContent : '?';
};
const visible = (el) => el.style.display !== 'none';

check('counts start from the rendered rows: All 3 = 1 lesson + 2 quizzes, Programs 1',
  count('tabCountAll') === '3' && count('tabCountLessons') === '1' && count('tabCountQuizzes') === '2' && count('tabCountPrograms') === '1',
  [count('tabCountAll'), count('tabCountLessons'), count('tabCountQuizzes'), count('tabCountPrograms')].join('/'));
check('the work panel is the visible one on load', visible(dom.workPanel) && !visible(dom.programsPanel));

// Clicking Programs swaps the panels instead of stacking a second list.
dom.tabs.program.click();
check('clicking Programs shows the programs panel', visible(dom.programsPanel) && !visible(dom.workPanel),
  'work=' + dom.workPanel.style.display + ' programs=' + dom.programsPanel.style.display);
check('clicking Programs marks that tab active and clears the others',
  dom.tabs.program.classList.contains('is-active') && !dom.tabs.all.classList.contains('is-active')
  && dom.tabs.program.getAttribute('aria-selected') === 'true' && dom.tabs.all.getAttribute('aria-selected') === 'false');
check('lesson and quiz rows are hidden while Programs is open',
  dom.workList.querySelectorAll('.work-row').every((r) => r.style.display === 'none'));

// Search must reach program cards, not just the lessons/quizzes list.
dom.search.value = 'binary';
dom.search.dispatch('input');
check('search matches a program card while Programs is open',
  dom.programs.querySelectorAll('.program-card-full')[0].style.display === '',
  dom.programs.querySelectorAll('.program-card-full')[0].style.display);
dom.search.value = 'nonexistent-xyz';
dom.search.dispatch('input');
check('search hides non-matching program cards',
  dom.programs.querySelectorAll('.program-card-full')[0].style.display === 'none');
dom.search.value = '';
dom.search.dispatch('input');

// Back to All: the work list returns, programs panel hides again.
dom.tabs.all.click();
check('clicking All restores the class work list', visible(dom.workPanel) && !visible(dom.programsPanel));
check('All keeps meaning lessons + quizzes, not programs',
  count('tabCountAll') === '3' && count('tabCountPrograms') === '1', count('tabCountAll') + '/' + count('tabCountPrograms'));
check('lesson and quiz rows are visible again under All',
  dom.workList.querySelectorAll('.work-row').every((r) => r.style.display === ''));

// Lessons tab still filters by kind.
dom.tabs.lesson.click();
const rows = dom.workList.querySelectorAll('.work-row');
check('Lessons filters the list to lesson rows only',
  rows.filter((r) => r.style.display !== 'none').length === 1 && rows[0].textContent.indexOf('lesson') !== -1,
  rows.map((r) => (r.style.display === 'none' ? '-' : 'v')).join(''));

// A program added after load must update the badge, so the observer has to watch
// the programs list too (one observer, both lists).
check('the programs list is observed alongside the work list', dom.observedTargets.indexOf('classPrograms') !== -1,
  dom.observedTargets);
const late = makeEl('div', { className: 'program-card-full' });
const lateStrong = makeEl('strong');
lateStrong.textContent = 'Fibonacci';
late.appendChild(lateStrong);
dom.programs.appendChild(late);
observers.forEach((cb) => cb());
check('a program rendered after load bumps the Programs count', count('tabCountPrograms') === '2', count('tabCountPrograms'));
check('the class work counts are unaffected by a new program',
  count('tabCountAll') === '3' && count('tabCountLessons') === '1' && count('tabCountQuizzes') === '2');

// ── 3. Empty state ────────────────────────────────────────────────────────
// The Programs tab badge already reads "Programs 0", so an empty panel must
// render nothing rather than a placeholder line restating the count.
const VIEW_SCRIPT = fs.readFileSync(path.join(ROOT, 'public', 'js', 'student-class-view.js'), 'utf8');
check('the class view script no longer hard-codes a programs placeholder',
  VIEW_SCRIPT.indexOf('No sample programs yet.') === -1);

// Drive the real script's init() and inspect what it puts in the panel.
async function runClassView(data, classId) {
  const root = makeEl('body');
  ['leaveClassCancelBtn', 'leaveClassConfirmBtn'].forEach((id) => root.appendChild(makeEl('button', { id })));
  const modal = makeEl('div', { id: 'leaveClassModal', className: 'modal-overlay hidden' });
  modal.appendChild(makeEl('p', { id: 'leaveClassBody' }));
  root.appendChild(modal);
  ['classViewFeedback', 'classTitleText', 'classTeacherMeta', 'classMeta'].forEach((id) => root.appendChild(makeEl('span', { id })));
  root.appendChild(makeEl('div', { id: 'classWorkList', className: 'myclass-work' }));
  root.appendChild(makeEl('div', { id: 'classPrograms', className: 'myclass-work' }));

  const docListeners = {};
  const sandbox = {
    console,
    document: {
      getElementById: (id) => findById(root, id),
      querySelector: (sel) => root.querySelector(sel),
      querySelectorAll: (sel) => root.querySelectorAll(sel),
      addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); },
      title: '',
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    URLSearchParams,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.location = { search: '?classId=' + classId, href: '' };
  sandbox.window.AssemblyLabSections = {
    myAssignmentsForClass: async () => data,
    profileNames: async () => ({}),
  };
  sandbox.window.supabase = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'student-1' } } } }) },
  };
  const errors = [];
  sandbox.console = { log: console.log, warn() {}, error: (e) => errors.push(String((e && e.message) || e)) };
  vm.createContext(sandbox);
  vm.runInContext(VIEW_SCRIPT, sandbox, { filename: 'student-class-view.js' });
  for (const fn of docListeners.DOMContentLoaded || []) await fn();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const box = findById(root, 'classPrograms');
  const work = findById(root, 'classWorkList');
  return { html: (box && box.innerHTML) || '', work: (work && work.innerHTML) || '', errors, root, sandbox };
}

const CLASS_DATA = {
  classes: [{ id: 'c1', title: 'bcsc-sd4a', professor_id: 'p1' }],
  lessons: [], series: [], quizzes: [],
  lessonLinks: [], quizLinks: [],
  programs: [], programLinks: [],
  profMap: { p1: 'John Paul Santos' },
};

(async function () {
  const emptyRun = await runClassView(CLASS_DATA, 'c1');
  const empty = emptyRun.html;
  // An aborted init would also leave the panel empty, so prove it ran to the end.
  check('the class view initialises without errors for a program-less class', emptyRun.errors.length === 0, emptyRun.errors);
  check('a class with no sample programs renders an empty Programs panel', empty === '', JSON.stringify(empty).slice(0, 120));
  check('no placeholder text is written into the panel', empty.indexOf('No sample programs') === -1, empty);

  const withProgram = JSON.parse(JSON.stringify(CLASS_DATA));
  withProgram.programs = [{ id: 'pr1', title: 'Binary convert', code: '' }];
  withProgram.programLinks = [{ class_id: 'c1', program_id: 'pr1', created_at: '2026-09-23T00:00:00Z' }];
  const filledRun = await runClassView(withProgram, 'c1');
  check('the class view initialises without errors for a class with programs', filledRun.errors.length === 0, filledRun.errors);
  check('a class with a sample program still renders its card',
    filledRun.html.indexOf('program-card-full') !== -1 && filledRun.html.indexOf('Binary convert') !== -1,
    filledRun.html.slice(0, 120));

  // ── 4. The My class page shows class details only ────────────────────────
  // Contents (lessons, quizzes, programs) live inside the class view; the class
  // row itself must not render any of them.
  const MY_CLASS_SCRIPT = fs.readFileSync(path.join(ROOT, 'public', 'js', 'my-class.js'), 'utf8');
  check('the My class rail no longer hard-codes a programs placeholder',
    MY_CLASS_SCRIPT.indexOf('No sample programs yet.') === -1);
  check('the My class row renders no contents (no programs rail, no emulator link)',
    MY_CLASS_SCRIPT.indexOf('programs-rail') === -1 && MY_CLASS_SCRIPT.indexOf('emulator.html?program=') === -1);

  async function runMyClass(data) {
    const root = makeEl('body');
    ['leaveClassCancelBtn', 'leaveClassConfirmBtn', 'myClassSearchInput'].forEach((id) => root.appendChild(makeEl('button', { id })));
    root.appendChild(makeEl('div', { id: 'leaveClassModal', className: 'modal-overlay hidden' }));
    root.appendChild(makeEl('div', { id: 'myClassList' }));
    root.appendChild(makeEl('span', { id: 'myClassCount' }));

    const docListeners = {};
    const locationStub = { search: '', href: 'http://localhost/my-class.html' };
    const sandbox = {
      console,
      document: {
        getElementById: (id) => findById(root, id),
        querySelector: (sel) => root.querySelector(sel),
        querySelectorAll: (sel) => root.querySelectorAll(sel),
        addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); },
      },
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      location: locationStub,
      URLSearchParams,
      URL,
      history: { replaceState() {} },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.window.location = locationStub;
    sandbox.window.history = sandbox.history;
    sandbox.window.AssemblyLabSections = { myAssignments: async () => data, leaveClass: async () => {} };
    sandbox.window.supabase = {
      auth: { getSession: async () => ({ data: { session: { user: { id: 'student-1' } } } }) },
    };
    const errors = [];
    sandbox.console = { log: console.log, warn() {}, error: (e) => errors.push(String((e && e.message) || e)) };
    vm.createContext(sandbox);
    vm.runInContext(MY_CLASS_SCRIPT, sandbox, { filename: 'my-class.js' });
    for (const fn of docListeners.DOMContentLoaded || []) await fn();
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    const box = findById(root, 'myClassList');
    return { html: (box && box.innerHTML) || '', errors };
  }

  const MY_CLASS_DATA = {
    classes: [
      { id: 'c1', title: 'bcsc-sd4a', professor_id: 'p1' },
      { id: 'c2', title: '4A', professor_id: 'p1' },
    ],
    lessons: [], series: [], quizzes: [],
    lessonLinks: [], quizLinks: [],
    programs: [{ id: 'pr1', title: 'Binary convert' }],
    programLinks: [{ class_id: 'c2', program_id: 'pr1', created_at: '2026-09-23T00:00:00Z' }],
    profMap: { p1: 'John Paul Santos' },
  };

  const myRuns = await runMyClass(MY_CLASS_DATA);
  check('the My class page initialises without errors', myRuns.errors.length === 0, myRuns.errors);
  check('the class with no programs renders no placeholder text',
    myRuns.html.indexOf('No sample programs yet') === -1 && myRuns.html.indexOf('assign-none') === -1,
    (myRuns.html.match(/No sample programs yet/g) || []).length + ' occurrence(s)');
  check('both classes still render their rows',
    myRuns.html.indexOf('bcsc-sd4a') !== -1 && myRuns.html.indexOf('4A') !== -1);
  check('a class with a program shows no rail on the class page',
    myRuns.html.indexOf('programs-rail') === -1 && myRuns.html.indexOf('Binary convert') === -1,
    myRuns.html.slice(0, 160));

  // ── 5. Assigned but unpublished: listed, locked, not openable ───────────
  // The assignment survives unpublishing but the content row becomes unreadable
  // (RLS 029 + the status filter in sections.js). The student must still see the
  // work — with a lock instead of an Open link.
  const LOCKED_DATA = JSON.parse(JSON.stringify(CLASS_DATA));
  LOCKED_DATA.lockedLessons = [{ id: 'l-locked', title: 'Inside the CPU', description: 'Registers', status: 'draft' }];
  LOCKED_DATA.lockedQuizzes = [{ id: 'q-locked', title: 'Registers quiz', description: '', status: 'draft' }];
  LOCKED_DATA.lockedPrograms = [{ id: 'p-locked', title: 'Binary convert', description: '', status: 'draft' }];
  LOCKED_DATA.lessonLinks = [{ class_id: 'c1', lesson_id: 'l-locked', created_by: 'p1', created_at: '2026-09-23T00:00:00Z' }];
  LOCKED_DATA.quizLinks = [{ class_id: 'c1', quiz_id: 'q-locked', created_by: 'p1', created_at: '2026-09-23T00:00:00Z' }];
  LOCKED_DATA.programLinks = [{ class_id: 'c1', program_id: 'p-locked', created_at: '2026-09-23T00:00:00Z' }];

  const locked = await runClassView(LOCKED_DATA, 'c1');
  check('the class view initialises with locked assignments present', locked.errors.length === 0, locked.errors);
  check('an unpublished assigned lesson is still listed', locked.work.indexOf('Inside the CPU') !== -1, locked.work.slice(0, 120));
  check('an unpublished assigned quiz is still listed', locked.work.indexOf('Registers quiz') !== -1);
  check('locked rows are marked locked', /work-row is-locked"[^>]*data-locked="1"/.test(locked.work));
  check('locked rows carry no navigation target', !/data-locked="1"(?:(?!<\/div>)[\s\S])*data-href/.test(locked.work)
    && locked.work.split('data-locked="1"').length - 1 === 2, locked.work.split('data-href').length - 1 + ' data-href');
  check('locked rows offer no Open link', !/data-locked="1"[\s\S]{0,600}?panel-link/.test(locked.work), locked.work.slice(0, 200));
  check('the lock is explained', /Not available yet/.test(locked.work) && /Locked/.test(locked.work));
  check('an unpublished program stays in the Programs tab, locked',
    locked.html.indexOf('Binary convert') !== -1 && /is-locked/.test(locked.html));
  check('the locked program card has no emulator link', !/emulator\.html\?program=p-locked/.test(locked.html));

  // An archived item reads differently from one that is merely unpublished.
  const ARCHIVED = JSON.parse(JSON.stringify(LOCKED_DATA));
  ARCHIVED.lockedLessons[0].status = 'archived';
  const arch = await runClassView(ARCHIVED, 'c1');
  check('an archived item says it was removed', /Removed by your teacher/.test(arch.work), arch.work.slice(0, 160));

  // Without migration 038 there is no title: the row must still be listed.
  const NO_TITLE = JSON.parse(JSON.stringify(LOCKED_DATA));
  NO_TITLE.lockedLessons = [{ id: 'l-locked', title: '', description: '', status: '' }];
  const untitled = await runClassView(NO_TITLE, 'c1');
  check('a locked row with no title still renders generically',
    /Unpublished lesson/.test(untitled.work) && /data-locked="1"/.test(untitled.work), untitled.work.slice(0, 140));

  // Mixed: one live lesson/quiz alongside one locked one — the live rows must keep
  // their link while the locked rows lose theirs.
  const MIXED = JSON.parse(JSON.stringify(LOCKED_DATA));
  MIXED.lessons = [{ id: 'l-live', title: 'Live lesson', description: '' }];
  MIXED.quizzes = [{ id: 'q-live', title: 'Live quiz', description: '' }];
  MIXED.lessonLinks = LOCKED_DATA.lessonLinks.concat([{ class_id: 'c1', lesson_id: 'l-live', created_by: 'p1', created_at: '2026-09-23T00:00:00Z' }]);
  MIXED.quizLinks = LOCKED_DATA.quizLinks.concat([{ class_id: 'c1', quiz_id: 'q-live', created_by: 'p1', created_at: '2026-09-23T00:00:00Z' }]);
  const mixed = await runClassView(MIXED, 'c1');
  check('a live row keeps its navigation target alongside a locked one',
    /data-href="lesson-take\.html\?lessonId=l-live"/.test(mixed.work)
    && /data-href="quiz-take\.html\?quiz=q-live"/.test(mixed.work));
  check('the live row keeps its Open link', /data-href="lesson-take\.html\?lessonId=l-live"[\s\S]{0,600}?panel-link/.test(mixed.work));
  check('only the locked rows are marked locked',
    mixed.work.split('is-locked').length - 1 === 2, mixed.work.split('is-locked').length - 1);
  // Per-row, so the assertion cannot be fooled by ordering.
  const rows = mixed.work.split('<div class="work-row').slice(1);
  check('in a mixed list every locked row is linkless and every live row is linked',
    rows.length === 4
    && rows.filter((r) => r.indexOf('is-locked') !== -1).length === 2
    && rows.filter((r) => r.indexOf('is-locked') !== -1).every((r) => r.indexOf('data-href') === -1)
    && rows.filter((r) => r.indexOf('is-locked') === -1).every((r) => r.indexOf('data-href') !== -1 && r.indexOf('panel-link') !== -1),
    rows.map((r) => (r.indexOf('is-locked') !== -1 ? 'locked' : 'live') + (r.indexOf('data-href') !== -1 ? '+href' : '')).join(','));
  const viewSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'student-class-view.js'), 'utf8');
  check('clicking a locked row explains instead of navigating',
    /querySelectorAll\('\.work-row\[data-locked\]'\)\.forEach\(r => r\.addEventListener\('click', \(\) => \{/.test(viewSrc)
    && /not available yet\. Ask your teacher to publish it\./.test(viewSrc));

  // ── 6. A background revalidation must repaint the list ──────────────────
  // sections.js serves the 60s cache first and refreshes behind it; if nobody
  // repaints, a just-published edit looks like it never reached the class.
  const REFRESHED = JSON.parse(JSON.stringify(MIXED));
  REFRESHED.lessons = [{ id: 'l-live', title: 'Live lesson (edited)', description: '' }];
  const live = await runClassView(MIXED, 'c1');
  check('a background refresh re-renders the already-open list without a reload',
    live.work.indexOf('Live lesson (edited)') === -1
    && (function () {
      live.sandbox.window.AssemblyLabSections.onAssignmentsRefreshed('c1', REFRESHED);
      return findById(live.root, 'classWorkList').innerHTML.indexOf('Live lesson (edited)') !== -1;
    })(),
    findById(live.root, 'classWorkList').innerHTML.slice(0, 120));
  // A refresh for a different class must not repaint this one.
  const other = await runClassView(MIXED, 'c1');
  other.sandbox.window.AssemblyLabSections.onAssignmentsRefreshed('some-other-class', REFRESHED);
  check('a refresh for another class is ignored',
    findById(other.root, 'classWorkList').innerHTML.indexOf('Live lesson (edited)') === -1);
  check('the view subscribes to the refresh hook',
    /AssemblyLabSections\.onAssignmentsRefreshed = function \(classId, fresh\)/.test(viewSrc));
  check('sections.js exposes the hook and calls it after a background refresh',
    /function notifyAssignmentsRefreshed\(classId, data\)/.test(fs.readFileSync(path.join(ROOT, 'public', 'js', 'sections.js'), 'utf8'))
    && (fs.readFileSync(path.join(ROOT, 'public', 'js', 'sections.js'), 'utf8').match(/notifyAssignmentsRefreshed\(/g) || []).length >= 3);

  console.log('');
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();

