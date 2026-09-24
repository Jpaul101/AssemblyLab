/* AssemblyLab sections.js — shared helper for Sectioning (reuse classes/class_students)
 * Requires: window.supabase (from supabase-config.js), authenticated session.
 * Tables (020): classes, class_students, lesson_assignments, quiz_assignments, lesson_series
 */
(function (global) {
  'use strict';

  function sb() {
    if (!global.supabase || typeof global.supabase.from !== 'function') throw new Error('Supabase unavailable');
    return global.supabase;
  }

  async function sessionUser() {
    const { data: { session } } = await sb().auth.getSession();
    if (!session || !session.user) { window.location.href = 'login.html'; throw new Error('redirect'); }
    return session.user;
  }

  // ---- Professor ----
   async function myClasses(profUid) {
     // Manual-only classes: teachers see ONLY their own classes
     // (including archived ones so they can restore them).
     // Students only see non-archived classes they are a member of.
     const { data, error } = await sb().from('classes')
       .select('*')
       .eq('professor_id', profUid)
       .order('title');
     if (error) throw error;
     const { data: { session } } = await sb().auth.getSession();
     const isOwner = session?.user?.id === profUid;
     if (!isOwner && data) {
       return data.filter(c => !c.is_archived);
     }
     return data || [];
   }
    async function archiveClass(classId) {
      var classTitle = await fetchClassTitle(classId);
      const { data, error } = await sb().rpc('archive_class', { p_class_id: classId });
      if (error) throw error;
      try { await notifyAssign(classId, 'class_archived', 'Class archived: ' + classTitle, 'This class has been archived by your teacher.', 'my-class.html'); } catch (e) {}
      return data;
    }
   async function restoreClass(classId) {
     const { data, error } = await sb().rpc('restore_class', { p_class_id: classId });
     if (error) throw error;
     return data;
   }
   async function createClass(profUid, fields) {
    const payload = {
      professor_id: profUid,
      title: String(fields.title || '').trim(),
      program: String(fields.program || '').trim(),
      year_level: String(fields.year_level || '').trim()
    };
    if (!payload.title) throw new Error('Section name required (e.g. BSIT 3-A)');
    const { data, error } = await sb().from('classes').insert(payload).select('*').single();
    if (error) throw error;
    return data;
  }
  async function classRoster(classId) {
    // join via user_profiles for display
    const { data: members, error } = await sb().from('class_students').select('*').eq('class_id', classId);
    if (error) throw error;
    const ids = (members || []).map(m => m.student_id).filter(Boolean);
    let profiles = [];
    if (ids.length) {
      const { data } = await sb().from('user_profiles').select('id,email,firstname,lastname,student_id,section').in('id', ids);
      profiles = data || [];
    }
    // Profile photos (uploaded via profile settings) for roster avatars.
    // Separate guarded query: if photo columns are ever restricted, the
    // roster still renders and avatars fall back to initials.
    let photos = {};
    if (ids.length) {
      try {
        const { data, error } = await sb().from('user_profiles').select('id,profilePhotoUrl,profilePhotoDataUrl').in('id', ids);
        if (error) throw error;
        (data || []).forEach(function (p) {
          const url = p.profilePhotoUrl || p.profilePhotoDataUrl || '';
          if (url) photos[p.id] = url;
        });
      } catch (e) { photos = {}; }
    }
    return { members: members || [], profiles, photos };
  }
  async function enrollByEmail(classId, email) {
    const em = String(email || '').trim().toLowerCase();
    if (!em) throw new Error('Email required');
    const { data: prof } = await sb().from('user_profiles').select('id').ilike('email', em).maybeSingle();
    if (!prof) throw new Error('No user with that email');
    const { error } = await sb().from('class_students').upsert({ class_id: classId, student_id: prof.id }, { onConflict: 'class_id,student_id' });
    if (error) throw error;
    return prof.id;
  }
  // ---- Class codes + roster copy (Classroom-style joining) ----
  const CLASS_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function randomClassCode() {
    let code = '';
    for (let i = 0; i < 6; i++) code += CLASS_CODE_ALPHABET.charAt(Math.floor(Math.random() * CLASS_CODE_ALPHABET.length));
    return code;
  }
  async function mintClassCode(classId) {
    // Unique index on share_code turns collisions into a retryable error.
    for (let i = 0; i < 8; i++) {
      const code = randomClassCode();
      const { error } = await sb().from('classes').update({ share_code: code }).eq('id', classId);
      if (!error) return code;
    }
    throw new Error('Could not mint a class code, try again');
  }
  async function ensureClassCode(classRow) {
    const existing = String((classRow && classRow.share_code) || '').trim().toUpperCase();
    if (existing) return existing;
    if (!classRow || !classRow.id) throw new Error('Select a section first.');
    return mintClassCode(classRow.id);
  }
  async function copyClassRoster(srcId, dstId) {
    if (!srcId || !dstId) throw new Error('Pick a section to copy from.');
    if (srcId === dstId) throw new Error('Pick a different section to copy from.');
    const [src, dst] = await Promise.all([classRoster(srcId), classRoster(dstId)]);
    const srcIds = [...new Set((src.members || []).map(m => m.student_id).filter(Boolean))];
    if (!srcIds.length) throw new Error('That section has no students yet.');
    const dstIds = new Set((dst.members || []).map(m => m.student_id).filter(Boolean));
    const fresh = srcIds.filter(id => !dstIds.has(id));
    if (fresh.length) {
      const { error } = await sb().from('class_students')
        .upsert(fresh.map(id => ({ class_id: dstId, student_id: id })), { onConflict: 'class_id,student_id' });
      if (error) throw error;
    }
    return { added: fresh.length, existing: srcIds.length - fresh.length };
  }
  async function joinClassByCode(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!c) throw new Error('Enter the class code');
    try {
      const { data, error } = await sb().rpc('join_class_by_code', { p_code: c });
      if (!error) return data;
      const m = String(error.message || '');
      if (/INVALID_CODE/i.test(m)) throw new Error('No class uses that code .  check it and try again');
      if (!/not exist|schema cache|function|not found|PGRST202/i.test(m)) throw error;
      // RPC missing from the database (migration 022 not applied) — fall through to direct path.
    } catch (e) {
      const m = String((e && e.message) || '');
      if (/No class uses that code/.test(m)) throw e;
      if (!/not exist|schema cache|function|not found|PGRST202|Failed to fetch|Load failed|network/i.test(m)) throw e;
      // RPC missing .  fall through to direct path.
    }
    // Fallback when migration 022_join is not deployed: direct lookup + insert.
    // Works only if RLS permits; otherwise the errors below say to apply 022.
    const { data: { session } } = await sb().auth.getSession();
    const uid = session && session.user && session.user.id;
    if (!uid) throw new Error('Sign in again to join.');
    let cls = null;
    try {
      const found = await sb().from('classes').select('id,title').eq('share_code', c).maybeSingle();
      if (found.error) throw found.error;
      cls = found.data || null;
    } catch (e) {
      throw new Error('Join service unavailable .  ask your teacher to apply migration 022_class_join_codes.');
    }
    if (!cls) throw new Error('No class uses that code .  check it and try again');
    try {
      const { error: insErr } = await sb().from('class_students')
        .upsert({ class_id: cls.id, student_id: uid }, { onConflict: 'class_id,student_id' });
      if (insErr) throw insErr;
    } catch (e) {
      throw new Error('Could not join .  ask your teacher to apply migration 022_class_join_codes.');
    }
    return { class_id: cls.id, title: cls.title, joined: true };
  }
  async function leaveClass(classId) {
    const id = String(classId || '').trim();
    if (!id) throw new Error('Missing class');
    // Prefer a dedicated RPC when deployed (mirrors join_class_by_code:
    // SECURITY DEFINER so the server stays authoritative). Missing-function
    // errors fall through to the direct delete below; any other RPC error
    // is authoritative and is rethrown.
    try {
      const probe = await sb().rpc('leave_class_by_code', { p_class_id: id });
      if (!probe.error) return probe.data;
      const m = String((probe.error && probe.error.message) || '');
      // Known RPC errors — rethrow with a clear message.
      if (/NOT_AUTHENTICATED/i.test(m)) throw new Error('Sign in again to leave this section.');
      if (/NOT_A_MEMBER/i.test(m)) throw new Error('You are not a member of this class.');
      // Missing function — fall through to direct delete.
      if (!/not exist|schema cache|function|not found/i.test(m)) throw probe.error;
    } catch (e) {
      const m = String((e && e.message) || '');
      if (/permission|denied|policy|not allowed|RLS/i.test(m)) throw new Error('Could not leave .  ask your teacher to remove you.');
      if (!/not exist|schema cache|function|not found|Failed to fetch|Load failed|network/i.test(m)) throw e;
      // Unknown RPC failure — still try the direct delete so the server decides.
    }
    const { data: { session } } = await sb().auth.getSession();
    const uid = session && session.user && session.user.id;
    if (!uid) throw new Error('Sign in again to leave this section.');
    const { error } = await sb().from('class_students').delete().eq('class_id', id).eq('student_id', uid);
    if (error) {
      if (/permission|policy|denied|not allowed|RLS|violates/i.test(String(error.message || ''))) {
        throw new Error('Could not leave .  ask your teacher to remove you.');
      }
      throw error;
    }
  }
  // Once-only guard: lesson_assignments has no unique constraint (unlike
  // quiz/program assignments), so check for a live row before inserting.
  // Archived rows are ignored so re-posting after Remove still works.
  // Limit() reads (never maybeSingle): pairs duplicated before this guard
  // existed match 2+ rows, and maybeSingle errors on those instead of
  // finding them — which re-inserted forever.
  async function findActiveLessonAssign(classId, opts) {
    const key = opts && opts.series_id ? ['series_id', opts.series_id]
      : opts && opts.lesson_id ? ['lesson_id', opts.lesson_id] : null;
    if (!key) return null;
    const base = (cols) => sb().from('lesson_assignments').select(cols).eq('class_id', classId).eq(key[0], key[1]);
    const pickActive = (rows) => (rows || []).filter(r => !r || r.is_archived === false || r.is_archived == null);
    // content_hash arrives with migration 042 and is_archived with 023: a DB
    // without either errors on that column, and mistaking a structural error for
    // "no row" would re-insert a duplicate. Probe richest-first and fall back.
    const load = async (cols, archived) => {
      let q = base(cols);
      if (archived) q = q.eq('is_archived', false);
      const r = await q.order('created_at', { ascending: true }).limit(10);
      if (r && r.error) throw r.error;
      return (r && r.data) || [];
    };
    const attempts = [
      ['id,created_at,content_hash', true],
      ['id,created_at', true],
      ['id,created_at,content_hash', false],
      ['id,created_at', false]
    ];
    let rows = [];
    for (let i = 0; i < attempts.length; i++) {
      try { rows = await load(attempts[i][0], attempts[i][1]); break; }
      catch (e) {
        if (!/content_hash|is_archived|column|schema cache/i.test(String((e && e.message) || ''))) throw e;
      }
    }
    try {
      const active = pickActive(rows);
      if (!active.length) return null;
      // Collapse pre-existing duplicate pairs back to one (keep earliest).
      if (active.length > 1) collapseDuplicateLessonAssigns(active.slice(1));
      return active[0];
    } catch (e) { /* treat as none — insert proceeds */ }
    return null;
  }
  // Best-effort cleanup of duplicate rows. Fire-and-forget: cleanup must
  // never block (or fail) the assignment itself.
  function collapseDuplicateLessonAssigns(extras) {
    try {
      const ids = (extras || []).map(r => r && r.id).filter(Boolean);
      if (!ids.length) return;
      sb().from('lesson_assignments').delete().in('id', ids).then(
        () => { try { console.info('Collapsed ' + ids.length + ' duplicate lesson assignment(s).'); } catch (e) {} },
        () => {}
      );
    } catch (e) {}
  }
  async function assignLesson(classId, uid, opts, contentHash) {
    const existing = await findActiveLessonAssign(classId, opts);
    if (existing) return { ...(existing || {}), duplicate: true };
    const payload = { class_id: classId, created_by: uid };
    if (opts.series_id) payload.series_id = opts.series_id;
    if (opts.lesson_id) payload.lesson_id = opts.lesson_id;
    if (contentHash) { payload.content_hash = contentHash; payload.content_updated_at = new Date().toISOString(); }
    const { error } = await sb().from('lesson_assignments').insert(payload);
    if (error) throw error;
    return { duplicate: false };
  }
  async function assignQuiz(classId, uid, quizId, contentHash) {
    const payload = { class_id: classId, quiz_id: quizId, created_by: uid };
    if (contentHash) { payload.content_hash = contentHash; payload.content_updated_at = new Date().toISOString(); }
    const { error } = await sb().from('quiz_assignments').upsert(
      payload,
      { onConflict: 'class_id,quiz_id' });
    if (error) throw error;
  }
  async function assignProgram(classId, uid, programId, contentHash) {
    const payload = { class_id: classId, program_id: programId, created_by: uid };
    if (contentHash) { payload.content_hash = contentHash; payload.content_updated_at = new Date().toISOString(); }
    const { error } = await sb().from('program_assignments').upsert(
      payload,
      { onConflict: 'class_id,program_id' });
    if (error) throw error;
  }
  async function unassign(table, id) {
    const { error } = await sb().from(table).delete().eq('id', id);
    if (error) throw error;
  }

  // ---- Student ----
  async function myMemberships(studentUid) {
    const { data, error } = await sb().from('class_students').select('class_id, classes(id,title,professor_id,program,year_level,is_archived)').eq('student_id', studentUid);
    if (error) throw error;
    return data || [];
  }
  const ASSIGN_CACHE_TTL = 60000;
  function assignCacheKey(uid, classId) { return 'myAssignments:' + String(uid) + (classId ? ':' + String(classId) : ''); }
  function readAssignCache(uid, classId) {
    try {
      const raw = sessionStorage.getItem(assignCacheKey(uid, classId));
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.ts || Date.now() - p.ts > ASSIGN_CACHE_TTL) return null;
      return p.data;
    } catch (e) { return null; }
  }
  function writeAssignCache(uid, classId, data) {
    try { sessionStorage.setItem(assignCacheKey(uid, classId), JSON.stringify({ ts: Date.now(), data })); } catch (e) {}
  }
  function invalidateAssignCache(uid) {
    try {
      const keys = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.indexOf('myAssignments:' + String(uid)) === 0) keys.push(k);
      }
      keys.forEach(k => sessionStorage.removeItem(k));
    } catch (e) {}
  }

  async function myAssignments(studentUid, opts) {
    const useCache = !(opts && opts.noCache);
    if (useCache) {
      const cached = readAssignCache(studentUid, '');
      if (cached) {
        // background refresh without blocking
        setTimeout(() => myAssignments(studentUid, { noCache: true }).then(d => { writeAssignCache(studentUid, '', d); notifyAssignmentsRefreshed('', d); }).catch(()=>{}), 0);
        return cached;
      }
    }
    const mem = await myMemberships(studentUid);
    const classIds = mem.map(m => m.class_id).filter(Boolean);
    if (!classIds.length) {
      const empty = { classes: [], lessons: [], quizzes: [], series: [], programs: [], profMap: {}, lessonLinks: [], quizLinks: [], programLinks: [] };
      if (useCache) writeAssignCache(studentUid, '', empty);
      return empty;
    }
    const classes = mem.map(m => m.classes).filter(Boolean);
    // professor names
    const profIds = [...new Set(classes.map(c => c.professor_id).filter(Boolean))];
    let profMap = {};
    if (profIds.length) {
      const { data } = await sb().from('user_profiles').select('id,firstname,lastname,email').in('id', profIds);
      (data || []).forEach(p => { profMap[p.id] = ((p.firstname || '') + ' ' + (p.lastname || '')).trim() || p.email; });
    }
    const { data: la } = await sb().from('lesson_assignments').select('*').in('class_id', classIds);
    const { data: qa } = await sb().from('quiz_assignments').select('*').in('class_id', classIds);
    const { data: pa } = await sb().from('program_assignments').select('*').in('class_id', classIds);
    const lessonIds = [...new Set((la || []).map(x => x.lesson_id).filter(Boolean))];
    const seriesIds = [...new Set((la || []).map(x => x.series_id).filter(Boolean))];
    const quizIds = [...new Set((qa || []).map(x => x.quiz_id).filter(Boolean))];
    const programIds = [...new Set((pa || []).map(x => x.program_id).filter(Boolean))];
    let lessons = [], series = [], quizzes = [], programs = [];
    if (lessonIds.length) {
      const { data } = await sb().from('lessons').select('id,title,description,status,series_id,order_index,content_hash,updated_at,created_by_name,created_by_email').in('id', lessonIds).eq('status', 'published');
      lessons = data || [];
    }
    if (seriesIds.length) {
      const { data } = await sb().from('lesson_series').select('*').in('id', seriesIds).eq('status', 'published');
      series = data || [];
    }
    if (quizIds.length) {
      const { data } = await sb().from('quizzes').select('id,title,description,difficulty,durationMinutes,dueAt,content_hash,updated_at').in('id', quizIds).eq('status', 'published');
      quizzes = data || [];
    }
    if (programIds.length) {
      const { data } = await sb().from('sample_programs').select('id,title,description,difficulty,status,created_by,content_hash,updated_at').in('id', programIds).eq('status', 'published');
      programs = data || [];
    }
    const result = { classes, profMap, lessons, series, quizzes, programs, lessonLinks: la || [], quizLinks: qa || [], programLinks: pa || [] };
    attachStaleFlags(result);
    await attachLockedSummaries(result, classIds);
    if (useCache) writeAssignCache(studentUid, '', result);
    return result;
  }

  // Items that are assigned but no longer published are hidden twice: RLS keeps
  // the row from students (029_scope_published_content.sql) and the queries above
  // filter status = 'published'. The product rule is that the student should
  // still SEE the assigned work but not be able to open it, so fill the gap with
  // metadata only.
  //
  // Titles come from public.my_assigned_summaries() (migration 041), which is
  // SECURITY DEFINER and returns title/description/status/client-safe due date
  // for items assigned to the caller's own classes — no lesson content, no quiz
  // questions, which is what keeps a locked item unopenable. If that migration
  // has not been applied the RPC errors and we still emit the locked entries,
  // just without titles, so the list degrades to a generic label instead of
  // silently dropping the work again.
  const LOCKED_KINDS = { lesson: 'lockedLessons', series: 'lockedSeries', quiz: 'lockedQuizzes', program: 'lockedPrograms' };

  async function fetchAssignedSummaries(classIds) {
    const out = { lesson: {}, series: {}, quiz: {}, program: {} };
    try {
      const arg = (classIds && classIds.length === 1) ? classIds[0] : null;
      const { data, error } = await sb().rpc('my_assigned_summaries', { p_class_id: arg });
      if (error) throw error;
      (data || []).forEach(function (row) {
        if (!row || !row.kind) return;
        const bucket = out[String(row.kind)];
        if (!bucket) return;
        bucket[String(row.item_id)] = {
          id: row.item_id,
          title: row.title || '',
          description: row.description || '',
          status: row.status || '',
          dueAt: row.due_at || null
        };
      });
    } catch (e) {
      // migration 041 not applied, or offline: locked rows still render.
    }
    return out;
  }

  async function attachLockedSummaries(result, classIds) {
    const published = function (key, id) {
      return (result[key] || []).some(function (x) { return String(x.id) === String(id); });
    };
    const want = { lesson: new Set(), series: new Set(), quiz: new Set(), program: new Set() };
    (result.lessonLinks || []).forEach(function (l) {
      if (l.lesson_id && !published('lessons', l.lesson_id)) want.lesson.add(String(l.lesson_id));
      if (l.series_id && !published('series', l.series_id)) want.series.add(String(l.series_id));
    });
    (result.quizLinks || []).forEach(function (q) {
      if (q.quiz_id && !published('quizzes', q.quiz_id)) want.quiz.add(String(q.quiz_id));
    });
    (result.programLinks || []).forEach(function (p) {
      if (p.program_id && !published('programs', p.program_id)) want.program.add(String(p.program_id));
    });
    const missing = ['lesson', 'series', 'quiz', 'program'].filter(function (k) { return want[k].size; });
    if (!missing.length) return result;
    const summaries = await fetchAssignedSummaries(classIds);
    missing.forEach(function (kind) {
      result[LOCKED_KINDS[kind]] = [...want[kind]].map(function (id) {
        return summaries[kind][id] || { id: id, title: '', description: '', status: '', dueAt: null };
      });
    });
    return result;
  }

  // Which posted items the class holds an older copy of: the assignment carries
  // the revision it was posted with (migration 042) and the live content row has
  // moved on, so the student is looking at an older version. Stamped on the
  // payload as `updated['kind:id']` so the class view and the feed can say
  // "Updated — review again". Progress is kept either way.
  function attachStaleFlags(result) {
    const stale = {};
    const check = function (kind, id, linkHash, items) {
      if (!id || !linkHash) return;
      const row = (items || []).find(function (x) { return String(x.id) === String(id); });
      if (row && row.content_hash && String(linkHash) !== String(row.content_hash)) stale[kind + ':' + id] = true;
    };
    (result.lessonLinks || []).forEach(function (l) {
      if (l.series_id) check('series', l.series_id, l.content_hash, result.series);
      else if (l.lesson_id) check('lesson', l.lesson_id, l.content_hash, result.lessons);
    });
    (result.quizLinks || []).forEach(function (l) { check('quiz', l.quiz_id, l.content_hash, result.quizzes); });
    (result.programLinks || []).forEach(function (l) { check('program', l.program_id, l.content_hash, result.programs); });
    result.updated = stale;
    return result;
  }

  async function myAssignmentsForClass(studentUid, classId, opts) {
    const useCache = !(opts && opts.noCache);
    if (useCache) {
      const cached = readAssignCache(studentUid, classId);
      if (cached) {
        setTimeout(() => myAssignmentsForClass(studentUid, classId, { noCache: true }).then(d => { writeAssignCache(studentUid, classId, d); notifyAssignmentsRefreshed(classId, d); }).catch(()=>{}), 0);
        return cached;
      }
    }
    // Fetch single class membership + assignments, no need for all classIds
    const { data: mem } = await sb().from('class_students').select('class_id, classes(id,title,professor_id,program,year_level)').eq('student_id', studentUid).eq('class_id', classId).maybeSingle();
    const cls = mem && mem.classes ? mem.classes : null;
    if (!cls) {
      const empty = { classes: [], profMap: {}, lessons: [], series: [], quizzes: [], programs: [], lessonLinks: [], quizLinks: [], programLinks: [] };
      if (useCache) writeAssignCache(studentUid, classId, empty);
      return empty;
    }
    const profMap = {};
    if (cls.professor_id) {
      try {
        const { data } = await sb().from('user_profiles').select('id,firstname,lastname,email').eq('id', cls.professor_id).maybeSingle();
        if (data) profMap[data.id] = ((data.firstname || '') + ' ' + (data.lastname || '')).trim() || data.email;
      } catch (e) {}
    }
    const [{ data: la }, { data: qa }, { data: pa }] = await Promise.all([
      sb().from('lesson_assignments').select('*').eq('class_id', classId),
      sb().from('quiz_assignments').select('*').eq('class_id', classId),
      sb().from('program_assignments').select('*').eq('class_id', classId)
    ]);
    const lessonIds = [...new Set((la || []).map(x => x.lesson_id).filter(Boolean))];
    const seriesIds = [...new Set((la || []).map(x => x.series_id).filter(Boolean))];
    const quizIds = [...new Set((qa || []).map(x => x.quiz_id).filter(Boolean))];
    const programIds = [...new Set((pa || []).map(x => x.program_id).filter(Boolean))];
    let lessons = [], series = [], quizzes = [], programs = [];
    // Parallel fetches for titles only for this class
    const tasks = [];
    if (lessonIds.length) tasks.push(sb().from('lessons').select('id,title,description,status,series_id,order_index,content_hash,updated_at,created_by_name,created_by_email').in('id', lessonIds).eq('status', 'published').then(r => { lessons = r.data || []; }));
    if (seriesIds.length) tasks.push(sb().from('lesson_series').select('*').in('id', seriesIds).eq('status', 'published').then(r => { series = r.data || []; }));
    if (quizIds.length) tasks.push(sb().from('quizzes').select('id,title,description,difficulty,durationMinutes,dueAt,content_hash,updated_at').in('id', quizIds).eq('status', 'published').then(r => { quizzes = r.data || []; }));
    if (programIds.length) tasks.push(sb().from('sample_programs').select('id,title,description,difficulty,status,created_by,content_hash,updated_at').in('id', programIds).eq('status', 'published').then(r => { programs = r.data || []; }));
    if (tasks.length) await Promise.all(tasks);
    const result = { classes: [cls], profMap, lessons, series, quizzes, programs, lessonLinks: la || [], quizLinks: qa || [], programLinks: pa || [] };
    attachStaleFlags(result);
    await attachLockedSummaries(result, [classId]);
    if (useCache) writeAssignCache(studentUid, classId, result);
    return result;
  }

  // Display names for a batch of user ids. Never throws .  unknown ids resolve to ''.
  async function profileNames(ids) {
    const map = {};
    const list = [...new Set((ids || []).filter(Boolean))];
    if (!list.length) return map;
    try {
      const { data, error } = await sb().from('user_profiles').select('id,firstname,lastname,email').in('id', list);
      if (error) throw error;
      (data || []).forEach(function (p) {
        map[p.id] = (((p.firstname || '') + ' ' + (p.lastname || '')).trim() || p.email || '');
      });
    } catch (e) {}
    return map;
  }

  // ---- Join-code flood guard (client-side): class codes are short and
  // enumerable, so cap attempts at 5 per rolling minute. This stops casual
  // enumeration scripts; the server RPC remains authoritative.
  const JOIN_ATTEMPT_KEY = 'joinCodeAttempts';
  const JOIN_MAX_ATTEMPTS = 5;
  const JOIN_WINDOW_MS = 60 * 1000;
  function readJoinAttempts() {
    try {
      const raw = localStorage.getItem(JOIN_ATTEMPT_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      const cutoff = Date.now() - JOIN_WINDOW_MS;
      return arr.filter(t => typeof t === 'number' && t > cutoff);
    } catch (e) { return []; }
  }
  // Invalidate assignment caches on join/leave/assign
  const _origJoin = joinClassByCode, _origLeave = leaveClass, _origUnassign = unassign;
  async function joinClassByCodeWrap(code) {
    const attempts = readJoinAttempts();
    if (attempts.length >= JOIN_MAX_ATTEMPTS) {
      throw new Error('Too many join attempts .  wait a minute and try again.');
    }
    attempts.push(Date.now());
    try { localStorage.setItem(JOIN_ATTEMPT_KEY, JSON.stringify(attempts)); } catch (e) {}
    const r = await _origJoin(code);
    try { invalidateAssignCache((await sessionUser()).id); } catch (e) { try { sessionStorage.clear(); } catch(x){} }
    try {
      // One-shot flag: student entry pages (my-class, class view, feed)
      // consume this to bypass the 60s assign cache once, so material posted
      // before the join is visible immediately instead of stale-empty.
      sessionStorage.setItem('al_just_joined', '1');
      var joinedCid = r && (r.class_id || r.classId || r.id);
      if (joinedCid) sessionStorage.removeItem('classDetail:' + String(joinedCid));
    } catch (e) {}
    // Teacher inbox: notify the class professor of the self-join (never blocks joining).
    try {
      var _n = window.AssemblyLabNotifications;
      if (r && r.class_id && _n && typeof _n.notifyProfessorOfJoin === 'function') {
        var _me = await sessionUser();
        if (_me && _me.id) _n.notifyProfessorOfJoin(r.class_id, _me.id);
      }
    } catch (e) { /* notifications must not break joining */ }
    return r;
  }
  async function leaveClassWrap(classId) {
    const r = await _origLeave(classId);
    try { const u = await sessionUser(); invalidateAssignCache(u.id); sessionStorage.removeItem('classDetail:'+String(classId)); } catch (e) {}
    return r;
  }
  async function assertClassPostable(classId) {
    try {
      const { data, error } = await sb().from('classes').select('id,is_archived').eq('id', classId).maybeSingle();
      if (error) return;
      if (data && data.is_archived) throw new Error('Restore this class to post new work.');
    } catch (e) {
      if (e && /Restore this class/.test(e.message || '')) throw e;
    }
  }
  async function assertWorkPostable(opts, quizId, programId) {
    try {
      if (opts && opts.series_id) {
        const s = await sb().from('lesson_series').select('id,status').eq('id', opts.series_id).maybeSingle();
        if (s && s.data) {
          const st = String(s.data.status || '').toLowerCase();
          if (st === 'archived') throw new Error('Restore this topic before posting.');
          if (st !== 'published') throw new Error('Publish this topic before posting.');
        }
      }
      if (opts && opts.lesson_id) {
        const l = await sb().from('lessons').select('id,status').eq('id', opts.lesson_id).maybeSingle();
        if (l && l.data) {
          const st = String(l.data.status || '').toLowerCase();
          if (st === 'archived') throw new Error('Restore this lesson before posting.');
          if (st !== 'published') throw new Error('Publish this lesson before posting.');
        }
      }
      if (quizId) {
        const q = await sb().from('quizzes').select('id,status').eq('id', quizId).maybeSingle();
        if (q && q.data) {
          const st = String(q.data.status || '').toLowerCase();
          if (st === 'archived') throw new Error('Restore this quiz before posting.');
          if (st !== 'published') throw new Error('Publish this quiz before posting.');
        }
      }
      if (programId) {
        const pr = await sb().from('sample_programs').select('id,status').eq('id', programId).maybeSingle();
        if (pr && pr.data) {
          const st = String(pr.data.status || '').toLowerCase();
          if (st === 'archived') throw new Error('Restore this program before posting.');
          if (st !== 'published') throw new Error('Publish this program before posting.');
        }
      }
    } catch (e) {
      if (e && /(Restore|Publish) this (topic|lesson|quiz|program)/.test(e.message || '')) throw e;
    }
  }
  // ---- One posting path -------------------------------------------------
  // A posted assignment references the live content row, so a teacher's edit
  // reaches the class in place. What was missing was telling "already posted"
  // apart from "already posted, and the copy the class holds has changed":
  // migration 042 puts a server-computed content_hash on every content row and
  // the hash it was posted with on every assignment. Every posting surface goes
  // through postWork() so all four report the same posted | updated | unchanged.
  //
  //   posted    no live assignment  -> insert, notify new_*, drop caches
  //   updated   hash differs        -> same row, refresh hash, notify updated_*
  //   unchanged hash equal          -> nothing written, nothing notified
  //
  // Before 042 is applied the revision is unknown, so an existing assignment is
  // 'unchanged' (today's block) and no row is ever duplicated.
  const POST_KINDS = {
    lesson:  { kind: 'lesson',  label: 'lesson',  table: 'lesson_assignments',  contentTable: 'lessons',         idCol: 'lesson_id',  newType: 'new_lesson',  updType: 'updated_lesson',  link: 'my-class.html' },
    series:  { kind: 'series',  label: 'topic',   table: 'lesson_assignments',  contentTable: 'lesson_series',   idCol: 'series_id',  newType: 'new_lesson',  updType: 'updated_lesson',  link: 'my-class.html' },
    quiz:    { kind: 'quiz',    label: 'quiz',    table: 'quiz_assignments',    contentTable: 'quizzes',         idCol: 'quiz_id',    newType: 'new_quiz',    updType: 'updated_quiz',    link: 'studentQuiz.html' },
    program: { kind: 'program', label: 'program', table: 'program_assignments', contentTable: 'sample_programs', idCol: 'program_id', newType: 'new_program', updType: 'updated_program', link: 'my-class.html' }
  };

  async function fetchContentRevision(kind, id) {
    const cfg = POST_KINDS[kind];
    const read = async (cols) => {
      const { data, error } = await sb().from(cfg.contentTable).select(cols).eq('id', id).maybeSingle();
      if (error) throw error;
      return data || null;
    };
    try { return await read('id,title,content_hash'); }
    catch (e) {
      if (!/content_hash|column|schema cache/i.test(String((e && e.message) || ''))) throw e;
      // Migration 042 not applied: no revision to compare.
      try { return await read('id,title'); } catch (e2) { return null; }
    }
  }

  async function findActiveAssignment(kind, classId, id) {
    const cfg = POST_KINDS[kind];
    if (kind === 'lesson' || kind === 'series') {
      const opts = kind === 'series' ? { series_id: id } : { lesson_id: id };
      return findActiveLessonAssign(classId, opts);
    }
    // quiz_assignments / program_assignments carry a unique (class_id, id) key,
    // so a single row is the whole story — but the same 042/023 column fallback
    // applies: never let a missing column read as "no row".
    const build = (hash, archived) => {
      let q = sb().from(cfg.table).select(hash ? 'id,content_hash' : 'id').eq('class_id', classId).eq(cfg.idCol, id);
      if (archived && kind === 'quiz') q = q.eq('is_archived', false);
      return q.limit(1);
    };
    const attempts = [[true, true], [false, true], [true, false], [false, false]];
    for (let i = 0; i < attempts.length; i++) {
      try {
        const r = await build(attempts[i][0], attempts[i][1]);
        if (r && r.error) throw r.error;
        return (r && r.data && r.data[0]) || null;
      } catch (e) {
        if (!/content_hash|is_archived|column|schema cache/i.test(String((e && e.message) || ''))) throw e;
      }
    }
    return null;
  }

  function dropPostedCaches(uid, classId) {
    try {
      invalidateAssignCache(uid);
      sessionStorage.removeItem('classDetail:' + String(classId));
    } catch (e) {}
  }

  async function notifyPost(classId, cfg, rev, status) {
    try {
      const classTitle = await fetchClassTitle(classId);
      const name = (rev && rev.title) || '';
      let title, message;
      if (status === 'updated') {
        title = 'Updated ' + cfg.label + ' in ' + classTitle + (name ? ': ' + name : '');
        message = 'Your teacher updated this ' + cfg.label + '. Your progress is kept.';
      } else if (cfg.kind === 'lesson' || cfg.kind === 'series') {
        title = (cfg.kind === 'series' ? 'New topic assigned in ' : 'New lesson assigned in ') + classTitle;
        message = 'Check your class for the new assignment.';
      } else {
        title = 'New ' + cfg.label + ' in ' + classTitle + (name ? ': ' + name : '');
        message = cfg.kind === 'quiz'
          ? 'A new quiz has been assigned to your class.'
          : 'A new sample program has been shared with your class.';
      }
      await notifyAssign(classId, status === 'updated' ? cfg.updType : cfg.newType, title, message, cfg.link);
      // The owning teacher gets a distinct confirmation, not the student notice.
      try {
        const { data: cls } = await sb().from('classes').select('professor_id').eq('id', classId).maybeSingle();
        const profId = cls && cls.professor_id;
        if (profId) {
          const tTitle = status === 'updated'
            ? ('Updated ' + cfg.label + ' in ' + classTitle + (name ? ': ' + name : ''))
            : ('Posted ' + cfg.label + ' to ' + classTitle + (name ? ': ' + name : ''));
          const tMessage = status === 'updated'
            ? ('You updated this ' + cfg.label + ' for ' + classTitle + '. Your class has been notified.')
            : ('You posted this ' + cfg.label + ' to ' + classTitle + '. Your class has been notified.');
          await notifyStudentById(profId, classId, status === 'updated' ? cfg.updType : cfg.newType, tTitle, tMessage, cfg.link);
        }
      } catch (e) {}
    } catch (e) {}
  }

  async function notifyContentUpdated(classId, kind, id) {
    // Fire the same "Updated <kind> in <class>" notice postWork sends, without
    // requiring a revision change. Used when a content row was edited but the
    // server-computed hash did not move (so postWork reported "unchanged").
    const cfg = POST_KINDS[kind];
    if (!cfg || !classId || !id) return;
    try {
      const rev = await fetchContentRevision(kind, id);
      await notifyPost(classId, cfg, rev, 'updated');
    } catch (e) {}
  }

  async function postWork(opts) {
    const o = opts || {};
    const cfg = POST_KINDS[o.kind];
    if (!cfg || !o.classId || !o.id) throw new Error('postWork requires { classId, kind, id }');

    const rev = await fetchContentRevision(o.kind, o.id);
    const contentHash = rev && rev.content_hash ? String(rev.content_hash) : null;
    const existing = await findActiveAssignment(o.kind, o.classId, o.id);
    const postedHash = existing && existing.content_hash ? String(existing.content_hash) : null;

    // Update whenever we know the current revision and it is not the one the
    // assignment recorded. A missing posted hash (null) counts as different: a
    // row whose revision was never stored would otherwise be stuck forever as
    // "unchanged", so its content_updated_at could never advance. Both hashes
    // null (pre-042 DB) still falls through to the unchanged branch below.
    if (existing && contentHash && postedHash !== contentHash) {
      if (o.allowUpdate === false) {
        throw new Error('Already posted to this class, and it has changed since. Use Update on the class page to refresh it.');
      }
      const { error } = await sb().from(cfg.table)
        .update({ content_hash: contentHash, content_updated_at: new Date().toISOString() })
        .eq('id', existing.id);
      if (error) throw error;
      dropPostedCaches(o.uid, o.classId);
      await notifyPost(o.classId, cfg, rev, 'updated');
      return { status: 'updated', assignmentId: existing.id, duplicate: false };
    }

    if (existing) {
      // Either the copy is identical, or a pre-042 DB cannot tell: block exactly
      // as before and change nothing (no write, no notification, no cache drop).
      return { status: 'unchanged', assignmentId: existing.id, duplicate: true };
    }

    if (o.kind === 'lesson' || o.kind === 'series') {
      await assignLesson(o.classId, o.uid, o.kind === 'series' ? { series_id: o.id } : { lesson_id: o.id }, contentHash);
    } else if (o.kind === 'quiz') {
      await assignQuiz(o.classId, o.uid, o.id, contentHash);
    } else {
      await assignProgram(o.classId, o.uid, o.id, contentHash);
    }
    dropPostedCaches(o.uid, o.classId);
    await notifyPost(o.classId, cfg, rev, 'posted');
    return { status: 'posted', assignmentId: null, duplicate: false };
  }

  async function assignLessonWrap(classId, uid, opts) {
    await assertClassPostable(classId);
    await assertWorkPostable(opts, null);
    const series = !!(opts && opts.series_id);
    const r = await postWork({
      classId, uid,
      kind: series ? 'series' : 'lesson',
      id: series ? opts.series_id : (opts && opts.lesson_id),
      allowUpdate: !(opts && opts.allowUpdate === false)
    });
    return { ...(r || {}), duplicate: !!(r && r.status === 'unchanged') };
  }
  async function assignQuizWrap(classId, uid, quizId) {
    await assertClassPostable(classId);
    await assertWorkPostable(null, quizId);
    const r = await postWork({ classId, uid, kind: 'quiz', id: quizId });
    return { ...(r || {}), duplicate: !!(r && r.status === 'unchanged') };
  }
  async function assignProgramWrap(classId, uid, programId) {
    await assertClassPostable(classId);
    await assertWorkPostable(null, null, programId);
    const r = await postWork({ classId, uid, kind: 'program', id: programId });
    return { ...(r || {}), duplicate: !!(r && r.status === 'unchanged') };
  }
  async function unassignWrap(table, id) {
    const r = await _origUnassign(table, id);
    try {
      // For class-related unassign, clear all assignment caches and detail caches containing this id
      const keys = [];
      for (let i=0;i<sessionStorage.length;i++){ const k=sessionStorage.key(i); if(k && (k.indexOf('myAssignments:')===0 || k.indexOf('classDetail:')===0)) keys.push(k); }
      keys.forEach(k=>{ try{ sessionStorage.removeItem(k); }catch(e){} });
    } catch (e) {}
    return r;
  }

  // ── Notifications ────────────────────────────────────────────────────
  async function fetchClassTitle(classId) {
    try {
      const { data } = await sb().from('classes').select('title').eq('id', classId).maybeSingle();
      return (data && data.title) || 'Unknown class';
    } catch (e) { return 'Unknown class'; }
  }

  function notif() {
    return (global.AssemblyLabNotifications && typeof global.AssemblyLabNotifications.notifyStudents === 'function')
      ? global.AssemblyLabNotifications.notifyStudents : null;
  }

  async function notifyAssign(classId, type, title, message, link) {
    // Students only: the class's own teacher must not receive the student-worded
    // line ("Your teacher updated ..."). notifyPost sends them their own note.
    var fn = notif();
    if (!fn) return;
    var excludeUserId = null;
    try {
      const { data } = await sb().from('classes').select('professor_id').eq('id', classId).maybeSingle();
      if (data) excludeUserId = data.professor_id || null;
    } catch (e) {}
    try { await fn(classId, type, title, message, link, { excludeUserId: excludeUserId }); } catch (e) {}
  }

  async function notifyStudentRemoved(classId, studentName) {
    var fn = notif();
    if (!fn) return;
    var classTitle = await fetchClassTitle(classId);
  }

  async function notifyStudentById(userId, classId, type, title, message, link) {
    var s = sb();
    if (!s || !userId) return;
    try {
      await s.from('notifications').insert({
        user_id: userId, type: type, title: title,
        message: message || '', link: link || '', class_id: classId || null
      });
    } catch (e) {}
  }

     // The cached payload is served first for speed and revalidated in the
  // background. Subscribers are told when the fresh payload differs, so a
  // teacher's just-published edit (or an unpublished item) shows up without
  // waiting out the 60s TTL or reloading by hand.
  function notifyAssignmentsRefreshed(classId, data) {
    try {
      const hook = global.AssemblyLabSections && global.AssemblyLabSections.onAssignmentsRefreshed;
      if (typeof hook === 'function') hook(String(classId || ''), data);
    } catch (e) {}
  }

  global.AssemblyLabSections = {
     sessionUser, myClasses, createClass, classRoster, enrollByEmail,
     ensureClassCode, mintClassCode, copyClassRoster, joinClassByCode: joinClassByCodeWrap, leaveClass: leaveClassWrap,
     assignLesson: assignLessonWrap, assignQuiz: assignQuizWrap, assignProgram: assignProgramWrap, postWork, notifyContentUpdated, unassign: unassignWrap, myMemberships, myAssignments, myAssignmentsForClass, profileNames, invalidateAssignCache,
     archiveClass, restoreClass,
     notifyStudentById, fetchClassTitle
   };
})(typeof window !== 'undefined' ? window : globalThis);
