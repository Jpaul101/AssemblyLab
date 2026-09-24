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

  // ---- Topic publish cascade (shared by the library and the builder) ----
  // Publishing a topic must publish the lessons inside it: 029 makes the
  // student-visible branch require lessons.status='published', so a lesson added
  // to a published topic stayed invisible however the teacher published the
  // topic. The library's own publish path did cascade but refused the whole
  // topic if any lesson failed the bar; the builder did not cascade at all. One
  // routine, one rule: ready lessons go live, the rest are named and reported,
  // never left silently draft.
  function biteIssues(lesson) {
    var content = Array.isArray(lesson && lesson.lesson_content) ? lesson.lesson_content : [];
    var problems = [];
    var hasContent = content.some(function (x, i) {
      return (i === 0 || !x.interaction || String(x.interaction.type || 'none') === 'none') && String(x.content || '').trim();
    });
    if (!hasContent) problems.push('missing content');
    var nq = content.filter(function (x) { return x && x.interaction && String(x.interaction.type || 'none') !== 'none'; }).length;
    if (nq < 5) problems.push('only ' + nq + '/5 questions');
    return problems;
  }

  async function publishTopicWithLessons(seriesId) {
    if (!seriesId) throw new Error('Missing topic');
    // Fetch the bodies too: the readiness bar needs the lesson_content, and the
    // list projections used elsewhere deliberately omit it.
    const { data, error } = await sb().from('lessons')
      .select('id,title,status,order_index,lesson_content')
      .eq('series_id', seriesId).order('order_index', { ascending: true });
    if (error) throw error;
    const lessons = data || [];
    if (!lessons.length) return { seriesPublished: false, noLessons: true, published: [], skipped: [] };
    const published = [], skipped = [];
    lessons.forEach(function (l) {
      const issues = biteIssues(l);
      if (issues.length) skipped.push({ id: l.id, title: l.title || 'Untitled lesson', issues: issues });
      else published.push({ id: l.id, title: l.title || 'Untitled lesson' });
    });
    // Publish the topic even when some lessons are not ready, so the ready ones
    // go live with it instead of the whole topic being refused.
    const { error: sErr } = await sb().from('lesson_series').update({ status: 'published', is_active: true }).eq('id', seriesId);
    if (sErr) throw sErr;
    if (published.length) {
      const { error: lErr } = await sb().from('lessons').update({ status: 'published', is_active: true })
        .in('id', published.map(function (l) { return l.id; }));
      if (lErr) throw lErr;
    }
    return { seriesPublished: true, noLessons: false, published: published, skipped: skipped };
  }

  function publishSummaryText(result) {
    if (!result || result.noLessons) return 'Add at least one lesson before publishing this topic.';
    const live = result.published.length;
    const base = 'Topic published. ' + live + ' lesson' + (live === 1 ? '' : 's') + ' live';
    if (!result.skipped.length) return base + '.';
    const names = result.skipped.map(function (s) { return s.title; });
    const shown = names.slice(0, 3).join('; ');
    const more = names.length > 3 ? ' (+' + (names.length - 3) + ' more)' : '';
    return base + '; ' + result.skipped.length + ' still need' + (result.skipped.length === 1 ? 's' : '') + ' attention: ' + shown + more + '.';
  }

  global.AssemblyLabSeries = { mySeries, createSeries, seriesLessons, setLessonSeries, myProgressMap, maxUnlockedIndex, biteIssues, publishTopicWithLessons, publishSummaryText };
})(typeof window !== 'undefined' ? window : globalThis);
