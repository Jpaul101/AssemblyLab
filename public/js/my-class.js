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
    const n = el('joinCodeFeedback');
    if (n) { n.textContent = msg || ''; n.style.color = err ? '#b91c1c' : '#0f766e'; }
  }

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
  function workRow(kind, title, desc, href, meta) {
    const k = kind === 'quiz' ? 'quiz' : 'lesson';
    const icon = `<span class="work-kind" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${KIND_ICONS[k]}</svg></span><span class="sr-only">${k}</span>`;
    return `<div class="work-row" data-href="${href}">${icon}`
      + `<span class="work-copy"><strong>${esc(title)}</strong>`
      + (meta ? `<small>${meta}</small>` : '')
      + (desc ? `<small>${esc(desc)}</small>` : '')
      + `</span><a class="solid-btn primary" href="${href}">Open</a></div>`;
  }
  function dueChip(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    const late = t < Date.now();
    const cls = late ? 'value-danger' : 'value-warning';
    return ` <span class="${cls}" aria-hidden="true">due ${esc(shortDate(iso))}</span><span class="sr-only">${late ? 'overdue, due ' : 'due '}${esc(shortDate(iso))}</span>`;
  }

  function render() {
    const box = el('myClassList');
    const badge = el('myClassCount');
    const classes = (state.data && state.data.classes) || [];
    if (badge) badge.textContent = classes.length + (classes.length === 1 ? ' class' : ' classes');
    if (!classes.length) {
      box.innerHTML = '<article class="dashboard-panel"><h2 style="margin:0 0 4px;font-size:15px;font-weight:800;">No class yet</h2>'
        + '<p class="status-note">Ask your teacher for the 6-character class code and join below. Your lessons and quizzes will appear here.</p></article>';
      return;
    }
    const profMap = (state.data && state.data.profMap) || {};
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
    box.innerHTML = classes.map(c => {
      const teacher = profMap[c.professor_id] || '';
      const meta = [c.program, c.year_level].filter(Boolean).join(' • ');
      const llinks = ((state.data && state.data.lessonLinks) || []).filter(l => l.class_id === c.id);
      const qlinks = ((state.data && state.data.quizLinks) || []).filter(l => l.class_id === c.id);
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
      const viewHref = `student-class-view.html?classId=${encodeURIComponent(c.id)}`;
      return `<article class="dashboard-panel" aria-label="Class ${esc(c.title)}">`
        + `<h2>${esc(c.title)}</h2>`
        + `<p class="myclass-teacher">${esc([teacher, meta].filter(Boolean).join(' • '))}</p>`
        + `<div class="myclass-section"><div class="myclass-work">${work}</div></div>`
        + `<div class="class-foot"><p class="status-note">${counts}</p>`
        + `<span style="display:inline-flex; gap:8px; align-items:center;"><a class="ghost-btn" href="${viewHref}" style="min-height:44px; padding:8px 14px; font-size:12px; font-weight:700; text-decoration:none; border:1px solid var(--card-border, #e2e8f0); border-radius:10px; background:#fff;">View class</a><button type="button" class="link-danger" data-leave="${esc(c.id)}" data-name="${esc(c.title)}">Leave</button></span></div>`
        + `</article>`;
    }).join('');
    box.querySelectorAll('[data-leave]').forEach(b => b.addEventListener('click', () => openLeaveModal(b.dataset.leave, b.dataset.name)));
    box.querySelectorAll('.work-row[data-href]').forEach(r => r.addEventListener('click', (e) => {
      if (e.target.closest('a,button')) return;
      window.location.href = r.dataset.href;
    }));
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
      box.innerHTML = '<article class="dashboard-panel"><div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div><div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div><span class="sr-only">Loading your classes…</span></article>';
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
    if (!JOIN_CODE_RE.test(code)) return;
    const input = el('joinCodeInput');
    if (input) { input.value = code; input.removeAttribute('aria-invalid'); }
    joinFb('Invite link detected — joining class ' + code + '…');
    // slight delay so UI paints before network
    await new Promise(r => setTimeout(r, 250));
    const btn = el('joinCodeBtn');
    if (btn) btn.disabled = true;
    try {
      await window.AssemblyLabSections.joinClassByCode(code);
      if (input) input.value = '';
      joinFb('Joined class ' + code + '. Loading…');
      fb('Joined class ' + code + '.');
      clearInviteCodeFromUrl();
      await reload();
      // after reload, focus the new class card if possible
      try { const first = document.querySelector('#myClassList article'); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch(e){}
    } catch (e) {
      joinFb((e && e.message) || 'Could not join via link.', true);
      // keep code in input for manual retry, but clear url to avoid loop
      clearInviteCodeFromUrl();
    } finally { if (btn) btn.disabled = false; }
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
        // show the join panel if not in view
        try { el('joinCodeInput').value = inviteFromUrl; } catch(e){}
        // defer auto-join slightly after reload so membership list is ready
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
    try {
      const links = [...(state.data.lessonLinks || []), ...(state.data.quizLinks || [])];
      state.authorNames = await window.AssemblyLabSections.profileNames(links.map(l => l.created_by));
    } catch (e) { state.authorNames = {}; }
    render();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
