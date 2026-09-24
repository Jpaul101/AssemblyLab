/* AssemblyLab assign-class-modal.js — publish-time class assignment, plus the
 * shared top-middle notification.
 *
 * Flow after publishing:
 *   1. "Assign this to class?"            [Not now] [Assign]
 *   2. the class list, multi-select       [Back]    [Assign]
 *   3. a top-middle notification confirms what was assigned.
 *
 * The prompt is two steps inside ONE modal rather than two dialogs, so the
 * backdrop does not flicker and there is only one thing to dismiss.
 *
 * Usage:
 *   const ids = await AssemblyLabAssignModal.pickClasses({ uid, title, subtitle });
 *   ids === null -> dismissed (treated as "not now")
 *   ids === []   -> chose not to assign
 *   ids === [..] -> assign to these classes
 *
 *   AssemblyLabNotify.show('Assigned to 2 classes.');   // top middle, 5s
 *
 * Self-contained: injects its own styles and markup. Colours and shapes follow
 * DESIGN.md (8px buttons, 12px card, 999px pills, Signal Blue).
 */
(function (global) {
  'use strict';

  var STYLE_ID = 'alAssignModalStyles';
  var MODAL_ID = 'alAssignModal';
  var TOAST_ID = 'alNotifyToast';
  var TOAST_MS = 5000;
  var pending = null; // { resolve, keyHandler }
  var step = 1;
  var toastTimer = null;

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function injectStyles() {
    if (!global.document || document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.al-assign-overlay { position: fixed; inset: 0; z-index: 14000; display: flex; align-items: center; justify-content: center; padding: 18px; background: rgba(15,23,42,0.52); }',
      '.al-assign-overlay.hidden { display: none !important; }',
      '.al-assign-box { width: min(460px, 100%); max-height: 84vh; display: flex; flex-direction: column; background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0); border-radius: 12px; box-shadow: 0 30px 60px rgba(15,23,42,0.25); overflow: hidden; }',
      '.al-assign-head { padding: 16px 18px 12px; border-bottom: 1px solid var(--border, #e2e8f0); }',
      '.al-assign-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; margin-bottom: 8px; }',
      '.al-assign-head h2 { margin: 0; font-size: 18px; font-weight: 800; letter-spacing: -0.01em; color: var(--ink, #0f172a); }',
      '.al-assign-head p { margin: 6px 0 0; font-size: 13px; line-height: 1.5; color: var(--muted, #64748b); }',
      '.al-assign-body { padding: 16px 18px; overflow-y: auto; flex: 1 1 auto; }',
      '.al-assign-ask { margin: 0; font-size: 15px; line-height: 1.6; color: var(--ink, #0f172a); }',
      '.al-assign-ask strong { font-weight: 800; }',
      '.al-assign-list { display: grid; gap: 8px; }',
      '.al-assign-row { display: flex; align-items: flex-start; gap: 10px; padding: 12px 13px; border: 1px solid var(--border, #e2e8f0); border-radius: 10px; cursor: pointer; transition: border-color .15s ease, background-color .15s ease; }',
      '.al-assign-row:hover { border-color: #3b82f6; }',
      '.al-assign-row:has(input:checked) { border-color: #3b82f6; background: rgba(59,130,246,0.07); }',
      '.al-assign-row input { width: 18px; height: 18px; margin-top: 1px; flex: 0 0 auto; accent-color: #3b82f6; cursor: pointer; }',
      '.al-assign-row strong { display: block; font-size: 14px; font-weight: 700; color: var(--ink, #0f172a); line-height: 1.35; }',
      '.al-assign-row span span { display: block; margin-top: 2px; font-size: 12px; color: var(--muted, #64748b); }',
      '.al-assign-note { margin: 0; font-size: 14px; line-height: 1.6; color: var(--muted, #64748b); }',
      '.al-assign-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 18px 16px; border-top: 1px solid var(--border, #e2e8f0); }',
      '.al-assign-status { margin: 0; font-size: 12px; font-weight: 600; color: var(--muted, #64748b); min-height: 16px; }',
      '.al-assign-status.error { color: #b91c1c; }',
      '.al-assign-actions { display: flex; gap: 8px; flex: none; }',
      '.al-assign-btn { border-radius: 8px; padding: 9px 14px; font: inherit; font-size: 13px; font-weight: 800; cursor: pointer; border: 1px solid var(--border, #e2e8f0); background: var(--surface, #fff); color: var(--ink, #0f172a); }',
      '.al-assign-btn:hover { border-color: #3b82f6; color: #1d4ed8; }',
      '.al-assign-btn.primary { background: #2563eb; border-color: #2563eb; color: #fff; }',
      '.al-assign-btn.primary:hover { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
      '.al-assign-btn:disabled { opacity: .5; cursor: not-allowed; }',
      '.al-assign-btn:disabled:hover { border-color: var(--border, #e2e8f0); color: var(--ink, #0f172a); }',
      '.al-assign-btn.primary:disabled:hover { background: #2563eb; border-color: #2563eb; color: #fff; }',

      /* Top-middle notification, shared by every page that loads this module. */
      '.al-notify { position: fixed; top: 18px; left: 50%; transform: translate(-50%, -14px); z-index: 15000; max-width: min(92vw, 560px); opacity: 0; pointer-events: none; transition: opacity .2s ease, transform .2s ease; }',
      '.al-notify.is-visible { opacity: 1; transform: translate(-50%, 0); }',
      '.al-notify-card { display: flex; align-items: flex-start; gap: 10px; padding: 12px 16px; border-radius: 12px; border: 1px solid #a7f3d0; background: #ecfdf5; color: #065f46; box-shadow: 0 16px 36px -12px rgba(15,23,42,0.28); font-size: 14px; font-weight: 700; line-height: 1.45; }',
      '.al-notify.error .al-notify-card { border-color: #fecaca; background: #fef2f2; color: #b91c1c; }',
      '.al-notify-icon { flex: 0 0 auto; margin-top: 1px; }',
      'html.dark-mode .al-notify-card { border-color: transparent; background: #1c463b; color: #6ee7b7; }',
      'html.dark-mode .al-notify.error .al-notify-card { background: #3a2020; color: #fca5a5; }',
      '@media (prefers-reduced-motion: reduce) { .al-notify { transition: none; } }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  // ---- top-middle notification -------------------------------------------
  function showNotify(message, opts) {
    opts = opts || {};
    if (!global.document || !message) return;
    injectStyles();
    var el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      el.className = 'al-notify';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.className = 'al-notify' + (opts.error ? ' error' : '') + ' is-visible';
    el.innerHTML = '<div class="al-notify-card">'
      + '<span class="al-notify-icon" aria-hidden="true">' + (opts.error ? '!' : '\u2713') + '</span>'
      + '<span>' + esc(message) + '</span>'
      + '</div>';
    if (toastTimer) { try { clearTimeout(toastTimer); } catch (e) {} }
    toastTimer = setTimeout(function () {
      var node = document.getElementById(TOAST_ID);
      if (node) node.classList.remove('is-visible');
    }, TOAST_MS);
  }

  function hideNotify() {
    if (toastTimer) { try { clearTimeout(toastTimer); } catch (e) {} toastTimer = null; }
    var node = document.getElementById(TOAST_ID);
    if (node) node.classList.remove('is-visible');
  }

  // ---- modal ---------------------------------------------------------------
  function ensureModal() {
    injectStyles();
    var modal = document.getElementById(MODAL_ID);
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.className = 'al-assign-overlay hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'alAssignTitle');
    modal.innerHTML = ''
      + '<div class="al-assign-box">'
      + '<div class="al-assign-head">'
      +   '<span class="al-assign-pill">Published</span>'
      +   '<h2 id="alAssignTitle">Assign to classes</h2>'
      +   '<p id="alAssignSubtitle"></p>'
      + '</div>'
      + '<div class="al-assign-body">'
      +   '<p class="al-assign-ask" id="alAssignAsk"></p>'
      +   '<div class="al-assign-list" id="alAssignList" hidden></div>'
      + '</div>'
      + '<div class="al-assign-foot">'
      +   '<p class="al-assign-status" id="alAssignStatus" role="status" aria-live="polite"></p>'
      +   '<div class="al-assign-actions">'
      +     '<button type="button" class="al-assign-btn" id="alAssignBack" hidden>Back</button>'
      +     '<button type="button" class="al-assign-btn" id="alAssignSkip">Not now</button>'
      +     '<button type="button" class="al-assign-btn primary" id="alAssignOk">Assign</button>'
      +   '</div>'
      + '</div>'
      + '</div>';
    document.body.appendChild(modal);
    return modal;
  }

  function settle(value) {
    var p = pending;
    pending = null;
    if (!p) return;
    try { document.removeEventListener('keydown', p.keyHandler); } catch (e) {}
    var modal = document.getElementById(MODAL_ID);
    if (modal) modal.classList.add('hidden');
    p.resolve(value);
  }

  function close() { settle(null); }

  function setStatus(text, isError) {
    var s = document.getElementById('alAssignStatus');
    if (!s) return;
    s.textContent = text || '';
    s.classList.toggle('error', !!isError);
  }

  function selectedIds() {
    var out = [];
    document.querySelectorAll('#alAssignList input[type="checkbox"]:checked').forEach(function (cb) {
      var id = cb.getAttribute('data-class-id');
      if (id) out.push(id);
    });
    return out;
  }

  // The teacher's classes. Prefers the shared helper when the page loads
  // sections.js, and otherwise queries directly so the modal also works on the
  // lesson and quiz builders, which do not include it.
  async function loadClasses(uid) {
    // A missing uid would otherwise be interpolated into the Supabase filter
    // as "professor_id.eq.undefined", which PostgREST rejects with a 400.
    if (!uid) return Promise.reject(new Error('Not signed in.'));
    if (global.AssemblyLabSections && typeof global.AssemblyLabSections.myClasses === 'function') {
      return await global.AssemblyLabSections.myClasses(uid);
    }
    var res = await global.supabase
      .from('classes')
      .select('id,title,program,year_level')
      .eq('professor_id', uid)
      .order('title');
    if (res && res.error) throw res.error;
    return (res && res.data) || [];
  }

  function renderStep() {
    var ask = document.getElementById('alAssignAsk');
    var list = document.getElementById('alAssignList');
    var back = document.getElementById('alAssignBack');
    var skip = document.getElementById('alAssignSkip');
    var ok = document.getElementById('alAssignOk');
    var classes = modalClasses || [];

    if (step === 1) {
      if (ask) { ask.hidden = false; ask.innerHTML = 'Do you want to assign this to a class now?'; }
      if (list) list.hidden = true;
      if (back) back.hidden = true;
      if (skip) skip.textContent = 'Not now';
      if (ok) { ok.disabled = false; ok.textContent = 'Assign'; }
      return;
    }

    if (ask) ask.hidden = true;
    if (list) list.hidden = false;
    if (back) back.hidden = false;
    if (skip) skip.textContent = 'Cancel';
    if (!classes.length) {
      if (list) list.innerHTML = '<p class="al-assign-note">You have no classes yet. Create one on the Sections page, then assign this from there.</p>';
      if (ok) { ok.disabled = true; ok.textContent = 'Assign'; }
      return;
    }
    if (list) {
      list.innerHTML = classes.map(function (c) {
        var meta = [c.program, c.year_level].filter(Boolean).join(' \u00b7 ');
        return '<label class="al-assign-row">'
          + '<input type="checkbox" data-class-id="' + esc(c.id) + '">'
          + '<span><strong>' + esc(c.title || 'Untitled class') + '</strong>'
          + (meta ? '<span>' + esc(meta) + '</span>' : '')
          + '</span></label>';
      }).join('');
    }
    syncOk();
  }

  function syncOk() {
    var ok = document.getElementById('alAssignOk');
    if (!ok) return;
    // Never relabel this to "Not now": a duplicate label next to the real
    // "Not now" made the two buttons indistinguishable. Disable instead.
    ok.textContent = 'Assign';
    ok.disabled = selectedIds().length === 0;
  }

  var modalClasses = [];

  /* pickClasses({ uid, title, subtitle }) -> Promise<string[]|null> */
  async function pickClasses(opts) {
    opts = opts || {};
    if (!global.document) return null;
    var modal = ensureModal();
    var titleEl = document.getElementById('alAssignTitle');
    var subEl = document.getElementById('alAssignSubtitle');
    if (titleEl) titleEl.textContent = opts.title || 'Assign to classes';
    if (subEl) subEl.textContent = opts.subtitle || '';
    setStatus('', false);
    step = 1;
    modalClasses = [];
    renderStep();
    modal.classList.remove('hidden');

    var listEl = document.getElementById('alAssignList');
    var back = document.getElementById('alAssignBack');
    var skip = document.getElementById('alAssignSkip');
    var ok = document.getElementById('alAssignOk');

    return new Promise(function (resolve) {
      var keyHandler = function (e) {
        if (e.key !== 'Escape') return;
        if (step === 2) { step = 1; renderStep(); return; }
        settle(null);
      };
      pending = { resolve: resolve, keyHandler: keyHandler };
      document.addEventListener('keydown', keyHandler);

      listEl.oninput = syncOk;
      listEl.onchange = syncOk;
      modal.onmousedown = function (e) { if (e.target === modal) settle(null); };

      if (back) back.onclick = function () { step = 1; renderStep(); };
      if (skip) skip.onclick = function () {
        // "Not now" at step 1 means no assignment; Cancel at step 2 means the
        // same, so both settle with an empty selection.
        settle([]);
      };
      if (ok) ok.onclick = function () {
        if (step === 1) {
          // Yes: reveal the class list, loading it on first entry.
          step = 2;
          setStatus('Loading your classes...', false);
          listEl.innerHTML = '<p class="al-assign-note">Loading your classes...</p>';
          loadClasses(opts.uid).then(function (cs) {
            var all = (Array.isArray(cs) ? cs : []).filter(function (c) { return c && c.id; });
            // Assigning only makes sense for active classes: archived ones are
            // hidden here (a missing flag means active, for pre-migration rows).
            var hidden = all.filter(function (c) { return !!c.is_archived; }).length;
            modalClasses = all.filter(function (c) { return !c.is_archived; });
            setStatus(hidden ? ('Archived classes are hidden (' + hidden + ').') : '', false);
            renderStep();
            var first = listEl.querySelector('input');
            if (first) { try { first.focus(); } catch (e) {} }
          }, function () {
            modalClasses = [];
            setStatus('Could not load your classes.', true);
            renderStep();
          });
          return;
        }
        settle(selectedIds());
      };

      if (ok) { try { ok.focus(); } catch (e) {} }
    });
  }

  global.AssemblyLabAssignModal = {
    pickClasses: pickClasses,
    close: close
  };
  global.AssemblyLabNotify = {
    show: showNotify,
    hide: hideNotify
  };
})(typeof window !== 'undefined' ? window : globalThis);
