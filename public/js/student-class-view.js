/* Student class view — separate page for "View class"
 * Query: ?classId=...
 * Requires: sections.js (AssemblyLabSections), supabase, shared-sidebar
 */
(function () {
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const state = { user: null, data: null, classId: '', leaving: null };

  const KIND_ICONS = {
    lesson: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>',
    quiz: '<polyline points="9 11 12 14 22 4"></polyline><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>'
  };
  // Assigned and due times show date + time (a date-only stamp hides when it was
  // posted, and a date-only deadline hides the cutoff hour).
  function shortDateTime(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    try { return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return ''; }
  }
  // Same wording as the teacher class-detail: a row reads when the material was
  // last touched — the assignment's own refresh (content_updated_at) or the
  // content row's last edit (updated_at), whichever is later. The teacher page
  // uses the same rule, so both sides agree on the time.
  function assignWhen(link, contentRow) {
    const l = link || {};
    const created = l.created_at || '';
    const base = Date.parse(created) || 0;
    const stamps = [l.content_updated_at || '', (contentRow && contentRow.updated_at) || ''];
    let at = created;
    let best = base;
    stamps.forEach(t => { const ts = Date.parse(t) || 0; if (ts > best) { best = ts; at = t; } });
    const wasUpdated = best - base > 1000;
    return { at: wasUpdated ? at : created, word: wasUpdated ? 'updated' : 'posted' };
  }
  function workRow(kind, title, desc, href, meta, updated) {
    const k = kind === 'quiz' ? 'quiz' : 'lesson';
    const icon = `<span class="work-kind" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${KIND_ICONS[k]}</svg></span><span class="sr-only">${k}</span>`;
    return `<div class="work-row" data-href="${href}">${icon}`
      + `<span class="work-copy"><strong>${esc(title)}</strong>${updated ? ' <span class="updated-chip"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i>Updated</span>' : ''}`
      + (meta ? `<small>${meta}</small>` : '')
      + (updated ? '<small class="updated-note">Updated by your teacher — your progress is kept. Have another look.</small>' : '')
      + (desc ? `<small>${esc(desc)}</small>` : '')
      + `</span><a class="panel-link" href="${href}">Open <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></a></div>`;
  }
  function dueChip(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    const late = t < Date.now();
    const cls = late ? 'value-danger' : 'value-warning';
    return ` <span class="${cls}" aria-hidden="true">due ${esc(shortDateTime(iso))}</span><span class="sr-only">${late ? 'overdue, due ' : 'due '}${esc(shortDateTime(iso))}</span>`;
  }
  // Assigned but unpublished: the student must still see that the work exists,
  // and must not be able to open it. Rendered as the normal row minus the link —
  // no data-href, so the click wiring below ignores it — with the reason spelled
  // out. The title comes from public.my_assigned_summaries() (migration 041);
  // without it we still show the row, labelled generically.
  function lockedWorkRow(kind, entry, meta) {
    const k = kind === 'quiz' ? 'quiz' : 'lesson';
    const label = entry.title || (k === 'quiz' ? 'Unpublished quiz' : 'Unpublished lesson');
    const archived = String(entry.status || '').toLowerCase() === 'archived';
    const note = archived ? 'Removed by your teacher' : 'Not available yet — ask your teacher to publish it';
    const icon = `<span class="work-kind" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${KIND_ICONS[k]}</svg></span><span class="sr-only">${k}</span>`;
    return `<div class="work-row is-locked" data-locked="1" aria-disabled="true">${icon}`
      + `<span class="work-copy"><strong>${esc(label)}</strong>`
      + (meta ? `<small>${meta}</small>` : '')
      + `<small class="locked-note">${esc(note)}</small>`
      + `</span><span class="locked-chip"><i class="fa-solid fa-lock" aria-hidden="true"></i>Locked</span></div>`;
  }
  function lockedProgramCard(entry, meta) {
    const label = entry.title || 'Unpublished program';
    return `<div class="program-card-full is-locked" data-locked="1" aria-disabled="true">`
      + `<span class="work-copy"><strong>${esc(label)}</strong>`
      + (meta ? `<small>${meta}</small>` : '')
      + `<small class="locked-note">Not available yet — ask your teacher to publish it</small>`
      + `</span><span class="locked-chip"><i class="fa-solid fa-lock" aria-hidden="true"></i>Locked</span></div>`;
  }
  function programCard(p, teacher, link, updated) {
    // Read-only student card: Preview modal + Load in emulator deep-link. No writes.
    // List rows exclude `code` (cache-light); Preview fetches one row on open.
    const loadHref = 'emulator.html?program=' + encodeURIComponent(p.id);
    const w = assignWhen(link || {}, p);
    const posted = shortDateTime(w.at) ? `<small>${esc(w.word)} ${esc(shortDateTime(w.at))}</small>` : '';
    const preview = p.code
      ? `<details class="program-preview" data-program-id="${esc(p.id)}" data-loaded="1"><summary>Preview</summary><pre>${esc(p.code)}</pre></details>`
      : `<details class="program-preview" data-program-id="${esc(p.id)}"><summary>Preview</summary><pre>Loading…</pre></details>`;
    return `<div class="program-card-full"><span class="work-copy"><strong>${esc(p.title)}</strong>${updated ? ' <span class="updated-chip"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i>Updated</span>' : ''}`
      + (teacher ? `<small>by ${esc(teacher)}</small>` : '')
      + posted
      + (updated ? '<small class="updated-note">Updated by your teacher. Have another look.</small>' : '')
      + (p.difficulty ? `<small>${esc(p.difficulty)}</small>` : '')
      + (p.description ? `<small class="program-desc">${esc(p.description)}</small>` : '')
      + `</span>${preview}<a class="btn-hero-primary program-cta" href="${loadHref}">Load in emulator <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></a></div>`;
  }
  async function fetchProgramCode(programId) {
    const { data, error } = await window.supabase.from('sample_programs').select('id,title,code').eq('id', programId).maybeSingle();
    if (error || !data || !data.code) throw new Error('Program unavailable — check your class enrollment.');
    return data;
  }
  async function fillPreview(details) {
    const pre = details.querySelector('pre');
    const id = (details.getAttribute && details.getAttribute('data-program-id')) || '';
    try {
      const row = await fetchProgramCode(id);
      if (pre) pre.textContent = row.code;
      details.dataset.loaded = '1';
    } catch (e) {
      if (pre) pre.textContent = 'Program unavailable — check your class enrollment.';
    }
  }
  function renderClassPrograms(cls, teacher) {
    const box = el('classPrograms');
    if (!box) return;
    const byId = {};
    ((state.data && state.data.programs) || []).forEach(p => { if (p && p.id) byId[p.id] = p; });
    const linkById = {};
    ((state.data && state.data.programLinks) || [])
      .filter(l => String(l.class_id) === String(cls.id))
      .forEach(l => { if (l && l.program_id && !linkById[l.program_id]) linkById[l.program_id] = l; });
    const items = ((state.data && state.data.programLinks) || [])
      .filter(l => String(l.class_id) === String(cls.id))
      .map(l => byId[l.program_id])
      .filter(Boolean);
    const lockedById = {};
    ((state.data && state.data.lockedPrograms) || []).forEach(p => { if (p && p.id) lockedById[p.id] = p; });
    // An assigned program that is no longer published keeps its place in the
    // list, locked, exactly like lessons and quizzes.
    const lockedItems = ((state.data && state.data.programLinks) || [])
      .filter(l => String(l.class_id) === String(cls.id) && !byId[l.program_id])
      .map(l => lockedById[l.program_id])
      .filter(Boolean);
    // Render nothing when the class has no sample programs: the Programs tab
    // badge already reads "Programs 0", so an empty message would just restate it.
    const cards = items.map(p => programCard(p, teacher, linkById[p.id], !!(state.data && state.data.updated && state.data.updated['program:' + p.id])))
      .concat(lockedItems.map(p => lockedProgramCard(p)));
    box.innerHTML = cards.length ? cards.join('') : '';
    box.querySelectorAll('details.program-preview').forEach(d => d.addEventListener('toggle', () => {
      if (d.open && !d.dataset.loaded) fillPreview(d).catch(() => {});
    }));
    box.querySelectorAll('[data-locked]').forEach(n => n.addEventListener('click', () => {
      fb('This program is not available yet. Ask your teacher to publish it.', true);
    }));
  }
  function fb(msg, isErr) {
    const n = el('classViewFeedback');
    if (n) { n.textContent = msg || ''; n.style.color = isErr ? '#b91c1c' : '#0f766e'; }
  }

  function renderSingleClass() {
    const classes = (state.data && state.data.classes) || [];
    const cls = classes.find(c => String(c.id) === String(state.classId));
    const titleEl = el('classTitleText');
    const teacherEl = el('classTeacherMeta');
    const metaEl = el('classMeta');
    const badge = el('classCountBadge');
    const box = el('classWorkList');
    const leaveBtn = el('leaveClassBtn');

    if (!cls) {
      if (titleEl) titleEl.textContent = 'Class not found';
      if (teacherEl) teacherEl.textContent = '';
      if (metaEl) metaEl.textContent = '';
      if (badge) badge.textContent = '. ';
      if (box) box.innerHTML = '<p class="status-note">This class is not available or you are not enrolled.</p>';
      if (leaveBtn) leaveBtn.style.display = 'none';
      fb('Class not found. Go back to My classes.', true);
      return;
    }

    const profMap = (state.data && state.data.profMap) || {};
    const teacher = profMap[cls.professor_id] || '';
    const progMeta = [cls.program, cls.year_level].filter(Boolean).join(' • ');

    if (titleEl) titleEl.textContent = cls.title || 'Class';
    if (teacherEl) teacherEl.textContent = teacher ? `Teacher: ${teacher}` : '';
    if (metaEl) metaEl.textContent = progMeta;
    if (leaveBtn) {
      leaveBtn.style.display = '';
      leaveBtn.onclick = () => openLeaveModal(cls.id, cls.title);
    }

    const lessonsById = {};
    ((state.data && state.data.lessons) || []).forEach(l => lessonsById[l.id] = l);
    const seriesById = {};
    ((state.data && state.data.series) || []).forEach(s => seriesById[s.id] = s);
    const quizzesById = {};
    ((state.data && state.data.quizzes) || []).forEach(q => quizzesById[q.id] = q);
    // Assigned-but-unpublished items: listed, never openable (see sections.js
    // attachLockedSummaries and migration 041).
    const lockedLessonsById = {};
    ((state.data && state.data.lockedLessons) || []).forEach(l => lockedLessonsById[l.id] = l);
    const lockedSeriesById = {};
    ((state.data && state.data.lockedSeries) || []).forEach(s => lockedSeriesById[s.id] = s);
    const lockedQuizzesById = {};
    ((state.data && state.data.lockedQuizzes) || []).forEach(q => lockedQuizzesById[q.id] = q);
    const authors = state.authorNames || {};
    const itemMeta = (link, contentRow) => {
      const by = authors[link.created_by] || '';
      const w = assignWhen(link, contentRow);
      const at = shortDateTime(w.at);
      return [by ? 'by ' + by : '', at ? w.word + ' ' + at : ''].filter(Boolean).join(' • ');
    };

    const llinks = ((state.data && state.data.lessonLinks) || []).filter(l => String(l.class_id) === String(cls.id));
    const qlinks = ((state.data && state.data.quizLinks) || []).filter(l => String(l.class_id) === String(cls.id));
    // The payload marks posted items whose live copy has changed since posting
    // (the teacher updated it). They stay openable; the badge just prompts a
    // review and reassures that progress is kept.
    const isUpdated = (kind, id) => !!(state.data && state.data.updated && state.data.updated[kind + ':' + id]);

    const work = [
      ...llinks.map(l => {
        const s = l.series_id ? seriesById[l.series_id] : lessonsById[l.lesson_id];
        if (!s) {
          const lk = l.series_id ? lockedSeriesById[l.series_id] : lockedLessonsById[l.lesson_id];
          return lk ? lockedWorkRow('lesson', lk, esc(itemMeta(l))) : '';
        }
        const href = (l.series_id ? 'series-take.html?seriesId=' : 'lesson-take.html?lessonId=') + encodeURIComponent(l.series_id || l.lesson_id);
        return workRow('lesson', s.title, s.description, href, esc(itemMeta(l, s)), isUpdated(l.series_id ? 'series' : 'lesson', l.series_id || l.lesson_id));
      }),
      ...qlinks.map(l => {
        const q = quizzesById[l.quiz_id];
        if (!q) {
          const lk = lockedQuizzesById[l.quiz_id];
          return lk ? lockedWorkRow('quiz', lk, esc(itemMeta(l))) : '';
        }
        const href = 'quiz-take.html?quiz=' + encodeURIComponent(l.quiz_id);
        return workRow('quiz', q.title, q.description, href, esc(itemMeta(l, q)) + dueChip(q.dueAt), isUpdated('quiz', l.quiz_id));
      })
    ].join('') || '<p class="status-note">Nothing posted to this class yet.</p>';

    const counts = `${llinks.length} lesson${llinks.length === 1 ? '' : 's'} • ${qlinks.length} ${qlinks.length === 1 ? 'quiz' : 'quizzes'}`;
    if (badge) badge.textContent = counts;
    if (box) {
      box.innerHTML = work;
      box.querySelectorAll('.work-row[data-href]').forEach(r => r.addEventListener('click', (e) => {
        if (e.target.closest('a,button')) return;
        window.location.href = r.dataset.href;
      }));
      // Locked rows deliberately have no data-href, so a click must explain
      // rather than silently do nothing.
      box.querySelectorAll('.work-row[data-locked]').forEach(r => r.addEventListener('click', () => {
        fb('This work is not available yet. Ask your teacher to publish it.', true);
      }));
    }
    renderClassPrograms(cls, teacher);
    document.title = `${cls.title} | AssemblyLab`;
  }

  function openLeaveModal(classId, name) {
    state.leaving = classId;
    el('leaveClassBody').textContent = 'Leave "' + name + '"? You will lose access to its lessons and quizzes.';
    el('leaveClassModal').classList.remove('hidden');
    el('leaveClassCancelBtn').focus();
  }
  function closeLeaveModal(returnFocus) {
    el('leaveClassModal').classList.add('hidden');
    state.leaving = null;
    if (returnFocus) {
      const b = el('leaveClassBtn');
      if (b) b.focus();
    }
  }

  function renderSkeleton() {
    const box = el('classWorkList');
    if (box && !box.innerHTML.trim()) {
      box.innerHTML = '<div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div>'.repeat(3) + '<span class="sr-only">Loading class…</span>';
    }
    const badge = el('classCountBadge');
    if (badge && !badge.textContent.trim()) badge.textContent = '…';
  }

  async function init() {
    try {
      const { data: { session } } = await window.supabase.auth.getSession();
      if (!session || !session.user) { window.location.href = 'login.html'; return; }
      state.user = session.user;
      const params = new URLSearchParams(window.location.search);
      state.classId = (params.get('classId') || '').trim();
      if (!state.classId) {
        fb('Missing class. Go back to My classes.', true);
        el('classTitleText').textContent = 'Class';
        return;
      }

       // Leave handlers
       el('leaveClassCancelBtn').addEventListener('click', () => closeLeaveModal(true));
      el('leaveClassModal').addEventListener('click', (e) => {
        if (e.target === el('leaveClassModal')) closeLeaveModal(false);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !el('leaveClassModal').classList.contains('hidden')) closeLeaveModal(true);
      });
      el('leaveClassConfirmBtn').addEventListener('click', async () => {
        const id = state.leaving;
        if (!id) return;
        el('leaveClassConfirmBtn').disabled = true;
        try {
          await window.AssemblyLabSections.leaveClass(id);
          closeLeaveModal(false);
          window.location.href = 'my-class.html';
        } catch (e) {
          closeLeaveModal(false);
          fb((e && e.message) || 'Could not leave.', true);
        } finally { el('leaveClassConfirmBtn').disabled = false; }
      });

      renderSkeleton();
      // Single-class fetch is 1 class + its assignments only (not all memberships)
      const hasFn = typeof window.AssemblyLabSections.myAssignmentsForClass === 'function';
      let forceFresh = false;
      try {
        if (sessionStorage.getItem('al_just_joined') === '1') {
          sessionStorage.removeItem('al_just_joined');
          forceFresh = true;
        }
      } catch (e) {}
      try {
        state.data = hasFn
          ? await window.AssemblyLabSections.myAssignmentsForClass(state.user.id, state.classId, forceFresh ? { noCache: true } : undefined)
          : await window.AssemblyLabSections.myAssignments(state.user.id, forceFresh ? { noCache: true } : undefined);
      } catch (e) { console.warn('assignments unavailable', e); state.data = { classes: [] }; }
      try {
        const links = [...(state.data.lessonLinks || []), ...(state.data.quizLinks || [])];
        if (links.length) state.authorNames = await window.AssemblyLabSections.profileNames(links.map(l => l.created_by));
        else state.authorNames = {};
      } catch (e) { state.authorNames = {}; }

      renderSingleClass();

      // sections.js serves the 60s assign cache first and revalidates it in the
      // background. Without this the teacher's just-published edit (or an item
      // they just unpublished) stayed invisible until the TTL lapsed or the page
      // was reloaded, which looks exactly like "the edit didn't reach the class".
      try {
        if (window.AssemblyLabSections) {
          window.AssemblyLabSections.onAssignmentsRefreshed = function (classId, fresh) {
            if (!fresh) return;
            if (classId && String(classId) !== String(state.classId)) return;
            state.data = fresh;
            try { renderSingleClass(); } catch (e) { console.warn('refresh render failed', e); }
          };
        }
      } catch (e) {}
    } catch (e) {
      console.error(e);
      fb('Unable to load class.', true);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
