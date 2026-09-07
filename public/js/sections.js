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
    const { data, error } = await sb().from('classes').select('*').or(`professor_id.eq.${profUid},professor_id.is.null`).order('title');
    if (error) throw error;
    return data || [];
  }
  async function claimClass(classId, profUid) {
    const { error } = await sb().from('classes').update({ professor_id: profUid }).eq('id', classId);
    if (error) throw error;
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
    return { members: members || [], profiles };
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
    const { data, error } = await sb().rpc('join_class_by_code', { p_code: c });
    if (error) {
      if (/INVALID_CODE/i.test(error.message || '')) throw new Error('No class uses that code — check it and try again');
      throw error;
    }
    return data;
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
  async function unassign(table, id) {
    const { error } = await sb().from(table).delete().eq('id', id);
    if (error) throw error;
  }

  // ---- Student ----
  async function myMemberships(studentUid) {
    const { data, error } = await sb().from('class_students').select('class_id, classes(id,title,professor_id,program,year_level)').eq('student_id', studentUid);
    if (error) throw error;
    return data || [];
  }
  async function myAssignments(studentUid) {
    const mem = await myMemberships(studentUid);
    const classIds = mem.map(m => m.class_id).filter(Boolean);
    if (!classIds.length) return { classes: [], lessons: [], quizzes: [], series: [] };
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
    const lessonIds = [...new Set((la || []).map(x => x.lesson_id).filter(Boolean))];
    const seriesIds = [...new Set((la || []).map(x => x.series_id).filter(Boolean))];
    const quizIds = [...new Set((qa || []).map(x => x.quiz_id).filter(Boolean))];
    let lessons = [], series = [], quizzes = [];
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
    return { classes, profMap, lessons, series, quizzes, lessonLinks: la || [], quizLinks: qa || [] };
  }

  global.AssemblyLabSections = {
    sessionUser, myClasses, claimClass, createClass, classRoster, enrollByEmail,
    ensureClassCode, mintClassCode, copyClassRoster, joinClassByCode,
    assignLesson, assignQuiz, unassign, myMemberships, myAssignments
  };
})(typeof window !== 'undefined' ? window : globalThis);
