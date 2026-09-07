(function () {
  const el = (id) => document.getElementById(id);
  const state = { user: null, classes: [], activeClass: null, lessons: [], quizzes: [], roster: null, la: [], qa: [] };

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fb(msg, err) { const n = el('secFeedback'); if (n) { n.textContent = msg || ''; n.style.color = err ? '#b91c1c' : '#0f766e'; } }

  async function init() {
    try {
      const { data: { session } } = await window.supabase.auth.getSession();
      if (!session || !session.user) { window.location.href = 'login.html'; return; }
      state.user = session.user;
      el('createSecBtn').addEventListener('click', onCreate);
      el('enrollBtn').addEventListener('click', onEnroll);
      el('copyCodeBtn').addEventListener('click', onCopyCode);
      el('regenCodeBtn').addEventListener('click', onRegenCode);
      el('copyRosterBtn').addEventListener('click', onCopyRoster);
      el('assignLessonBtn').addEventListener('click', onAssignLesson);
      el('assignQuizBtn').addEventListener('click', onAssignQuiz);
      await Promise.all([loadClasses(), loadMyContent()]);
      renderClasses();
    } catch (e) { console.error(e); fb('Unable to load sections.', true); }
  }

  async function loadClasses() {
    state.classes = await window.AssemblyLabSections.myClasses(state.user.id);
    if (!state.activeClass && state.classes.length) state.activeClass = state.classes[0];
  }
  async function loadMyContent() {
    const [l, q] = await Promise.all([
      window.supabase.from('lessons').select('id,title,status').eq('created_by', state.user.id).eq('status', 'published').order('updated_at', { ascending: false }).limit(50),
      window.supabase.from('quizzes').select('id,title,status').eq('created_by', state.user.id).eq('status', 'published').limit(50)
    ]);
    // quizzes uses createdBy camel in some rows — also fetch those
    let extra = [];
    try {
      const r = await window.supabase.from('quizzes').select('id,title,status').eq('createdBy', state.user.id).eq('status', 'published').limit(50);
      extra = r.data || [];
    } catch (e) {}
    const seen = new Set();
    state.lessons = (l.data || []);
    state.quizzes = [...(q.data || []), ...extra].filter(x => { if (seen.has(x.id)) return false; seen.add(x.id); return true; });
    // also series
    try {
      const s = await window.supabase.from('lesson_series').select('id,title').eq('created_by', state.user.id).eq('status', 'published').limit(30);
      state.series = s.data || [];
    } catch (e) { state.series = []; }
  }
  async function loadActiveDetail() {
    if (!state.activeClass) return;
    const [roster, la, qa] = await Promise.all([
      window.AssemblyLabSections.classRoster(state.activeClass.id),
      window.supabase.from('lesson_assignments').select('*').eq('class_id', state.activeClass.id),
      window.supabase.from('quiz_assignments').select('*').eq('class_id', state.activeClass.id)
    ]);
    state.roster = roster;
    state.la = la.data || [];
    state.qa = qa.data || [];
    try {
      state.activeClass.share_code = await window.AssemblyLabSections.ensureClassCode(state.activeClass);
    } catch (e) { console.warn('class code unavailable', e); }
    renderDetail();
  }

  function renderClasses() {
    const box = el('secList');
    if (!state.classes.length) { box.innerHTML = '<p class="status-note">No sections yet. Create BSIT 3-A above.</p>'; return; }
    box.innerHTML = state.classes.map(c => {
      const unclaimed = !c.professor_id || c.professor_id !== state.user.id;
      return `<button type="button" data-id="${esc(c.id)}" class="ghost-btn" style="display:block;width:100%;text-align:left;margin-bottom:8px;${state.activeClass && state.activeClass.id === c.id ? 'border-color:#4f46e5;background:#eef2ff;' : ''}">
        <strong>${esc(c.title)}</strong>${unclaimed ? ' <small style="color:#f59e0b;">(unclaimed — click Claim)</small>' : ''}<br><small>${esc(c.program || '')} ${esc(c.year_level || '')}</small>
      </button>${unclaimed ? `<button type="button" data-claim="${esc(c.id)}" class="solid-btn primary" style="width:100%; margin:-4px 0 8px; font-size:12px;">Claim this section</button>` : ''}`;
    }).join('');
    box.querySelectorAll('button[data-id]').forEach(b => b.addEventListener('click', async () => {
      state.activeClass = state.classes.find(x => x.id === b.dataset.id);
      renderClasses(); await loadActiveDetail();
    }));
    box.querySelectorAll('button[data-claim]').forEach(b => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      await window.AssemblyLabSections.claimClass(b.dataset.claim, state.user.id);
      fb('Section claimed.'); await loadClasses(); renderClasses();
    }));
    loadActiveDetail();
    // fill assign selects
    el('assignLessonSel').innerHTML =
      (state.series || []).map(s => `<option value="series:${esc(s.id)}">SERIES: ${esc(s.title)}</option>`).join('') +
      state.lessons.map(l => `<option value="lesson:${esc(l.id)}">${esc(l.title)}</option>`).join('');
    el('assignQuizSel').innerHTML = state.quizzes.map(q => `<option value="${esc(q.id)}">${esc(q.title)}</option>`).join('');
    // Deep link from the series builder (?seriesId=): preselect that topic.
    try {
      const want = new URLSearchParams(window.location.search).get('seriesId');
      if (want) {
        const opt = el('assignLessonSel').querySelector(`option[value="series:${CSS.escape(want)}"]`);
        if (opt) {
          el('assignLessonSel').value = opt.value;
          fb('Topic preselected below — pick a section, then Post.');
        }
      }
    } catch (e) {}
  }

  function renderDetail() {
    const c = state.activeClass;
    el('secDetailTitle').textContent = c ? ('Section: ' + c.title) : 'Select a section';
    const codeEl = el('secCodeLabel');
    if (codeEl) codeEl.textContent = (c && c.share_code) || '—';
    const copySel = el('copyRosterSel');
    if (copySel) {
      const others = (state.classes || []).filter(x => c && x.id !== c.id);
      copySel.innerHTML = others.length
        ? others.map(x => `<option value="${esc(x.id)}">Copy from ${esc(x.title)}</option>`).join('')
        : '<option value="">No other sections</option>';
    }
    const profs = (state.roster.profiles || []).map(p =>
      `<li style="font-size:13px;">${esc((p.firstname || '') + ' ' + (p.lastname || ''))} <small style="color:#64748b;">${esc(p.email || '')}</small></li>`).join('');
    el('secRoster').innerHTML = profs || '<li class="status-note">No students enrolled yet.</li>';
    el('secRosterCount').textContent = String((state.roster.profiles || []).length);
    const lessonNames = {};
    state.lessons.forEach(l => lessonNames[l.id] = l.title);
    (state.series || []).forEach(s => lessonNames['series:' + s.id] = 'SERIES: ' + s.title);
    el('secAssignedLessons').innerHTML = (state.la.length ? state.la : []).map(a => {
      const key = a.series_id ? 'series:' + a.series_id : a.lesson_id;
      return `<li style="font-size:13px;">${esc(lessonNames[a.lesson_id] || lessonNames[key] || a.lesson_id || a.series_id)} <button data-t="la" data-id="${esc(a.id)}" style="color:#ef4444;border:none;background:none;cursor:pointer;">remove</button></li>`;
    }).join('') || '<li class="status-note">Nothing posted yet.</li>';
    const quizNames = {};
    state.quizzes.forEach(q => quizNames[q.id] = q.title);
    el('secAssignedQuizzes').innerHTML = (state.qa.length ? state.qa : []).map(a =>
      `<li style="font-size:13px;">${esc(quizNames[a.quiz_id] || a.quiz_id)} <button data-t="qa" data-id="${esc(a.id)}" style="color:#ef4444;border:none;background:none;cursor:pointer;">remove</button></li>`
    ).join('') || '<li class="status-note">Nothing posted yet.</li>';
    document.querySelectorAll('#secAssignedLessons button, #secAssignedQuizzes button').forEach(b =>
      b.addEventListener('click', async () => {
        await window.AssemblyLabSections.unassign(b.dataset.t === 'la' ? 'lesson_assignments' : 'quiz_assignments', b.dataset.id);
        fb('Removed.'); await loadActiveDetail();
      }));
  }

  async function onCreate() {
    try {
      const c = await window.AssemblyLabSections.createClass(state.user.id, {
        title: el('secTitleInput').value, program: el('secProgramInput').value, year_level: el('secYearInput').value
      });
      el('secTitleInput').value = ''; fb('Section created: ' + c.title);
      await loadClasses(); state.activeClass = c; renderClasses();
    } catch (e) { fb(e.message, true); }
  }
  async function onEnroll() {
    try {
      if (!state.activeClass) return fb('Select a section first.', true);
      await window.AssemblyLabSections.enrollByEmail(state.activeClass.id, el('enrollEmailInput').value);
      el('enrollEmailInput').value = ''; fb('Student enrolled.');
      await loadActiveDetail();
    } catch (e) { fb(e.message, true); }
  }
  function copyFeedback(msg, err) {
    const n = el('copyRosterFeedback');
    if (n) { n.textContent = msg || ''; n.style.color = err ? '#b91c1c' : '#0f766e'; }
  }
  async function onCopyCode() {
    try {
      if (!state.activeClass) return fb('Select a section first.', true);
      const code = await window.AssemblyLabSections.ensureClassCode(state.activeClass);
      state.activeClass.share_code = code;
      el('secCodeLabel').textContent = code;
      await navigator.clipboard.writeText(code);
      fb('Class code copied — share it with students.');
    } catch (e) { fb(e.message || 'Unable to copy code.', true); }
  }
  async function onRegenCode() {
    try {
      if (!state.activeClass) return fb('Select a section first.', true);
      const code = await window.AssemblyLabSections.mintClassCode(state.activeClass.id);
      state.activeClass.share_code = code;
      el('secCodeLabel').textContent = code;
      fb('New class code minted — the old one no longer works.');
    } catch (e) { fb(e.message, true); }
  }
  async function onCopyRoster() {
    try {
      if (!state.activeClass) return fb('Select a section first.', true);
      const srcId = (el('copyRosterSel') || {}).value || '';
      const r = await window.AssemblyLabSections.copyClassRoster(srcId, state.activeClass.id);
      copyFeedback(r.added + ' added' + (r.existing ? ', ' + r.existing + ' already enrolled' : '') + '.');
      await loadActiveDetail();
    } catch (e) { copyFeedback(e.message, true); }
  }
  async function onAssignLesson() {
    try {
      if (!state.activeClass) return fb('Select a section first.', true);
      const v = el('assignLessonSel').value || '';
      if (v.startsWith('series:')) await window.AssemblyLabSections.assignLesson(state.activeClass.id, state.user.id, { series_id: v.slice(7) });
      else if (v.startsWith('lesson:')) await window.AssemblyLabSections.assignLesson(state.activeClass.id, state.user.id, { lesson_id: v.slice(7) });
      else if (v) await window.AssemblyLabSections.assignLesson(state.activeClass.id, state.user.id, { lesson_id: v });
      fb('Lesson posted to ' + state.activeClass.title); await loadActiveDetail();
    } catch (e) { fb(e.message, true); }
  }
  async function onAssignQuiz() {
    try {
      if (!state.activeClass) return fb('Select a section first.', true);
      const v = el('assignQuizSel').value;
      if (!v) return fb('No quiz to post.', true);
      await window.AssemblyLabSections.assignQuiz(state.activeClass.id, state.user.id, v);
      fb('Quiz posted to ' + state.activeClass.title); await loadActiveDetail();
    } catch (e) { fb(e.message, true); }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
