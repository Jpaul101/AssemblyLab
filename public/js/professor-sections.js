(function () {
  const el = (id) => document.getElementById(id);
  const state = { user: null, classes: [], activeClass: null, lessons: [], series: [], quizzes: [], roster: null, la: [], qa: [], posted: { lessons: 0, quizzes: 0 }, postStats: {}, classFilter: '', activeTab: 'mine' };
  const CLASS_LIST_TABS = ['mine', 'archived'];
  function isArchivedClass(c) { return !!(c && c.is_archived); }
  function isMineClass(c) { return !!c && !c.is_archived && !!state.user && c.professor_id === state.user.id; }
  function classesInTab(tab) {
    const list = Array.isArray(state.classes) ? state.classes : [];
    if (tab === 'archived') return list.filter(isArchivedClass);
    return list.filter(isMineClass);
  }
  function updateTabCounts() {
    const set = (id, n) => { const nEl = el(id); if (nEl) nEl.textContent = String(n); };
    set('tabCountMine', classesInTab('mine').length);
    set('tabCountArchived', classesInTab('archived').length);
    const legacy = el('tabCountAll');
    if (legacy) legacy.textContent = String(classesInTab(state.activeTab).length);
  }
  function setActiveTab(tab, opts) {
    if (CLASS_LIST_TABS.indexOf(tab) === -1) tab = 'mine';
    state.activeTab = tab;
    try { sessionStorage.setItem('sections:activeTab', tab); } catch (e) {}
    document.querySelectorAll('.tab-bar [data-tab]').forEach(b => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (!opts || !opts.silent) renderClasses();
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.get('tab') !== tab) { u.searchParams.set('tab', tab); window.history.replaceState(null, '', u.toString()); }
    } catch (e) {}
  }
  function wireClassTabs() {
    let initial = 'mine';
    try {
      const q = new URLSearchParams(window.location.search).get('tab');
      const saved = sessionStorage.getItem('sections:activeTab');
      if (CLASS_LIST_TABS.indexOf(q) !== -1) initial = q;
      else if (CLASS_LIST_TABS.indexOf(saved) !== -1) initial = saved;
    } catch (e) {}
    document.querySelectorAll('.tab-bar [data-tab]').forEach(b => {
      if (!b._secTabBound) {
        b._secTabBound = true;
        b.addEventListener('click', () => setActiveTab(b.dataset.tab));
      }
    });
    setActiveTab(initial, { silent: true });
  }

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fb(msg, tone) { const n = el('secFeedback'); if (n) { n.textContent = msg || ''; const isErr = (tone === true || tone === 'error') && !!msg; const isInfo = tone === 'info' && !!msg; n.classList.toggle('is-err', isErr); n.classList.toggle('is-info', isInfo); n.classList.toggle('is-ok', !!msg && !isErr && !isInfo); } }

  function placePostMenu(menu, btn) {
    menu.style.position = 'fixed';
    menu.style.top = 'auto';
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    menu.style.left = 'auto';
    const b = btn.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    const gap = 4;
    let top = b.bottom + gap;
    if (top + m.height > window.innerHeight - 8 && b.top - m.height - gap >= 8) {
      top = b.top - m.height - gap;
    }
    menu.style.top = Math.round(Math.max(8, top)) + 'px';
    menu.style.right = Math.round(Math.max(8, window.innerWidth - b.right)) + 'px';
  }
  window.alPlacePostMenu = placePostMenu;

  // . — Cache + skeleton for fast Posted paint (60s stale-while-revalidate) ——
  const DETAIL_CACHE_TTL = 60000;
  function detailCacheKey(id) { return 'classDetail:' + String(id || ''); }
  function readDetailCache(id) {
    try {
      const raw = sessionStorage.getItem(detailCacheKey(id));
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.ts || Date.now() - p.ts > DETAIL_CACHE_TTL) return null;
      return p;
    } catch (e) { return null; }
  }
  function writeDetailCache(id, payload) {
    try { sessionStorage.setItem(detailCacheKey(id), JSON.stringify({ ts: Date.now(), ...payload })); } catch (e) {}
  }
  function invalidateDetailCache(id) {
    try { sessionStorage.removeItem(detailCacheKey(id)); } catch (e) {}
  }
  function invalidateListCache() {
    try { sessionStorage.removeItem('sections:list'); } catch (e) {}
  }
  function renderDetailSkeleton() {
    const posted = el('postedWorkList');
    if (posted && !posted.innerHTML.trim()) {
      posted.innerHTML = '<li class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></li>'.repeat(2) + '<span class="sr-only">Loading posted items…</span>';
    }
    const roster = el('secRoster');
    if (roster && !roster.innerHTML.trim()) {
      roster.innerHTML = '<li class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:36px;height:36px;flex:0 0 36px;border-radius:50%;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></li>'.repeat(3) + '<span class="sr-only">Loading students…</span>';
    }
    const sum = el('secPostedSummary');
    if (sum && !sum.textContent.trim()) sum.textContent = 'Loading…';
  }

  function on(id, ev, fn) {
    const n = el(id);
    if (n) n.addEventListener(ev, fn);
  }

  async function init() {
    try {
      const { data: { session } } = await window.supabase.auth.getSession();
      if (!session || !session.user) { window.location.href = 'login.html'; return; }
      state.user = session.user;
      const isDetail = !!el('secDetailTitle');
      const isList = !!el('secList');
      on('createSecBtn', 'click', onCreate);
      on('newClassBtn', 'click', openNewClassModal);
      on('newClassCancelBtn', 'click', () => closeNewClassModal(true));
      on('newClassModal', 'click', (e) => {
        if (e.target === el('newClassModal')) closeNewClassModal(true);
      });
      document.addEventListener('keydown', (e) => {
        const m = el('newClassModal');
        if (e.key === 'Escape' && m && !m.classList.contains('hidden')) closeNewClassModal(true);
      });
      ['secTitleInput', 'secProgramInput', 'secYearInput'].forEach((id) => {
        const n = el(id);
        if (n) n.addEventListener('input', () => clearNewClassError());
      });
      on('newCodeCancelBtn', 'click', () => closeNewCodeModal(true));
      on('newCodeModal', 'click', (e) => {
        if (e.target === el('newCodeModal')) closeNewCodeModal(true);
      });
      document.addEventListener('keydown', (e) => {
        const m = el('newCodeModal');
        if (e.key === 'Escape' && m && !m.classList.contains('hidden')) closeNewCodeModal(true);
      });
      on('newCodeConfirmBtn', 'click', onConfirmMint);
      on('secCodeLabel', 'click', copyInviteCode);
      on('copyCodeBtn', 'click', copyInviteCode);
      on('copyLinkBtn', 'click', copyInviteLink);
      on('inviteLinkInput', 'click', (e) => { try { e.target.select(); } catch(_){} });
      on('regenCodeBtn', 'click', onRegenCode);
      on('addWorkBtn', 'click', () => togglePicker());
      on('postPicker', 'click', (e) => {
        if (e.target === el('postPicker')) closePicker(false);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && pickerOpen()) closePicker(true);
      });
      on('pickCancelBtn', 'click', () => closePicker(true));
      on('pickPostBtn', 'click', onPickPost);
      document.querySelectorAll('#postPicker [data-picktype]').forEach(b =>
        b.addEventListener('click', () => choosePickType(b.dataset.picktype)));
      wireTabs();
      wireStudentProfileViewer();
      on('archiveCancelBtn', 'click', () => closeArchiveModal(true));
      on('archiveModal', 'click', (e) => {
        if (e.target === el('archiveModal')) closeArchiveModal(false);
      });
      document.addEventListener('keydown', (e) => {
        const um = el('archiveModal');
        if (e.key === 'Escape' && um && !um.classList.contains('hidden')) closeArchiveModal(true);
      });
      on('archiveConfirmBtn', 'click', async () => {
        const u = state.archiving;
        if (!u) return;
        el('archiveConfirmBtn').disabled = true;
        try {
          await window.AssemblyLabSections.unassign(u.table === 'la' ? 'lesson_assignments' : 'quiz_assignments', u.id);
          closeArchiveModal(false);
          fb('Removed.');
          invalidateDetailCache(state.activeClass && state.activeClass.id);
          await refreshPosted();
          await fetchTitlesForPosted().catch(()=>{});
          renderDetail();
          try {
            const cid = state.activeClass && state.activeClass.id;
            if (cid) writeDetailCache(cid, {
              classId: cid,
              roster: state.roster,
              la: state.la,
              qa: state.qa,
              posted: { ...state.posted },
              authorNames: state.authorNames,
              share_code: state.activeClass.share_code
            });
          } catch (e) {}
        } catch (err) { closeArchiveModal(false); fb((err && err.message) || 'Remove failed.', true); }
        finally { el('archiveConfirmBtn').disabled = false; }
      });
      on('removeStudentCancelBtn', 'click', () => closeRemoveStudentModal(true));
      on('removeStudentModal', 'click', (e) => {
        if (e.target === el('removeStudentModal')) closeRemoveStudentModal(false);
      });
      document.addEventListener('keydown', (e) => {
        const rm = el('removeStudentModal');
        if (e.key === 'Escape' && rm && !rm.classList.contains('hidden')) closeRemoveStudentModal(true);
      });
      on('removeStudentConfirmBtn', 'click', async () => {
        const r = state.removingStudent;
        if (!r) return;
        el('removeStudentConfirmBtn').disabled = true;
        try {
          await window.AssemblyLabSections.unassign('class_students', r.id);
          // Notify the removed student
          if (r.studentId && state.activeClass) {
            try {
              var classTitle = await window.AssemblyLabSections.fetchClassTitle(state.activeClass.id);
              await window.AssemblyLabSections.notifyStudentById(
                r.studentId, state.activeClass.id, 'student_removed',
                'Removed from class: ' + classTitle,
                'You have been removed from this class by your teacher.',
                'my-class.html'
              );
            } catch (e) {}
          }
          closeRemoveStudentModal(false);
          fb('Student removed.');
          if (state.activeClass) invalidateDetailCache(state.activeClass.id);
          await loadActiveDetail();
        } catch (err) { closeRemoveStudentModal(false); fb((err && err.message) || 'Remove failed.', true); }
        finally { el('removeStudentConfirmBtn').disabled = false; }
      });
      if (isDetail) {
        const q = new URLSearchParams(window.location.search);
        const want = (q.get('classId') || '').trim();
        // Try stale cache first for instant paint
        let cached = null;
        try { cached = readDetailCache(want); } catch (e) {}
        // Classes needed to resolve activeClass; run in parallel with skeleton
        const classesP = loadClasses();
        let classesDone = false;
        renderDetailSkeleton();
        await classesP;
        classesDone = true;
        state.activeClass = state.classes.find(x => x.id === want) || null;
        if (!state.activeClass) { window.location.href = 'professor-sections.html'; return; }
        if (state.activeClass.is_archived && state.activeClass.professor_id !== state.user.id && !window.AssemblyLabGuest?.isGuest?.()) {
          window.location.href = 'professor-sections.html';
          fb('This class has been archived and is no longer accessible.', true);
          return;
        }
         if (cached && cached.roster && String(cached.classId) === String(want)) {
          // Hydrate assignments instantly; titles always load fresh (single
          // authority) before first paint so rows never show fallbacks.
          state.roster = cached.roster;
          state.la = cached.la || [];
          state.qa = cached.qa || [];
          state.posted = cached.posted || { lessons: 0, quizzes: 0 };
          state.authorNames = cached.authorNames || {};
          if (cached.share_code) state.activeClass.share_code = cached.share_code;
          await fetchTitlesForPosted().catch(()=>{});
          renderDetail();
          // Background revalidation without blocking UI
          loadActiveDetail({ revalidate: true, silent: true }).catch(()=>{});
          // Defer full picker content to idle
          if ('requestIdleCallback' in window) requestIdleCallback(() => loadMyContent().catch(()=>{}));
          else setTimeout(() => loadMyContent().catch(()=>{}), 800);
        } else {
          // Cold: parallel roster + posted + code, no eager progress, titles trimmed
          await loadActiveDetail({ revalidate: false });
          // picker content in background
          if ('requestIdleCallback' in window) requestIdleCallback(() => loadMyContent().catch(()=>{}));
          else setTimeout(() => loadMyContent().catch(()=>{}), 800);
        }
        // Preselect handled inside loadActiveDetail after roster
      } else if (isList) {
        wireClassFilter();
        wireClassTabs();
        // List page: cache classes for 60s
        try {
          const raw = sessionStorage.getItem('sections:list');
          if (raw) {
            const p = JSON.parse(raw);
            if (p && p.ts && Date.now() - p.ts < 60000 && Array.isArray(p.classes)) {
              state.classes = p.classes;
              renderClasses();
              // background refresh
              loadClasses().then(() => {
                try { sessionStorage.setItem('sections:list', JSON.stringify({ ts: Date.now(), classes: state.classes })); } catch (e) {}
                renderClasses();
              }).catch(()=>{});
            } else throw new Error('stale');
          } else throw new Error('miss');
        } catch (e) {
          const box = el('secList');
          if (box && !box.innerHTML.trim()) {
            box.setAttribute('aria-busy', 'true');
            box.innerHTML = '<div class="skel-row" aria-hidden="true"><span class="skel skel-ic"></span><span class="skel skel-ln"></span></div>'.repeat(3) + '<span class="sr-only">Loading classes…</span>';
          }
          await loadClasses();
          try { sessionStorage.setItem('sections:list', JSON.stringify({ ts: Date.now(), classes: state.classes })); } catch (x) {}
          renderClasses();
        }
      }
    } catch (e) { console.error(e); fb('Unable to load sections.', true); }
  }

  async function loadClasses() {
    state.classes = await window.AssemblyLabSections.myClasses(state.user.id);
    if (!state.activeClass && state.classes.length) state.activeClass = state.classes[0];
  }
  let _allContentLoaded = false;
  let _allContentPromise = null;
  async function loadMyContent() {
    if (_allContentLoaded) return;
    if (_allContentPromise) return _allContentPromise;
    _allContentPromise = (async () => {
      const [l, q] = await Promise.all([
        window.supabase.from('lessons').select('id,title,status,series_id,updated_at,created_at,content_hash').eq('created_by', state.user.id).eq('status', 'published').order('updated_at', { ascending: false }).limit(50),
        window.supabase.from('quizzes').select('id,title,status,dueAt,updated_at,created_at,content_hash').eq('createdBy', state.user.id).eq('status', 'published').limit(50)
      ]);
      let extra = [];
      try {
        const r = await window.supabase.from('quizzes').select('id,title,status,dueAt,updated_at,created_at,content_hash').eq('createdBy', state.user.id).eq('status', 'published').limit(50);
        extra = r.data || [];
      } catch (e) {}
      const seen = new Set();
      // Merge with any titles already fetched for posted items (keep them)
      const existingLessons = new Map((state.lessons||[]).map(x=>[x.id,x]));
      const existingQuizzes = new Map((state.quizzes||[]).map(x=>[x.id,x]));
      const freshLessons = (l.data || []);
      freshLessons.forEach(x => existingLessons.set(x.id, x));
      state.lessons = Array.from(existingLessons.values());
      const combinedQuizzes = [...(q.data || []), ...extra];
      combinedQuizzes.forEach(x => { if (!existingQuizzes.has(x.id)) existingQuizzes.set(x.id, x); else Object.assign(existingQuizzes.get(x.id), x); });
      state.quizzes = Array.from(existingQuizzes.values());
      try {
        const s = await window.supabase.from('lesson_series').select('id,title,updated_at,created_at,content_hash').eq('created_by', state.user.id).eq('status', 'published').limit(30);
        const existingSeries = new Map((state.series||[]).map(x=>[x.id,x]));
        (s.data||[]).forEach(x => existingSeries.set(x.id, x));
        state.series = Array.from(existingSeries.values());
      } catch (e) { if (!state.series) state.series = []; }
      _allContentLoaded = true;
    })();
    return _allContentPromise;
  }
  // ---- Post picker: Add -> type -> date-grouped cards -> Post ----
  const picker = { open: false, type: null, selected: null };
  function pickItems() {
    // Lesson tab shows whole topics (series) + standalone lessons only.
    // Bite-size lessons that belong to a topic (series_id set) are hidden . 
    // teachers post the whole topic, never individual parts.
    const standalone = state.lessons.filter(l => !l.series_id);
    const all = picker.type === 'quiz'
      ? state.quizzes.map(q => ({ kind: 'quiz', id: q.id, title: q.title, at: q.updated_at || q.created_at || '', due: q.dueAt || '' }))
      : [...(state.series || []).map(s => ({ kind: 'series', id: s.id, title: s.title, at: s.updated_at || s.created_at || '', due: '' })),
         ...standalone.map(l => ({ kind: 'lesson', id: l.id, title: l.title, at: l.updated_at || l.created_at || '', due: '' }))];
    all.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
    return all;
  }
  function monthLabel(iso) {
    const t = Date.parse(iso || '');
    if (!t) return 'Undated';
    try { return new Date(t).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); }
    catch (e) { return 'Undated'; }
  }
  function isActiveClassArchived() { return !!(state.activeClass && state.activeClass.is_archived); }
  function syncPostButton() {
    const btn = el('addWorkBtn');
    if (!btn || !state.activeClass) return;
    const archived = isActiveClassArchived();
    btn.disabled = archived;
    btn.setAttribute('aria-disabled', archived ? 'true' : 'false');
    btn.title = archived ? 'Restore this class to post work' : '';
    btn.style.opacity = archived ? '0.55' : '';
    if (archived && picker.open) closePicker(false);
  }
  function openPicker() {
    const p = el('postPicker');
    if (!p || !p.classList.contains('hidden')) return;
    if (isActiveClassArchived()) { fb('Restore this class to post new work.', true); return; }
    picker.open = true;
    picker.type = null;
    picker.selected = null;
    p.classList.remove('hidden');
    document.body.classList.add('modal-open');
    el('addWorkBtn').setAttribute('aria-expanded', 'true');
    renderPickTypes();
    el('pickCards').innerHTML = '<p class="status-note">Choose a lesson or a quiz above.</p>';
    el('pickFoot').classList.add('hidden');
    const first = p.querySelector('[data-picktype]');
    if (first) first.focus();
  }
  function closePicker(returnFocus) {
    const p = el('postPicker');
    if (!p || p.classList.contains('hidden')) return;
    picker.open = false;
    picker.type = null;
    picker.selected = null;
    p.classList.add('hidden');
    document.body.classList.remove('modal-open');
    el('addWorkBtn').setAttribute('aria-expanded', 'false');
    if (returnFocus) el('addWorkBtn').focus();
  }
  function togglePicker() {
    if (picker.open) closePicker(false);
    else openPicker();
  }
  function pickerOpen() {
    const p = el('postPicker');
    return !!p && !p.classList.contains('hidden');
  }
  function renderPickTypes() {
    document.querySelectorAll('#postPicker [data-picktype]').forEach(b =>
      b.setAttribute('aria-pressed', b.dataset.picktype === picker.type ? 'true' : 'false'));
  }
  async function choosePickType(type) {
    if (!_allContentLoaded) {
      el('pickCards').innerHTML = '<p class="status-note">Loading your library…</p>';
      try { await loadMyContent(); } catch (e) {}
    }
    picker.type = type;
    picker.selected = null;
    renderPickTypes();
    renderPickCards();
    const foot = el('pickFoot');
    if (foot) foot.classList.remove('hidden');
    el('pickPostBtn').disabled = true;
  }
  function renderPickCards() {
    const box = el('pickCards');
    if (!box || !picker.type) return;
    const keys = postedKeys();
    const items = pickItems();
    if (!items.length) {
      box.innerHTML = `<p class="status-note">No published ${picker.type === 'quiz' ? 'quizzes' : 'lessons'} yet.</p>`;
      return;
    }
    const groups = {};
    items.forEach(it => {
      const g = monthLabel(it.at);
      (groups[g] = groups[g] || []).push(it);
    });
    box.innerHTML = Object.keys(groups).map(g =>
      `<p class="pick-group-label">${esc(g)}</p><div class="pick-cards">` + groups[g].map(it => {
        const key = picker.type === 'quiz' ? postedKey('quiz', it.id) : postedKey(it.kind, it.id);
        const done = !!keys[key];
        const sel = picker.selected && picker.selected.id === it.id;
        return `<button type="button" class="pick-card" data-kind="${it.kind}" data-id="${esc(it.id)}"`
          + ` aria-pressed="${sel ? 'true' : 'false'}"${done ? ' disabled' : ''}>`
          + `<strong>${esc(it.title || 'Untitled')}</strong>`
          + `<small>${esc(shortDate(it.at))}${it.due ? ' • due ' + esc(shortDateTime(it.due)) : ''}${done ? ' • posted' : ''}</small></button>`;
      }).join('') + `</div>`
    ).join('');
    box.querySelectorAll('.pick-card:not([disabled])').forEach(b => b.addEventListener('click', () => {
      picker.selected = { kind: b.dataset.kind, id: b.dataset.id };
      box.querySelectorAll('.pick-card').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
      el('pickPostBtn').disabled = false;
      b.focus();
    }));
  }
  async function onPickPost() {
    try {
      if (!state.activeClass) return fb('Select a class first.', true);
      if (isActiveClassArchived()) return fb('Restore this class to post new work.', true);
      const s = picker.selected;
      if (!s) return fb('Choose a card first.', true);
      const keys = postedKeys();
      if (s.kind === 'quiz') {
        if (keys[postedKey('quiz', s.id)]) return fb('Already posted to this class.', true);
          await window.AssemblyLabSections.assignQuiz(state.activeClass.id, state.user.id, s.id);
          fb('Posted to ' + state.activeClass.title);
      } else {
        const isSeries = s.kind === 'series';
        const key = postedKey(isSeries ? 'series' : 'lesson', s.id);
        if (keys[key]) return fb('Already posted to this class.', true);
          const lessonRes = await window.AssemblyLabSections.assignLesson(state.activeClass.id, state.user.id,
            isSeries ? { series_id: s.id } : { lesson_id: s.id });
          if (lessonRes && lessonRes.duplicate) fb('Already posted to this class.', true);
          else fb('Posted to ' + state.activeClass.title);
      }
      closePicker(false);
      invalidateDetailCache(state.activeClass.id);
      await refreshPosted();
      // also refresh titles for new posted item
      await fetchTitlesForPosted().catch(()=>{});
      renderDetail();
      // update cache with fresh posted (assignments only; titles always
      // load fresh so the fast-path render can never show stale fallbacks)
      try {
        const cid = state.activeClass.id;
        writeDetailCache(cid, {
          classId: cid,
          roster: state.roster,
          la: state.la,
          qa: state.qa,
          posted: { ...state.posted },
          authorNames: state.authorNames,
          share_code: state.activeClass.share_code
        });
      } catch (e) {}
    } catch (e) { fb(e.message, true); }
  }
  // Inline "Update available" action: re-posts a changed item through the shared
  // path (sections.js postWork), which updates the same assignment row, refreshes
  // its revision and notifies the class as an update — never a duplicate post.
  async function updatePostedRow(kind, id, title) {
    try {
      if (!window.AssemblyLabSections || typeof window.AssemblyLabSections.postWork !== 'function') {
        return fb('Update is unavailable right now. Please reload.', true);
      }
      const res = await window.AssemblyLabSections.postWork({ classId: state.activeClass.id, uid: state.user.id, kind, id });
      const name = title || 'this item';
      if (res && res.status === 'updated') fb('Updated ' + name + ' for this class. Student progress is kept.');
      else if (res && res.status === 'unchanged') fb('Nothing has changed since ' + name + ' was posted.');
      else fb('Posted ' + name + ' to this class.');
      invalidateDetailCache(state.activeClass.id);
      await refreshPosted();
      await fetchTitlesForPosted().catch(() => {});
      renderDetail();
    } catch (e) { fb(e.message, true); }
  }
  function confirmAction(msg) {
    try { return typeof window.confirm === 'function' ? window.confirm(msg) : true; } catch (e) { return true; }
  }
  // Opt-in reset (migration 043): clears completion ONLY for students who
  // finished a revision other than the current one, records the reset in
  // progress_resets, and never deletes a row or touches attempt history. This is
  // the only client path that clears `completed`; posting/editing never do.
  async function resetProgressForUpdate(raw, id, title) {
    try {
      if (!window.supabase || typeof window.supabase.rpc !== 'function') return fb('Reset is unavailable right now.', true);
      if (!confirmAction('Reset progress for "' + (title || 'this item') + '"? Students who finished the older version will need to redo it. Their attempt history is kept.')) return;
      let lessonIds = [];
      if (raw === 'series' && window.AssemblyLabSeries && typeof window.AssemblyLabSeries.seriesLessons === 'function') {
        const parts = await window.AssemblyLabSeries.seriesLessons(id, false);
        lessonIds = (parts || []).map(l => l.id).filter(Boolean);
      } else {
        lessonIds = [id];
      }
      if (!lessonIds.length) return fb('Nothing to reset for this topic yet.');
      const { data, error } = await window.supabase.rpc('reset_class_lesson_progress', { p_class_id: state.activeClass.id, p_lesson_ids: lessonIds });
      if (error) throw error;
      const n = Number(data || 0) || 0;
      fb(n
        ? ('Reset progress for ' + n + ' student' + (n === 1 ? '' : 's') + ' who finished the older version.')
        : 'Everyone is already on the current version — nothing to reset.');
      invalidateDetailCache(state.activeClass.id);
      renderDetail();
    } catch (e) {
      const m = String((e && e.message) || '');
      fb(/NOT_CLASS_TEACHER/.test(m) ? "Only this class's teacher can reset progress." : (m || 'Unable to reset progress right now.'), true);
    }
  }
  // Opt-in retake (reuses quiz_retakes, migration 019): grants one more run to
  // the students whose best attempt predates this update, and only to them.
  async function grantRetakeForUpdate(quizId, title) {
    try {
      const ids = ((state.roster && state.roster.profiles) || []).map(p => p.id).filter(Boolean);
      if (!ids.length) return fb('No students enrolled in this class.', true);
      const a = (state.qa || []).find(x => String(x.quiz_id) === String(quizId));
      const cutoff = (a && (a.content_updated_at || a.created_at)) || null;
      let attempts = [];
      const shapes = ['user_id,quiz_id,finished_at', 'user_id,quiz_id,"submittedAt"', '"userId","quizId","submittedAt"'];
      for (let i = 0; i < shapes.length; i++) {
        try {
          const { data, error } = await window.supabase.from('quiz_attempts').select(shapes[i]).eq('quiz_id', quizId).in('user_id', ids).limit(2000);
          if (error) throw error;
          attempts = data || []; break;
        } catch (e) { /* try the next column shape */ }
      }
      const before = {};
      attempts.forEach(t => {
        const u = t.user_id || t.userId;
        const at = t.finished_at || t.submittedAt;
        if (u && at && cutoff && Date.parse(at) < Date.parse(cutoff)) before[u] = true;
      });
      let need = Object.keys(before);
      if (!need.length) return fb('No student has an attempt from before this update.');
      try {
        const { data } = await window.supabase.from('quiz_retakes').select('user_id').eq('quiz_id', quizId).limit(2000);
        const seen = new Set((data || []).map(r => r.user_id));
        need = need.filter(u => !seen.has(u));
      } catch (e) {}
      if (!need.length) return fb('Everyone who needs a retake already has one.');
      const { error } = await window.supabase.from('quiz_retakes').insert(need.map(u => ({
        quiz_id: quizId, user_id: u, granted_by: state.user.id,
        granted_by_email: state.user.email || '', note: 'Updated quiz — retake to see the new version'
      })));
      if (error) throw error;
      fb('Granted a retake to ' + need.length + ' student' + (need.length === 1 ? '' : 's') + ' for "' + (title || 'this quiz') + '".');
    } catch (e) { fb((e && e.message) || 'Unable to grant retakes right now.', true); }
  }
  async function preselectSeries() {
    // Deep link from the series builder (?seriesId=): open the picker on lessons with that card selected.
    try {
      const want = new URLSearchParams(window.location.search).get('seriesId');
      if (!want) return;
      openPicker();
      await choosePickType('lesson');
      // wait a tick for cards to render
      await new Promise(r => setTimeout(r, 50));
      const btn = el('pickCards') && el('pickCards').querySelector(`.pick-card[data-id="${CSS.escape(want)}"]:not([disabled])`);
      if (btn) {
        btn.click();
        selectTab('posted');
        fb('Topic preselected below .  pick Post to publish it to this class.', 'info');
      }
    } catch (e) {}
  }

  const CLASS_TABS = ['posted', 'students'];
  function selectTab(which) {
    CLASS_TABS.forEach(t => {
      const name = t.charAt(0).toUpperCase() + t.slice(1);
      const btn = el('tab' + name + 'Btn');
      const panel = el('panel' + name);
      const on = t === which;
      if (btn) {
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
        btn.tabIndex = on ? 0 : -1;
      }
      if (panel) panel.hidden = !on;
    });
  }
  function avatarHtml(p, name) {
    const photos = ((state.roster && state.roster.photos) || {});
    if (photos[p.id]) return `<img class="roster-avatar-img" src="${esc(photos[p.id])}" alt="" loading="lazy">`;
    return `<span class="roster-avatar" data-has-photo="false" aria-hidden="true"><i class="fa-solid fa-user" aria-hidden="true"></i></span>`;
  }

  // Student profile viewer: avatar/name buttons across the class lists open
  // the read-only profile card. One document-level listener covers every
  // dynamically rendered list; action buttons (mail, remove) carry no
  // .spv-open marker so their own handlers are never disturbed.
  function wireStudentProfileViewer() {
    if (window.__secSpvWired) return;
    window.__secSpvWired = true;
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('.spv-open[data-student-id]') : null;
      if (!t) return;
      var sid = t.getAttribute('data-student-id') || '';
      if (sid && window.AssemblyLabStudentProfile) window.AssemblyLabStudentProfile.open(sid);
    });
  }
  function wireTabs() {
    const btns = CLASS_TABS.map(t => el('tab' + t.charAt(0).toUpperCase() + t.slice(1) + 'Btn')).filter(Boolean);
    if (!btns.length) return;
    const focusTab = (i) => {
      const n = (i + btns.length) % btns.length;
      selectTab(CLASS_TABS[n]);
      btns[n].focus();
    };
    btns.forEach((b, i) => {
      b.addEventListener('click', () => selectTab(CLASS_TABS[i]));
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); focusTab(i + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); focusTab(i - 1); }
        else if (e.key === 'Home') { e.preventDefault(); focusTab(0); }
        else if (e.key === 'End') { e.preventDefault(); focusTab(btns.length - 1); }
      });
    });
  }

  async function loadActiveDetail(opts) {
    const revalidate = opts && opts.revalidate;
    const silent = opts && opts.silent;
    if (!state.activeClass) return;
    const cid = state.activeClass.id;
    // Parallel roster + code + posted (posted needs no roster except for author names which we fetch after)
    // Keep UI responsive: if not silent, show skeleton until roster arrives
    if (!silent) renderDetailSkeleton();
    const rosterP = window.AssemblyLabSections.classRoster(cid).catch(e => { console.warn('roster failed', e); return { members: [], profiles: [], photos: {} }; });
    const codeP = window.AssemblyLabSections.ensureClassCode(state.activeClass).catch(e => { console.warn('code unavailable', e); return state.activeClass.share_code || ''; });
    const postedP = (async () => {
      // refreshPosted needs activeClass set but not roster; we can start it in parallel
      // To avoid race where refreshPosted clears authorNames before roster, just fetch assigns
      const laqa = await Promise.all([
        fetchAssign('lesson_assignments', 'id,lesson_id,series_id,created_by,created_at,content_hash,content_updated_at', cid),
        fetchAssign('quiz_assignments', 'id,quiz_id,created_by,created_at,content_hash,content_updated_at', cid)
      ]);
      state.la = laqa[0]; state.qa = laqa[1];
      state.posted.lessons = state.la.length; state.posted.quizzes = state.qa.length;
      // Titles for posted items only (small, targeted)
      await fetchTitlesForPosted();
      const authorIds = [...new Set([...state.la.map(a=>a.created_by), ...state.qa.map(a=>a.created_by)].filter(Boolean))];
      if (authorIds.length) {
        try { state.authorNames = await window.AssemblyLabSections.profileNames(authorIds); } catch (e) { state.authorNames = {}; }
      } else state.authorNames = {};
      return true;
    })().catch(e => { console.warn('posted failed', e); });

    const [roster, code] = await Promise.all([rosterP, codeP]);
    state.roster = roster;
    if (code) state.activeClass.share_code = code;
    // Wait for posted (may already be done)
    await postedP;
    // Roster hidden: do not block on loadClassProgress. Keep it lazy for future expands.
    // Fire in background if someone ever needs it (kept hidden per user request)
    // loadClassProgress().catch(()=>{});
    renderDetail();
    // Cache assignments for next fast paint (titles always load fresh).
    try {
      writeDetailCache(cid, {
        classId: cid,
        roster: state.roster,
        la: state.la,
        qa: state.qa,
        posted: { ...state.posted },
        authorNames: state.authorNames,
        share_code: state.activeClass.share_code
      });
    } catch (e) {}
    // Preselect series deep link after render
    try { await preselectSeries(); } catch (e) {}
  }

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
  function dueChip(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    const late = t < Date.now();
    return ` <span class="roster-stat ${late ? 'value-danger' : 'value-warning'}" aria-hidden="true">due ${esc(shortDateTime(iso))}</span><span class="sr-only">${late ? 'overdue, due ' : 'due '}${esc(shortDateTime(iso))}</span>`;
  }
  async function fetchAssign(table, cols, cid) {
    // Optional columns arrive with later migrations (023 is_archived; 042
    // content_hash/content_updated_at). Probe richest-first and drop only the
    // column that is missing, so a not-yet-migrated DB still lists its posted
    // work instead of silently showing an empty class.
    let want = cols + ',is_archived';
    const optional = ['content_updated_at', 'content_hash', 'is_archived'];
    for (let i = 0; i <= optional.length; i++) {
      try {
        const r = await window.supabase.from(table).select(want).eq('class_id', cid);
        if (r.error) throw r.error;
        return (r.data || []).map(x => ({ ...x, _noArchive: want.split(',').indexOf('is_archived') === -1 }));
      } catch (e) {
        const msg = String((e && e.message) || '');
        if (!/content_hash|content_updated_at|is_archived|column|schema cache/i.test(msg)) throw e;
        const dropped = optional.find(c => want.split(',').indexOf(c) !== -1);
        if (!dropped) return [];
        want = want.split(',').filter(c => c !== dropped).join(',');
      }
    }
    return [];
  }
  async function refreshPosted() {
    const cid = state.activeClass.id;
    state.postStats = {};
    const [la, qa] = await Promise.all([
      fetchAssign('lesson_assignments', 'id,lesson_id,series_id,created_by,created_at,content_hash,content_updated_at', cid),
      fetchAssign('quiz_assignments', 'id,quiz_id,created_by,created_at,content_hash,content_updated_at', cid)
    ]);
    state.la = la;
    state.qa = qa;
    state.posted.lessons = state.la.length;
    state.posted.quizzes = state.qa.length;
    // Author names + titles for posted items only (trimmed vs. loadMyContent's 50-row prefetch)
    const authorIds = [...new Set([...state.la.map(a => a.created_by), ...state.qa.map(a => a.created_by)].filter(Boolean))];
    const authorP = authorIds.length ? window.AssemblyLabSections.profileNames(authorIds).catch(()=>({})) : Promise.resolve({});
    const titlesP = fetchTitlesForPosted();
    const [authorMap] = await Promise.all([authorP, titlesP]);
    state.authorNames = authorMap || {};
    if (picker.open && picker.type) renderPickCards();
  }

  async function fetchTitlesForPosted() {
    // state.series is not initialized by default. A topic (series) assignment hits
    // state.series.find below, threw, and the throw was swallowed by the .catch,
    // so the topic title never landed and the row stuck on the bare "Lesson"
    // fallback until a reload. Seed every list first.
    state.lessons = state.lessons || [];
    state.series = state.series || [];
    state.quizzes = state.quizzes || [];
    const lessonIds = [...new Set((state.la || []).map(a => a.lesson_id).filter(Boolean))];
    const seriesIds = [...new Set((state.la || []).map(a => a.series_id).filter(Boolean))];
    const quizIds = [...new Set((state.qa || []).map(a => a.quiz_id).filter(Boolean))];
    const tasks = [];
    // Fresh rows always overwrite the in-memory copy. Skipping ids that are
    // already present let a title-less or stale entry win, which is how a posted
    // row could stick on the "Lesson" fallback until a manual reload rebuilt the
    // list from scratch.
    if (lessonIds.length) tasks.push(window.supabase.from('lessons').select('id,title,updated_at').in('id', lessonIds).then(r => { if (r.error) { try { console.warn('Posted title fetch failed (lessons):', r.error.message); } catch (e) {} return; } if (r.data) r.data.forEach(l => { const ex = state.lessons.find(x=>x.id===l.id); if (ex) { if (l.title) ex.title = l.title; if (l.updated_at) ex.updated_at = l.updated_at; } else state.lessons.push(l); }); }).catch(()=>{}));
    if (seriesIds.length) tasks.push(window.supabase.from('lesson_series').select('id,title,updated_at').in('id', seriesIds).then(r => { if (r.error) { try { console.warn('Posted title fetch failed (series):', r.error.message); } catch (e) {} return; } if (r.data) r.data.forEach(s => { const ex = state.series.find(x=>x.id===s.id); if (ex) { if (s.title) ex.title = s.title; if (s.updated_at) ex.updated_at = s.updated_at; } else state.series.push(s); }); }).catch(()=>{}));
    if (quizIds.length) {
      tasks.push(window.supabase.from('quizzes').select('id,title,dueAt,updated_at').in('id', quizIds).then(r => { if (r.error) { try { console.warn('Posted title fetch failed (quizzes):', r.error.message); } catch (e) {} return; } if (r.data) r.data.forEach(q => { const ex = state.quizzes.find(x=>x.id===q.id); if (ex) Object.assign(ex,q); else state.quizzes.push(q); }); }).catch(()=>{}));
    }
    if (tasks.length) await Promise.all(tasks);
  }

  function postedKey(kind, id) { return kind + ':' + id; }

  // Self-heal for posted titles. A row must never sit on the bare kind fallback
  // ("Lesson"/"Quiz") merely because the targeted title fetch that runs before
  // paint was skipped or failed — which is what left teachers staring at
  // "Lesson" until a manual reload. Retry the unresolved ids once, then repaint.
  // _titleHealKey makes each id single-flight, so a genuinely unreadable row
  // cannot spin this in a loop.
  function healMissingPostedTitles() {
    const gaps = (state._postedTitleGaps || []).filter(u => u && u.key);
    state._postedTitleGaps = [];
    if (!gaps.length) return;
    const healed = state._titleHealKey || (state._titleHealKey = {});
    const todo = gaps.filter(u => !healed[u.key]);
    if (!todo.length) return;
    todo.forEach(u => { healed[u.key] = true; });
    fetchTitlesForPosted().then(() => renderAssigned()).catch(() => {});
  }
  const KIND_ICONS = {
    lesson: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>',
    quiz: '<polyline points="9 11 12 14 22 4"></polyline><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>'
  };
  function kindIcon(kind, label) {
    const k = kind === 'quiz' ? 'quiz' : 'lesson';
    return `<span class="work-kind" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${KIND_ICONS[k]}</svg></span><span class="sr-only">${esc(label || k)}</span>`;
  }  function postedKeys() {
    const keys = {};
    (state.la || []).forEach(a => {
      if (a.series_id) keys[postedKey('series', a.series_id)] = true;
      else if (a.lesson_id) keys[postedKey('lesson', a.lesson_id)] = true;
    });
    (state.qa || []).forEach(a => { keys[postedKey('quiz', a.quiz_id)] = true; });
    return keys;
  }

  function renderAssigned() {
    const list = el('postedWorkList');
    if (!list) return;
    const names = {};
    state.lessons.forEach(l => names[postedKey('lesson', l.id)] = l.title);
    (state.series || []).forEach(s => names[postedKey('series', s.id)] = s.title);
    state.quizzes.forEach(q => names[postedKey('quiz', q.id)] = q.title);
    const rows = [];
    const displayKind = (k) => (k === 'series' ? 'lesson' : k);
    const quizDue = {};
    state.quizzes.forEach(q => { if (q.dueAt) quizDue[q.id] = q.dueAt; });
    // Ids we painted without a real title. If the targeted title fetch that runs
    // before this render was skipped or failed, the row must not sit on the bare
    // "Lesson"/"Quiz" fallback until the teacher reloads: retry each id once more
    // and repaint. The set makes the retry once-per-page-load, so a genuinely
    // missing row cannot loop.
    const unresolved = [];
    // "Update available": the assignment carries the revision it was posted with
    // (migration 042); a content row whose hash has moved on means the class is
    // holding an older copy. Same comparison postWork() makes before it updates.
    const contentHash = {};
    state.lessons.forEach(l => { if (l.content_hash) contentHash[postedKey('lesson', l.id)] = l.content_hash; });
    (state.series || []).forEach(s => { if (s.content_hash) contentHash[postedKey('series', s.id)] = s.content_hash; });
    state.quizzes.forEach(q => { if (q.content_hash) contentHash[postedKey('quiz', q.id)] = q.content_hash; });
    const isStale = (kind, id, postedHash) => {
      const ch = contentHash[postedKey(kind, id)];
      return !!(postedHash && ch && String(postedHash) !== String(ch));
    };
    state.la = state.la || [];
    state.qa = state.qa || [];
    // After an in-place update the row should read the update time, not the
    // original post time. content_updated_at is written by postWork on update;
    // 042 backfills it to created_at, so a >1s gap means a real update.
    // A row should read when the material was last touched: either the
    // assignment was refreshed (postWork writes content_updated_at) or the
    // content row itself was edited (every editor stamps updated_at). Take the
    // later of the two, so an edited lesson shows its edit time even if it has
    // not been re-posted to the class yet.
    const contentEditedAt = {};
    state.lessons.forEach(l => { if (l.updated_at) contentEditedAt[postedKey('lesson', l.id)] = l.updated_at; });
    (state.series || []).forEach(s => { if (s.updated_at) contentEditedAt[postedKey('series', s.id)] = s.updated_at; });
    state.quizzes.forEach(q => { if (q.updated_at) contentEditedAt[postedKey('quiz', q.id)] = q.updated_at; });
    const when = (a, kind, id) => {
      const createdAt = a.created_at || '';
      const base = Date.parse(createdAt) || 0;
      const stamps = [a.content_updated_at || '', contentEditedAt[postedKey(kind, id)] || ''];
      let at = createdAt;
      let best = base;
      stamps.forEach(t => { const ts = Date.parse(t) || 0; if (ts > best) { best = ts; at = t; } });
      const wasUpdated = best - base > 1000;
      return { at: wasUpdated ? at : createdAt, atWord: wasUpdated ? 'updated' : 'posted' };
    };
    (state.la || []).forEach(a => {
      const kind = a.series_id ? 'series' : 'lesson';
      const id = a.series_id || a.lesson_id;
      if (id && !names[postedKey(kind, id)]) unresolved.push({ key: postedKey(kind, id) });
      const w = when(a, kind, id);
      rows.push({ table: 'lesson_assignments', assignId: a.id, kind: displayKind(kind), raw: kind, cid: id, title: names[postedKey(kind, id)] || 'Lesson', by: (state.authorNames || {})[a.created_by] || '', at: w.at, atWord: w.atWord, due: '', stale: isStale(kind, id, a.content_hash) });
    });
    (state.qa || []).forEach(a => {
      if (a.quiz_id && !names[postedKey('quiz', a.quiz_id)]) unresolved.push({ key: postedKey('quiz', a.quiz_id) });
      const w = when(a, 'quiz', a.quiz_id);
      rows.push({ table: 'quiz_assignments', assignId: a.id, kind: 'quiz', raw: 'quiz', cid: a.quiz_id, title: names[postedKey('quiz', a.quiz_id)] || 'Quiz', by: (state.authorNames || {})[a.created_by] || '', at: w.at, atWord: w.atWord, due: quizDue[a.quiz_id] || '', stale: isStale('quiz', a.quiz_id, a.content_hash) });
    });
    // Newest posted/updated first, oldest last (Google Classroom order). Rows
    // arrive in raw table order, so sort on the same timestamp the row displays.
    rows.sort((a, b) => (Date.parse(b.at || '') || 0) - (Date.parse(a.at || '') || 0));
    const retried = state._titleHealKey || (state._titleHealKey = {});
    state._postedTitleGaps = unresolved;
    healMissingPostedTitles();
    const editHref = (r) =>
      r.raw === 'quiz' ? 'teacherQuiz-create.html?quizId=' + encodeURIComponent(r.cid || '')
      : r.raw === 'series' ? 'teacherSeries-build.html?seriesId=' + encodeURIComponent(r.cid || '')
      : 'teacherLesson-create.html?lessonId=' + encodeURIComponent(r.cid || '') + '&v=20260924g';
    list.innerHTML = rows.length ? rows.map(r => {
      const byLine = r.by ? `<small class="posted-by">by ${esc(r.by)}</small>` : '';
      const atText = shortDateTime(r.at) ? `${esc(r.atWord || 'posted')} ${esc(shortDateTime(r.at))}` : '';
      const due = r.due ? dueChip(r.due) : '';
      return `<li class="posted-row">`
        + `<div class="posted-head">${kindIcon(r.kind, r.kind === 'quiz' ? 'quiz' : 'lesson')}`
        + `<button type="button" class="posted-main" data-expand="${esc(r.assignId)}" aria-expanded="false" aria-controls="stats-${esc(r.assignId)}" aria-label="Show completion for ${esc(r.title)}">`
        + `<span class="posted-copy"><strong>${esc(r.title)}</strong>${byLine}${atText || due ? `<small class="posted-at">${atText}${due}</small>` : ''}</span> `
        + `<i class="fa-solid fa-chevron-down post-chevron" aria-hidden="true"></i></button> `
        + `<div class="post-menu-wrap">`
        + `<button type="button" data-menu="${esc(r.assignId)}" class="icon-btn" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for ${esc(r.title)}"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></button>`
        + `<div class="post-menu" role="menu" hidden>`
        + (r.stale ? `<button type="button" role="menuitem" data-update="${esc(r.assignId)}" data-kind="${esc(r.raw)}" data-id="${esc(r.cid)}" data-title="${esc(r.title)}">Update</button>` : '')
        + (r.stale && r.table === 'lesson_assignments' ? `<button type="button" role="menuitem" data-reset="${esc(r.assignId)}" data-raw="${esc(r.raw)}" data-id="${esc(r.cid)}" data-title="${esc(r.title)}">Reset progress for this update</button>` : '')
        + (r.stale && r.table === 'quiz_assignments' ? `<button type="button" role="menuitem" data-retake="${esc(r.assignId)}" data-id="${esc(r.cid)}" data-title="${esc(r.title)}">Grant retake for this update</button>` : '')
        + `<a role="menuitem" href="${editHref(r)}">Edit</a>`
        + `<button type="button" role="menuitem" data-t="${r.table === 'lesson_assignments' ? 'la' : 'qa'}" data-id="${esc(r.assignId)}" data-title="${esc(r.title)}" class="menu-danger">Remove</button>`
        + `</div></div></div>`
        + `<div class="post-stats" id="stats-${esc(r.assignId)}" hidden></div></li>`;
    }).join('') : '<li class="status-note">Nothing posted yet.</li>';
    list.querySelectorAll('[data-expand]').forEach(b => b.addEventListener('click', () => {
      togglePostStats(b.dataset.expand, b);
    }));
    const closeAllPostMenus = (except) => {
      list.querySelectorAll('.post-menu').forEach(m => { if (m !== except) m.hidden = true; });
      list.querySelectorAll('[data-menu]').forEach(b => {
        const menu = b.parentElement.querySelector('.post-menu');
        if (menu !== except) b.setAttribute('aria-expanded', 'false');
      });
    };
    list.querySelectorAll('[data-menu]').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = b.parentElement.querySelector('.post-menu');
      const willOpen = menu.hidden;
      closeAllPostMenus(menu);
      menu.hidden = !willOpen;
      b.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (willOpen) { placePostMenu(menu, b); const first = menu.querySelector('[role="menuitem"]'); if (first) first.focus(); }
    }));
    list.querySelectorAll('.post-menu [data-t]').forEach(b =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeAllPostMenus(null);
        openArchiveModal(b.dataset.t, b.dataset.id, b.dataset.title || 'this post');
      }));
    list.querySelectorAll('[data-update]').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeAllPostMenus(null);
      // Explicit Update action: the only path (besides the editors) that is
      // allowed to re-post a changed item, and it updates the same row in place.
      updatePostedRow(b.dataset.kind, b.dataset.id, b.dataset.title).catch(() => {});
    }));
    list.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeAllPostMenus(null);
      // Opt-in only: progress is never reset by posting or editing, just here.
      resetProgressForUpdate(b.dataset.raw, b.dataset.id, b.dataset.title).catch(() => {});
    }));
    list.querySelectorAll('[data-retake]').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeAllPostMenus(null);
      grantRetakeForUpdate(b.dataset.id, b.dataset.title).catch(() => {});
    }));
    if (!window.__postMenuGlobalBound) {
      window.__postMenuGlobalBound = true;
      document.addEventListener('click', () => {
        document.querySelectorAll('#postedWorkList .post-menu').forEach(m => { m.hidden = true; });
        document.querySelectorAll('#postedWorkList [data-menu]').forEach(b => b.setAttribute('aria-expanded', 'false'));
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          document.querySelectorAll('#postedWorkList .post-menu').forEach(m => { m.hidden = true; });
          document.querySelectorAll('#postedWorkList [data-menu]').forEach(b => b.setAttribute('aria-expanded', 'false'));
        }
      });
    }
    const posted = el('secPostedSummary');
    if (posted) {
      const n = rows.length;
      posted.textContent = n
        ? `${n} item${n === 1 ? '' : 's'} posted to this class.`
        : 'Nothing posted to this class yet.';
    }
  }

  function openArchiveModal(table, id, title) {
    state.archiving = { table, id };
    el('archiveBody').textContent = `Remove "${title}"? Students will lose access to it.`;
    el('archiveModal').classList.remove('hidden');
    el('archiveCancelBtn').focus();
  }
  function closeArchiveModal(returnFocus) {
    el('archiveModal').classList.add('hidden');
    state.archiving = null;
    if (returnFocus) {
      const first = document.querySelector('#postedWorkList [data-menu]');
      if (first) first.focus();
    }
  }

  function rosterNameMap() {
    const map = {};
    ((state.roster && state.roster.profiles) || []).forEach(p => {
      map[p.id] = (((p.firstname || '') + ' ' + (p.lastname || '')).trim() || p.email || 'Student');
    });
    return map;
  }
  async function togglePostStats(assignId, btn) {
    const panel = document.getElementById('stats-' + assignId);
    if (!panel) return;
    const open = panel.hidden;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    panel.hidden = !open;
    if (!open || state.postStats[assignId]) return;
    panel.innerHTML = '<p class="status-note">Loading completion…</p>';
    try {
      state.postStats[assignId] = await computePostCounts(assignId);
    } catch (e) {
      state.postStats[assignId] = '<p class="status-note">Could not load completion.</p>';
    }
    if (!panel.hidden) {
      const href = `class-activity.html?classId=${encodeURIComponent(state.activeClass.id)}&assignId=${encodeURIComponent(assignId)}`;
      panel.innerHTML = state.postStats[assignId]
        + `<a class="ghost-btn activity-btn" href="${href}">View class activity</a>`;
    }
  }
  async function togglePostActivity(assignId, btn) {
    const box = document.getElementById('activity-' + assignId);
    if (!box) return;
    const open = box.hidden;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? 'Hide class activity' : 'View class activity';
    box.hidden = !open;
    if (!open || box.dataset.loaded) return;
    box.innerHTML = '<p class="status-note">Loading activity…</p>';
    try {
      box.innerHTML = await computePostActivity(assignId);
    } catch (e) {
      box.innerHTML = '<p class="status-note">Could not load activity.</p>';
    }
    box.dataset.loaded = 'true';
  }
  function statPairHtml(done, total, doneLabel) {
    return `<div class="stat-pair"><div><strong>${done}</strong><span>${doneLabel}</span></div>`
      + `<div><strong>${total}</strong><span>assigned</span></div></div>`;
  }
  function statStudentRow(p, name, statusHtml) {
    return `<li><button type="button" class="spv-open" data-student-id="${esc(p.id)}" aria-label="View profile: ${esc(name)}" style="background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer;display:inline-flex;align-items:center;gap:8px;text-align:left;min-width:0;">${avatarHtml(p, name)}<span>${esc(name)}</span></button><span class="roster-stats">${statusHtml}</span></li>`;
  }
  async function fetchPostDetail(assignId) {
    const profiles = ((state.roster && state.roster.profiles) || []);
    const ids = profiles.map(p => p.id).filter(Boolean);
    const names = rosterNameMap();
    const row = [...(state.la || []), ...(state.qa || [])].find(a => a.id === assignId);
    if (!ids.length || !row) return null;
    if (row.quiz_id) {
      const [au, aU] = await Promise.all([
        window.supabase.from('quiz_attempts').select('user_id,quiz_id,quizId,percent,score,earnedPoints,totalPoints').in('user_id', ids).limit(500),
        window.supabase.from('quiz_attempts').select('userId,quiz_id,quizId,percent,score,earnedPoints,totalPoints').in('userId', ids).limit(500)
      ]);
      const best = {};
      ((au && au.data) || []).forEach(a => {
        if (String(a.quiz_id || a.quizId || '') !== String(row.quiz_id)) return;
        const p = attemptPercent(a);
        if (p !== null) best[a.user_id] = Math.max(best[a.user_id] || 0, p);
      });
      ((aU && aU.data) || []).forEach(a => {
        if (String(a.quiz_id || a.quizId || '') !== String(row.quiz_id)) return;
        const p = attemptPercent(a);
        if (p !== null) best[a.userId] = Math.max(best[a.userId] || 0, p);
      });
      return { kind: 'quiz', profiles, ids, names, best };
    }
    let lessonIds = [];
    if (row.series_id && window.AssemblyLabSeries && typeof window.AssemblyLabSeries.seriesLessons === 'function') {
      try {
        const parts = await window.AssemblyLabSeries.seriesLessons(row.series_id, false);
        lessonIds = (parts || []).map(l => l.id).filter(Boolean);
      } catch (e) { lessonIds = []; }
    } else if (row.lesson_id) {
      lessonIds = [row.lesson_id];
    }
    const doneBy = {};
    const lessonHash = {};
    if (lessonIds.length) {
      // content_hash on both sides lets the roster tell "finished" from "finished
      // an older version": the progress row records the revision it was earned
      // against (migration 042) and the lesson row holds the current one.
      const { data } = await window.supabase.from('lesson_progress').select('student_id,lesson_id,completed,content_hash').in('student_id', ids).in('lesson_id', lessonIds).limit(1000);
      ((data) || []).forEach(r => {
        if (!r.completed) return;
        doneBy[r.student_id] = doneBy[r.student_id] || {};
        doneBy[r.student_id][r.lesson_id] = { hash: r.content_hash || '' };
      });
      try {
        const { data: rows } = await window.supabase.from('lessons').select('id,content_hash').in('id', lessonIds);
        ((rows) || []).forEach(l => { if (l.content_hash) lessonHash[l.id] = l.content_hash; });
      } catch (e) {}
    }
    return { kind: 'lesson', profiles, ids, names, doneBy, lessonIds, lessonHash };
  }
  async function computePostCounts(assignId) {
    const d = await fetchPostDetail(assignId);
    if (!d) {
      const profiles = ((state.roster && state.roster.profiles) || []);
      if (!profiles.length) return '<p class="status-note">No students enrolled.</p>';
      return '<p class="status-note">Post not found.</p>';
    }
    if (d.kind === 'quiz') {
      let passed = 0;
      d.ids.forEach(id => { if (window.AssemblyLabGrading.isPass(d.best[id])) passed++; });
      return statPairHtml(passed, d.ids.length, 'passed');
    }
    if (!d.lessonIds.length) return statPairHtml(0, d.ids.length, 'finished');
    let finished = 0;
    d.ids.forEach(id => {
      const n = d.lessonIds.filter(lid => d.doneBy[id] && d.doneBy[id][lid]).length;
      if (n >= d.lessonIds.length) finished++;
    });
    return statPairHtml(finished, d.ids.length, 'finished');
  }
  async function computePostStats(assignId) {
    return computePostCounts(assignId);
  }
  async function computePostActivity(assignId) {
    const d = await fetchPostDetail(assignId);
    if (!d) return '<p class="status-note">Post not found.</p>';
    const lines = d.ids.map(id => {
      const p = d.profiles.find(x => x.id === id) || { id };
      const name = d.names[id] || 'Student';
      if (d.kind === 'quiz') {
        const v = d.best[id];
        if (window.AssemblyLabGrading.isPass(v)) {
          return statStudentRow(p, name, `<span class="roster-stat ${scoreClass(v)}" aria-hidden="true">${v}%</span><span class="sr-only">${v} percent, ${scoreStatus(v)}</span>`);
        }
        return statStudentRow(p, name, v == null
          ? `<span class="roster-stat">Not started</span>`
          : `<span class="roster-stat ${scoreClass(v)}" aria-hidden="true">${v}%</span><span class="sr-only">${v} percent, ${scoreStatus(v)}</span>`);
      }
      const n = d.lessonIds.filter(lid => d.doneBy[id] && d.doneBy[id][lid]).length;
      if (!d.lessonIds.length || n >= d.lessonIds.length) {
        // Finished — but was it finished against the copy the class holds now?
        const older = d.lessonIds.some(lid => {
          const ph = d.doneBy[id] && d.doneBy[id][lid] && d.doneBy[id][lid].hash;
          return d.lessonHash[lid] && ph && String(ph) !== String(d.lessonHash[lid]);
        });
        return older
          ? statStudentRow(p, name, `<span class="roster-stat value-warning" aria-hidden="true" title="Finished an older version">✓ <small>older version</small></span><span class="sr-only">finished an older version</span>`)
          : statStudentRow(p, name, `<span class="roster-stat value-positive" aria-hidden="true">✓</span><span class="sr-only">finished</span>`);
      }
      return statStudentRow(p, name, `<span class="roster-stat">${n}/${d.lessonIds.length}<span class="sr-only">in progress</span></span>`);
    });
    return `<ul class="roster-list stat-students">${lines.join('')}</ul>`;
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
    if (p === null || p === undefined) return 'awaiting grade';
    if (window.AssemblyLabGrading.isPass(p)) return 'passing';
    if (p >= 40) return 'needs review';
    return 'needs support';
  }
  function scoreClass(p) {
    if (p === null || p === undefined) return '';
    if (window.AssemblyLabGrading.isPass(p)) return 'value-positive';
    if (p >= 40) return 'value-warning';
    return 'value-danger';
  }

  async function loadClassProgress() {
    state.progress = { lessons: {}, avg: {} };
    const ids = ((state.roster && state.roster.profiles) || []).map(p => p.id).filter(Boolean);
    if (!ids.length) return;
    try {
      const [lp, au, aU] = await Promise.all([
        window.supabase.from('lesson_progress').select('student_id,completed').in('student_id', ids),
        window.supabase.from('quiz_attempts').select('user_id,percent,score,earnedPoints,totalPoints').in('user_id', ids).limit(500),
        window.supabase.from('quiz_attempts').select('userId,percent,score,earnedPoints,totalPoints').in('userId', ids).limit(500)
      ]);
      ((lp && lp.data) || []).forEach(r => {
        if (r.completed) state.progress.lessons[r.student_id] = (state.progress.lessons[r.student_id] || 0) + 1;
      });
      const byStudent = {};
      ((au && au.data) || []).forEach(a => { (byStudent[a.user_id] = byStudent[a.user_id] || []).push(a); });
      ((aU && aU.data) || []).forEach(a => { (byStudent[a.userId] = byStudent[a.userId] || []).push(a); });
      Object.keys(byStudent).forEach(sid => {
        const pcts = byStudent[sid].map(attemptPercent).filter(v => v !== null);
        state.progress.avg[sid] = pcts.length ? Math.round(pcts.reduce((s, v) => s + v, 0) / pcts.length) : null;
      });
    } catch (e) { console.warn('progress unavailable', e); }
  }

  // . — Modal focus trap + row-menu keyboard (Vanilla, preserves hooks/tokens) ——
  function focusableInModal(modal) {
    if (!modal) return [];
    const sel = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.prototype.slice.call(modal.querySelectorAll(sel)).filter((n) => {
      if (n.hidden) return false;
      try {
        const r = n.getBoundingClientRect();
        if (!r || (r.width === 0 && r.height === 0)) return false;
      } catch (e) { return false; }
      try {
        const cs = window.getComputedStyle ? window.getComputedStyle(n) : null;
        if (cs && (cs.visibility === 'hidden' || cs.display === 'none')) return false;
      } catch (e) {}
      return true;
    });
  }
  function trapTabInModal(e, modal) {
    if (!modal || modal.classList.contains('hidden')) return;
    if (e.key !== 'Tab') return;
    const f = focusableInModal(modal);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function topOpenModal() {
    const mc = el('newCodeModal');
    if (mc && !mc.classList.contains('hidden')) return mc;
    const nm = el('newClassModal');
    if (nm && !nm.classList.contains('hidden')) return nm;
    return null;
  }
  if (!window.__secModalTrapBound) {
    window.__secModalTrapBound = true;
    document.addEventListener('keydown', (e) => {
      const top = topOpenModal();
      if (e.key === 'Tab' && top) { trapTabInModal(e, top); return; }
      if (top) return;
      const openMenu = document.querySelector('#secList .class-menu:not([hidden])');
      if (!openMenu) return;
      const items = Array.prototype.slice.call(openMenu.querySelectorAll('button:not([disabled])'));
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (e.key === 'Escape') {
        e.stopPropagation();
        const wrap = openMenu.closest('.class-menu-wrap');
        const trigger = wrap ? wrap.querySelector('[data-menu]') : null;
        closeAllMenus(null);
        if (trigger) trigger.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = idx < 0 ? 0 : (idx + 1) % items.length;
        items[next].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length;
        items[prev].focus();
      } else if (e.key === 'Home') {
        if (idx >= 0) { e.preventDefault(); items[0].focus(); }
      } else if (e.key === 'End') {
        if (idx >= 0) { e.preventDefault(); items[items.length - 1].focus(); }
      } else if (e.key === 'Tab') {
        closeAllMenus(null);
      }
    }, true);
  }

  function openNewClassModal() {
    const m = el('newClassModal');
    if (!m) return;
    try { m._trigger = document.activeElement; } catch (e) { m._trigger = null; }
    clearNewClassError();
    m.classList.remove('hidden');
    const t = el('secTitleInput');
    if (t) t.focus();
  }
  function closeNewClassModal(returnFocus) {
    const m = el('newClassModal');
    if (!m) return;
    m.classList.add('hidden');
    const btn = el('createSecBtn');
    if (btn) { btn.disabled = false; btn.textContent = 'Create class'; }
    if (returnFocus) {
      const trig = m._trigger && document.contains(m._trigger) ? m._trigger : el('newClassBtn');
      if (trig) trig.focus();
      m._trigger = null;
    }
  }
  function setNewClassError(msg, focusField) {
    const n = el('newClassError');
    const t = el('secTitleInput');
    if (n) {
      n.textContent = msg || '';
      n.hidden = !msg;
    }
    if (t) t.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (msg) {
      fb(msg, true);
      if (focusField !== false && t) t.focus();
    }
  }
  function clearNewClassError() {
    const n = el('newClassError');
    if (n) { n.textContent = ''; n.hidden = true; }
    const t = el('secTitleInput');
    if (t) t.setAttribute('aria-invalid', 'false');
  }
  function rowElFor(id) {
    const box = el('secList');
    if (!box || !id) return null;
    try {
      const main = box.querySelector(`button[data-id="${CSS.escape(id)}"]`);
      return main ? main.closest('.class-row') : null;
    } catch (e) { return null; }
  }
  function showRowError(id, msg) {
    fb(msg, true);
    const row = rowElFor(id);
    if (!row) return;
    let n = row.nextElementSibling;
    if (!n || !n.classList || !n.classList.contains('class-row-error')) {
      n = document.createElement('p');
      n.className = 'class-row-error';
      n.setAttribute('role', 'alert');
      row.after(n);
    }
    n.textContent = msg || 'Action failed.';
    const menuBtn = row.querySelector('[data-menu]');
    if (menuBtn) menuBtn.focus();
  }
  function clearRowError(id) {
    const row = rowElFor(id);
    if (!row) return;
    const n = row.nextElementSibling;
    if (n && n.classList && n.classList.contains('class-row-error')) n.remove();
  }
  function setNewCodeError(msg) {
    const n = el('newCodeError');
    if (n) { n.textContent = msg || ''; n.hidden = !msg; }
    if (msg) fb(msg, true);
  }
  function openNewCodeModal(cls) {
    const m = el('newCodeModal');
    if (!m || !cls) return;
    try { m._trigger = document.activeElement; } catch (e) { m._trigger = null; }
    state.minting = { id: cls.id, title: cls.title || 'this class' };
    clearRowError(cls.id);
    setNewCodeError('');
    const cur = el('newCodeCurrent');
    if (cur) cur.textContent = String(cls.share_code || '').trim().toUpperCase() || '······';
    const body = el('newCodeBody');
    if (body) body.textContent = `The current code for “${state.minting.title}” stops working right away. Students mid-join with the old code will need the new one.`;
    const confirm = el('newCodeConfirmBtn');
    if (confirm) { confirm.disabled = false; confirm.textContent = 'Get new code'; }
    m.classList.remove('hidden');
    const cancel = el('newCodeCancelBtn');
    if (cancel) cancel.focus();
  }
  function closeNewCodeModal(returnFocus) {
    const m = el('newCodeModal');
    if (m) m.classList.add('hidden');
    const confirm = el('newCodeConfirmBtn');
    if (confirm) { confirm.disabled = false; if (confirm.dataset.label) confirm.textContent = confirm.dataset.label; }
    const pending = state.minting;
    const fallback = m && m._trigger && document.contains(m._trigger) ? m._trigger : null;
    if (m) m._trigger = null;
    state.minting = null;
    setNewCodeError('');
    if (returnFocus) {
      let done = false;
      if (pending && pending.id) {
        const row = rowElFor(pending.id);
        const menuBtn = row ? row.querySelector('[data-menu]') : null;
        if (menuBtn) { menuBtn.focus(); done = true; }
      }
      if (!done && fallback) fallback.focus();
    }
  }
  async function onConfirmMint() {
    const pending = state.minting;
    if (!pending || !pending.id || state._mintBusy) return;
    const confirm = el('newCodeConfirmBtn');
    const cancel = el('newCodeCancelBtn');
    state._mintBusy = true;
    if (confirm) {
      if (!confirm.dataset.label) confirm.dataset.label = confirm.textContent;
      confirm.disabled = true;
      confirm.textContent = 'Minting…';
      confirm.setAttribute('aria-busy', 'true');
    }
    if (cancel) cancel.disabled = true;
    setNewCodeError('');
    try {
      const code = await window.AssemblyLabSections.mintClassCode(pending.id);
      const cls = state.classes.find(x => x.id === pending.id);
      if (cls) cls.share_code = code;
      updateRowCode(pending.id, String(code).toUpperCase());
      const copied = await copyText(code);
      closeNewCodeModal(false);
      fb(copied ? 'New code minted and copied .  the old one no longer works.' : 'New code minted: ' + code + ' .  the old one no longer works. Copy it manually.', copied ? undefined : 'info');
      const row = rowElFor(pending.id);
      const menuBtn = row ? row.querySelector('[data-menu]') : null;
      if (menuBtn) menuBtn.focus();
    } catch (err) {
      const msg = (err && err.message) || 'Could not mint a new code. Try again.';
      setNewCodeError(msg);
      if (confirm) confirm.focus();
    } finally {
      state._mintBusy = false;
      if (confirm) { confirm.disabled = false; confirm.textContent = confirm.dataset.label || 'Get new code'; confirm.removeAttribute('aria-busy'); }
      if (cancel) cancel.disabled = false;
    }
  }

  function classFilterQuery() { return String(state.classFilter == null ? '' : state.classFilter).trim(); }
  function matchesClassFilter(c, ql) {
    if (!ql) return true;
    const hay = [c.title, c.program, c.year_level, c.share_code]
      .map((v) => String(v == null ? '' : v).toLowerCase())
      .join(' ');
    return hay.indexOf(ql) !== -1;
  }
  function filteredClasses() {
    const inTab = classesInTab(state.activeTab || 'mine');
    const ql = classFilterQuery().toLowerCase();
    if (!ql) return inTab;
    return inTab.filter((c) => matchesClassFilter(c, ql));
  }
  function updateFilterChrome(filtered, total) {
    const q = classFilterQuery();
    const active = q.length > 0;
    const clearBtn = el('secFilterClear');
    if (clearBtn) clearBtn.hidden = !active;
    const count = el('secFilterCount');
    if (count) {
      if (!active) count.textContent = '';
      else {
        const n = filtered.length;
        count.textContent = n === 1 ? ('1 of ' + total + ' shown') : (n + ' of ' + total + ' shown');
      }
    }
    const row = document.querySelector('.sec-filter-row');
    if (row) row.hidden = total === 0;
  }
  function clearClassFilter(returnFocus) {
    state.classFilter = '';
    const input = el('secFilterInput');
    if (input) input.value = '';
    renderClasses();
    if (returnFocus !== false && input) input.focus();
  }
  function wireClassFilter() {
    const input = el('secFilterInput');
    if (input && !input._secFilterBound) {
      input._secFilterBound = true;
      input.addEventListener('input', () => {
        state.classFilter = input.value || '';
        renderClasses();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (classFilterQuery().length) {
            e.preventDefault();
            e.stopPropagation();
            clearClassFilter(true);
          }
        }
      });
    }
    const clearBtn = el('secFilterClear');
    if (clearBtn && !clearBtn._secFilterBound) {
      clearBtn._secFilterBound = true;
      clearBtn.addEventListener('click', () => clearClassFilter(true));
    }
  }

  function renderClasses() {
    const box = el('secList');
    if (!box) return;
    box.setAttribute('aria-busy', 'false');
    updateTabCounts();
    const countEl = el('secCount');
    if (countEl) countEl.textContent = state.classes.length ? 'Classes · ' + state.classes.length : 'Classes';
    const tab = state.activeTab || 'mine';
    const inTab = classesInTab(tab);
    const total = inTab.length;
    const filtered = filteredClasses();
    updateFilterChrome(filtered, total);
    if (!state.classes.length) { box.innerHTML = '<div class="sec-empty" role="status"><span class="sec-empty-icon" aria-hidden="true"><i class="fa-solid fa-users"></i></span><p class="sec-empty-title">No classes yet</p><p class="sec-empty-text">Create a class to get an invite code students use to join.</p><button type="button" class="solid-btn primary sec-empty-cta" data-create-class><i class="fa-solid fa-plus" aria-hidden="true"></i>Create class</button></div>'; const cta = box.querySelector('[data-create-class]'); if (cta) cta.addEventListener('click', () => openNewClassModal()); return; }
    if (!filtered.length) {
      if (classFilterQuery()) {
        box.innerHTML = '<p class="status-note">No classes match &ldquo;' + esc(classFilterQuery()) + '&rdquo;. <button type="button" class="sec-inline-clear" data-clear-filter>Clear filter</button></p>';
        const b = box.querySelector('[data-clear-filter]');
        if (b) b.addEventListener('click', () => clearClassFilter(true));
        return;
      }
      const emptyCopy = tab === 'archived'
        ? { title: 'No archived classes', text: 'Archived classes land here. Archive a class from its menu to hide it from My Classes without deleting work.' }
        : { title: 'No classes yet', text: 'Create a class to get an invite code students use to join.' };
      const ctaBtn = tab === 'mine' ? '<button type="button" class="solid-btn primary sec-empty-cta" data-create-class><i class="fa-solid fa-plus" aria-hidden="true"></i>Create class</button>' : '';
      box.innerHTML = '<div class="sec-empty" role="status"><span class="sec-empty-icon" aria-hidden="true"><i class="fa-solid fa-users"></i></span><p class="sec-empty-title">' + emptyCopy.title + '</p><p class="sec-empty-text">' + emptyCopy.text + '</p>' + ctaBtn + '</div>';
      const cta = box.querySelector('[data-create-class]');
      if (cta) cta.addEventListener('click', () => openNewClassModal());
      return;
    }
    box.innerHTML = filtered.map(c => {
      const meta = [c.program, c.year_level].filter(Boolean).join(' • ');
      const code = String(c.share_code || '').trim().toUpperCase();
      const chip = code
        ? `<span class="class-code-chip" title="Invite code ${esc(code)}">${esc(code)}</span>`
        : `<span class="class-code-chip is-empty" title="Invite code not yet issued">······</span>`;
       const openLabel = code ? `Open ${c.title}, invite code ${code}` : `Open ${c.title}`;
       const archivedBadge = c.is_archived ? ' <span class="class-code-chip is-empty" title="Archived" style="background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;">Archived</span>' : '';
       return `<div class="class-row">`
         + `<button type="button" data-id="${esc(c.id)}" class="class-main" aria-label="${esc(openLabel)}">`
         + `<span class="class-copy"><strong>${esc(c.title)}</strong><small>${esc(meta)}${archivedBadge}</small></span>`
         + chip
         + `<i class="fa-solid fa-chevron-right class-chevron" aria-hidden="true"></i>`
         + `</button>`
         + `<div class="class-menu-wrap">`
         + `<button type="button" class="class-menu-btn" data-menu="${esc(c.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for ${esc(c.title)}"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></button>`
         + `<div class="class-menu" role="menu" hidden>`
         + `<button type="button" role="menuitem" data-act="copy" data-id="${esc(c.id)}"><i class="fa-solid fa-copy" aria-hidden="true" style="margin-right:6px;"></i>Copy invite code</button>`
         + `<button type="button" role="menuitem" data-act="copylink" data-id="${esc(c.id)}"><i class="fa-solid fa-link" aria-hidden="true" style="margin-right:6px;"></i>Copy invite link</button>`
         + `<button type="button" role="menuitem" data-act="newcode" data-id="${esc(c.id)}">Get new code</button>`
         + `<button type="button" role="menuitem" data-act="rename" data-id="${esc(c.id)}">Rename</button>`
         + (!c.is_archived
            ? `<button type="button" role="menuitem" data-act="archive" data-id="${esc(c.id)}"><i class="fa-solid fa-archive" aria-hidden="true" style="margin-right:6px;"></i>Archive class</button>`
            : `<button type="button" role="menuitem" data-act="restore" data-id="${esc(c.id)}"><i class="fa-solid fa-box-open" aria-hidden="true" style="margin-right:6px;"></i>Restore class</button>`)
         + `</div></div></div>`;
    }).join('');
    bindClassRows(box);
  }

  function positionFloatingMenu(anchorBtn, menu) {
    // Fixed positioning escapes the inner-scroll overflow-y:auto clipping.
    menu.classList.add('is-floating');
    menu.style.visibility = 'hidden';
    menu.style.left = '0px';
    menu.style.top = '0px';
    const r = anchorBtn.getBoundingClientRect();
    const mw = menu.offsetWidth || 200;
    const mh = menu.offsetHeight || 150;
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    let left = r.right - mw;
    left = Math.min(Math.max(8, left), Math.max(8, vw - mw - 8));
    let top = r.bottom + 6;
    if (top + mh > vh - 8) {
      top = r.top - mh - 6;
      if (top < 8) top = Math.max(8, vh - mh - 8);
    }
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    menu.style.visibility = '';
  }
  function repositionOpenMenus() {
    document.querySelectorAll('#secList .class-menu:not([hidden])').forEach(menu => {
      const wrap = menu.closest('.class-menu-wrap');
      const anchor = wrap ? wrap.querySelector('[data-menu]') : null;
      if (anchor && document.contains(anchor)) positionFloatingMenu(anchor, menu);
    });
  }
  if (!window.__secMenuRepositionBound) {
    window.__secMenuRepositionBound = true;
    document.addEventListener('scroll', () => repositionOpenMenus(), true);
    window.addEventListener('resize', () => repositionOpenMenus());
  }

  function closeAllMenus(except) {
    document.querySelectorAll('#secList .class-menu').forEach(m => {
      if (m !== except) {
        m.hidden = true;
        m.classList.remove('is-floating');
        m.style.left = '';
        m.style.top = '';
        m.style.visibility = '';
      }
    });
    document.querySelectorAll('#secList [data-menu]').forEach(b => {
      const menu = b.parentElement ? b.parentElement.querySelector('.class-menu') : null;
      if (menu !== except) b.setAttribute('aria-expanded', 'false');
    });
  }
  if (!window.__secMenuGlobalBound) {
    window.__secMenuGlobalBound = true;
    document.addEventListener('click', () => closeAllMenus(null));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (typeof topOpenModal === 'function' && topOpenModal()) return;
      const openMenu = document.querySelector('#secList .class-menu:not([hidden])');
      if (!openMenu) return;
      closeAllMenus(null);
    });
  }

  function bindClassRows(box) {
    box.querySelectorAll('button[data-id]').forEach(b => b.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
      if (b.querySelector('input')) return;
      const q = new URLSearchParams(window.location.search);
      const sid = (q.get('seriesId') || '').trim();
      window.location.href = 'class-detail.html?classId=' + encodeURIComponent(b.dataset.id)
        + (sid ? '&seriesId=' + encodeURIComponent(sid) : '');
    }));
    box.querySelectorAll('.class-menu-btn').forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = b.parentElement ? b.parentElement.querySelector('.class-menu') : null;
      if (!menu) return;
      const willOpen = menu.hidden;
      closeAllMenus(menu);
      if (!willOpen) {
        menu.hidden = true;
        menu.classList.remove('is-floating');
        menu.style.left = '';
        menu.style.top = '';
        menu.style.visibility = '';
        b.setAttribute('aria-expanded', 'false');
        return;
      }
      menu.hidden = false;
      b.setAttribute('aria-expanded', 'true');
      positionFloatingMenu(b, menu);
      if (willOpen) { const first = menu.querySelector('button'); if (first) first.focus(); }
    }));
    box.querySelectorAll('.class-menu-btn').forEach(b => b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const menu = b.parentElement ? b.parentElement.querySelector('.class-menu') : null;
        if (menu && menu.hidden) { e.preventDefault(); e.stopPropagation(); b.click(); }
      } else if (e.key === 'Escape') {
        const menu = b.parentElement ? b.parentElement.querySelector('.class-menu') : null;
        if (menu && !menu.hidden) { e.preventDefault(); e.stopPropagation(); closeAllMenus(null); b.focus(); }
      }
    }));
    box.querySelectorAll('.class-menu [data-act]').forEach(b => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      closeAllMenus(null);
      const id = b.dataset.id;
      const cls = state.classes.find(x => x.id === id);
      if (!cls) return;
      try {
        if (b.dataset.act === 'copy') {
          const wrap = b.closest('.class-menu-wrap');
          const trigger = wrap ? wrap.querySelector('[data-menu]') : null;
          const listBox = el('secList');
          if (trigger) { trigger.disabled = true; trigger.setAttribute('aria-busy', 'true'); }
          if (listBox) listBox.setAttribute('aria-busy', 'true');
          fb('Getting invite code…', 'info');
          b.disabled = true;
          try {
            const code = await window.AssemblyLabSections.ensureClassCode(cls);
            cls.share_code = code;
            updateRowCode(id, String(code).toUpperCase());
            clearRowError(id);
            const copied = await copyText(code);
            fb(copied ? 'Invite code copied .  share it with students.' : 'Invite code: ' + code + ' .  copy it manually.', copied ? undefined : 'info');
          } catch (copyErr) {
            showRowError(id, (copyErr && copyErr.message) || 'Could not get the invite code. Try again.');
          } finally {
            b.disabled = false;
            if (trigger) { trigger.disabled = false; trigger.removeAttribute('aria-busy'); }
            if (listBox) listBox.setAttribute('aria-busy', 'false');
            if (trigger && document.contains(trigger)) trigger.focus();
          }
        } else if (b.dataset.act === 'copylink') {
          const wrap = b.closest('.class-menu-wrap');
          const trigger = wrap ? wrap.querySelector('[data-menu]') : null;
          const listBox = el('secList');
          if (trigger) { trigger.disabled = true; trigger.setAttribute('aria-busy', 'true'); }
          if (listBox) listBox.setAttribute('aria-busy', 'true');
          fb('Getting invite link…', 'info');
          b.disabled = true;
          try {
            const code = await window.AssemblyLabSections.ensureClassCode(cls);
            cls.share_code = code;
            updateRowCode(id, String(code).toUpperCase());
            clearRowError(id);
            const link = inviteLinkFor(code);
            const copied = await copyText(link);
            fb(copied ? 'Invite link copied .  share it with students.' : 'Invite link: ' + link + ' .  copy it manually.', copied ? undefined : 'info');
          } catch (copyErr) {
            showRowError(id, (copyErr && copyErr.message) || 'Could not get the invite link. Try again.');
          } finally {
            b.disabled = false;
            if (trigger) { trigger.disabled = false; trigger.removeAttribute('aria-busy'); }
            if (listBox) listBox.setAttribute('aria-busy', 'false');
            if (trigger && document.contains(trigger)) trigger.focus();
          }
        } else if (b.dataset.act === 'newcode') {
          openNewCodeModal(cls);
         } else if (b.dataset.act === 'rename') {
           startRename(box, cls);
          } else if (b.dataset.act === 'archive') {
            if (!confirm('Archive "' + cls.title + '"? Students will lose access but assignments stay intact.')) return;
            try {
              b.disabled = true;
              await window.AssemblyLabSections.archiveClass(cls.id);
              cls.is_archived = true;
              await loadClasses();
              renderClasses();
              fb('Class archived. Students can no longer join.');
            } catch (err) { showRowError(id, (err && err.message) || 'Could not archive the class.'); }
            finally { b.disabled = false; }
          } else if (b.dataset.act === 'restore') {
            try {
              b.disabled = true;
              await window.AssemblyLabSections.restoreClass(cls.id);
              cls.is_archived = false;
              await loadClasses();
              renderClasses();
              fb('Class restored. Students can join again.');
            } catch (err) { showRowError(id, (err && err.message) || 'Could not restore the class.'); }
            finally { b.disabled = false; }
          }
      } catch (err) { showRowError(id, (err && err.message) || 'Action failed.'); }
    }));
  }

  function updateRowCode(id, code) {
    const box = el('secList');
    if (!box) return;
    const main = box.querySelector(`button[data-id="${CSS.escape(id)}"]`);
    if (!main) return;
    const chip = main.querySelector('.class-code-chip');
    if (chip) {
      chip.textContent = code;
      chip.classList.remove('is-empty');
      chip.setAttribute('title', 'Invite code ' + code);
    }
    const cls = state.classes.find(x => x.id === id);
    main.setAttribute('aria-label', cls ? `Open ${cls.title}, invite code ${code}` : `Open class, invite code ${code}`);
    try { sessionStorage.setItem('sections:list', JSON.stringify({ ts: Date.now(), classes: state.classes })); } catch (e) {}
  }

  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch (e) { return false; }
  }

  function startRename(box, cls) {
    const strongEl = box.querySelector(`button[data-id="${CSS.escape(cls.id)}"] strong`);
    if (!strongEl) return;
    const copyWrap = strongEl.closest('.class-copy');
    const input = document.createElement('input');
    input.className = 'class-rename-input';
    input.value = cls.title || '';
    input.setAttribute('aria-label', 'Rename class');
    input.setAttribute('maxlength', '120');
    const errId = 'rename-err-' + String(cls.id).replace(/[^a-zA-Z0-9_-]/g, '');
    input.setAttribute('aria-describedby', errId);
    input.setAttribute('aria-invalid', 'false');
    strongEl.replaceWith(input);
    let errNode = null;
    if (copyWrap) {
      errNode = document.createElement('p');
      errNode.id = errId;
      errNode.className = 'class-rename-error';
      errNode.setAttribute('role', 'alert');
      errNode.hidden = true;
      input.after(errNode);
    }
    const setRenameError = (msg) => {
      if (errNode) { errNode.textContent = msg || ''; errNode.hidden = !msg; }
      input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      if (msg) fb(msg, true);
    };
    input.focus();
    input.select();
    input.addEventListener('input', () => setRenameError(''));
    input.addEventListener('click', (e) => e.stopPropagation());
    let done = false;
    const focusRowMain = () => {
      const row = rowElFor(cls.id);
      const main = row ? row.querySelector('.class-main') : null;
      if (main) main.focus();
    };
    const cancel = (focusBack) => { if (!done) { done = true; renderClasses(); if (focusBack !== false) focusRowMain(); } };
    input.addEventListener('keydown', async (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); cancel(true); }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (done) return;
        const v = input.value.trim();
        if (!v) { setRenameError('Enter a class name .  it cannot be empty.'); input.focus(); return; }
        setRenameError('');
        done = true;
        input.disabled = true;
        input.setAttribute('aria-busy', 'true');
        try {
          const { error } = await window.supabase.from('classes').update({ title: v }).eq('id', cls.id);
          if (error) throw error;
          cls.title = v;
          const dt = el('secDetailTitle');
          if (dt) dt.textContent = 'Class: ' + v;
          invalidateListCache();
          if (cls.id && state.activeClass && String(cls.id) === String(state.activeClass.id)) invalidateDetailCache(cls.id);
          fb('Class renamed.');
          renderClasses();
          try { sessionStorage.setItem('sections:list', JSON.stringify({ ts: Date.now(), classes: state.classes })); } catch (e) {}
          focusRowMain();
        } catch (err) {
          done = false;
          input.disabled = false;
          input.removeAttribute('aria-busy');
          setRenameError((err && err.message) || 'Could not rename this class. Try again.');
          input.focus();
        }
      }
    });
    input.addEventListener('blur', () => cancel(false));
  }
  function renderDetail() {
    if (!el('secDetailTitle')) return;
    const c = state.activeClass;
    el('secDetailTitle').textContent = c ? c.title : 'Class';
    syncPostButton();
    // Guest-owned classes are private sandboxes: no invite code, no roster
    // paths. Server-side blocks (migration 028) are the real enforcement;
    // this keeps the UI honest about it.
    const isGuestViewer = (window.AssemblyLabGuest && window.AssemblyLabGuest.isGuest && window.AssemblyLabGuest.isGuest());
    const inviteStrip = document.querySelector('.invite-strip');
    if (inviteStrip) {
      if (isGuestViewer) {
        inviteStrip.style.display = 'none';
        let note = document.getElementById('guestInviteNote');
        if (!note) {
          note = document.createElement('p');
          note.id = 'guestInviteNote';
          note.className = 'status-note';
          note.setAttribute('role', 'note');
          note.innerHTML = 'This class is your private guest sandbox &mdash; students can&rsquo;t join it. ' +
            '<button type="button" style="font:inherit;background:none;border:0;padding:0;cursor:pointer;color:#2563eb;font-weight:700;text-decoration:underline;" onclick="window.location.href=(window.AssemblyLabGuest?window.AssemblyLabGuest.signInUrl(\'class-detail.html\'):\'login.html?reason=guest-mode\')">Sign in</button> to invite real students.';
          if (inviteStrip.parentNode) inviteStrip.parentNode.insertBefore(note, inviteStrip);
        }
      } else {
        inviteStrip.style.display = '';
        const note = document.getElementById('guestInviteNote');
        if (note) note.remove();
      }
    }
    const codeEl = el('secCodeLabel');
    if (codeEl) codeEl.textContent = (c && c.share_code) || '. ';
    setInviteLink((c && c.share_code) || '');
    syncInviteMeta();
    const profiles = ((state.roster && state.roster.profiles) || []);
    const profs = profiles.map(p => {
      const name = (((p.firstname || '') + ' ' + (p.lastname || '')).trim() || p.email || 'Student');
      const avatar = avatarHtml(p, name);
      const member = ((state.roster && state.roster.members) || []).find(m => m.student_id === p.id);
      const rm = member
        ? ` <button type="button" class="link-danger" data-remove="${esc(member.id)}" data-student-id="${esc(member.student_id || '')}" data-name="${esc(name)}" aria-label="Remove ${esc(name)} from class">Remove</button>`
        : '';
      const mail = p.email
        ? ` <a class="icon-btn" href="https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(p.email)}" target="_blank" rel="noopener" aria-label="Email ${esc(name)} in Gmail" title="${esc(p.email)}"><i class="fa-solid fa-envelope" aria-hidden="true"></i></a>`
        : '';
      return `<li><button type="button" class="spv-open" data-student-id="${esc(p.id)}" aria-label="View profile: ${esc(name)}" style="background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer;display:inline-flex;align-items:center;gap:8px;text-align:left;min-width:0;">${avatar}<span>${esc(name)}<span class="sr-only">${esc(p.email || '')}</span></span></button>`
        + `<span class="roster-stats">${mail}${rm}</span></li>`;
    }).join('');
    el('secRoster').innerHTML = profs || '<li class="status-note">No students enrolled yet.</li>';
    const nStudents = profiles.length;
    el('secRosterCount').textContent = `${nStudents} student${nStudents === 1 ? '' : 's'}`;
    const posted = el('secPostedSummary');
    if (posted) {
      const pl = state.posted.lessons, pq = state.posted.quizzes;
      posted.textContent = (!pl && !pq)
        ? 'Nothing posted to this class yet.'
        : `${pl} lesson${pl === 1 ? '' : 's'} • ${pq} quiz${pq === 1 ? '' : 'zes'} posted to this class.`;
    }
    document.querySelectorAll('#secRoster [data-remove]').forEach(b =>
      b.addEventListener('click', () => {
        openRemoveStudentModal(b.dataset.remove, b.dataset.name || 'this student', b.dataset.studentId || '');
      }));
     renderAssigned();
     applyRosterFilter();
      // Archive/restore buttons (manual-only classes: teacher owns the class)
      const archiveBtn = el('archiveRestoreBtn');
      if (archiveBtn && c) {
        const isArchived = c.is_archived;
        // Only show archive/restore for classes the teacher owns
        archiveBtn.style.display = (!c.professor_id || c.professor_id !== state.user.id) ? 'none' : '';
        if (archiveBtn.style.display !== 'none') {
          const label = el('archiveRestoreLabel');
          if (label) label.textContent = isArchived ? 'Restore' : 'Archive';
          archiveBtn.onclick = async () => {
            if (isArchived) {
              if (!confirm('Restore "' + c.title + '"? Students can join again.')) return;
              try {
                archiveBtn.disabled = true;
                await window.AssemblyLabSections.restoreClass(c.id);
                await loadClasses();
                state.activeClass = state.classes.find(x => x.id === c.id) || state.activeClass;
                renderDetail();
                fb('Class restored. Students can join again.');
              } catch (err) { fb((err && err.message) || 'Could not restore the class.', true); }
              finally { archiveBtn.disabled = false; }
            } else {
              if (!confirm('Archive "' + c.title + '"? Students will lose access but assignments stay intact.')) return;
              try {
                archiveBtn.disabled = true;
                await window.AssemblyLabSections.archiveClass(c.id);
                await loadClasses();
                state.activeClass = state.classes.find(x => x.id === c.id) || state.activeClass;
                renderDetail();
                fb('Class archived. Students can no longer join.');
              } catch (err) { fb((err && err.message) || 'Could not archive the class.', true); }
              finally { archiveBtn.disabled = false; }
            }
          };
        }
      }
   }

  function openRemoveStudentModal(memberId, name, studentId) {    state.removingStudent = { id: memberId, studentId: studentId };
    el('removeStudentBody').textContent = `Remove ${name} from this class? They will lose access to its lessons and quizzes.`;
    el('removeStudentModal').classList.remove('hidden');
    el('removeStudentCancelBtn').focus();
  }
  function closeRemoveStudentModal(returnFocus) {
    el('removeStudentModal').classList.add('hidden');
    state.removingStudent = null;
    if (returnFocus) {
      const first = document.querySelector('#secRoster [data-remove]');
      if (first) first.focus();
    }
  }

  function applyRosterFilter() {
    const input = el('rosterSearch');
    if (!input) return;
    const q = input.value.trim().toLowerCase();
    document.querySelectorAll('#secRoster li').forEach(li => {
      if (li.classList.contains('status-note')) return;
      li.classList.toggle('is-hidden', !!q && !li.textContent.toLowerCase().includes(q));
    });
  }

  async function onCreate() {
    const btn = el('createSecBtn');
    const titleEl = el('secTitleInput');
    const title = titleEl ? titleEl.value.trim() : '';
    if (!title) {
      setNewClassError('Enter a class name .  for example “BSIT 3-A”.');
      return;
    }
    clearNewClassError();
    if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; btn.setAttribute('aria-busy', 'true'); }
    try {
      const c = await window.AssemblyLabSections.createClass(state.user.id, {
        title: el('secTitleInput').value, program: el('secProgramInput').value, year_level: el('secYearInput').value
      });
      el('secTitleInput').value = ''; el('secProgramInput').value = ''; el('secYearInput').value = '';
      closeNewClassModal(false);
      window.location.href = 'class-detail.html?classId=' + encodeURIComponent(c.id);
    } catch (e) { setNewClassError((e && e.message) || 'Could not create this class. Try again.'); }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Create class'; btn.removeAttribute('aria-busy'); } }
  }
  function syncInviteMeta(msg) {
    const meta = el('secInviteMeta');
    if (!meta) return;
    if (msg) { meta.textContent = msg; return; }
    const n = ((state.roster && state.roster.profiles) || []).length;
    meta.textContent = n
      ? `Share this code • ${n} student${n === 1 ? '' : 's'} joined`
      : 'Share this code • no students yet';
  }
  function inviteLinkFor(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!c) return '';
    try { return new URL('join.html?code=' + encodeURIComponent(c), location.origin).toString(); }
    catch (e) { return location.origin + '/join.html?code=' + encodeURIComponent(c); }
  }
  function setInviteLink(code) {
    const input = el('inviteLinkInput');
    const fbEl = el('inviteCopyFeedback');
    if (input) {
      const link = inviteLinkFor(code);
      input.value = link;
      input.placeholder = link ? '' : 'Invite link will appear here';
      input.setAttribute('aria-label', link ? 'Invite link ' + link : 'Invite link');
    }
    if (fbEl && !code) fbEl.textContent = '';
  }
  function showInviteFeedback(msg, isErr) {
    const n = el('inviteCopyFeedback');
    if (n) {
      n.textContent = msg || '';
      n.style.color = isErr ? '#b91c1c' : '';
      if (msg && !isErr) setTimeout(() => { if (n.textContent === msg) n.textContent = ''; }, 2500);
    }
  }
  async function copyInviteCode() {
    const codeEl = el('secCodeLabel');
    const code = ((codeEl && codeEl.textContent) || '').trim();
    if (!code || code === '. ') { fb('No invite code yet.', true); return; }
    try {
      await navigator.clipboard.writeText(code);
    } catch (e) { fb('Copy blocked .  long-press the code to copy it.', true); return; }
    if (codeEl) {
      codeEl.textContent = 'Copied';
      setTimeout(() => {
        const cur = el('secCodeLabel');
        if (cur && cur.textContent === 'Copied' && state.activeClass) cur.textContent = state.activeClass.share_code || code;
      }, 1200);
    }
    showInviteFeedback('Code copied .  share it with students.');
    fb('Invite code copied .  share it with students.');
  }
  async function copyInviteLink() {
    const input = el('inviteLinkInput');
    let link = (input && input.value) ? input.value.trim() : '';
    if (!link) {
      const code = (state.activeClass && state.activeClass.share_code) ? String(state.activeClass.share_code).trim().toUpperCase() : '';
      link = inviteLinkFor(code);
    }
    if (!link) { fb('No invite link yet.', true); return; }
    try {
      await navigator.clipboard.writeText(link);
    } catch (e) {
      if (input) { try { input.select(); document.execCommand('copy'); } catch(_){} }
      fb('Copy blocked .  long-press the link to copy it.', true);
      return;
    }
    showInviteFeedback('Link copied .  send it to students to join directly.');
    fb('Invite link copied .  students can tap it to join.');
    if (input) { try { input.select(); } catch(_){} }
  }
  async function onRegenCode() {
    try {
      if (!state.activeClass) return fb('Select a class first.', true);
      const code = await window.AssemblyLabSections.mintClassCode(state.activeClass.id);
      state.activeClass.share_code = code;
      el('secCodeLabel').textContent = code;
      setInviteLink(code);
      syncInviteMeta();
      // update cache
      try {
        const c = readDetailCache(state.activeClass.id);
        if (c) { c.share_code = code; c.ts = Date.now(); sessionStorage.setItem(detailCacheKey(state.activeClass.id), JSON.stringify(c)); }
      } catch (e) {}
      fb('New class code minted .  the old one no longer works.');
      showInviteFeedback('New link minted .  the old link no longer works.');
    } catch (e) { fb(e.message, true); }
  }
  document.addEventListener('DOMContentLoaded', init);
})();
