/* AssemblyLab section-feed.js — student section feed, hides code join (keeps ?code= fallback)
 * Include after sections.js on student pages. Looks for:
 *  #sectionFeed / #sectionFeedLessons / #sectionFeedQuizzes / #mySectionLabel / #myProfLabel
 *  Hides: #codeJoinWrap / .code-join (adds hidden), keeps direct ?code=/lessonId links working.
 */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function hideCodeJoin() {
    // Hide (not delete) code inputs so old ?code= links still work if opened directly.
    ['lessonCodeInput', 'joinLessonBtn'].forEach(id => {
      const n = document.getElementById(id);
      if (n && n.closest) {
        const wrap = n.closest('section') || n.parentElement;
        // collapse only the join row, keep library visible
        if (wrap && wrap.querySelectorAll('input').length <= 2) wrap.style.display = 'none';
        else n.style.display = 'none';
      }
    });
    document.querySelectorAll('[data-code-join]').forEach(n => { n.style.display = 'none'; });
    // Quiz/lesson pages carried a legacy "course code" input in their hero and
    // these are hidden here. Never touch the dashboard hero: it legitimately
    // holds the join-class input (#joinClassInput, placeholder "Enter a join
    // code"), and hiding its section removed the whole banner.
    document.querySelectorAll('input[placeholder*="code" i], input[placeholder*="Code"]').forEach(n => {
      if (n.id === 'librarySearchInput' || n.id === 'teacherLessonSearch' || n.id === 'joinClassInput') return;
      const sec = n.closest('section');
      if (!sec) return;
      if (sec.classList.contains('wg-teacher-hero') || sec.classList.contains('hero-panel')) return;
      if (sec.querySelectorAll('input').length === 1) sec.style.display = 'none';
    });
  }

  async function render() {
    hideCodeJoin();
    wireJoinClass();
    let session;
    try {
      const r = await window.supabase.auth.getSession();
      session = r.data.session;
    } catch (e) { return; }
    if (!session || !session.user) return;

    // Guests never see the join-class flow: their classes are private
    // sandboxes (migration 028 blocks joining server-side too).
    if (session.user.is_anonymous) {
      renderGuestNotice();
      return;
    }

    let data;
    try { data = await window.AssemblyLabSections.myAssignments(session.user.id); }
    catch (e) { console.warn('section feed unavailable', e); return; }

    const cls = data.classes || [];
    // Which classes the student is already in, captured before any join, so the
    // join handler can tell a first join from a repeat.
    memberClassIds = {};
    cls.forEach(function (c) { if (c && c.id) memberClassIds[String(c.id)] = true; });
    const profNames = [...new Set(Object.values(data.profMap || {}))].join(', ');
    const secLabel = document.getElementById('mySectionLabel');
    if (secLabel) secLabel.textContent = cls.length ? cls.map(c => c.title).join(', ') : 'No section yet .  ask your teacher to enroll you.';
    const profLabel = document.getElementById('myProfLabel');
    if (profLabel) profLabel.textContent = profNames || '. ';

    // Section origin: resolve each feed item back to the class(es) that posted
    // it, from the assignment links myAssignments() already returns.
    const classTitle = {};
    cls.forEach(c => { if (c && c.id) classTitle[String(c.id)] = c.title || 'Section'; });
    function originsFor(links, key, id) {
      const out = [];
      (links || []).forEach(l => {
        if (String(l[key] || '') !== String(id)) return;
        const t = classTitle[String(l.class_id)];
        if (t && out.indexOf(t) === -1) out.push(t);
      });
      return out;
    }
    function originHtml(list) {
      return (list || []).length
        ? '<p class="feed-origin">' + list.slice(0, 2).map(t => '<span class="origin-chip">' + esc(t) + '</span>').join('')
          + (list.length > 2 ? '<span class="origin-chip origin-more">+' + (list.length - 2) + '</span>' : '') + '</p>'
        : '';
    }

    const lessonBox = document.getElementById('sectionFeedLessons') || document.getElementById('sectionFeed');
    if (lessonBox && data.lessons) {
      const items = [...(data.series || []).map(s => ({ kind: 'series', id: s.id, title: s.title, desc: s.description })),
        ...data.lessons.map(l => ({ kind: 'lesson', id: l.id, title: l.title, desc: l.description }))];
      lessonBox.innerHTML = items.length ? items.map(it =>
        `<article class="library-card section-feed-card">
          <strong>${esc(it.title)}</strong> <span class="section-feed-kind" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg></span><span class="sr-only">lesson</span>
          <p class="status-note">${esc(it.desc || '')}</p>
          ${originHtml(originsFor(data.lessonLinks, it.kind === 'series' ? 'series_id' : 'lesson_id', it.id))}
          <a href="${it.kind === 'series' ? 'series-take.html?seriesId' : 'lesson-take.html?lessonId'}=${encodeURIComponent(it.id)}" class="panel-link section-feed-open">Open <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></a>
        </article>`).join('')
        : '<p class="status-note">No lessons posted to your section yet.</p>';
    }
    const quizBox = document.getElementById('sectionFeedQuizzes');
    if (quizBox && data.quizzes) {
      quizBox.innerHTML = data.quizzes.length ? data.quizzes.map(q =>
        `<article class="library-card section-feed-card">
          <strong>${esc(q.title)}</strong>
          <p class="status-note">${esc(q.description || '')}</p>
          ${originHtml(originsFor(data.quizLinks, 'quiz_id', q.id))}
          <a href="quiz-take.html?quiz=${encodeURIComponent(q.id)}" class="panel-link section-feed-open">Take quiz <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></a>
        </article>`).join('')
        : '<p class="status-note">No quizzes posted to your section yet.</p>';
    }
  }

  var JOIN_CODE_RE = /^[A-Za-z0-9]{6}$/;

  // Replaces the join-class hero side with a guest explainer. The guest's
  // own sandbox class lives in the teacher workspace (Class nav item).
  function renderGuestNotice() {
    const host = document.querySelector('.student-hero-side') || document.getElementById('joinClassFeedback');
    if (!host) return;
    const signInHref = (window.AssemblyLabGuest && window.AssemblyLabGuest.signInUrl)
      ? window.AssemblyLabGuest.signInUrl('student-home.html')
      : 'login.html?reason=guest-mode';
    host.innerHTML =
      '<div class="wg-guest-note" style="display:flex;flex-direction:column;gap:8px;align-items:flex-start;">' +
      '<strong style="font-size:14px;">You&rsquo;re exploring as a guest</strong>' +
      '<span class="status-note">Guests can&rsquo;t join classes &mdash; your lessons and quizzes come from a real account. ' +
      'Your own sandbox class is in the teacher workspace (Class in the sidebar).</span>' +
      '<button type="button" class="solid-btn primary" style="align-self:flex-start;" onclick="window.location.href=\'' + signInHref.replace(/'/g, '&#39;') + '\'">Sign in</button>' +
      '</div>';
  }

  function normalizeJoinCode(v) {
    var s = String(v == null ? '' : v).trim();
    // allow pasting full invite link like https://.../join.html?code=ABC123 or ?code=ABC123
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
  function isJoinCodeValid(v) { return JOIN_CODE_RE.test(normalizeJoinCode(v)); }

  var JOIN_UNDO_MS = 10000;
  var JOIN_NOTICE_MS = 3800;
  var JOIN_SUCCESS_MS = 1800;
  var joinUndoState = null; // { classId, title } .  mirrors professor __professorUndoState
  // Class ids the student already belongs to; refreshed by render().
  var memberClassIds = {};
  var _joinNoticeTimer = null;

  function clearJoinNoticeTimer() {
    if (_joinNoticeTimer) { try { clearTimeout(_joinNoticeTimer); } catch (e) {} _joinNoticeTimer = null; }
    clearJoinUndoTimer();
  }

  // Message-only popup notification. Fixed-position toast outside the hero panel,
  // auto-vanishes after JOIN_NOTICE_MS. Used for "already enrolled" and for
  // success (before redirect). Never rendered inline.
  function showJoinNotice(text) {
    var toast = document.getElementById('joinToast');
    if (!toast) return;
    joinUndoState = null;
    clearJoinNoticeTimer();
    toast.classList.remove('hidden', 'is-leaving');
    // restart CSS entry animation when toast is shown repeatedly
    void toast.offsetWidth;
    toast.innerHTML = '<span>' + esc(text) + '</span>'
      + '<button type="button" class="join-toast-dismiss" id="joinToastDismissBtn" aria-label="Dismiss notification">&times;</button>';
    var dismissBtn = document.getElementById('joinToastDismissBtn');
    if (dismissBtn) dismissBtn.addEventListener('click', hideJoinToast);
    _joinNoticeTimer = setTimeout(hideJoinToast, JOIN_NOTICE_MS);
  }

  function clearJoinUndoTimer() {
    if (showJoinToast._t) { try { clearTimeout(showJoinToast._t); } catch (e) {} showJoinToast._t = null; }
  }
  function sayJoinFeedback(msg, isErr) {
    var fb = document.getElementById('joinClassFeedback');
    if (!fb) return;
    fb.textContent = msg || '';
    fb.classList.toggle('join-feedback-error', Boolean(isErr && msg));
    fb.classList.toggle('join-feedback-ok', Boolean(!isErr && msg));
  }

  // Success toast: auto-vanishing, simple, no view/leave buttons.
  // Shows "Joined X ." with a dismiss button, auto-dismisses after JOIN_SUCCESS_MS.
  function showJoinToast(title, classId) {
    var toast = document.getElementById('joinToast');
    if (!toast) return;
    var safe = esc(title || 'class');
    var cid = '';
    if (classId && typeof classId === 'object') cid = String(classId.class_id || classId.classId || classId.id || '').trim();
    else cid = String(classId == null ? '' : classId).trim();
    // Time-boxed: auto-dismisses after JOIN_SUCCESS_MS. No undo/leave path from here;
    // leave is handled via handleJoinLeave and a separate path.
    joinUndoState = null;
    clearJoinNoticeTimer();
    toast.classList.remove('hidden', 'is-leaving');
    void toast.offsetWidth;
    // Do NOT render view/leave buttons; just plain success text + dismiss
    toast.innerHTML = '<span>Joined ' + safe + ' . </span>'
      + '<button type="button" class="join-toast-dismiss" id="joinToastDismissBtn" aria-label="Dismiss notification">&times;</button>';
    var dismissBtn = document.getElementById('joinToastDismissBtn');
    if (dismissBtn) dismissBtn.addEventListener('click', hideJoinToast);
    showJoinToast._t = setTimeout(hideJoinToast, JOIN_SUCCESS_MS);
  }
  function hideJoinToast() {
    clearJoinUndoTimer();
    joinUndoState = null;
    var toast = document.getElementById('joinToast');
    if (!toast) return;
    toast.classList.add('hidden');
    toast.innerHTML = '';
  }
  async function handleJoinLeave() {
    var state = joinUndoState;
    if (!state || !state.classId) { hideJoinToast(); try { await render(); } catch (e) {} return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      sayJoinFeedback('You are offline .  reconnect, then try Leave again. Nothing was removed.', true);
      // Keep the toast open for retry (mirrors the professor offline bar: no auto-dismiss while offline).
      clearJoinUndoTimer();
      return;
    }
    var leaveBtn = document.getElementById('joinToastLeaveBtn');
    try { if (leaveBtn) leaveBtn.disabled = true; } catch (e) {}
    sayJoinFeedback('', false);
    try {
      if (window.AssemblyLabSections && typeof window.AssemblyLabSections.leaveClass === 'function') {
        await window.AssemblyLabSections.leaveClass(state.classId);
      } else if (window.supabase) {
        var uid = null;
        try {
          var gs = await window.supabase.auth.getSession();
          uid = gs && gs.data && gs.data.session && gs.data.session.user && gs.data.session.user.id;
        } catch (e2) {}
        if (!uid) throw new Error('Sign in again to leave this section.');
        var del = await window.supabase.from('class_students').delete().eq('class_id', state.classId).eq('student_id', uid);
        if (del && del.error) throw del.error;
      } else {
        throw new Error('Leave is unavailable right now.');
      }
      var leftTitle = state.title || 'class';
      hideJoinToast();
      sayJoinFeedback('Left ' + leftTitle + '.', false);
      // Server truth is authoritative: reload section state, never fake membership client-side.
      try { await render(); } catch (e) {}
      try {
        var inp = document.getElementById('joinClassInput');
        if (inp) inp.focus({ preventScroll: true });
      } catch (e2) { try { document.getElementById('joinClassInput').focus(); } catch (e3) {} }
    } catch (e) {
      try { if (leaveBtn) leaveBtn.disabled = false; } catch (e2) {}
      var msg = (e && e.message) || 'Could not leave .  check your connection and try again.';
      sayJoinFeedback(msg, true);
      // Reload truth anyway so the list never lies; keep the toast open for retry.
      try { await render(); } catch (e2) {}
      clearJoinUndoTimer();
      showJoinToast._t = setTimeout(hideJoinToast, JOIN_UNDO_MS);
      try { if (leaveBtn) leaveBtn.focus({ preventScroll: true }); } catch (e3) {}
    }
  }

  function wireJoinClass() {
    const input = document.getElementById('joinClassInput');
    const btn = document.getElementById('joinClassBtn');
    const fb = document.getElementById('joinClassFeedback');
    if (!input || !btn || btn.dataset.bound) return;
    btn.dataset.bound = '1';
    const say = (m, err) => { if (fb) { fb.textContent = m || ''; fb.classList.toggle('join-feedback-error', Boolean(err && m)); fb.classList.toggle('join-feedback-ok', Boolean(!err && m)); } };
    const syncValidity = () => {
      const raw = input.value || '';
      const norm = normalizeJoinCode(raw);
      if (raw !== norm.toUpperCase() && raw.trim() !== '') {
        // Keep display canonical (uppercase, no spaces) without yanking caret.
        try {
          const pos = input.selectionStart;
          input.value = raw.toUpperCase().replace(/[\s-]+/g, '');
          try { input.setSelectionRange(pos, pos); } catch (e2) {}
        } catch (e) {}
      }
      const val = normalizeJoinCode(input.value);
      const empty = !val;
      const valid = JOIN_CODE_RE.test(val);
      try { btn.disabled = !valid; } catch (e) {}
      try { input.setAttribute('aria-invalid', (!empty && !valid) ? 'true' : 'false'); } catch (e) {}
      if (!empty && !valid) {
        say('Enter the 6-character code .  letters and numbers only.', true);
      } else if (empty) {
        say('', false);
      } else {
        say('', false);
      }
      return valid;
    };
    // Initial state: Join stays disabled until a 6-char code is typed.
    try { btn.disabled = true; } catch (e) {}
    try { input.setAttribute('aria-invalid', 'false'); } catch (e) {}
    input.addEventListener('input', syncValidity);
    input.addEventListener('change', syncValidity);
    syncValidity();
    btn.addEventListener('click', async () => {
      try {
        const code = normalizeJoinCode(input.value);
        if (!JOIN_CODE_RE.test(code)) {
          try { input.setAttribute('aria-invalid', 'true'); } catch (e) {}
          say('Enter the 6-character code .  letters and numbers only.', true);
          try { input.focus(); } catch (e) {}
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          say('You are offline .  check your connection and try again.', true);
          return;
        }
        if (!window.AssemblyLabSections || typeof window.AssemblyLabSections.joinClassByCode !== 'function') {
          say('Join is unavailable right now.', true);
          return;
        }
        try { btn.disabled = true; } catch (e) {}
        const r = await window.AssemblyLabSections.joinClassByCode(code);
        const classId = String((r && (r.class_id || r.classId || r.id)) || '').trim();
        const title = (r && (r.title || r.class_title)) || 'this class';
        input.value = '';
        syncValidity();
        say('', false);

        // Already a member: notify only, do not redirect and do not offer
        // View / Leave. The join RPC is idempotent, so a repeat appears to
        // succeed; membership captured by render() is what distinguishes it.
        if (classId && memberClassIds[classId]) {
          showJoinNotice('You are already enrolled in ' + title + '.');
          await render();
          return;
        }

        // First join: go straight into the class instead of leaving a
        // confirmation panel sitting under the banner.
        window.location.href = 'my-class.html';
      } catch (e) { say((e && e.message) || 'Could not join .  check the code and try again.', true); try { btn.disabled = !isJoinCodeValid(input.value); } catch (e2) {} }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!btn.disabled) btn.click(); else syncValidity(); } });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
