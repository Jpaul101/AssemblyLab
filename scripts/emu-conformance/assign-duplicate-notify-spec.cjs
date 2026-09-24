// scripts/emu-conformance/assign-duplicate-notify-spec.cjs — a lesson that is
// already posted to a class must not announce itself as a new assignment, and a
// posted row must not stay stuck on the "Lesson" fallback.
//
// Why this exists (two reported symptoms, one flow):
//  1. Re-assigning a lesson that is already live in a class made
//     assignLesson() return { duplicate: true } and insert nothing, but the
//     wrapper in sections.js still fired a "New lesson assigned" notification
//     for every enrolled student, so the class looked like it had received new
//     work when nothing had changed.
//  2. The lesson editor assigns on save and then navigates straight to the
//     lesson library, so the "Already posted to this class." note the teacher
//     needed to read was on screen for a few milliseconds before the unload. It
//     is now carried across via sessionStorage (al_lesson_feedback) and shown
//     on the library page.
//  3. The class Posted tab paints "Lesson"/"Quiz" when a title cannot be
//     resolved, and a title fetch that was skipped or failed left the row on
//     that fallback until a manual reload.
//
// Node only, no browser: loads the real sections.js against a stubbed Supabase,
// and drives the real professor-sections.js detail render.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SECTIONS = path.join(ROOT, 'public', 'js', 'sections.js');
const PROF_SECTIONS = path.join(ROOT, 'public', 'js', 'professor-sections.js');
const LESSON_EDITOR = path.join(ROOT, 'public', 'teacherLesson-create.html');
const LESSON_LIBRARY = path.join(ROOT, 'public', 'teacherLesson.html');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ── Generic chainable Supabase stub ───────────────────────────────────────
// `resolve(table, query, mode)` returns { data, error }; `inserts` records writes.
// `rpcImpl(name, args)` answers .rpc() calls.
function makeSupabase(resolve, inserts, rpcImpl) {
  function chain(table) {
    const q = { table, filters: {}, mode: 'list', cols: '' };
    const api = {
      select(cols) { q.cols = cols; return api; },
      eq(col, val) { q.filters[col] = val; return api; },
      in(col, vals) { q.filters[col] = vals; return api; },
      or() { return api; },
      order() { return api; },
      limit() { return api; },
      maybeSingle() { return Promise.resolve(resolve(table, q, 'maybeSingle') || { data: null, error: null }); },
      single() { return Promise.resolve(resolve(table, q, 'single') || { data: null, error: null }); },
      insert(payload) { if (inserts) inserts.push({ table, payload }); return Promise.resolve(resolve(table, q, 'insert') || { data: null, error: null }); },
      upsert(payload) { if (inserts) inserts.push({ table, payload }); return Promise.resolve(resolve(table, q, 'upsert') || { data: null, error: null }); },
      update() { return api; },
      delete() { return api; },
      then(onOk, onErr) { return Promise.resolve(resolve(table, q, 'list') || { data: null, error: null }).then(onOk, onErr); },
    };
    return api;
  }
  return {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'teacher-1', email: 't@example.com' } } } }),
      getUser: async () => ({ data: { user: { id: 'teacher-1' } } }),
    },
    from: chain,
    rpc: async (name, args) => (rpcImpl ? rpcImpl(name, args) : { data: [], error: null }),
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  };
}

function makeSandbox(supabase, extra) {
  const store = {};
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    sessionStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
      key: (i) => Object.keys(store)[i],
      get length() { return Object.keys(store).length; },
      _store: store,
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { search: '', href: 'http://localhost/x.html' },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    setTimeout, clearTimeout,
    Promise, Object, String, Array, Boolean, JSON, Date, Number, Set, Map, URL, URLSearchParams,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};
  sandbox.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  sandbox.requestIdleCallback = (fn) => setTimeout(fn, 0);
  sandbox.cancelIdleCallback = () => {};
  sandbox.window.supabase = supabase;
  Object.assign(sandbox.window, extra || {});
  vm.createContext(sandbox);
  return sandbox;
}

