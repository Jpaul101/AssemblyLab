/* AssemblyLab my-class.js — student class page: grouped posted work, join by code, leave.
 * Requires: sections.js (AssemblyLabSections), authenticated session.
 */
(function () {
  const el = (id) => document.getElementById(id);
  const state = { user: null, data: null, leaving: null };
  const JOIN_CODE_RE = /^[A-Za-z0-9]{6}$/;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fb(msg, err) {
    const n = el('myClassFeedback');
    if (n) { n.textContent = msg || ''; n.style.color = err ? '#b91c1c' : '#0f766e'; }
  }
  function joinFb(msg, err) {
    // Join feedback moved to join.html; kept as a no-op guard for old callers.
    void msg; void err;
  }

  const KIND_ICONS = null; /* unused: posted work renders inside the class view only */
  function classCountChip(nLessons, nQuizzes, nPrograms) {
    return `${nLessons} lesson${nLessons === 1 ? '' : 's'} • ${nQuizzes} ${nQuizzes === 1 ? 'quiz' : 'quizzes'} • ${nPrograms} program${nPrograms === 1 ? '' : 's'}`;
  }

  function programRail(classId) {
    // Read-only rail: groups state.data.programs by class via programLinks (Task 2 shape).
    // List rows exclude `code` (cache-light); Preview fetches one row on open.
    const links = ((state.data && state.data.programLinks) || []).filter(l => String(l.class_id) === String(classId));
    const byId = {};
    ((state.data && state.data.programs) || []).forEach(p => { if (p && p.id) byId[p.id] = p; });
    const items = links.map(l => byId[l.program_id]).filter(Boolean);
    if (!items.length) return '<p class="assign-none">No sample programs yet.</p>';
    const cards = items.slice(0, 4).map(p =>
      `<span class="program-card"><strong>${esc(p.title)}</strong>`
      + (p.difficulty ? `<span class="program-diff">${esc(p.difficulty)}</span>` : '')
      + `<details class="program-preview" data-program-id="${esc(p.id)}"><summary>Preview</summary><pre>Loading…</pre></details>`
      + `<a class="program-load" href="emulator.html?program=${encodeURIComponent(p.id)}">Load</a></span>`
    ).join('');
    const more = items.length > 4
      ? `<a class="program-more" href="student-class-view.html?classId=${encodeURIComponent(classId)}">+${items.length - 4} more</a>`
      : '';
    return `<div class="programs-rail" aria-label="Sample programs">${cards}${more}</div>`;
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
  function wirePreviews(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('details.program-preview').forEach(d => d.addEventListener('toggle', () => {
      if (d.open && !d.dataset.loaded) fillPreview(d).catch(() => {});
    }));
  }

  function render() {
    const box = el('myClassList');
    const badge = el('myClassCount');
    const classes = (state.data && state.data.classes) || [];
    if (badge) badge.textContent = classes.length + (classes.length === 1 ? ' class' : ' classes');
    if (!classes.length) {
      box.innerHTML = '<div class="sec-empty" role="status"><span class="sec-empty-icon" aria-hidden="true"><i class="fa-solid fa-user-group"></i></span>'
        + '<p class="sec-empty-title">No class yet</p>'
        + '<p class="sec-empty-text">Ask your teacher for the 6-character class code. Your lessons and quizzes will appear here after you join.</p>'
        + '<a class="solid-btn primary sec-empty-cta" href="join.html"><i class="fa-solid fa-plus" aria-hidden="true"></i>Join class</a></div>';
      return;
    }
    const profMap = (state.data && state.data.profMap) || {};
    const lessonLinks = (state.data && state.data.lessonLinks) || [];
    const quizLinks = (state.data && state.data.quizLinks) || [];
    box.innerHTML = classes.map(c => {
      const teacher = profMap[c.professor_id] || '';
      const meta = [c.program, c.year_level].filter(Boolean).join(' • ');
      const nL = lessonLinks.filter(l => l.class_id === c.id).length;
      const nQ = quizLinks.filter(l => l.class_id === c.id).length;
      const nP = ((state.data && state.data.programLinks) || []).filter(l => l.class_id === c.id).length;
      const viewHref = `student-class-view.html?classId=${encodeURIComponent(c.id)}`;
      const openLabel = `Open ${c.title}${teacher ? ', taught by ' + teacher : ''}`;
      return `<div class="class-row" style="flex-wrap:wrap;">`
        + `<button type="button" data-href="${viewHref}" class="class-main" aria-label="${esc(openLabel)}">`
        + `<span class="class-copy"><strong>${esc(c.title)}</strong><small>${esc([teacher, meta].filter(Boolean).join(' • '))}</small></span>`
        + `<span class="class-count-chip">${classCountChip(nL, nQ, nP)}</span>`
        + `<i class="fa-solid fa-chevron-right class-chevron" aria-hidden="true"></i>`
        + `</button>`
        + `<button type="button" class="link-danger" data-leave="${esc(c.id)}" data-name="${esc(c.title)}">Leave</button>`
        + programRail(c.id)
        + `</div>`;
    }).join('');
    box.querySelectorAll('[data-leave]').forEach(b => b.addEventListener('click', () => openLeaveModal(b.dataset.leave, b.dataset.name)));
    box.querySelectorAll('.class-main[data-href]').forEach(r => r.addEventListener('click', () => {
      window.location.href = r.dataset.href;
    }));
    wirePreviews(box);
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
      const b = document.querySelector('[data-leave]');
      if (b) b.focus();
    }
  }

  function normalizeJoinCode(v) {
    var s = String(v == null ? '' : v).trim();
    try {
      if (s.indexOf('code=') !== -1 || s.indexOf('CODE=') !== -1) {
        var m = s.match(/[?&]code=([^&\s]+)/i);
        if (m && m[1]) return String(m[1]).trim().toUpperCase().replace(/[^A-Za-z0-9]/g, '').slice(0,6);
      }
      if (s.length > 12 && s.indexOf('://') !== -1) {
        var m2 = s.match(/([A-Za-z0-9]{6})/);
        if (m2) return m2[1].toUpperCase();
      }
    } catch(e){}
    return s.toUpperCase().replace(/[\s-]+/g, '').replace(/[^A-Za-z0-9]/g, '').slice(0,12);
  }

  function renderSkeleton() {
    const box = el('myClassList');
    if (box && !box.innerHTML.trim()) {
      box.innerHTML = '<div class="skel-row" aria-hidden="true"><span class="skel skel-ic"></span><span class="skel skel-ln"></span></div><div class="skel-row" aria-hidden="true"><span class="skel skel-ic"></span><span class="skel skel-ln"></span></div><span class="sr-only">Loading your classes…</span>';
    }
  }

  function getInviteCodeFromUrl() {
    try {
      const p = new URLSearchParams(location.search);
      const raw = p.get('code') || p.get('c') || p.get('share_code') || p.get('invite');
      return normalizeJoinCode(raw || '');
    } catch (e) { return ''; }
  }
  function clearInviteCodeFromUrl() {
    try {
      const u = new URL(location.href);
      u.searchParams.delete('code'); u.searchParams.delete('c'); u.searchParams.delete('share_code'); u.searchParams.delete('invite');
      history.replaceState({}, '', u.pathname + u.search + u.hash);
    } catch (e) {}
  }
  async function handleInviteLinkCode(code) {
    // The inline join input was removed -- joining happens on join.html.
    if (!JOIN_CODE_RE.test(code)) return;
    window.location.href = 'join.html?code=' + encodeURIComponent(code);
  }

  async function init() {
    try {
      const { data: { session } } = await window.supabase.auth.getSession();
      if (!session || !session.user) {
        const invite = getInviteCodeFromUrl();
        if (invite && JOIN_CODE_RE.test(invite)) {
          window.location.href = 'login.html?reason=signin-required&next=' + encodeURIComponent('join.html?code=' + invite);
          return;
        }
        window.location.href = 'login.html'; return;
      }
      state.user = session.user;
      // handle invite link ?code= on load (Google Classroom style)
      const inviteFromUrl = getInviteCodeFromUrl();
      if (inviteFromUrl && JOIN_CODE_RE.test(inviteFromUrl)) {
        // join UI lives on join.html now -- forward the code there
        setTimeout(() => handleInviteLinkCode(inviteFromUrl).catch(()=>{}), 400);
      }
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
          fb('Left the class.');
          await reload();
        } catch (e) { closeLeaveModal(false); fb((e && e.message) || 'Could not leave.', true); }
        finally { el('leaveClassConfirmBtn').disabled = false; }
      });
      await reload();
    } catch (e) { console.error(e); fb('Unable to load your classes.', true); }
  }

  async function reload() {
    try {
      state.data = await window.AssemblyLabSections.myAssignments(state.user.id);
    } catch (e) { console.warn('assignments unavailable', e); state.data = { classes: [] }; }
    render();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
