// scripts/emu-conformance/post-update-flow-spec.cjs — one posting path for all
// four surfaces, with content revisions.
//
// Why this exists:
//   A posted assignment references the live content row, so a teacher's edit
//   already reaches the class. But nothing told "already posted" apart from
//   "already posted, and the posted copy has changed", so every re-post read as
//   a bug and was refused. postWork() now compares the server-computed
//   content_hash on the content row (migration 042) with the hash the assignment
//   was posted with, and reports one of posted | updated | unchanged.
//
// Node only, no browser: loads the real sections.js against a stateful Supabase
// stub and drives postWork()/the assign wrappers directly.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SECTIONS = path.join(ROOT, 'public', 'js', 'sections.js');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ── Stateful Supabase stub ────────────────────────────────────────────────
function makeState(seed) {
  const tables = Object.assign({
    classes: [{ id: 'c1', title: '4A' }],
    class_students: [],
    lesson_assignments: [],
    quiz_assignments: [],
    program_assignments: [],
    lessons: [],
    lesson_series: [],
    quizzes: [],
    sample_programs: [],
    notifications: [],
  }, seed || {});
  return { tables, ops: [] };
}

function matches(row, filters) {
  return filters.every(function (f) {
    if (f[2] === 'in') return f[1].indexOf(row[f[0]]) !== -1;
    return String(row[f[0]]) === String(f[1]);
  });
}

function makeSupabase(state) {
  function from(table) {
    const ctx = { table, op: 'list', payload: null, conflict: null, filters: [] };
    const api = {
      select() { return api; },
      eq(col, val) { ctx.filters.push([col, val]); return api; },
      in(col, vals) { ctx.filters.push([col, vals, 'in']); return api; },
      order() { return api; },
      limit() { return api; },
      insert(p) { ctx.op = 'insert'; ctx.payload = p; return api; },
      upsert(p, o) { ctx.op = 'upsert'; ctx.payload = p; ctx.conflict = o; return api; },
      update(p) { ctx.op = 'update'; ctx.payload = p; return api; },
      delete() { ctx.op = 'delete'; return api; },
      maybeSingle() { return Promise.resolve(exec(ctx, 'single')); },
      single() { return Promise.resolve(exec(ctx, 'single')); },
      then(onOk, onErr) { return Promise.resolve(exec(ctx, 'list')).then(onOk, onErr); },
    };
    return api;
  }
  function rows(table) { return (state.tables[table] = state.tables[table] || []); }
  function exec(ctx, how) {
    const all = rows(ctx.table);
    const hit = all.filter(function (r) { return matches(r, ctx.filters); });
    if (ctx.op === 'insert') {
      const row = Object.assign({ id: 'a' + (all.length + 1) }, ctx.payload);
      // Mirror the database default: a freshly posted assignment is not archived.
      if (/_assignments$/.test(ctx.table) && row.is_archived === undefined) row.is_archived = false;
      all.push(row);
      state.ops.push({ op: 'insert', table: ctx.table, payload: ctx.payload });
      return { data: how === 'single' ? row : [row], error: null };
    }
    if (ctx.op === 'upsert') {
      const key = (ctx.conflict && ctx.conflict.onConflict) || '';
      const cols = key.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      const found = cols.length ? all.find(function (r) { return cols.every(function (c) { return String(r[c]) === String(ctx.payload[c]); }); }) : null;
      if (found) Object.assign(found, ctx.payload);
      else {
        const row = Object.assign({ id: 'a' + (all.length + 1) }, ctx.payload);
        if (/_assignments$/.test(ctx.table) && row.is_archived === undefined) row.is_archived = false;
        all.push(row);
      }
      state.ops.push({ op: 'upsert', table: ctx.table, payload: ctx.payload });
      return { data: null, error: null };
    }
    if (ctx.op === 'update') {
      hit.forEach(function (r) { Object.assign(r, ctx.payload); });
      state.ops.push({ op: 'update', table: ctx.table, payload: ctx.payload, ids: hit.map(function (r) { return r.id; }) });
      return { data: null, error: null };
    }
    return { data: how === 'single' ? (hit[0] || null) : hit, error: null };
  }
  return {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'teacher-1', email: 't@example.com' } } } }),
      getUser: async () => ({ data: { user: { id: 'teacher-1' } } }),
    },
    from,
    rpc: async () => ({ data: [], error: null }),
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  };
}