// ── 1. sections.js: duplicate assignment must not notify ──────────────────
function loadSections(mode) {
  const inserts = [];
  const notifyCalls = [];
  const resolve = (table, q, how) => {
    if (table === 'classes') {
      if (q.cols.indexOf('is_archived') !== -1) return { data: { id: 'c1', is_archived: false }, error: null };
      return { data: { title: '4A' }, error: null };
    }
    if (table === 'lessons') return { data: { id: 'l1', status: 'published' }, error: null };
    if (table === 'lesson_assignments') {
      if (how === 'insert') return { data: null, error: null };
      // findActiveLessonAssign: a live row already exists in duplicate mode.
      return { data: mode === 'duplicate' ? [{ id: 'a1', created_at: '2026-09-01T00:00:00Z' }] : [], error: null };
    }
    if (table === 'class_students') return { data: [{ student_id: 'student-1' }], error: null };
    return { data: null, error: null };
  };
  const supabase = makeSupabase(resolve, inserts);
  const sandbox = makeSandbox(supabase, {
    // Real notifier, mirroring notifications.js: enrol -> insert one row each.
    AssemblyLabNotifications: {
      notifyStudents: async (classId, type, title, message, link) => {
        notifyCalls.push({ classId, type, title });
        const res = await supabase.from('class_students').select('student_id').eq('class_id', classId);
        const rows = (res.data || []).map((m) => ({ user_id: m.student_id, type, title, message, link, class_id: classId }));
        if (rows.length) inserts.push({ table: 'notifications', payload: rows });
      },
    },
  });
  vm.runInContext(fs.readFileSync(SECTIONS, 'utf8'), sandbox, { filename: 'sections.js' });
  return { sandbox, inserts, notifyCalls };
}

