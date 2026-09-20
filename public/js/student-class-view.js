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
  function shortDate(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    try { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
    catch (e) { return ''; }
  }
  // Due dates always show the time — a date-only deadline hides the cutoff hour.
  function shortDateTime(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    try { return new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return ''; }
  }
  function workRow(kind, title, desc, href, meta) {
    const k = kind === 'quiz' ? 'quiz' : 'lesson';
    const icon = `<span class="work-kind" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${KIND_ICONS[k]}</svg></span><span class="sr-only">${k}</span>`;
    return `<div class="work-row" data-href="${href}">${icon}`
      + `<span class="work-copy"><strong>${esc(title)}</strong>`
      + (meta ? `<small>${meta}</small>` : '')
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
  function programCard(p, teacher) {
    // Read-only student card: Preview modal + Load in emulator deep-link. No writes.
    // List rows exclude `code` (cache-light); Preview fetches one row on open.
    const loadHref = 'emulator.html?program=' + encodeURIComponent(p.id);
    const preview = p.code
      ? `<details class="program-preview" data-program-id="${esc(p.id)}" data-loaded="1"><summary>Preview</summary><pre>${esc(p.code)}</pre></details>`
      : `<details class="program-preview" data-program-id="${esc(p.id)}"><summary>Preview</summary><pre>Loading…</pre></details>`;
    return `<div class="program-card-full"><span class="work-copy"><strong>${esc(p.title)}</strong>`
      + (teacher ? `<small>by ${esc(teacher)}</small>` : '')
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
    const items = ((state.data && state.data.programLinks) || [])
      .filter(l => String(l.class_id) === String(cls.id))
      .map(l => byId[l.program_id])
      .filter(Boolean);
    box.innerHTML = items.length
      ? items.map(p => programCard(p, teacher)).join('')
      : '<p class="assign-none">No sample programs yet.</p>';
    box.querySelectorAll('details.program-preview').forEach(d => d.addEventListener('toggle', () => {
      if (d.open && !d.dataset.loaded) fillPreview(d).catch(() => {});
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
    const authors = state.authorNames || {};
    const itemMeta = (link) => {
      const by = authors[link.created_by] || '';
      const at = shortDate(link.created_at);
      return [by ? 'by ' + by : '', at ? 'posted ' + at : ''].filter(Boolean).join(' • ');
    };

    const llinks = ((state.data && state.data.lessonLinks) || []).filter(l => String(l.class_id) === String(cls.id));
    const qlinks = ((state.data && state.data.quizLinks) || []).filter(l => String(l.class_id) === String(cls.id));

    const work = [
      ...llinks.map(l => {
        const s = l.series_id ? seriesById[l.series_id] : lessonsById[l.lesson_id];
        if (!s) return '';
        const href = (l.series_id ? 'series-take.html?seriesId=' : 'lesson-take.html?lessonId=') + encodeURIComponent(l.series_id || l.lesson_id);
        return workRow('lesson', s.title, s.description, href, esc(itemMeta(l)));
      }),
      ...qlinks.map(l => {
        const q = quizzesById[l.quiz_id];
        if (!q) return '';
        const href = 'quiz-take.html?quiz=' + encodeURIComponent(l.quiz_id);
        return workRow('quiz', q.title, q.description, href, esc(itemMeta(l)) + dueChip(q.dueAt));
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
      try {
        state.data = hasFn
          ? await window.AssemblyLabSections.myAssignmentsForClass(state.user.id, state.classId)
          : await window.AssemblyLabSections.myAssignments(state.user.id);
      } catch (e) { console.warn('assignments unavailable', e); state.data = { classes: [] }; }
      try {
        const links = [...(state.data.lessonLinks || []), ...(state.data.quizLinks || [])];
        if (links.length) state.authorNames = await window.AssemblyLabSections.profileNames(links.map(l => l.created_by));
        else state.authorNames = {};
      } catch (e) { state.authorNames = {}; }

      renderSingleClass();
    } catch (e) {
      console.error(e);
      fb('Unable to load class.', true);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