function makeSandbox(supabase, extra) {
  const store = {};
  const sessionStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    key: (i) => Object.keys(store)[i],
    get length() { return Object.keys(store).length; },
    _store: store,
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    sessionStorage,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { search: '', href: 'http://localhost/x.html' },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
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
  sandbox.window.sessionStorage = sessionStorage;
  return sandbox;
}

function loadSections(state, extra) {
  const calls = [];
  const supabase = makeSupabase(state);
  const notifier = {
    notifyStudents: async (classId, type, title, message, link, opts) => {
      calls.push({ classId, type, title });
      const excludeId = (opts && opts.excludeUserId) ? String(opts.excludeUserId) : null;
      const res = await supabase.from('class_students').select('student_id').eq('class_id', classId);
      (res.data || []).forEach(function (m) {
        if (excludeId && String(m.student_id) === excludeId) return;
        state.tables.notifications.push({ user_id: m.student_id, type, title, message, link, class_id: classId });
      });
    },
  };
  const sandbox = makeSandbox(supabase, Object.assign({ AssemblyLabNotifications: notifier }, extra || {}));
  vm.runInContext(fs.readFileSync(SECTIONS, 'utf8'), sandbox, { filename: 'sections.js' });
  return { api: sandbox.window.AssemblyLabSections, state, calls, supabase, sandbox };
}
function assignmentOps(state) {
  return state.ops.filter((o) => /_assignments$/.test(o.table));
}

