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
     // Teachers (profUid matches current user) see ALL their classes
     // including archived ones so they can restore them, plus
     // unclaimed classes (professor_id is null) so they can claim them.
     // Students only see non-archived classes they are a member of.
     const { data, error } = await sb().from('classes')
       .select('*')
       .or(`professor_id.eq.${profUid},professor_id.is.null`)
       .order('title');
     if (error) throw error;
     const { data: { session } } = await sb().auth.getSession();
     const isOwner = session?.user?.id === profUid;
     if (!isOwner && data) {
       return data.filter(c => !c.is_archived);
     }
     return data || [];
   }
   async function claimClass(classId, profUid) {
     const { data, error } = await sb().rpc('claim_class', { p_class_id: classId });
     if (error) throw error;
     return data;
   }
   async function archiveClass(classId) {
     const { data, error } = await sb().rpc('archive_class', { p_class_id: classId });
     if (error) throw error;
     return data;
   }
   async function restoreClass(classId) {
     const { data, error } = await sb().rpc('restore_class', { p_class_id: classId });
     if (error) throw error;
     return data;
   }
   async function unclaimClass(classId) {
     const { data, error } = await sb().rpc('unclaim_class', { p_class_id: classId });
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
  async function assignLesson(classId, uid, opts) {
    const payload = { class_id: classId, created_by: uid };
    if (opts.series_id) payload.series_id = opts.series_id;
    if (opts.lesson_id) payload.lesson_id = opts.lesson_id;
    const { error } = await sb().from('lesson_assignments').insert(payload);
    if (error) throw error;
  }
  async function assignQuiz(classId, uid, quizId) {
    const { error } = await sb().from('quiz_assignments').upsert(
      { class_id: classId, quiz_id: quizId, created_by: uid },
      { onConflict: 'class_id,quiz_id' });
    if (error) throw error;
  }
  async function assignProgram(classId, uid, programId) {
    const { error } = await sb().from('program_assignments').upsert(
      { class_id: classId, program_id: programId, created_by: uid },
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
        setTimeout(() => myAssignments(studentUid, { noCache: true }).then(d => writeAssignCache(studentUid, '', d)).catch(()=>{}), 0);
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
      const { data } = await sb().from('lessons').select('id,title,description,status,series_id,order_index').in('id', lessonIds).eq('status', 'published');
      lessons = data || [];
    }
    if (seriesIds.length) {
      const { data } = await sb().from('lesson_series').select('*').in('id', seriesIds).eq('status', 'published');
      series = data || [];
    }
    if (quizIds.length) {
      const { data } = await sb().from('quizzes').select('id,title,description,difficulty,durationMinutes,dueAt').in('id', quizIds).eq('status', 'published');
      quizzes = data || [];
    }
    if (programIds.length) {
      const { data } = await sb().from('sample_programs').select('id,title,description,difficulty,status,created_by').in('id', programIds).eq('status', 'published');
      programs = data || [];
    }
    const result = { classes, profMap, lessons, series, quizzes, programs, lessonLinks: la || [], quizLinks: qa || [], programLinks: pa || [] };
    if (useCache) writeAssignCache(studentUid, '', result);
    return result;
  }

  async function myAssignmentsForClass(studentUid, classId, opts) {
    const useCache = !(opts && opts.noCache);
    if (useCache) {
      const cached = readAssignCache(studentUid, classId);
      if (cached) {
        setTimeout(() => myAssignmentsForClass(studentUid, classId, { noCache: true }).then(d => writeAssignCache(studentUid, classId, d)).catch(()=>{}), 0);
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
    if (lessonIds.length) tasks.push(sb().from('lessons').select('id,title,description,status,series_id,order_index').in('id', lessonIds).eq('status', 'published').then(r => { lessons = r.data || []; }));
    if (seriesIds.length) tasks.push(sb().from('lesson_series').select('*').in('id', seriesIds).eq('status', 'published').then(r => { series = r.data || []; }));
    if (quizIds.length) tasks.push(sb().from('quizzes').select('id,title,description,difficulty,durationMinutes,dueAt').in('id', quizIds).eq('status', 'published').then(r => { quizzes = r.data || []; }));
    if (programIds.length) tasks.push(sb().from('sample_programs').select('id,title,description,difficulty,status,created_by').in('id', programIds).eq('status', 'published').then(r => { programs = r.data || []; }));
    if (tasks.length) await Promise.all(tasks);
    const result = { classes: [cls], profMap, lessons, series, quizzes, programs, lessonLinks: la || [], quizLinks: qa || [], programLinks: pa || [] };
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
  const _origJoin = joinClassByCode, _origLeave = leaveClass, _origAL = assignLesson, _origAQ = assignQuiz, _origAP = assignProgram, _origUnassign = unassign;
  async function joinClassByCodeWrap(code) {
    const attempts = readJoinAttempts();
    if (attempts.length >= JOIN_MAX_ATTEMPTS) {
      throw new Error('Too many join attempts .  wait a minute and try again.');
    }
    attempts.push(Date.now());
    try { localStorage.setItem(JOIN_ATTEMPT_KEY, JSON.stringify(attempts)); } catch (e) {}
    const r = await _origJoin(code);
    try { invalidateAssignCache((await sessionUser()).id); } catch (e) { try { sessionStorage.clear(); } catch(x){} }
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
  async function assertWorkPostable(opts, quizId) {
    try {
      if (opts && opts.series_id) {
        const s = await sb().from('lesson_series').select('id,status').eq('id', opts.series_id).maybeSingle();
        if (s && s.data && String(s.data.status || '').toLowerCase() === 'archived') throw new Error('Restore this topic before posting.');
      }
      if (opts && opts.lesson_id) {
        const l = await sb().from('lessons').select('id,status').eq('id', opts.lesson_id).maybeSingle();
        if (l && l.data && String(l.data.status || '').toLowerCase() === 'archived') throw new Error('Restore this lesson before posting.');
      }
      if (quizId) {
        const q = await sb().from('quizzes').select('id,status').eq('id', quizId).maybeSingle();
        if (q && q.data && String(q.data.status || '').toLowerCase() === 'archived') throw new Error('Restore this quiz before posting.');
      }
    } catch (e) {
      if (e && /Restore this (topic|lesson|quiz)/.test(e.message || '')) throw e;
    }
  }
  async function assignLessonWrap(classId, uid, opts) {
    await assertClassPostable(classId);
    await assertWorkPostable(opts, null);
    const r = await _origAL(classId, uid, opts);
    try { invalidateAssignCache(uid); sessionStorage.removeItem('classDetail:'+String(classId)); } catch (e) {}
    return r;
  }
  async function assignQuizWrap(classId, uid, quizId) {
    await assertClassPostable(classId);
    await assertWorkPostable(null, quizId);
    const r = await _origAQ(classId, uid, quizId);
    try { invalidateAssignCache(uid); sessionStorage.removeItem('classDetail:'+String(classId)); } catch (e) {}
    return r;
  }
  async function assignProgramWrap(classId, uid, programId) {
    await assertClassPostable(classId);
    const r = await _origAP(classId, uid, programId);
    try { invalidateAssignCache(uid); sessionStorage.removeItem('classDetail:'+String(classId)); } catch (e) {}
    return r;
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

   global.AssemblyLabSections = {
     sessionUser, myClasses, claimClass, createClass, classRoster, enrollByEmail,
     ensureClassCode, mintClassCode, copyClassRoster, joinClassByCode: joinClassByCodeWrap, leaveClass: leaveClassWrap,
     assignLesson: assignLessonWrap, assignQuiz: assignQuizWrap, assignProgram: assignProgramWrap, unassign: unassignWrap, myMemberships, myAssignments, myAssignmentsForClass, profileNames, invalidateAssignCache,
     archiveClass, restoreClass, unclaimClass
   };
})(typeof window !== 'undefined' ? window : globalThis);
