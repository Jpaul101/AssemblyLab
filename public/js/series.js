/* AssemblyLab series.js — Series (Module) helpers: ordered lessons + lock
 * Tables (020): lesson_series, lessons(series_id, order_index), lesson_progress
 * Lock rule (Coddy-style): lesson N unlocked iff all lessons 0..N-1 completed.
 */
(function (global) {
  'use strict';

  function sb() {
    if (!global.supabase || typeof global.supabase.from !== 'function') throw new Error('Supabase unavailable');
    return global.supabase;
  }

  async function mySeries(uid, onlyPublished) {
    let q = sb().from('lesson_series').select('*').eq('created_by', uid).order('created_at', { ascending: false }).limit(60);
    if (onlyPublished) q = q.eq('status', 'published');
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }
  async function createSeries(uid, fields) {
    const payload = {
      title: String(fields.title || '').trim(),
      description: String(fields.description || '').trim(),
      status: fields.status || 'draft',
      is_active: (fields.status || 'draft') === 'published',
      created_by: uid,
      created_by_email: fields.email || '',
      created_by_name: fields.name || ''
    };
    if (!payload.title) throw new Error('Series title required');
    const { data, error } = await sb().from('lesson_series').insert(payload).select('*').single();
    if (error) throw error;
    return data;
  }
  async function seriesLessons(seriesId, onlyPublished) {
    let q = sb().from('lessons').select('id,title,description,status,order_index,series_id').eq('series_id', seriesId).order('order_index', { ascending: true }).limit(60);
    if (onlyPublished) q = q.eq('status', 'published');
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }
  async function setLessonSeries(lessonId, seriesId, orderIndex) {
    const { error } = await sb().from('lessons').update({ series_id: seriesId, order_index: orderIndex }).eq('id', lessonId);
    if (error) throw error;
  }
  async function myProgressMap(uid, lessonIds) {
    if (!lessonIds.length) return {};
    const { data } = await sb().from('lesson_progress').select('lesson_id,completed,progress_percent').eq('student_id', uid).in('lesson_id', lessonIds);
    const map = {};
    (data || []).forEach(r => { map[r.lesson_id] = { completed: !!r.completed, progress: Number(r.progress_percent || 0) || 0 }; });
    return map;
  }
  function maxUnlockedIndex(lessons, progressMap) {
    if (!lessons.length) return -1;
    let unlocked = 0;
    for (let i = 0; i < lessons.length - 1; i++) {
      const p = progressMap[lessons[i].id];
      if (p && p.completed) unlocked = i + 1;
      else break;
    }
    return unlocked;
  }

  global.AssemblyLabSeries = { mySeries, createSeries, seriesLessons, setLessonSeries, myProgressMap, maxUnlockedIndex };
})(typeof window !== 'undefined' ? window : globalThis);