(async function main() {
  const dup = loadSections('duplicate');
  const dupRes = await dup.sandbox.window.AssemblyLabSections.assignLesson('c1', 'teacher-1', { lesson_id: 'l1' });
  const dupSections = dup.notifyCalls.length;
  check('a duplicate assignment reports duplicate', dupRes && dupRes.duplicate === true, dupRes);
  check('a duplicate assignment inserts no lesson_assignments row',
    dup.inserts.filter(i => i.table === 'lesson_assignments').length === 0);
  check('a duplicate assignment never reaches the notifier', dupSections === 0, dup.notifyCalls);

  const fresh = loadSections('fresh');
  const freshRes = await fresh.sandbox.window.AssemblyLabSections.assignLesson('c1', 'teacher-1', { lesson_id: 'l1' });
  const freshNotifs = fresh.inserts.filter(i => i.table === 'notifications');
  check('a new assignment reports not-duplicate', freshRes && freshRes.duplicate === false, freshRes);
  check('a new assignment inserts the row',
    fresh.inserts.filter(i => i.table === 'lesson_assignments').length === 1);
  check('a new assignment still notifies the class',
    fresh.notifyCalls.length === 1 && freshNotifs.length === 1 && freshNotifs[0].payload.length === 1,
    fresh.notifyCalls);
  check('the notification says a lesson was assigned',
    fresh.notifyCalls.length === 1 && /New lesson assigned/.test(fresh.notifyCalls[0].title),
    fresh.notifyCalls[0] && fresh.notifyCalls[0].title);

  // ── 1a. Assigned but unpublished must stay VISIBLE and be locked ────────
  // RLS (029) plus the status filter in sections.js hid the item entirely once a
  // teacher unpublished it. The product rule is "see it, do not open it", so the
  // resolver fills the gap from my_assigned_summaries() — metadata only, which is
  // what keeps the item unopenable — and still emits the entry when that RPC is
  // missing so the work cannot silently vanish again.
  function loadStudent(mode) {
    const inserts = [];
    const resolve = (table, q, how) => {
      if (table === 'class_students') {
        const row = { class_id: 'c1', classes: { id: 'c1', title: '4A', professor_id: 'p1' } };
        // myAssignmentsForClass reads one membership (.maybeSingle); the
        // all-classes resolver reads the list.
        return { data: how === 'maybeSingle' ? row : [row], error: null };
      }
      if (table === 'user_profiles') {
        const prof = { id: 'p1', firstname: 'John', lastname: 'Santos' };
        return { data: how === 'maybeSingle' ? prof : [prof], error: null };
      }
      // Assignments still reference the unpublished items.
      if (table === 'lesson_assignments') {
        return { data: [{ class_id: 'c1', lesson_id: 'l1', series_id: null, created_by: 'p1', created_at: '2026-09-23T00:00:00Z' }], error: null };
      }
      if (table === 'quiz_assignments') {
        return { data: [{ class_id: 'c1', quiz_id: 'q1', created_by: 'p1', created_at: '2026-09-23T00:00:00Z' }], error: null };
      }
      if (table === 'program_assignments') return { data: [], error: null };
      // Published-only content queries: an unpublished item is simply absent.
      if (table === 'lessons' || table === 'lesson_series' || table === 'quizzes' || table === 'sample_programs') {
        return { data: [], error: null };
      }
      return { data: null, error: null };
    };
    const rpcImpl = (name) => {
      if (name !== 'my_assigned_summaries') return { data: [], error: null };
      if (mode === 'rpc-missing') return { data: null, error: { message: 'function public.my_assigned_summaries(uuid) does not exist' } };
      return {
        data: [
          { kind: 'lesson', item_id: 'l1', title: 'Inside the CPU', description: 'Registers', status: 'draft', due_at: null },
          { kind: 'quiz', item_id: 'q1', title: 'Registers quiz', description: '', status: 'draft', due_at: null }
        ],
        error: null
      };
    };
    const supabase = makeSupabase(resolve, inserts, rpcImpl);
    const sandbox = makeSandbox(supabase, {});
    vm.runInContext(fs.readFileSync(SECTIONS, 'utf8'), sandbox, { filename: 'sections.js' });
    return sandbox.window.AssemblyLabSections;
  }

  const studentApi = loadStudent('rpc-ok');
  const data = await studentApi.myAssignmentsForClass('student-1', 'c1', { noCache: true });
  check('an unpublished assigned lesson stays in the student payload, locked',
    Array.isArray(data.lockedLessons) && data.lockedLessons.length === 1, data.lockedLessons);
  check('the locked lesson carries the real title from the summaries RPC',
    data.lockedLessons[0].title === 'Inside the CPU' && data.lockedLessons[0].status === 'draft', data.lockedLessons[0]);
  check('an unpublished assigned quiz stays in the student payload, locked',
    Array.isArray(data.lockedQuizzes) && data.lockedQuizzes.length === 1 && data.lockedQuizzes[0].title === 'Registers quiz',
    data.lockedQuizzes);
  check('the locked entries are NOT in the published arrays',
    data.lessons.length === 0 && data.quizzes.length === 0, { lessons: data.lessons.length, quizzes: data.quizzes.length });
  check('the assignment links are still returned, so the row can be placed',
    data.lessonLinks.length === 1 && data.quizLinks.length === 1);

  const studentNoRpc = loadStudent('rpc-missing');
  const dataNoRpc = await studentNoRpc.myAssignmentsForClass('student-1', 'c1', { noCache: true });
  check('without migration 041 the row still renders instead of vanishing',
    Array.isArray(dataNoRpc.lockedLessons) && dataNoRpc.lockedLessons.length === 1, dataNoRpc.lockedLessons);
  check('without migration 038 the title is simply blank (generic label)',
    dataNoRpc.lockedLessons[0].title === '' && dataNoRpc.lockedQuizzes[0].title === '',
    { lesson: dataNoRpc.lockedLessons[0], quiz: dataNoRpc.lockedQuizzes[0] });
  check('the all-classes resolver locks them too',
    (await studentApi.myAssignments('student-1', { noCache: true })).lockedLessons.length === 1);

  // ── 1b. The summaries RPC must stay metadata-only ──────────────────────
  const migration = fs.readFileSync(path.join(ROOT, 'scripts', 'migrations', '041_assigned_item_summaries.sql'), 'utf8');
  const returnsClause = (migration.match(/returns table \(([\s\S]*?)\)\s*language sql/) || [])[1] || '';
  check('the RPC is declared SECURITY DEFINER (bypasses RLS for the scoped read)',
    /security definer/i.test(migration));
  check('the RPC returns only metadata columns',
    /kind text/.test(returnsClause) && /item_id uuid/.test(returnsClause) && /title text/.test(returnsClause)
    && !/lesson_content|questions|settings|code text|metadata jsonb/i.test(returnsClause),
    returnsClause.replace(/\s+/g, ' ').trim());
  check('the RPC is scoped to the caller\u2019s own class memberships',
    /where cs\.student_id = auth\.uid\(\)/.test(migration));
  check('the RPC is granted to authenticated only',
    /grant execute on function public\.my_assigned_summaries\(uuid\) to authenticated/.test(migration)
    && /revoke all on function public\.my_assigned_summaries\(uuid\) from public, anon, authenticated/.test(migration));
  // Restrict to the function body: the verify notes at the bottom legitimately
  // use `select *` when exercising the RPC.
  const fnBody = ((migration.split('as $$')[1] || '').split('$$;')[0]);
  check('the RPC body selects explicit columns, never a content payload',
    fnBody.length > 200 && !/select\s+\*/i.test(fnBody), fnBody.replace(/\s+/g, ' ').trim().slice(0, 90));

  // ── 2. The editor confirmation must survive the navigation ─────────────
  // The standalone save navigates straight to the lesson library. setFb()
  // surfaces messages only as the top-middle toast, so a toast raised before the
  // unload is gone before it can be read — every outcome is therefore stashed and
  // re-shown by the library, and the navigation itself is NOT suppressed.
  const editor = fs.readFileSync(LESSON_EDITOR, 'utf8');
  check('the lesson editor flags the every-class-already-posted case',
    /onlyAlreadyPosted = !failures && done === 0 && dupes > 0;/.test(editor));
  check('the lesson editor still navigates to the library as before',
    /if \(seriesId\) \{ \/\* stay in the topic flow \*\/ \}/.test(editor)
    && /window\.location\.href = 'teacherLesson\.html\?v=/.test(editor));
  check('the navigation is not suppressed by an assignment outcome',
    !/if \(seriesId \|\| onlyAlreadyPosted \|\| assignFailed\)/.test(editor));
  check('the already-posted case shows a non-alarming note',
    /setFb\('Already posted to this class\. Your latest edits are live for it[^']*', false\);/.test(editor)
    && /outcome = \{ message: 'Already posted to this class\. Your latest edits are live for it[^']*', error: false \};/.test(editor));
  check('the success case stashes a non-error confirmation',
    /outcome = \{ message: okMsg, error: false \};/.test(editor));
  check('every outcome is stashed under the shared key',
    /sessionStorage\.setItem\('al_assign_feedback', JSON\.stringify\(outcome\)\)/.test(editor));
  check('the stash only happens when the page is about to navigate away',
    /if \(outcome && !seriesId\)/.test(editor));
  // ── 2a. A FAILED assignment must be readable and explain itself ─────────
  check('the lesson editor remembers why an assignment failed',
    /var failures = 0, dupes = 0, firstAssignError = '';/.test(editor)
    && /if \(!firstAssignError\) firstAssignError = \(e && e\.message\)/.test(editor));
  check('the lesson editor reports the real reason, not just "some failed"',
    /'Could not assign to ' \+ classIds\.length[\s\S]{0,200}?firstAssignError/.test(editor));
  check('the failed case is stashed as an error note',
    /outcome = \{ message: failMsg, error: true \};/.test(editor));

  const quizJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'teacher-quiz-create.js'), 'utf8');
  check('the quiz editor remembers why an assignment failed',
    /var firstAssignError = "";/.test(quizJs)
    && /if \(!firstAssignError\) firstAssignError = \(e && e\.message\)/.test(quizJs));
  check('the quiz editor reports the real reason',
    /"Could not assign to " \+ classIds\.length[\s\S]{0,240}?firstAssignError/.test(quizJs));
  check('the quiz editor stashes the outcome under the shared key',
    /sessionStorage\.setItem\("al_assign_feedback", JSON\.stringify\(outcome\)\)/.test(quizJs));
  check('the quiz editor stashes a failure as an error note',
    /error: true\s*\r?\n\s*\};/.test(quizJs));
  check('the quiz editor stashes success without the error tone',
    /outcome = \{ message: "Assigned to "[^;]*error: false \};/.test(quizJs));
  check('a failed quiz assignment no longer blocks the navigation',
    !/if \(!assignFailed\) \{/.test(quizJs)
    && /window\.location\.href = "teacherQuiz\.html\?v=\d{8}[a-z]";/.test(quizJs));
  check('the quiz redirect is version-stamped so its note reader loads',
    /window\.location\.href = "teacherQuiz\.html\?v=/.test(quizJs));

  const library = fs.readFileSync(LESSON_LIBRARY, 'utf8');
  check('the lesson library consumes the stashed note', /al_assign_feedback/.test(library));
  check('the note is removed once read', /removeItem\('al_assign_feedback'\)/.test(library));
  check('the library still honours the legacy note key',
    /sessionStorage\.getItem\('al_lesson_feedback'\)/.test(library));
  check('the note is rendered into the library feedback element',
    /getElementById\('homeActionFeedback'\)/.test(library) && /classList\.add\('is-visible'\)/.test(library));
  check('the note stays readable long enough and can be dismissed',
    /setTimeout\(hide, 14000\)/.test(library) && /addEventListener\('click', hide\)/.test(library));
  check('the note is consumed on load',
    /initAssignmentFeedback\(\)/.test(library));

  const quizLibrary = fs.readFileSync(path.join(ROOT, 'public', 'teacherQuiz.html'), 'utf8');
  check('the quiz library consumes the stashed note', /al_assign_feedback/.test(quizLibrary));
  check('the quiz library removes it once read', /removeItem\('al_assign_feedback'\)/.test(quizLibrary));
  check('the quiz library renders it into its feedback element',
    /getElementById\('homeActionFeedback'\)/.test(quizLibrary) && /classList\.add\('is-visible'\)/.test(quizLibrary));
  check('the quiz library note stays readable and is dismissible',
    /setTimeout\(hide, 14000\)/.test(quizLibrary) && /addEventListener\('click', hide\)/.test(quizLibrary));
  check('the quiz library consumes it on load', /initAssignmentFeedback\(\)/.test(quizLibrary));

  // The library consumer has to actually paint the toast, not just read the key.
  function runLibraryToast(pageHtml, key, note) {
    const blocks = pageHtml.match(/<script>[\s\S]*?<\/script>/g) || [];
    const block = blocks.find((b) => b.indexOf('initAssignmentFeedback') !== -1);
    if (!block) return { text: '', cls: '', consumed: false, why: 'inline block not found' };
    const code = block.replace(/^<script>/, '').replace(/<\/script>$/, '');
    const els = {};
    const el = (id) => {
      if (!els[id]) {
        const e = { id, textContent: '', innerHTML: '', value: '', hidden: false, style: {}, dataset: {}, children: [], tabIndex: 0, _cls: new Set() };
        e.setAttribute = () => {}; e.getAttribute = () => null; e.removeAttribute = () => {};
        e.addEventListener = () => {}; e.removeEventListener = () => {}; e.focus = () => {}; e.click = () => {};
        e.appendChild = () => {}; e.removeChild = () => {}; e.remove = () => {};
        e.querySelector = () => null; e.querySelectorAll = () => []; e.closest = () => null;
        e.getBoundingClientRect = () => ({ width: 0, height: 0, top: 0, left: 0 });
        e.classList = {
          add: (...c) => c.forEach((x) => e._cls.add(x)),
          remove: (...c) => c.forEach((x) => e._cls.delete(x)),
          toggle: (c, f) => (f === undefined ? (e._cls.has(c) ? e._cls.delete(c) : e._cls.add(c)) : (f ? e._cls.add(c) : e._cls.delete(c))),
          contains: (c) => e._cls.has(c),
        };
        els[id] = e;
      }
      return els[id];
    };
    const store = {};
    store[key] = JSON.stringify(note);
    const sb = {
      console: { log() {}, warn() {}, error() {}, info() {} },
      sessionStorage: {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
        key: (i) => Object.keys(store)[i],
        get length() { return Object.keys(store).length; },
      },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      document: {
        readyState: 'complete', body: el('body'), documentElement: el('html'),
        getElementById: el, querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, createElement: (t) => ({ id: t, style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, addEventListener() {} }),
      },
      setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout,
      Promise, Object, Array, String, JSON, Date, Math, Number, Boolean,
    };
    sb.window = sb;
    sb.globalThis = sb;
    sb.window.sessionStorage = sb.sessionStorage;
    sb.window.document = sb.document;
    sb.window.addEventListener = () => {};
    sb.window.supabase = { auth: { getSession: async () => ({ data: { session: null } }) } };
    vm.createContext(sb);
    try { vm.runInContext(code, sb, { filename: 'teacherLesson-inline.js' }); } catch (e) { return { ok: false, why: String(e && e.message) }; }
    const box = els.homeActionFeedback;
    return {
      text: box && box.textContent,
      cls: box ? [...box._cls].join(',') : '',
      consumed: !(key in store),
    };
  }

  // A failed assignment arrives as an error-toned, readable toast.
  const failToast = runLibraryToast(library, 'al_assign_feedback', { message: 'Could not assign to 1 class: reassignment rejected.', error: true });
  check('the lesson library paints a failed assignment as an error toast',
    failToast.text === 'Could not assign to 1 class: reassignment rejected.'
    && failToast.cls.indexOf('error') !== -1 && failToast.cls.indexOf('is-visible') !== -1
    && failToast.consumed, failToast);
  // ...and a successful one as a normal toast, so the teacher still sees it.
  const okToast = runLibraryToast(library, 'al_assign_feedback', { message: 'Assigned to 2 classes.', error: false });
  check('the lesson library paints a successful assignment as a normal toast',
    okToast.text === 'Assigned to 2 classes.'
    && okToast.cls.indexOf('is-visible') !== -1 && okToast.cls.indexOf('error') === -1
    && okToast.consumed, okToast);
  const legacyToast = runLibraryToast(library, 'al_lesson_feedback', { message: 'Legacy note.', error: false });
  check('the lesson library still honours the legacy note key',
    legacyToast.text === 'Legacy note.' && legacyToast.consumed, legacyToast);
  const quizToast = runLibraryToast(quizLibrary, 'al_assign_feedback', { message: 'Could not assign: nope', error: true });
  check('the quiz library paints the stashed note as an error toast',
    quizToast.text === 'Could not assign: nope'
    && quizToast.cls.indexOf('is-err') !== -1 && quizToast.cls.indexOf('is-visible') !== -1
    && quizToast.consumed, quizToast);

  // ── 2b. Neither page may be served from a stale cache ───────────────────
  // These are plain static HTML pages with no build step, so a page edited again
  // keeps its previous ?v= and the browser serves the old code — which is how the
  // "message vanishes" report survived two rounds of fixes. Every hop into the
  // flow must carry a cache token; these checks assert the token exists and that
  // both endpoints of a hop agree, without pinning a literal date (the token is
  // bumped on every edit).
  const TOKEN = /[?&]v=\d{8}[a-z]/;
  check('the redirect to the library is version-stamped',
    /window\.location\.href = 'teacherLesson\.html\?v=\d{8}[a-z]'/.test(editor),
    (editor.match(/window\.location\.href = 'teacherLesson[^']*'/) || [''])[0]);
  const libJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'teacher-lesson-home.js'), 'utf8');
  check('the library opens the lesson editor version-stamped',
    /teacherLesson-create\.html\?lessonId=" \+ encodeURIComponent\(lessonId\) \+ "&v=\d{8}[a-z]/.test(libJs)
    && /teacherLesson-create\.html\?lessonId=" \+ encodeURIComponent\(ctx\.lesson\.id\) \+ "&v=\d{8}[a-z]/.test(libJs));
  const seriesJs = fs.readFileSync(path.join(ROOT, 'public', 'teacherSeries-build.html'), 'utf8');
  check('the topic builder opens the lesson editor version-stamped',
    /teacherLesson-create\.html\?seriesId=' \+ encodeURIComponent\(state\.seriesId\) \+ '&lessonId=new&v=\d{8}[a-z]/.test(seriesJs));
  check('the library opens the topic builder version-stamped',
    (libJs.match(/teacherSeries-build\.html\?seriesId=" \+ encodeURIComponent\([^)]*\) \+ "[^"]*v=\d{8}[a-z]/g) || []).length >= 2,
    (libJs.match(/teacherSeries-build\.html\?seriesId=[^;]{0,90}/g) || []).join(' | '));
  check('the library loads its own script version-stamped',
    /teacher-lesson-home\.js\?v=\d{8}[a-z]/.test(library));
  check('the quiz editor redirects version-stamped',
    /window\.location\.href = "teacherQuiz\.html\?v=\d{8}[a-z]/.test(quizJs));
  check('the quiz library loads its own script version-stamped',
    /teacher-quiz-home\.js\?v=\d{8}[a-z]/.test(quizLibrary));
  check('the quiz editor loads its own script version-stamped',
    /teacher-quiz-create\.js\?v=\d{8}[a-z]/.test(fs.readFileSync(path.join(ROOT, 'public', 'teacherQuiz-create.html'), 'utf8')));

  // ── 2c. The topic builder must stay put ─────────────────────────────────
  // Publishing/assigning a topic from its own builder used to bounce the teacher
  // to the lesson library, which also wiped the confirmation.
  check('the topic builder remembers why an assignment failed',
    /let firstAssignError = '';/.test(seriesJs)
    && /if \(!firstAssignError\) firstAssignError = \(e && e\.message\)/.test(seriesJs));
  check('the topic builder reports the real reason',
    /'Could not assign to ' \+ classIds\.length[\s\S]{0,200}?firstAssignError/.test(seriesJs));
  check('the topic builder no longer navigates to the lesson library',
    !/window\.location\.href = 'teacherLesson\.html/.test(seriesJs));
  check('the topic builder still keeps its own toast for the outcome',
    /Already posted to this class\. Your latest edits are live for it/.test(seriesJs)
    && /AssemblyLabNotify\.show\('Assigned to '/.test(seriesJs));

  // ── 2d. A save must never un-publish live work ──────────────────────────
  // The assignment references the lesson/quiz row, so an edit reaches the class
  // on its own. A plain Save writing status='draft' demoted the row, which made
  // the class show the previous version (or lose access) while re-posting looked
  // like the only remedy and was refused as already posted.
  check('the lesson editor tracks the live status of the lesson being edited',
    /let currentLessonStatus = 'draft';/.test(editor) && /currentLessonStatus = published \? 'published' : 'draft';/.test(editor));
  check('saving a published lesson keeps it published',
    /const keepsPublished = status==='published' \|\| \(!!lessonId && currentLessonStatus==='published'\) \|\| hasLiveAssignment;/.test(editor)
    && /status:effectiveStatus, is_active:keepsPublished/.test(editor));
  check('an assigned lesson never sits as a draft even if it was demoted',
    /hasLiveAssignment/.test(editor) && /lesson_assignments'\)\.select\('id'\)/.test(editor));
  check('a save that keeps the lesson live still enforces the publish bar',
    /if\(keepsPublished\)\{\s*\r?\n\s*if\(!hasContent\)/.test(editor));
  check('the lesson library tab matches the stored status, not the button',
    /sessionStorage\.setItem\('al_lesson_tab', effectiveStatus === 'published'/.test(editor));

  check('the quiz editor tracks the live status of the quiz being edited',
    /var currentQuizStatus = "draft";/.test(quizJs) && /currentQuizStatus = isPub \? "published" : "draft";/.test(quizJs));
  check('saving a published quiz keeps it published',
    /var keepsPublished = status === "published" \|\| \(!!state\.editQuizId && currentQuizStatus === "published"\);/.test(quizJs)
    && /var payload = buildPayload\(effectiveStatus\);/.test(quizJs));
  check('the quiz library tab matches the stored status, not the button',
    /sessionStorage\.setItem\("al_quiz_tab", effectiveStatus === "published"/.test(quizJs));
  check('only the explicit publish intent opens the assign prompt',
    /if \(status === "published"\) \{\s*\r?\n\s*var classIds = null;/.test(quizJs));

  // ── 3. Posted rows must not sit on the "Lesson" fallback ────────────────
  // Drive the real professor-sections.js detail render: the first posted-title
  // fetch fails (which is what left the row on the fallback), the retry succeeds.
  let lessonTitleCalls = 0;
  const postedInserts = [];
  const resolvePosted = (table, q, how) => {
    if (table === 'classes') return { data: { id: 'c1', title: '4A', professor_id: 'teacher-1', share_code: 'ABC123' }, error: null };
    if (table === 'lesson_assignments') return { data: [{ id: 'a1', lesson_id: 'l1', series_id: null, created_by: 'teacher-1', created_at: '2026-09-23T00:00:00Z', is_archived: false }], error: null };
    if (table === 'quiz_assignments') return { data: [], error: null };
    if (table === 'lessons') {
      if (q.cols && q.cols.indexOf('status') !== -1) return { data: { id: 'l1', status: 'published' }, error: null };
      lessonTitleCalls += 1;
      // First targeted title fetch fails; the heal pass must retry and succeed.
      if (lessonTitleCalls === 1) return { data: null, error: { message: 'network hiccup' } };
      return { data: [{ id: 'l1', title: 'Inside the CPU' }], error: null };
    }
    if (table === 'lesson_series') return { data: [], error: null };
    if (table === 'quizzes') return { data: [], error: null };
    if (table === 'class_students') return { data: [], error: null };
    if (table === 'notifications') { postedInserts.push({ table, payload: q }); return { data: null, error: null }; }
    return { data: null, error: null };
  };

  // Universal auto-element DOM: every id yields a working element, so the page's
  // guarded lookups all take their real branch and the posted list renders into
  // `#postedWorkList` exactly as it would in the browser.
  function makeEl(id) {
    const el = {
      id, textContent: '', innerHTML: '', value: '', disabled: false, hidden: false,
      tabIndex: 0, style: {}, dataset: {}, children: [], parentElement: null,
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
      addEventListener() {}, removeEventListener() {}, focus() {}, blur() {}, click() {},
      appendChild() {}, removeChild() {}, insertBefore() {}, remove() {},
      querySelector() { return null; }, querySelectorAll() { return []; },
      closest() { return null; }, scrollIntoView() {},
      getBoundingClientRect() { return { width: 0, height: 0, top: 0, left: 0 }; },
    };
    return el;
  }
  function createDocument() {
    const cache = {};
    return {
      readyState: 'loading',
      body: makeEl('body'),
      head: makeEl('head'),
      documentElement: makeEl('html'),
      getElementById(id) { if (!cache[id]) cache[id] = makeEl(id); return cache[id]; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement: (t) => makeEl(t),
      addEventListener() {},
      _cache: cache,
    };
  }

  const supabase = makeSupabase(resolvePosted, postedInserts);
  const sandbox = makeSandbox(supabase, {
    AssemblyLabSections: {
      myClasses: async () => [{ id: 'c1', title: '4A', professor_id: 'teacher-1', is_archived: false }],
      classRoster: async () => ({ members: [], profiles: [], photos: {} }),
      ensureClassCode: async () => 'ABC123',
      profileNames: async () => ({}),
      assignLesson: async () => ({ duplicate: false }),
    },
    AssemblyLabNotifications: null,
  });
  sandbox.location.search = '?classId=c1';
  sandbox.document = createDocument();

  const listeners = {};
  sandbox.document.addEventListener = (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); };
  vm.runInContext(fs.readFileSync(PROF_SECTIONS, 'utf8'), sandbox, { filename: 'professor-sections.js' });
  for (const fn of listeners.DOMContentLoaded || []) await fn();
  for (let i = 0; i < 40; i += 1) await new Promise((r) => setImmediate(r));

  const posted = sandbox.document.getElementById('postedWorkList');
  const html = (posted && posted.innerHTML) || '';
  check('the posted row does not stay on the bare "Lesson" fallback',
    html.indexOf('Inside the CPU') !== -1, html.slice(0, 160));
  check('the title fetch was retried after the failure', lessonTitleCalls >= 2, lessonTitleCalls);

  console.log('');
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();
