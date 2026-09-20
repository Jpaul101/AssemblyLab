(function () {
  const state = { user: null, series: [], active: null, lessons: [] };
  const el = (id) => document.getElementById(id);
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function fb(m, e) { const n = el('seriesFeedback'); if (n) { n.textContent = m || ''; n.style.color = e ? '#b91c1c' : '#0f766e'; } }

  async function init() {
    try {
      const { data: { session } } = await window.supabase.auth.getSession();
      if (!session || !session.user) return;
      state.user = session.user;
      el('saveSeriesBtn').addEventListener('click', () => saveSeries('draft'));
      el('publishSeriesBtn').addEventListener('click', () => saveSeries('published'));
      const btn = el('createSeriesBtn');
      if (btn) btn.addEventListener('click', () => { state.active = null; el('seriesTitleInput').value = ''; el('seriesDescInput').value = ''; fb('New series .  type title and Save.'); });
      await reload();
    } catch (e) { console.error(e); }
  }
  async function reload() {
    state.series = await window.AssemblyLabSeries.mySeries(state.user.id, false);
    const { data: lessons } = await window.supabase.from('lessons').select('id,title,status,series_id,order_index').eq('created_by', state.user.id).order('updated_at', { ascending: false }).limit(100);
    state.lessons = lessons || [];
    if (!state.active && state.series.length) state.active = state.series[0];
    renderSeries(); await renderOrder();
  }
  function renderSeries() {
    const box = el('seriesList');
    if (!box) return;
    if (!state.series.length) {
      box.innerHTML = '<div class="empty-illustration" style="padding:20px;"><div class="empty-icon-badge"><i class="fa-solid fa-layer-group" aria-hidden="true"></i></div><h4>No series yet</h4><p>Create your first ordered series to group byte-size lessons.</p></div>';
      return;
    }
    box.innerHTML = state.series.map(s =>
      `<button type="button" data-id="${esc(s.id)}" class="ghost-btn" style="display:flex;width:100%;text-align:left;margin-bottom:6px;justify-content:space-between;align-items:center;gap:8px;${state.active && state.active.id === s.id ? 'border-color:#3b82f6;background:#eff6ff;' : ''}">`
      + `<span><strong>${esc(s.title)}</strong> <small style="color:#64748b;">(${esc(s.status)})</small></span>`
      + `<span class="status-pill ${esc(s.status) === 'published' ? 'published' : 'draft'}" style="flex:none;">${esc(s.status)}</span></button>`).join('') +
      `<div class="series-qa-row" style="display:flex; gap:8px; margin-top:8px; flex-wrap:wrap;">
        <button id="genQuizFromSeriesBtn" class="qa-tag" type="button"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>Generate Quiz</button>
        <button id="postSeriesBtn" class="qa-tag" type="button"><i class="fa-solid fa-users" aria-hidden="true"></i>Assign to Class</button>
      </div>`;
    box.querySelectorAll('button[data-id]').forEach(b => b.addEventListener('click', async () => {
      state.active = state.series.find(x => x.id === b.dataset.id);
      el('seriesTitleInput').value = state.active.title || '';
      el('seriesDescInput').value = state.active.description || '';
      renderSeries(); await renderOrder();
    }));
    const gq = el('genQuizFromSeriesBtn');
    if (gq) gq.addEventListener('click', async () => {
      if (!state.active) return fb('Select a series first.', true);
      const lessons = await window.AssemblyLabSeries.seriesLessons(state.active.id, false);
      let content = [];
      for (const l of lessons) {
        const { data } = await window.supabase.from('lessons').select('lesson_content').eq('id', l.id).maybeSingle();
        if (data && Array.isArray(data.lesson_content)) content = content.concat(data.lesson_content);
      }
      const qs = window.AssemblyLabGenerator.lessonToQuizQuestions(content);
      if (!qs.length) return fb('No quiz-able slides in this series yet.', true);
      sessionStorage.setItem('al_generated_quiz', JSON.stringify({ title: state.active.title + ' Quiz', questions: qs, source_series_id: state.active.id }));
      window.location.href = 'teacherQuiz-create.html?fromSeries=1';
    });
    const ps = el('postSeriesBtn');
    if (ps) ps.addEventListener('click', () => { window.location.href = 'professor-sections.html'; });
  }
  async function renderOrder() {
    const box = el('seriesLessons');
    if (!box) return;
    if (!state.active) { box.innerHTML = '<p class="status-note">Save or select a series first to order lessons.</p>'; return; }
    const inSeries = (state.lessons || []).filter(l => l.series_id === state.active.id).sort((a, b) => (a.order_index || 0) - (b.order_index || 0));
    const free = (state.lessons || []).filter(l => !l.series_id);
    box.innerHTML =
      `<p class="status-note">In series .  use ↑ ↓ to reorder, × to remove:</p>` +
      (inSeries.map((l, i) =>
        `<div class="order-row">
          <strong>${i + 1}.</strong><span style="flex:1;">${esc(l.title)} <small style="color:#64748b;">(${esc(l.status)})</small></span>
          <button data-mv="-1" data-id="${esc(l.id)}" aria-label="Move up">↑</button><button data-mv="1" data-id="${esc(l.id)}" aria-label="Move down">↓</button>
          <button data-rm="${esc(l.id)}" aria-label="Remove from series">×</button>
        </div>`).join('') || '<p class="status-note">Empty; add a lesson below.</p>') +
      `<p class="status-note" style="margin-top:10px;">Add published lesson:</p>
       <div style="display:flex; gap:8px;">
        <select id="addLessonSel">${free.map(l => `<option value="${esc(l.id)}">${esc(l.title)} (${esc(l.status)})</option>`).join('')}</select>
        <button id="addLessonBtn" class="ghost-btn" type="button">Add</button>
       </div>`;
    box.querySelectorAll('button[data-mv]').forEach(b => b.addEventListener('click', async () => {
      const ordered = inSeries.slice();
      const idx = ordered.findIndex(x => x.id === b.dataset.id);
      const j = idx + Number(b.dataset.mv);
      if (idx < 0 || j < 0 || j >= ordered.length) return;
      const t = ordered[idx]; ordered[idx] = ordered[j]; ordered[j] = t;
      for (let k = 0; k < ordered.length; k++) await window.AssemblyLabSeries.setLessonSeries(ordered[k].id, state.active.id, k + 1);
      await reload();
    }));
    box.querySelectorAll('button[data-rm]').forEach(b => b.addEventListener('click', async () => {
      await window.AssemblyLabSeries.setLessonSeries(b.dataset.rm, null, 0);
      await reload();
    }));
    const add = el('addLessonBtn');
    if (add) add.addEventListener('click', async () => {
      const sel = el('addLessonSel');
      if (!sel || !sel.value) return fb('No lesson to add.', true);
      await window.AssemblyLabSeries.setLessonSeries(sel.value, state.active.id, inSeries.length + 1);
      await reload();
    });
  }
  async function saveSeries(status) {
    try {
      const title = el('seriesTitleInput').value, desc = el('seriesDescInput').value;
      if (state.active && String(state.active.status || '').toLowerCase() === 'archived') { fb('Restore this topic before editing.', true); return; }
      if (state.active) {
        const { error } = await window.supabase.from('lesson_series').update({ title, description: desc, status, is_active: status === 'published' }).eq('id', state.active.id);
        if (error) throw error;
        fb(status === 'published' ? 'Series published.' : 'Series saved.');
      } else {
        const s = await window.AssemblyLabSeries.createSeries(state.user.id, { title, description: desc, status, email: state.user.email });
        state.active = s;
        fb(status === 'published' ? 'Series published.' : 'Series saved.');
      }
      await reload();
    } catch (e) { fb(e.message, true); }
  }
  document.addEventListener('DOMContentLoaded', init);
})();
