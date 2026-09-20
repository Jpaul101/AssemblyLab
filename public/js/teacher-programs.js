/* AssemblyLab teacher-programs.js — teacher Program Library manager.
 *
 * Page: public/teacherPrograms.html
 * Tables: sample_programs, program_assignments (migration 036).
 *
 * Behaviors:
 *  1. load(): fetch own programs + teacher classes + assignment badges, render cards.
 *  2. saveProgram({title, description, difficulty, code, status}): validate, syntax-gate, insert/update.
 *  3. removeProgram(id): confirm -> delete (assignments cascade via FK).
 *  4. openAssign(programId): class checkbox list backed by program_assignments.
 *  5. CodeMirror (when present) on #programCodeEditor, synced back on save.
 *
 * Validation (client-side; RLS stays authoritative):
 *  title 1-120 chars, description <= 2000, code 1-20000 non-empty,
 *  difficulty in beginner|intermediate|advanced.
 */
(function (global) {
  'use strict';

  var TITLE_MAX = 120;
  var DESC_MAX = 2000;
  var CODE_MAX = 20000;
  var DIFFICULTIES = ['beginner', 'intermediate', 'advanced'];
  var LIST_LIMIT = 100;

  var state = {
    user: null,
    programs: [],
    classes: [],
    assigns: [],
    filter: '',
    tab: 'all',
    editingId: null,
    assignProgramId: null
  };

  var cm = null;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sb() {
    if (!global.supabase || typeof global.supabase.from !== 'function') throw new Error('Supabase unavailable');
    return global.supabase;
  }

  function sections() {
    return global.AssemblyLabSections || null;
  }

  function $(id) { return document.getElementById(id); }

  function setModalError(message) {
    var el = $('programModalError');
    if (!el) return;
    el.textContent = message || '';
  }

  function setCodeErrors(message) {
    var el = $('programCodeErrors');
    if (!el) return;
    el.textContent = message || '';
  }

  function setCount(inputId, countId, max) {
    var field = $(inputId);
    var node = $(countId);
    if (!node) return;
    var len = field ? String(field.value == null ? '' : field.value).length : 0;
    node.textContent = len + ' / ' + max;
    if (len > max) node.classList.add('is-over');
    else node.classList.remove('is-over');
  }

  function updateCounts() {
    setCount('programTitle', 'programTitleCount', TITLE_MAX);
    setCount('programDescription', 'programDescriptionCount', DESC_MAX);
    syncCodeToTextarea();
    setCount('programCode', 'programCodeCount', CODE_MAX);
  }

  function getCode() {
    try {
      if (cm && typeof cm.getValue === 'function') return String(cm.getValue() || '');
    } catch (e) {}
    var ta = $('programCode');
    return ta ? String(ta.value || '') : '';
  }

  function setCode(value) {
    var v = String(value == null ? '' : value);
    var ta = $('programCode');
    if (ta) ta.value = v;
    try {
      if (cm && typeof cm.setValue === 'function' && cm.getValue() !== v) cm.setValue(v);
    } catch (e) {}
    updateCounts();
  }

  function initCodeMirror() {
    if (cm) return;
    if (!global.CodeMirror || typeof global.CodeMirror.fromTextArea !== 'function') return;
    var ta = $('programCode');
    var host = $('programCodeEditor');
    if (!ta || !host) return;
    try {
      cm = global.CodeMirror.fromTextArea(ta, {
        mode: 'text/x-gas',
        lineNumbers: true,
        theme: 'default',
        indentUnit: 2,
        tabSize: 8
      });
      if (cm && host && !host.hasChildNodes()) {
        try { host.appendChild(cm.getWrapperElement()); } catch (e) {}
      }
      cm.on('change', function () {
        try { cm.save(); } catch (e) {}
        setCodeErrors('');
        updateCounts();
      });
    } catch (e) { cm = null; }
  }

  function syncCodeToTextarea() {
    if (!cm) return;
    try {
      if (typeof cm.save === 'function') cm.save();
      else {
        var ta = $('programCode');
        if (ta) ta.value = String(cm.getValue() || '');
      }
    } catch (e) {}
  }

  function syntaxIssues(code) {
    if (typeof global.validateAssemblySyntax === 'function') {
      try {
        var out = global.validateAssemblySyntax(code) || [];
        return Array.isArray(out) ? out : [];
      } catch (e) { return [{ line: 0, message: String((e && e.message) || e) }]; }
    }
    // Fallback when the emulator validator is not loaded: non-empty check.
    if (!String(code || '').trim()) return [{ line: 1, message: 'Code is required.' }];
    return [];
  }

  function formatIssues(issues) {
    return (issues || []).map(function (it) {
      if (it == null) return '';
      if (typeof it === 'string') return it;
      var ln = Number(it.line || 0);
      var msg = String(it.message || it.msg || 'Syntax error');
      return (ln > 0 ? 'Line ' + ln + ': ' + msg : msg);
    }).filter(Boolean).join('\n');
  }

  function validateProgram(input) {
    var title = String((input && input.title) || '').trim();
    var description = String((input && input.description) || '');
    var difficulty = String((input && input.difficulty) || 'beginner').trim().toLowerCase();
    var code = String((input && input.code) || '');
    if (!title) throw new Error('Title is required.');
    if (title.length > TITLE_MAX) throw new Error('Title must be 120 characters or fewer.');
    if (description.length > DESC_MAX) throw new Error('Description must be 2000 characters or fewer.');
    if (DIFFICULTIES.indexOf(difficulty) === -1) throw new Error('Level must be beginner, intermediate, or advanced.');
    if (!code.trim()) throw new Error('Code is required.');
    if (code.length > CODE_MAX) throw new Error('Code must be 20000 characters or fewer.');
    var issues = syntaxIssues(code);
    if (issues.length) throw new Error(formatIssues(issues));
    return { title: title, description: description, difficulty: difficulty, code: code };
  }

  function readForm() {
    var titleEl = $('programTitle');
    var descEl = $('programDescription');
    var diffEl = $('programDifficulty');
    return {
      title: titleEl ? titleEl.value : '',
      description: descEl ? descEl.value : '',
      difficulty: diffEl ? diffEl.value : 'beginner',
      code: getCode()
    };
  }

  function statusOf(p) {
    return String((p && p.status) || 'draft').toLowerCase();
  }

  function assignsFor(programId) {
    return (state.assigns || []).filter(function (a) {
      return String(a.program_id || a.programId || '') === String(programId);
    });
  }

  function classTitle(classId) {
    var c = (state.classes || []).filter(function (x) { return String(x.id) === String(classId); })[0];
    return (c && c.title) || 'Section';
  }

  function filteredPrograms() {
    var q = String(state.filter || '').trim().toLowerCase();
    var diff = '';
    var filterEl = $('programFilter');
    if (filterEl) diff = String(filterEl.value || '');
    return (state.programs || []).filter(function (p) {
      var st = statusOf(p);
      if (state.tab === 'published' && st !== 'published') return false;
      if (state.tab === 'drafts' && st !== 'draft') return false;
      if (state.tab === 'archived' && st !== 'archived') return false;
      if (diff && String(p.difficulty || '') !== diff) return false;
      if (q) {
        var hay = ((p.title || '') + '\n' + (p.description || '') + '\n' + (p.code || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function pillLabel(status) {
    if (!status) return 'Draft';
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  function render() {
    var list = $('programList');
    var count = $('programCount');
    var items = filteredPrograms();
    if (count) count.textContent = String(items.length) + (items.length === 1 ? ' program' : ' programs');
    if (!list) return;
    list.textContent = '';
    if (!items.length) {
      var emptyCopy = { title: 'No sample programs yet', text: 'Create your first program to get started.' };
      if (state.tab === 'published') emptyCopy = { title: 'No published programs', text: 'Publish a program to share it with your classes.' };
      else if (state.tab === 'drafts') emptyCopy = { title: 'No drafts', text: 'Save a program as a draft to keep working on it later.' };
      else if (state.tab === 'archived') emptyCopy = { title: 'No archived programs', text: 'Archived programs move here for safekeeping.' };
      var empty = document.createElement('div');
      empty.className = 'empty-illustration';
      empty.setAttribute('role', 'status');
      var badge = document.createElement('span');
      badge.className = 'empty-icon-badge';
      badge.setAttribute('aria-hidden', 'true');
      var badgeIcon = document.createElement('i');
      badgeIcon.className = 'fa-solid fa-code';
      badgeIcon.setAttribute('aria-hidden', 'true');
      badge.appendChild(badgeIcon);
      empty.appendChild(badge);
      var emptyTitle = document.createElement('h4');
      emptyTitle.textContent = emptyCopy.title;
      empty.appendChild(emptyTitle);
      var emptyText = document.createElement('p');
      emptyText.textContent = emptyCopy.text;
      empty.appendChild(emptyText);
      var cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'empty-cta';
      var ctaIcon = document.createElement('i');
      ctaIcon.className = 'fa-solid fa-plus';
      ctaIcon.setAttribute('aria-hidden', 'true');
      cta.appendChild(ctaIcon);
      cta.appendChild(document.createTextNode('New program'));
      cta.addEventListener('click', function () { openModal(null); });
      empty.appendChild(cta);
      list.appendChild(empty);
      return;
    }
    items.forEach(function (p) {
      var st = statusOf(p);
      var card = document.createElement('article');
      card.className = 'program-card';
      card.setAttribute('data-id', String(p.id || ''));

      var title = document.createElement('h3');
      title.textContent = p.title || 'Untitled program';
      card.appendChild(title);

      var meta = document.createElement('p');
      var diffChip = document.createElement('span');
      diffChip.className = 'chip difficulty-' + String(p.difficulty || 'beginner');
      diffChip.textContent = String(p.difficulty || 'beginner');
      meta.appendChild(diffChip);
      meta.appendChild(document.createTextNode(' '));
      var pill = document.createElement('span');
      pill.className = 'status-pill ' + st;
      pill.textContent = pillLabel(st);
      meta.appendChild(pill);
      card.appendChild(meta);

      if (p.description) {
        var desc = document.createElement('p');
        desc.className = 'program-desc';
        desc.textContent = String(p.description).slice(0, 280);
        card.appendChild(desc);
      }

      var tags = assignsFor(p.id);
      if (tags.length) {
        var tagRow = document.createElement('div');
        tagRow.className = 'assign-badges has-tags';
        tags.forEach(function (a) {
          var tag = document.createElement('span');
          tag.className = 'assign-tag';
          tag.textContent = classTitle(a.class_id || a.classId);
          tagRow.appendChild(tag);
        });
        card.appendChild(tagRow);
      }

      var code = document.createElement('pre');
      code.textContent = String(p.code || '').slice(0, 600);
      card.appendChild(code);

      var actions = document.createElement('div');
      actions.className = 'card-actions';

      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'ghost-btn';
      editBtn.textContent = 'Edit';
      editBtn.setAttribute('aria-label', 'Edit ' + (p.title || 'program'));
      editBtn.addEventListener('click', function () { openModal(p); });
      actions.appendChild(editBtn);

      var assignBtn = document.createElement('button');
      assignBtn.type = 'button';
      assignBtn.className = 'ghost-btn';
      assignBtn.textContent = 'Assign';
      assignBtn.setAttribute('aria-label', 'Assign ' + (p.title || 'program') + ' to classes');
      assignBtn.addEventListener('click', function () { openAssign(p.id); });
      actions.appendChild(assignBtn);

      var archBtn = document.createElement('button');
      archBtn.type = 'button';
      archBtn.className = 'ghost-btn';
      var archived = st === 'archived';
      archBtn.textContent = archived ? 'Restore' : 'Archive';
      archBtn.setAttribute('aria-label', (archived ? 'Restore ' : 'Archive ') + (p.title || 'program'));
      archBtn.addEventListener('click', function () { setStatus(p.id, archived ? 'draft' : 'archived'); });
      actions.appendChild(archBtn);

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ghost-btn danger';
      delBtn.textContent = 'Delete';
      delBtn.setAttribute('aria-label', 'Delete ' + (p.title || 'program'));
      delBtn.addEventListener('click', function () { removeProgram(p.id); });
      actions.appendChild(delBtn);

      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  async function load() {
    var sessionRes = await sb().auth.getSession();
    var session = sessionRes && sessionRes.data && sessionRes.data.session;
    if (!session || !session.user) {
      global.location.href = 'login.html';
      return;
    }
    state.user = session.user;
    var uid = session.user.id;

    var res = await sb().from('sample_programs').select('*').eq('created_by', uid).order('updated_at', { ascending: false }).limit(LIST_LIMIT);
    if (res.error) throw res.error;
    state.programs = res.data || [];

    try {
      var sec = sections();
      state.classes = (sec && typeof sec.myClasses === 'function') ? (await sec.myClasses(uid)) : [];
    } catch (e) { state.classes = []; }

    state.assigns = [];
    var ids = state.programs.map(function (p) { return p.id; }).filter(Boolean);
    if (ids.length) {
      try {
        var ar = await sb().from('program_assignments').select('*').in('program_id', ids).limit(500);
        if (!ar.error) state.assigns = ar.data || [];
      } catch (e) { state.assigns = []; }
    }

    render();
    return state.programs;
  }

  function openModal(program) {
    initCodeMirror();
    state.editingId = (program && program.id) ? String(program.id) : null;
    var titleEl = $('programTitle');
    var descEl = $('programDescription');
    var diffEl = $('programDifficulty');
    if (titleEl) titleEl.value = (program && program.title) || '';
    if (descEl) descEl.value = (program && program.description) || '';
    if (diffEl) diffEl.value = (program && program.difficulty) || 'beginner';
    setCode((program && program.code) || '');
    setModalError('');
    setCodeErrors('');
    var heading = $('programModalTitle');
    if (heading) heading.textContent = state.editingId ? 'Edit program' : 'New program';
    var modal = $('programModal');
    if (modal) modal.classList.remove('hidden');
    if (titleEl) { try { titleEl.focus(); } catch (e) {} }
  }

  function closeModal() {
    var modal = $('programModal');
    if (modal) modal.classList.add('hidden');
    state.editingId = null;
    setModalError('');
    setCodeErrors('');
  }

  async function saveProgram(fields, status) {
    syncCodeToTextarea();
    var input = fields && typeof fields === 'object' ? fields : readForm();
    var wantStatus = String((fields && fields.status) || status || 'published').toLowerCase();
    if (wantStatus !== 'published' && wantStatus !== 'draft') wantStatus = 'published';
    var clean;
    try {
      clean = validateProgram({
        title: input.title,
        description: input.description,
        difficulty: input.difficulty,
        code: input.code
      });
    } catch (e) {
      var msg = String((e && e.message) || e || 'Invalid program.');
      setModalError(msg);
      setCodeErrors(msg);
      throw e;
    }
    setModalError('');
    setCodeErrors('');

    if (!state.user) {
      var sessionRes = await sb().auth.getSession();
      var session = sessionRes && sessionRes.data && sessionRes.data.session;
      if (!session || !session.user) { global.location.href = 'login.html'; throw new Error('Not signed in.'); }
      state.user = session.user;
    }
    var uid = state.user.id;
    var payload = {
      title: clean.title,
      description: clean.description,
      difficulty: clean.difficulty,
      code: clean.code,
      status: wantStatus,
      is_active: wantStatus !== 'archived',
      created_by: uid
    };
    try {
      var res;
      if (state.editingId) {
        res = await sb().from('sample_programs').update(payload).eq('id', state.editingId).select('*').maybeSingle();
      } else {
        res = await sb().from('sample_programs').insert(payload).select('*').single();
      }
      if (res.error) throw res.error;
      closeModal();
      await load();
      return res.data;
    } catch (e) {
      setModalError(String((e && e.message) || e || 'Could not save. Check your permissions.'));
      throw e;
    }
  }

  async function setStatus(id, next) {
    if (!id) return;
    try {
      var res = await sb().from('sample_programs').update({ status: next, is_active: next !== 'archived' }).eq('id', id);
      if (res.error) throw res.error;
      var local = (state.programs || []).filter(function (p) { return String(p.id) === String(id); })[0];
      if (local) local.status = next;
      render();
    } catch (e) {
      setModalError(String((e && e.message) || e || 'Could not update status.'));
      try { await load(); } catch (e2) {}
    }
  }

  async function removeProgram(id) {
    if (!id) return;
    var target = (state.programs || []).filter(function (p) { return String(p.id) === String(id); })[0];
    var label = (target && target.title) || 'this program';
    try {
      if (typeof global.confirm === 'function' && !global.confirm('Delete "' + label + '"? This cannot be undone.')) return;
    } catch (e) {}
    var res = await sb().from('sample_programs').delete().eq('id', id);
    if (res.error) throw res.error;
    state.programs = (state.programs || []).filter(function (p) { return String(p.id) !== String(id); });
    render();
  }

  async function openAssign(programId) {
    if (!programId) return;
    state.assignProgramId = String(programId);
    if (!state.user) {
      try { await load(); } catch (e) {}
    }
    var uid = state.user && state.user.id;
    var sec = sections();
    var classes = state.classes || [];
    if (sec && typeof sec.myClasses === 'function' && uid) {
      try { classes = await sec.myClasses(uid); state.classes = classes; } catch (e) {}
    }
    var existing = [];
    try {
      var er = await sb().from('program_assignments').select('*').eq('program_id', state.assignProgramId).limit(500);
      if (!er.error) existing = er.data || [];
    } catch (e) { existing = []; }
    var byClass = {};
    existing.forEach(function (a) {
      var cid = String(a.class_id || a.classId || '');
      if (cid) byClass[cid] = a;
    });

    var box = $('programClassList');
    if (box) {
      box.textContent = '';
      if (!classes.length) {
        var note = document.createElement('p');
        note.className = 'al-assign-note';
        note.textContent = 'You have no classes yet. Create one on the Sections page, then assign this program from there.';
        box.appendChild(note);
      } else {
        var list = document.createElement('div');
        list.className = 'al-assign-list';
        classes.forEach(function (c) {
          var row = document.createElement('label');
          row.className = 'al-assign-row';
          var cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.setAttribute('data-class-id', String(c.id));
          cb.checked = !!byClass[String(c.id)];
          cb.setAttribute('aria-label', 'Assign to ' + (c.title || 'Section'));
          cb.addEventListener('change', function () { toggleAssign(c.id, cb); });
          row.appendChild(cb);
          var wrap = document.createElement('span');
          var strong = document.createElement('strong');
          strong.textContent = c.title || 'Untitled class';
          wrap.appendChild(strong);
          var metaBits = [c.program, c.year_level].filter(Boolean).join(' \u00b7 ');
          if (metaBits) {
            var sub = document.createElement('span');
            sub.textContent = metaBits;
            wrap.appendChild(sub);
          }
          row.appendChild(wrap);
          list.appendChild(row);
        });
        box.appendChild(list);
      }
    }
    var modal = $('programAssignModal');
    if (modal) modal.classList.remove('hidden');
  }

  function closeAssign() {
    var modal = $('programAssignModal');
    if (modal) modal.classList.add('hidden');
    state.assignProgramId = null;
  }

  async function toggleAssign(classId, checkbox) {
    var programId = state.assignProgramId;
    var sec = sections();
    var uid = state.user && state.user.id;
    if (!programId || !uid || !sec) {
      if (checkbox) checkbox.checked = !checkbox.checked;
      return;
    }
    var wantOn = !!(checkbox && checkbox.checked);
    if (checkbox) checkbox.disabled = true;
    try {
      if (wantOn) {
        await sec.assignProgram(classId, uid, programId);
      } else {
        var er = await sb().from('program_assignments').select('id').eq('program_id', programId).eq('class_id', classId).maybeSingle();
        var row = er && er.data;
        if (row && row.id) await sec.unassign('program_assignments', row.id);
      }
      try {
        if (typeof sec.invalidateAssignCache === 'function') sec.invalidateAssignCache(uid);
      } catch (e) {}
      try {
        var ar = await sb().from('program_assignments').select('*').eq('program_id', programId).limit(500);
        if (!ar.error) {
          var others = (state.assigns || []).filter(function (a) {
            return String(a.program_id || a.programId || '') !== String(programId);
          });
          state.assigns = others.concat(ar.data || []);
          render();
        }
      } catch (e) {}
    } catch (e) {
      if (checkbox) checkbox.checked = !wantOn;
      var box = $('programClassList');
      if (box) {
        var olds = box.querySelectorAll('.modal-error');
        Array.prototype.forEach.call(olds, function (n) { try { n.remove(); } catch (r) {} });
        var err = document.createElement('p');
        err.className = 'modal-error';
        err.textContent = String((e && e.message) || e || 'Could not update assignment.');
        box.appendChild(err);
      }
    } finally {
      if (checkbox) checkbox.disabled = false;
    }
  }

  function wireChrome() {
    if (global.__teacherProgramsBound) return;
    global.__teacherProgramsBound = true;

    var search = $('programSearch');
    if (search) search.addEventListener('input', function () {
      state.filter = String(search.value || '');
      render();
    });

    var filter = $('programFilter');
    if (filter) filter.addEventListener('change', function () { render(); });

    var tabs = document.querySelectorAll('[data-tab]');
    Array.prototype.forEach.call(tabs, function (btn) {
      btn.addEventListener('click', function () {
        state.tab = String(btn.getAttribute('data-tab') || 'all');
        Array.prototype.forEach.call(tabs, function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        render();
      });
    });

    var fresh = $('newProgramBtn');
    if (fresh) fresh.addEventListener('click', function () { openModal(null); });

    ['programTitle', 'programDescription', 'programCode'].forEach(function (id) {
      var field = $(id);
      if (field && !field._countBound) {
        field._countBound = true;
        field.addEventListener('input', updateCounts);
      }
    });

    var cancel = $('programModalCancel');
    if (cancel) cancel.addEventListener('click', closeModal);

    var modal = $('programModal');
    if (modal) modal.addEventListener('mousedown', function (e) { if (e.target === modal) closeModal(); });

    var saveDraft = $('programSaveDraft');
    if (saveDraft) saveDraft.addEventListener('click', function () {
      saveProgram(null, 'draft').catch(function () {});
    });

    var savePub = $('programSavePublished');
    if (savePub) savePub.addEventListener('click', function () {
      saveProgram(null, 'published').catch(function () {});
    });

    var assignClose = $('programAssignClose');
    if (assignClose) assignClose.addEventListener('click', closeAssign);

    var assignModal = $('programAssignModal');
    if (assignModal) assignModal.addEventListener('mousedown', function (e) { if (e.target === assignModal) closeAssign(); });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var pm = $('programModal');
      var am = $('programAssignModal');
      if (pm && !pm.classList.contains('hidden')) closeModal();
      else if (am && !am.classList.contains('hidden')) closeAssign();
    });
  }

  global.TeacherPrograms = {
    load: load,
    saveProgram: saveProgram,
    removeProgram: removeProgram,
    openAssign: openAssign
  };

  if (typeof document !== 'undefined') {
    wireChrome();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        wireChrome();
        load().catch(function (e) { try { console.error(e); } catch (x) {} });
      });
    } else {
      load().catch(function (e) { try { console.error(e); } catch (x) {} });
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
