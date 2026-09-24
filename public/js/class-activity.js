/* Class activity — separate page for "View class activity"
 * Replaces the inline post-activity toggle from class-detail.
 * Query: ?classId=...&assignId=...
 * Requires: supabase, sections.js (AssemblyLabSections), series.js (optional), shared-sidebar, dashboard
 */
(function () {
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const KIND_ICONS = {
    lesson: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>',
    quiz: '<polyline points="9 11 12 14 22 4"></polyline><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>'
  };

  function avatarHtml(p, name, photos) {    const photo = (photos && photos[p.id]) || '';
    if (photo) return `<img class="roster-avatar-img" src="${esc(photo)}" alt="" loading="lazy">`;
    return `<span class="roster-avatar" data-has-photo="false" aria-hidden="true"><i class="fa-solid fa-user" aria-hidden="true"></i></span>`;
  }

  function shortDate(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    try { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch (e) { return ''; }
  }
  function fb(msg, isErr) {
    const n = el('activityFeedback');
    if (n) { n.textContent = msg || ''; n.style.color = isErr ? '#b91c1c' : '#0f766e'; }
  }
  function kindIconHtml(kind) {
    const k = kind === 'quiz' ? 'quiz' : 'lesson';
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[k]}</svg>`;
  }
  function attemptPercent(a) {
    const direct = Number(a.percent);
    if (Number.isFinite(direct)) return Math.max(0, Math.min(100, Math.round(direct)));
    const score = Number(a.score);
    if (Number.isFinite(score)) return Math.max(0, Math.min(100, Math.round(score <= 1 ? score * 100 : score)));
    const earned = Number(a.earnedPoints);
    const total = Number(a.totalPoints);
    return total > 0 ? Math.max(0, Math.min(100, Math.round((earned / total) * 100))) : null;
  }
  function scoreStatus(p) {
    if (p == null) return 'awaiting grade';
    if (window.AssemblyLabGrading.isPass(p)) return 'passing';
    if (p >= 40) return 'needs review';
    return 'needs support';
  }
  function scoreClass(p) {
    if (p == null) return '';
    if (window.AssemblyLabGrading.isPass(p)) return 'value-positive';
    if (p >= 40) return 'value-warning';
    return 'value-danger';
  }

  // The quiz's own deadline. Same precedence as the student Quiz Center: dueAt
  // first, then the legacy publishDueAt. null means no deadline, never "ended".
  async function fetchQuizDueMs(quizId) {
    if (!quizId) return null;
    try {
      const r = await window.supabase.from('quizzes').select('id,dueAt,publishDueAt').eq('id', quizId).maybeSingle();
      const row = r && r.data;
      if (!row) return null;
      const raw = row.dueAt || row.publishDueAt || null;
      const t = raw ? Date.parse(raw) : NaN;
      return Number.isFinite(t) ? t : null;
    } catch (e) {
      return null;
    }
  }

  function isPast(ms) {
    return ms != null && ms <= Date.now();
  }

  function renderActivitySkeleton() {
    const r = el('activityRoster');
    if (r && !r.innerHTML.trim()) {
      r.innerHTML = '<li class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:36px;height:36px;flex:0 0 36px;border-radius:50%;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></li>'.repeat(4) + '<span class="sr-only">Loading activity…</span>';
    }
    const s = el('activityStats');
    if (s && !s.innerHTML.trim()) s.innerHTML = '<div class="skel skel-ln" style="width:60px;height:22px;display:inline-block;" aria-hidden="true"></div><div class="skel skel-ln" style="width:60px;height:22px;display:inline-block;margin-left:28px;" aria-hidden="true"></div>';
  }

  async function loadAssignmentById(assignId) {
    // Parallel try both tables (was serial, saves ~150ms)
    const [l, q] = await Promise.allSettled([
      window.supabase.from('lesson_assignments').select('id,lesson_id,series_id,class_id,created_by,created_at,content_updated_at').eq('id', assignId).maybeSingle(),
      window.supabase.from('quiz_assignments').select('id,quiz_id,class_id,created_by,created_at,content_updated_at').eq('id', assignId).maybeSingle()
    ]);
    if (l.status === 'fulfilled' && l.value && !l.value.error && l.value.data) return { table: 'lesson_assignments', row: l.value.data };
    if (q.status === 'fulfilled' && q.value && !q.value.error && q.value.data) return { table: 'quiz_assignments', row: q.value.data };
    return null;
  }

  async function fetchTitleForAssignment(assign) {
    if (!assign) return 'Activity';
    if (assign.table === 'quiz_assignments') {
      const qid = assign.row.quiz_id;
      try {
        const r = await window.supabase.from('quizzes').select('id,title').eq('id', qid).maybeSingle();
        if (r && r.data && r.data.title) return r.data.title;
        // legacy field
        const r2 = await window.supabase.from('quizzes').select('id,title').eq('id', qid).maybeSingle();
        if (r2 && r2.data) return r2.data.title;
      } catch (e) {}
      return 'Quiz';
    }
    // lesson_assignments
    if (assign.row.series_id) {
      try {
        const s = await window.supabase.from('lesson_series').select('id,title').eq('id', assign.row.series_id).maybeSingle();
        if (s && s.data && s.data.title) return s.data.title;
      } catch (e) {}
      return 'Lesson topic';
    }
    if (assign.row.lesson_id) {
      try {
        const l = await window.supabase.from('lessons').select('id,title').eq('id', assign.row.lesson_id).maybeSingle();
        if (l && l.data && l.data.title) return l.data.title;
      } catch (e) {}
      return 'Lesson';
    }
    return 'Activity';
  }

  async function init() {
    try {
      const { data: { session } } = await window.supabase.auth.getSession();
      if (!session || !session.user) { window.location.href = 'login.html'; return; }
      const user = session.user;

      const params = new URLSearchParams(window.location.search);
      const classId = (params.get('classId') || '').trim();
      const assignId = (params.get('assignId') || '').trim();

      const backLink = el('backLink');
      if (backLink && classId) backLink.href = 'class-detail.html?classId=' + encodeURIComponent(classId);

      if (!classId || !assignId) {
        fb('Missing class or activity. Go back to Classes.', true);
        el('activityTitleText').textContent = 'Activity not found';
        return;
      }

      renderActivitySkeleton();
      // Try cached roster/class to avoid re-fetching when coming from class-detail
      let cachedRoster = null;
      try {
        const raw = sessionStorage.getItem('classDetail:' + String(classId));
        if (raw) {
          const p = JSON.parse(raw);
          if (p && p.roster && p.ts && Date.now() - p.ts < 60000) cachedRoster = p.roster;
        }
      } catch (e) {}

      // Parallel: class title + assignment (was serial)
      const [clsResult, assign] = await Promise.all([
        (async () => {
          try {
            const classes = await window.AssemblyLabSections.myClasses(user.id);
            return (classes || []).find(c => String(c.id) === String(classId)) || null;
          } catch (e) { console.warn('myClasses failed', e); return null; }
        })(),
        loadAssignmentById(assignId)
      ]);

      if (!clsResult) {
        fb('Class not found or not accessible.', true);
        return;
      }
      el('activityClassMeta').textContent = `${clsResult.title || 'Class'} • ${[clsResult.program, clsResult.year_level].filter(Boolean).join(' • ')}`;
      if (!assign) {
        fb('Activity not found.', true);
        el('activityTitleText').textContent = 'Activity not found';
        return;
      }
      // If classId mismatch, correct back link but keep assign's class
      if (String(assign.row.class_id) !== String(classId)) {
        console.warn('assign class mismatch', assign.row.class_id, classId);
      }

      const title = await fetchTitleForAssignment(assign);
      const kind = assign.table === 'quiz_assignments' ? 'quiz' : 'lesson';
      const kindIconEl = el('activityKindIcon');
      if (kindIconEl) kindIconEl.innerHTML = kindIconHtml(kind);
      el('activityTitleText').textContent = title;
      // Same rule as the class lists: when the post was re-published after its
      // first assignment, the update time wins.
      const created = (assign.row && assign.row.created_at) || '';
      const updated = (assign.row && assign.row.content_updated_at) || '';
      const wasUpdated = !!(updated && Date.parse(updated) - Date.parse(created || 0) > 1000);
      el('activityMeta').textContent = (kind === 'quiz' ? 'Quiz' : 'Lesson') + ' • ' + (wasUpdated ? 'updated ' : 'posted ') + (shortDate(wasUpdated ? updated : created) || 'recently');

      // Load roster (use cached if fresh from class-detail)
      let roster = cachedRoster;
      if (!roster) {
        try {
          roster = await window.AssemblyLabSections.classRoster(classId);
        } catch (e) {
          console.warn('roster failed', e);
          fb('Could not load class list.', true);
          return;
        }
      } else {
        // background refresh
        window.AssemblyLabSections.classRoster(classId).then(r => {
          try { const raw = sessionStorage.getItem('classDetail:'+String(classId)); if (raw) { const p=JSON.parse(raw); p.roster=r; p.ts=Date.now(); sessionStorage.setItem('classDetail:'+String(classId), JSON.stringify(p)); } } catch(e){}
        }).catch(()=>{});
      }
      const profiles = (roster && roster.profiles) || [];
      const photos = (roster && roster.photos) || {};
      const ids = profiles.map(p => p.id).filter(Boolean);
      const names = {};
      profiles.forEach(p => { names[p.id] = (((p.firstname || '') + ' ' + (p.lastname || '')).trim() || p.email || 'Student'); });

      el('rosterCount').textContent = String(ids.length);
      if (!ids.length) {
        el('activityRoster').innerHTML = '<li class="status-note">No students enrolled.</li>';
        el('activityStats').innerHTML = '';
        var countBadgeEmpty = el('activityCountBadge');
        if (countBadgeEmpty) countBadgeEmpty.textContent = '0 students';
        return;
      }

      // Compute activity per student
      let rowsHtml = '';
      let statsHtml = '';
      if (kind === 'quiz') {
        const qid = assign.row.quiz_id;
        // A student with no attempt has either not started or missed the
        // deadline; the deadline is what tells those apart.
        const dueMs = await fetchQuizDueMs(qid);
        const closed = isPast(dueMs);
        // Fetch both legacy columns
        const [au, aU] = await Promise.all([
          window.supabase.from('quiz_attempts').select('id,user_id,quiz_id,quizId,percent,score,earnedPoints,totalPoints').in('user_id', ids).limit(800),
          window.supabase.from('quiz_attempts').select('id,userId,quiz_id,quizId,percent,score,earnedPoints,totalPoints').in('userId', ids).limit(800)
        ]);
        const best = {};
        // Best attempt per student, so a row click opens that student's answers.
        const attemptByStudent = {};
        const consider = (a, uid) => {
          if (!uid) return;
          if (String(a.quiz_id || a.quizId || '') !== String(qid)) return;
          const p = attemptPercent(a);
          const prev = attemptByStudent[uid];
          if (!prev || (p != null && (prev.pct == null || p > prev.pct))) {
            attemptByStudent[uid] = { id: a.id, pct: p };
          }
          if (p !== null) best[uid] = Math.max(best[uid] || 0, p);
        };
        ((au && au.data) || []).forEach(a => consider(a, a.user_id));
        ((aU && aU.data) || []).forEach(a => consider(a, a.userId));
        // Students recorded as having attempted this quiz, even without a usable
        // score, so a submitted-but-ungraded attempt is never labelled Missed. An
        // attempt on any other quiz must not count.
        const attempted = {};
        ((au && au.data) || []).forEach(a => { if (a.user_id && String(a.quiz_id || a.quizId || '') === String(qid)) attempted[a.user_id] = true; });
        ((aU && aU.data) || []).forEach(a => { if (a.userId && String(a.quiz_id || a.quizId || '') === String(qid)) attempted[a.userId] = true; });
        let passed = 0;
        let missed = 0;
        ids.forEach(id => {
          if (window.AssemblyLabGrading.isPass(best[id])) passed++;
          if (best[id] == null && !attempted[id] && closed) missed++;
        });
        statsHtml = `<div><strong>${passed}</strong><span>passed</span></div><div><strong>${ids.length}</strong><span>assigned</span></div>`
          + (missed ? `<div class="stat-missed"><strong>${missed}</strong><span>missed</span></div>` : '');
        var countBadgeQuiz = el('activityCountBadge');
        if (countBadgeQuiz) countBadgeQuiz.textContent = missed
          ? `${passed}/${ids.length} passed · ${missed} missed`
          : `${passed}/${ids.length} passed`;
        rowsHtml = ids.map(id => {
          const p = profiles.find(x => x.id === id) || { id };
          const name = names[id] || 'Student';
          const v = best[id];
          let status;
          if (v != null) {
            status = `<span class="roster-stat ${scoreClass(v)}" aria-hidden="true">${v}%</span><span class="sr-only">${v} percent, ${scoreStatus(v)}</span>`;
          } else if (attempted[id]) {
            // Handed in but not scored yet: that is not a miss.
            status = `<span class="roster-stat value-warning">Awaiting grade</span>`;
          } else if (closed) {
            status = `<span class="roster-tag is-missed">Missed</span>`;
          } else {
            status = `<span class="roster-stat">Not started</span>`;
          }
          const at = attemptByStudent[id];
          const target = at && at.id ? `teacherQuiz-review.html?attemptId=${encodeURIComponent(at.id)}` : '';
          const open = target ? `<i class="fa-solid fa-chevron-right roster-open" aria-hidden="true"></i>` : '';
          const attrs = target
            ? ` class="is-clickable" role="button" tabindex="0" data-target="${esc(target)}" aria-label="View ${esc(name)} answers"`
            : '';
          return `<li${attrs}>${avatarHtml(p, name, photos)}<span>${esc(name)}<span class="sr-only">${esc(profiles.find(x=>x.id===id)?.email || '')}</span></span><span class="roster-stats">${status}${open}</span></li>`;
        }).join('');
      } else {
        // Lesson / series
        let lessonIds = [];
        if (assign.row.series_id && window.AssemblyLabSeries && typeof window.AssemblyLabSeries.seriesLessons === 'function') {
          try {
            const parts = await window.AssemblyLabSeries.seriesLessons(assign.row.series_id, false);
            lessonIds = (parts || []).map(l => l.id).filter(Boolean);
          } catch (e) { lessonIds = []; }
        } else if (assign.row.lesson_id) {
          lessonIds = [assign.row.lesson_id];
        }
        const doneBy = {};
        if (lessonIds.length) {
          const { data } = await window.supabase.from('lesson_progress').select('student_id,lesson_id,completed').in('student_id', ids).in('lesson_id', lessonIds).limit(1500);
          ((data) || []).forEach(r => {
            if (!r.completed) return;
            doneBy[r.student_id] = doneBy[r.student_id] || {};
            doneBy[r.student_id][r.lesson_id] = true;
          });
        }
        // Latest lesson attempt per student, so a row click opens their answers.
        const attemptByStudent = {};
        if (lessonIds.length) {
          try {
            const { data: attempts } = await window.supabase.from('lesson_attempts')
              .select('id,user_id,lesson_id,started_at,completed_at')
              .in('user_id', ids).in('lesson_id', lessonIds).limit(1500);
            (attempts || []).forEach(r => {
              if (!r.user_id) return;
              const t = Date.parse(r.completed_at || r.started_at || '') || 0;
              const cur = attemptByStudent[r.user_id];
              if (!cur || t >= cur.t) attemptByStudent[r.user_id] = { id: r.id, t: t };
            });
          } catch (e) { /* lesson attempts are optional */ }
        }
        let finished = 0;
        ids.forEach(id => {
          const n = lessonIds.filter(lid => doneBy[id] && doneBy[id][lid]).length;
          if (!lessonIds.length || n >= lessonIds.length) finished++;
        });
        statsHtml = `<div><strong>${finished}</strong><span>finished</span></div><div><strong>${ids.length}</strong><span>assigned</span></div>`;
        var countBadgeLesson = el('activityCountBadge');
        if (countBadgeLesson) countBadgeLesson.textContent = `${finished}/${ids.length} finished`;
        rowsHtml = ids.map(id => {
          const p = profiles.find(x => x.id === id) || { id };
          const name = names[id] || 'Student';
          const n = lessonIds.filter(lid => doneBy[id] && doneBy[id][lid]).length;
          const total = lessonIds.length;
          const status = (!total || n >= total)
            ? `<span class="roster-stat value-positive" aria-hidden="true">✓</span><span class="sr-only">finished</span>`
            : `<span class="roster-stat">${n}/${total}<span class="sr-only"> in progress</span></span>`;
          const at = attemptByStudent[id];
          const target = at && at.id ? `teacherLesson-progress.html?attemptId=${encodeURIComponent(at.id)}` : '';
          const open = target ? `<i class="fa-solid fa-chevron-right roster-open" aria-hidden="true"></i>` : '';
          const attrs = target
            ? ` class="is-clickable" role="button" tabindex="0" data-target="${esc(target)}" aria-label="View ${esc(name)} answers"`
            : '';
          return `<li${attrs}>${avatarHtml(p, name, photos)}<span>${esc(name)}<span class="sr-only">${esc(profiles.find(x=>x.id===id)?.email || '')}</span></span><span class="roster-stats">${status}${open}</span></li>`;
        }).join('');
      }

      el('activityStats').innerHTML = statsHtml;
      el('activityRoster').innerHTML = rowsHtml || '<li class="status-note">No activity yet.</li>';

      // Clicking a student opens their submitted answers (quiz review page for
      // quizzes, progress review page for lessons).
      const rosterEl = el('activityRoster');
      if (rosterEl) {
        const openTarget = (node) => {
          const li = node && node.closest ? node.closest('li[data-target]') : null;
          if (!li) return;
          const target = li.getAttribute('data-target');
          if (target) window.location.href = target;
        };
        rosterEl.addEventListener('click', (e) => openTarget(e.target));
        rosterEl.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          if (!e.target.closest || !e.target.closest('li[data-target]')) return;
          e.preventDefault();
          openTarget(e.target);
        });
      }

      // Search filter
      const search = el('activitySearch');
      if (search) {
        search.addEventListener('input', () => {
          const q = search.value.trim().toLowerCase();
          document.querySelectorAll('#activityRoster li').forEach(li => {
            if (li.classList.contains('status-note')) return;
            li.classList.toggle('is-hidden', !!q && !li.textContent.toLowerCase().includes(q));
          });
        });
      }

      fb('');
    } catch (e) {
      console.error(e);
      fb('Unable to load activity.', true);
      const titleEl = el('activityTitleText');
      if (titleEl) titleEl.textContent = 'Activity';
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