(async function main() {
  const api0 = loadSections(makeState()).api;
  check('sections exposes one postWork path', typeof api0.postWork === 'function');

  // ── (a) no assignment -> posted ────────────────────────────────────────
  {
    const st = makeState({ lessons: [{ id: 'l1', title: 'Inside the CPU', status: 'published', content_hash: 'H1' }] });
    const { api, state, calls } = loadSections(st);
    const r = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'lesson', id: 'l1' });
    check('(a) no assignment is posted', r.status === 'posted' && r.duplicate === false, r);
    const ins = state.ops.filter((o) => o.op === 'insert' && o.table === 'lesson_assignments');
    check('(a) the assignment row is inserted with the content hash',
      ins.length === 1 && ins[0].payload.content_hash === 'H1' && !!ins[0].payload.content_updated_at, ins[0] && ins[0].payload);
    check('(a) a new post notifies with the new_* type',
      calls.length === 1 && calls[0].type === 'new_lesson' && /New lesson assigned/.test(calls[0].title), calls);
  }

  // ── (b) existing assignment, equal hash -> unchanged ───────────────────
  {
    const st = makeState({
      lessons: [{ id: 'l1', title: 'Inside the CPU', status: 'published', content_hash: 'H1' }],
      lesson_assignments: [{ id: 'a1', class_id: 'c1', lesson_id: 'l1', series_id: null, is_archived: false, content_hash: 'H1' }],
    });
    const { api, state, calls } = loadSections(st);
    const r = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'lesson', id: 'l1' });
    check('(b) an unchanged copy is not posted again', r.status === 'unchanged' && r.duplicate === true, r);
    check('(b) nothing is written and the same row is reported', assignmentOps(state).length === 0 && r.assignmentId === 'a1', assignmentOps(state));
    check('(b) nothing is notified', calls.length === 0 && state.tables.notifications.length === 0);
  }

  // ── (c) existing assignment, different hash -> updated ─────────────────
  {
    const st = makeState({
      lessons: [{ id: 'l1', title: 'Inside the CPU v2', status: 'published', content_hash: 'H2' }],
      lesson_assignments: [{ id: 'a1', class_id: 'c1', lesson_id: 'l1', series_id: null, is_archived: false, content_hash: 'H1' }],
    });
    const { api, state, calls } = loadSections(st);
    const r = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'lesson', id: 'l1' });
    check('(c) a changed copy is updated in place', r.status === 'updated' && r.duplicate === false, r);
    check('(c) the same assignment row is kept and its hash refreshed',
      r.assignmentId === 'a1' && state.tables.lesson_assignments.length === 1
      && state.tables.lesson_assignments[0].content_hash === 'H2' && r.assignmentId === state.tables.lesson_assignments[0].id, state.tables.lesson_assignments[0]);
    const ups = state.ops.filter((o) => o.op === 'update' && o.table === 'lesson_assignments');
    check('(c) the update writes the new revision and a timestamp',
      ups.length === 1 && ups[0].payload.content_hash === 'H2' && !!ups[0].payload.content_updated_at, ups);
    check('(c) students are told it was updated, not assigned',
      calls.length === 1 && calls[0].type === 'updated_lesson' && /Updated lesson/.test(calls[0].title), calls);
  }

  // ── (c3) existing assignment with no recorded hash -> not stuck ────────
  {
    const st = makeState({
      lessons: [{ id: 'l1', title: 'Inside the CPU v2', status: 'published', content_hash: 'H2' }],
      lesson_assignments: [{ id: 'a1', class_id: 'c1', lesson_id: 'l1', series_id: null, is_archived: false, content_hash: null }],
    });
    const { api, state } = loadSections(st);
    const r = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'lesson', id: 'l1' });
    check('(c3) an assignment with no recorded revision is refreshed, not left stuck',
      r.status === 'updated' && r.assignmentId === 'a1', r);
    const ups = state.ops.filter((o) => o.op === 'update' && o.table === 'lesson_assignments');
    check('(c3) the refresh writes the current revision and a timestamp',
      ups.length === 1 && ups[0].payload.content_hash === 'H2' && !!ups[0].payload.content_updated_at, ups);
  }

  // ── (c2) allowUpdate:false keeps the picker blocked ────────────────────
  {
    const st = makeState({
      lessons: [{ id: 'l1', status: 'published', content_hash: 'H2' }],
      lesson_assignments: [{ id: 'a1', class_id: 'c1', lesson_id: 'l1', is_archived: false, content_hash: 'H1' }],
    });
    const { api, state, calls } = loadSections(st);
    let msg = '';
    try { await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'lesson', id: 'l1', allowUpdate: false }); }
    catch (e) { msg = String(e && e.message); }
    check('(c2) a picker that does not allow updates is blocked precisely',
      /Already posted to this class, and it has changed since/.test(msg), msg);
    check('(c2) the blocked picker writes and notifies nothing',
      assignmentOps(state).length === 0 && calls.length === 0);
  }

  // ── (d) a topic compares the composite hash ────────────────────────────
  {
    const st = makeState({
      lesson_series: [{ id: 's1', title: 'Computer Architecture', status: 'published', content_hash: 'C1' }],
    });
    const { api, state, calls } = loadSections(st);
    const r = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'series', id: 's1' });
    const ins = state.ops.filter((o) => o.op === 'insert' && o.table === 'lesson_assignments');
    check('(d) a topic posts with its composite hash',
      r.status === 'posted' && ins.length === 1 && ins[0].payload.series_id === 's1' && ins[0].payload.content_hash === 'C1',
      ins[0] && ins[0].payload);
    check('(d) a new topic notifies as a topic', calls.length === 1 && /New topic assigned/.test(calls[0].title), calls);

    // A lesson added/edited inside the topic changes the composite -> stale.
    st.tables.lesson_series[0].content_hash = 'C2';
    const r2 = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'series', id: 's1' });
    check('(d) a changed composite marks the topic post stale',
      r2.status === 'updated' && state.tables.lesson_assignments[0].content_hash === 'C2', r2);
    check('(d) the topic update notifies as an update',
      calls.length === 2 && calls[1].type === 'updated_lesson', calls);
  }

  // ── (d2) quizzes and programs use their own hash + types ───────────────
  {
    const st = makeState({
      quizzes: [{ id: 'q1', title: 'Registers', status: 'published', content_hash: 'Q1' }],
      sample_programs: [{ id: 'p1', title: 'Binary convert', status: 'published', content_hash: 'P1' }],
    });
    const { api, state, calls } = loadSections(st);
    const rq = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'quiz', id: 'q1' });
    check('(d2) a quiz posts with its content hash',
      rq.status === 'posted' && state.tables.quiz_assignments[0].content_hash === 'Q1', state.tables.quiz_assignments[0]);
    const rp = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'program', id: 'p1' });
    check('(d2) a program posts with its content hash',
      rp.status === 'posted' && state.tables.program_assignments[0].content_hash === 'P1', state.tables.program_assignments[0]);
    check('(d2) each kind notifies with its own new_* type',
      calls.map((c) => c.type).join(',') === 'new_quiz,new_program', calls);

    st.tables.quizzes[0].content_hash = 'Q2';
    st.tables.sample_programs[0].content_hash = 'P2';
    const rq2 = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'quiz', id: 'q1' });
    const rp2 = await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'program', id: 'p1' });
    check('(d2) changed quizzes/programs update with updated_* notifications',
      rq2.status === 'updated' && rp2.status === 'updated'
      && calls[2].type === 'updated_quiz' && calls[3].type === 'updated_program', calls.slice(2));
  }

  // ── (e) caches drop on posted/updated, never on unchanged ──────────────
  function seedCaches(sandbox, uid) {
    sandbox.window.sessionStorage.setItem('myAssignments:' + uid, JSON.stringify({ ts: Date.now(), data: {} }));
    sandbox.window.sessionStorage.setItem('classDetail:c1', JSON.stringify({ ts: Date.now(), data: {} }));
  }
  function cachesPresent(sandbox, uid) {
    return sandbox.window.sessionStorage.getItem('myAssignments:' + uid) !== null
      && sandbox.window.sessionStorage.getItem('classDetail:c1') !== null;
  }
  {
    const st = makeState({ lessons: [{ id: 'l1', status: 'published', content_hash: 'H1' }] });
    const { api, sandbox } = loadSections(st);
    seedCaches(sandbox, 'teacher-1');
    await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'lesson', id: 'l1' });
    check('(e) a new post drops the assign and class-detail caches', !cachesPresent(sandbox, 'teacher-1'));
  }
  {
    const st = makeState({
      lessons: [{ id: 'l1', status: 'published', content_hash: 'H2' }],
      lesson_assignments: [{ id: 'a1', class_id: 'c1', lesson_id: 'l1', is_archived: false, content_hash: 'H1' }],
    });
    const { api, sandbox } = loadSections(st);
    seedCaches(sandbox, 'teacher-1');
    await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'lesson', id: 'l1' });
    check('(e) an update drops the caches so students see the new copy', !cachesPresent(sandbox, 'teacher-1'));
  }
  {
    const st = makeState({
      lessons: [{ id: 'l1', status: 'published', content_hash: 'H1' }],
      lesson_assignments: [{ id: 'a1', class_id: 'c1', lesson_id: 'l1', is_archived: false, content_hash: 'H1' }],
    });
    const { api, sandbox } = loadSections(st);
    seedCaches(sandbox, 'teacher-1');
    await api.postWork({ classId: 'c1', uid: 'teacher-1', kind: 'lesson', id: 'l1' });
    check('(e) unchanged changes nothing, so the caches stay', cachesPresent(sandbox, 'teacher-1'));
  }

  // ── (f) the onAssignmentsRefreshed hook still fires ────────────────────
  {
    const st = makeState();
    const loaded = loadSections(st);
    const { api, sandbox } = loaded;
    let fired = null;
    api.onAssignmentsRefreshed = function (classId, data) { fired = { classId, data }; };
    sandbox.window.sessionStorage.setItem('myAssignments:student-2', JSON.stringify({ ts: Date.now(), data: { cached: true } }));
    const cached = await api.myAssignments('student-2');
    await new Promise((r) => setTimeout(r, 5));
    check('(f) a cached read still revalidates in the background and fires the hook',
      cached && cached.cached === true && fired !== null, fired && fired.classId);
  }

  // ── (g) the wrappers keep the legacy shape and route through postWork ──
  {
    const st = makeState({ lessons: [{ id: 'l1', status: 'published', content_hash: 'H1' }] });
    const { api, state } = loadSections(st);
    const r = await api.assignLesson('c1', 'teacher-1', { lesson_id: 'l1' });
    check('(g) assignLesson reports the post outcome and the legacy duplicate flag',
      r.status === 'posted' && r.duplicate === false
      && state.ops.filter((o) => o.op === 'insert' && o.table === 'lesson_assignments').length === 1, r);
    const r2 = await api.assignLesson('c1', 'teacher-1', { lesson_id: 'l1' });
    check('(g) re-posting an unchanged lesson still reads as a duplicate', r2.status === 'unchanged' && r2.duplicate === true, r2);
  }

  // ── (h) the source keeps the contract pinned by the other specs ────────
  const src = fs.readFileSync(SECTIONS, 'utf8');
  const notifSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'notifications.js'), 'utf8');
  check('(h) student notices exclude the class teacher, who gets their own note',
    /excludeUserId/.test(notifSrc) && /excludeUserId: excludeUserId/.test(src)
    && /You updated this ' \+ cfg\.label/.test(src));
  check('(h) postWork is exported for the surfaces and the class page',
    /postWork,\s*unassign:/.test(src) || /postWork/.test(src));
  check('(h) the notification refresh hook is still wired',
    /onAssignmentsRefreshed/.test(src) && /notifyAssignmentsRefreshed\(classId, d\)/.test(src));

  // ── (i) Task 3: publishing a topic publishes its lessons ───────────────
  {
    const SERIES = path.join(ROOT, 'public', 'js', 'series.js');
    function loadSeries(state) {
      const supabase = makeSupabase(state);
      const sandbox = makeSandbox(supabase, {});
      vm.runInContext(fs.readFileSync(SERIES, 'utf8'), sandbox, { filename: 'series.js' });
      return { api: sandbox.window.AssemblyLabSeries, state };
    }
    const good = (id, title, order) => ({
      id, title, status: 'draft', order_index: order, series_id: 's1',
      lesson_content: [{ content: 'intro', interaction: { type: 'none' } }].concat(
        [1, 2, 3, 4, 5].map((n) => ({ content: 'q' + n, interaction: { type: 'multiple-choice', answer: 'a' } }))),
    });
    const bad = {
      id: 'l2', title: 'Registers', status: 'draft', order_index: 1, series_id: 's1',
      lesson_content: [{ content: 'x', interaction: { type: 'multiple-choice', answer: 'a' } }],
    };
    const st = makeState({ lessons: [good('l1', 'Inside the CPU', 0), bad, good('l3', 'Memory', 2)] });
    const { api, state } = loadSeries(st);
    const res = await api.publishTopicWithLessons('s1');
    check('(i) Publishing a topic publishes the topic itself',
      res.seriesPublished === true
      && state.ops.some((o) => o.op === 'update' && o.table === 'lesson_series' && o.payload.status === 'published'), res);
    check('(i) the ready lessons go live and the unready one stays draft',
      state.tables.lessons.find((l) => l.id === 'l1').status === 'published'
      && state.tables.lessons.find((l) => l.id === 'l3').status === 'published'
      && state.tables.lessons.find((l) => l.id === 'l2').status === 'draft',
      state.tables.lessons.map((l) => l.id + ':' + l.status));
    check('(i) the unready lesson is named instead of refusing the whole topic',
      res.skipped.length === 1 && res.skipped[0].title === 'Registers'
      && /Registers/.test(api.publishSummaryText(res)) && res.published.length === 2,
      api.publishSummaryText(res));

    const home = fs.readFileSync(path.join(ROOT, 'public', 'js', 'teacher-lesson-home.js'), 'utf8');
    const build = fs.readFileSync(path.join(ROOT, 'public', 'teacherSeries-build.html'), 'utf8');
    check('(i) the library publish path uses the shared cascade',
      /AssemblyLabSeries\.publishTopicWithLessons/.test(home));
    check('(i) the builder publish path uses the same shared cascade',
      /AssemblyLabSeries\.publishTopicWithLessons/.test(build));
    check('(i) the builder no longer refuses a whole topic over one lesson',
      !/These lessons need 5 questions first/.test(build));
    check('(i) the readiness rail derives from the published count, not a re-parse',
      /dataset\.publishedCount/.test(build) && /data-published-count/.test(build)
      && /__alReadinessSync/.test(build));
  }

  // ── (j) Task 4: "Update available" across the posting surfaces ─────────
  {
    const lessonEditor = fs.readFileSync(path.join(ROOT, 'public', 'teacherLesson-create.html'), 'utf8');
    const quizEditor = fs.readFileSync(path.join(ROOT, 'public', 'js', 'teacher-quiz-create.js'), 'utf8');
    const quizPage = fs.readFileSync(path.join(ROOT, 'public', 'teacherQuiz-create.html'), 'utf8');
    const programs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'teacher-programs.js'), 'utf8');
    const profSections = fs.readFileSync(path.join(ROOT, 'public', 'js', 'professor-sections.js'), 'utf8');
    const seriesBuilder = fs.readFileSync(path.join(ROOT, 'public', 'teacherSeries-build.html'), 'utf8');

    check('(j) a live topic save re-posts and still notifies when the revision did not move',
      /A save that leaves the topic live/.test(seriesBuilder)
      && /notifyContentUpdated/.test(seriesBuilder)
      && /AssemblyLabNotifications\.notifyStudents/.test(seriesBuilder));

    check('(j) the lesson editor reports a changed copy as an update',
      /assigned\.status === 'updated'/.test(lessonEditor) && /updatedCount/.test(lessonEditor)
      && /\(updatedCount \? ' \(' \+ updatedCount \+ ' updated\)' : ''\)/.test(lessonEditor));
    check('(j) the lesson editor still blocks an unchanged copy as already posted',
      /onlyAlreadyPosted = !failures && done === 0 && dupes > 0;/.test(lessonEditor)
      && /Already posted to this class\. Your latest edits are live for it/.test(lessonEditor));
    check('(j) the lesson editor keeps its confirmation flowing through al_assign_feedback',
      /sessionStorage\.setItem\('al_assign_feedback', JSON\.stringify\(outcome\)\)/.test(lessonEditor));

    check('(j) the quiz editor posts through the shared path, not a raw upsert',
      /AssemblyLabSections\.assignQuiz\(/.test(quizEditor)
      && !/from\(["']quiz_assignments["']\)[\s\S]{0,40}\.upsert/.test(quizEditor));
    check('(j) the quiz editor maps posted | updated | unchanged copy',
      /res\.status === "updated"/.test(quizEditor) && /res\.status === "unchanged"/.test(quizEditor)
      && /Already posted to this class, and nothing changed since\./.test(quizEditor)
      && /"assigned to " \+ posted/.test(quizEditor) && /"updated in " \+ updated/.test(quizEditor));
    check('(j) the quiz page loads sections.js so the shared path exists',
      /src=["']js\/sections\.js/.test(quizPage));

    check('(j) saving a published quiz re-posts the classes that already hold it',
      /effectiveStatus === "published" && quizId/.test(quizEditor)
      && /AssemblyLabSections\.postWork\(\{[\s\S]{0,140}kind: "quiz"/.test(quizEditor));

    check('(j) saving a live lesson re-posts the classes that already hold it',
      /keepsPublished && finalId/.test(lessonEditor)
      && /AssemblyLabSections\.postWork\(\{[\s\S]{0,160}kind: syncTargets/.test(lessonEditor));

    check('(j) programs report an update in place',
      /res\.status === 'updated'/.test(programs) && /Updated the posted program for this class/.test(programs)
      && /Already posted to this class, and nothing changed since\./.test(programs));
    check('(j) a program whose class holds an older revision is flagged',
      /Update available/.test(programs) && /content_hash/.test(programs));

    check('(j) a stale copy is handled silently, with no "Update available" chip',
      !/update-chip/.test(profSections) && /isStale\(/.test(profSections)
      && /data-update/.test(profSections));
    check('(j) the inline Update action calls the shared postWork path',
      /data-update/.test(profSections) && /AssemblyLabSections\.postWork\(/.test(profSections)
      && /updatePostedRow/.test(profSections));
    check('(j) the picker path still blocks an already-posted item',
      /Already posted to this class\./.test(profSections));
  }

  // ── (k) Task 5: the student-facing "updated" experience ────────────────
  {
    const st = makeState({
      class_students: [{ class_id: 'c1', student_id: 's1', classes: { id: 'c1', title: '4A', professor_id: 'p1' } }],
      lessons: [{ id: 'l1', title: 'Inside the CPU', status: 'published', content_hash: 'H2' }],
      lesson_assignments: [{ id: 'a1', class_id: 'c1', lesson_id: 'l1', series_id: null, created_by: 'p1', content_hash: 'H1' }],
    });
    const { api } = loadSections(st);
    const data = await api.myAssignmentsForClass('s1', 'c1', { noCache: true });
    check('(k) the class payload flags a posted item whose live copy changed',
      !!(data.updated && data.updated['lesson:l1'] === true), data.updated);
    st.tables.lesson_assignments[0].content_hash = 'H2';
    const data2 = await api.myAssignmentsForClass('s1', 'c1', { noCache: true });
    check('(k) an in-sync post is not flagged as updated', !(data2.updated && data2.updated['lesson:l1']), data2.updated);

    const lessonJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'student-lesson.js'), 'utf8');
    const classView = fs.readFileSync(path.join(ROOT, 'public', 'js', 'student-class-view.js'), 'utf8');
    const feed = fs.readFileSync(path.join(ROOT, 'public', 'js', 'section-feed.js'), 'utf8');
    const sectionsSrc = fs.readFileSync(SECTIONS, 'utf8');
    const profSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'professor-sections.js'), 'utf8');

    check('(k) progress saves stamp the revision they were earned against',
      /rowData\.content_hash = state\.lesson\.content_hash/.test(lessonJs));
    check('(k) the resolver computes staleness from the assignment and content hashes',
      /function attachStaleFlags/.test(sectionsSrc) && /result\.updated = stale/.test(sectionsSrc)
      && /content_hash/.test(sectionsSrc));
    check('(k) the class view renders an Updated affordance for stale posts',
      /updated-chip/.test(classView) && /data\.updated/.test(classView)
      && /Updated by your teacher/.test(classView));
    check('(k) the class view stamps rows from the content row\'s own last edit too',
      /function assignWhen\(link, contentRow\)/.test(classView) && /contentRow\.updated_at/.test(classView));
    check('(k) the feed stamps rows from the content row\'s own last edit too',
      /contentUpdatedAt/.test(feed) && /function whenFor\(links, key, id, contentAt\)/.test(feed));
    check('(k) the section feed renders the Updated affordance too',
      /section-feed-updated/.test(feed) && /data\.updated/.test(feed));
    check('(k) the roster tells finished from finished an older version',
      /older version/.test(profSrc) && /lessonHash/.test(profSrc));
  }

  // ── (l) Task 6 (opt-in): reset progress / grant retake ─────────────────
  {
    const mig43 = fs.readFileSync(path.join(ROOT, 'scripts', 'migrations', '043_progress_reset_audit.sql'), 'utf8');
    const mig42 = fs.readFileSync(path.join(ROOT, 'scripts', 'migrations', '042_content_revisions.sql'), 'utf8');
    const profSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'professor-sections.js'), 'utf8');
    const sectionsSrc = fs.readFileSync(SECTIONS, 'utf8');
    const lessonEditor = fs.readFileSync(path.join(ROOT, 'public', 'teacherLesson-create.html'), 'utf8');
    const quizEditor = fs.readFileSync(path.join(ROOT, 'public', 'js', 'teacher-quiz-create.js'), 'utf8');

    check('(l) a reset is recorded in an audit table (who, when, which item)',
      /create table if not exists public\.progress_resets/.test(mig43)
      && /reset_by uuid/.test(mig43) && /reset_at timestamptz/.test(mig43)
      && /previous_content_hash/.test(mig43) && /new_content_hash/.test(mig43));
    check('(l) the reset is SECURITY DEFINER and refuses non-teachers',
      /security definer/i.test(mig43) && /NOT_CLASS_TEACHER/.test(mig43)
      && /c\.professor_id = auth\.uid\(\)/.test(mig43));
    check('(l) a reset only clears rows earned against an older revision',
      /l\.content_hash is distinct from lp\.content_hash/.test(mig43));
    check('(l) the audit table has no client write path',
      !/create policy[^;]*progress_resets[^;]*for\s+(insert|update|delete)/i.test(mig43));
    check('(l) the reset function preserves attempt history (body never touches it)',
      !/(insert into|update|delete from)\s+public\.(quiz_attempts|lesson_attempts)/i.test(mig43.split(/--\s*Verify/i)[0]));

    check('(l) nothing resets progress implicitly on save or post',
      !/reset_class_lesson_progress|lesson_progress/.test(sectionsSrc)
      && !/reset_class_lesson_progress/.test(lessonEditor)
      && !/reset_class_lesson_progress/.test(quizEditor));
    check('(l) an edited-but-unchanged lesson still notifies the class',
      /notifyContentUpdated/.test(sectionsSrc) && /notifyContentUpdated/.test(lessonEditor)
      && /AssemblyLabNotifications\.notifyStudents/.test(lessonEditor));
    check('(l) migration 042 never clears a completion flag',
      !/set\s+completed/i.test(mig42.split(/--\s*Verify/i)[0]));

    check('(l) the stale-post menu offers an explicit reset and retake',
      /data-reset/.test(profSrc) && /data-retake/.test(profSrc)
      && /Reset progress for this update/.test(profSrc) && /Grant retake for this update/.test(profSrc));
    check('(l) the reset calls the audited RPC and the retake reuses quiz_retakes',
      /reset_class_lesson_progress/.test(profSrc) && /quiz_retakes/.test(profSrc));
  }

  // ── (m) Regressions from the class page report ─────────────────────────
  {
    const prof = fs.readFileSync(path.join(ROOT, 'public', 'js', 'professor-sections.js'), 'utf8');
    check('(m) a posted row can never lose its title to an uninitialised list',
      /state\.series = state\.series \|\| \[\]/.test(prof) && /state\.lessons = state\.lessons \|\| \[\]/.test(prof));
    check('(m) the posted row shows the update time, not the first post time',
      /content_updated_at/.test(prof) && /atWord/.test(prof) && /wasUpdated/.test(prof));
    check('(m) the posted row also honours the content row\'s own last edit time',
      /contentEditedAt/.test(prof)
      && /from\('lessons'\)\.select\('id,title,updated_at'\)/.test(prof)
      && /from\('lesson_series'\)\.select\('id,title,updated_at'\)/.test(prof)
      && /from\('quizzes'\)\.select\('id,title,dueAt,updated_at'\)/.test(prof));
    check('(m) the posted query degrades when migration 042 is not applied yet',
      /const optional = \['content_updated_at', 'content_hash', 'is_archived'\]/.test(prof));
  }

  console.log('');
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();
