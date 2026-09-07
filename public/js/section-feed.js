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
    // quiz page hero code input (id varies) — hide by placeholder heuristic
    document.querySelectorAll('input[placeholder*="code" i], input[placeholder*="Code"]').forEach(n => {
      if (n.id !== 'librarySearchInput' && n.id !== 'teacherLessonSearch') {
        const sec = n.closest('section');
        if (sec && sec.querySelectorAll('input').length === 1) sec.style.display = 'none';
      }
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
    let data;
    try { data = await window.AssemblyLabSections.myAssignments(session.user.id); }
    catch (e) { console.warn('section feed unavailable', e); return; }

    const cls = data.classes || [];
    const profNames = [...new Set(Object.values(data.profMap || {}))].join(', ');
    const secLabel = document.getElementById('mySectionLabel');
    if (secLabel) secLabel.textContent = cls.length ? cls.map(c => c.title).join(', ') : 'No section yet — ask your professor to enroll you.';
    const profLabel = document.getElementById('myProfLabel');
    if (profLabel) profLabel.textContent = profNames || '—';

    const lessonBox = document.getElementById('sectionFeedLessons') || document.getElementById('sectionFeed');
    if (lessonBox && data.lessons) {
      const items = [...(data.series || []).map(s => ({ kind: 'series', id: s.id, title: s.title, desc: s.description })),
        ...data.lessons.map(l => ({ kind: 'lesson', id: l.id, title: l.title, desc: l.description }))];
      lessonBox.innerHTML = items.length ? items.map(it =>
        `<article class="library-card" style="border:1px solid #e2e8f0; border-radius:12px; padding:10px; margin-bottom:8px;">
          <strong>${esc(it.title)}</strong> <small style="color:#6366f1;">${esc(it.kind)}</small>
          <p class="status-note">${esc(it.desc || '')}</p>
          <a href="${it.kind === 'series' ? 'series-take.html?seriesId' : 'lesson-take.html?lessonId'}=${encodeURIComponent(it.id)}" class="solid-btn primary" style="font-size:12px; padding:6px 10px; text-decoration:none;">Open</a>
        </article>`).join('')
        : '<p class="status-note">No lessons posted to your section yet.</p>';
    }
    const quizBox = document.getElementById('sectionFeedQuizzes');
    if (quizBox && data.quizzes) {
      quizBox.innerHTML = data.quizzes.length ? data.quizzes.map(q =>
        `<article class="library-card" style="border:1px solid #e2e8f0; border-radius:12px; padding:10px; margin-bottom:8px;">
          <strong>${esc(q.title)}</strong>
          <p class="status-note">${esc(q.description || '')}</p>
          <a href="quiz-take.html?quiz=${encodeURIComponent(q.id)}" class="solid-btn primary" style="font-size:12px; padding:6px 10px; text-decoration:none;">Take quiz</a>
        </article>`).join('')
        : '<p class="status-note">No quizzes posted to your section yet.</p>';
    }
  }

  function wireJoinClass() {
    const input = document.getElementById('joinClassInput');
    const btn = document.getElementById('joinClassBtn');
    const fb = document.getElementById('joinClassFeedback');
    if (!input || !btn || btn.dataset.bound) return;
    btn.dataset.bound = '1';
    const say = (m, err) => { if (fb) { fb.textContent = m || ''; fb.style.color = err ? '#b91c1c' : '#0f766e'; } };
    btn.addEventListener('click', async () => {
      try {
        if (!window.AssemblyLabSections || typeof window.AssemblyLabSections.joinClassByCode !== 'function') {
          say('Join is unavailable right now.', true);
          return;
        }
        const r = await window.AssemblyLabSections.joinClassByCode(input.value);
        input.value = '';
        say('Joined ' + ((r && r.title) || 'class') + '. Loading your feed…');
        await render();
        say('');
      } catch (e) { say(e.message, true); }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); btn.click(); } });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
