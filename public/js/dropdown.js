/* AssemblyLab dropdown.js — shared custom listbox for teacher selects.
 *
 * Usage: mark a native select with data-al-dropdown, include css/dropdown.css
 * and this file. On DOMContentLoaded every marked select is enhanced:
 * the native select stays the value source (existing 'change' listeners keep
 * working untouched) while a styled button + panel takes its place visually.
 *
 * Sync contract (covers dynamic option fills):
 * - option click -> select.value = v + bubbling 'change' dispatched.
 * - select childList/disabled mutations (innerHTML refills, .disabled flips)
 *   rebuild the panel via MutationObserver.
 * - programmatic .value sets without DOM churn are picked up on open.
 *
 * Keyboard: Enter/Space/ArrowDown open; Up/Down move; Enter/Space pick;
 * Esc closes (focus back on button); Tab closes. Single-open manager.
 */
(function (global) {
  'use strict';

  var openInst = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;');
  }

  function labelOf(opt) {
    return String(opt.textContent == null ? '' : opt.textContent).trim() || String(opt.value || '');
  }

  function enhance(select) {
    if (!select || select._alEnhanced) return null;
    select._alEnhanced = true;

    var doc = select.ownerDocument || document;

    var wrap = doc.createElement('span');
    wrap.className = 'al-dropdown';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    // The old .toolbar-select label carries its own box + icon; strip that
    // chrome so only the custom button shows.
    try {
      var host = select.closest ? select.closest('.toolbar-select') : null;
      if (host) host.classList.add('al-has-custom');
    } catch (e) {}
    select.classList.add('al-native');
    try { select.tabIndex = -1; select.setAttribute('aria-hidden', 'true'); } catch (e) {}

    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'al-dropdown-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    var labelled = select.getAttribute('aria-label') || 'Choose an option';
    btn.setAttribute('aria-label', labelled);
    var lab = doc.createElement('span');
    lab.className = 'al-dropdown-label';
    btn.appendChild(lab);
    var chev = doc.createElement('i');
    chev.className = 'fa-solid fa-chevron-down';
    chev.setAttribute('aria-hidden', 'true');
    btn.appendChild(chev);
    wrap.appendChild(btn);

    var panel = doc.createElement('ul');
    panel.className = 'al-dropdown-panel';
    panel.setAttribute('role', 'listbox');
    panel.setAttribute('aria-label', labelled);
    wrap.appendChild(panel);

    var inst = { select: select, wrap: wrap, btn: btn, panel: panel, activeIdx: -1 };

    function options() {
      return Array.prototype.slice.call(select.options || []);
    }

    function syncButton() {
      var opts = options();
      var cur = null;
      for (var i = 0; i < opts.length; i++) {
        if (String(opts[i].value) === String(select.value)) { cur = opts[i]; break; }
      }
      if (!cur && opts.length) cur = opts[select.selectedIndex >= 0 ? select.selectedIndex : 0] || opts[0];
      lab.textContent = cur ? labelOf(cur) : '';
      var dis = !!select.disabled;
      btn.disabled = dis;
      btn.setAttribute('aria-disabled', dis ? 'true' : 'false');
    }

    function buildPanel() {
      panel.textContent = '';
      var opts = options();
      if (!opts.length) {
        var li = doc.createElement('li');
        li.className = 'al-dropdown-empty';
        li.textContent = 'Nothing to choose yet.';
        panel.appendChild(li);
        return;
      }
      opts.forEach(function (opt, idx) {
        var item = doc.createElement('li');
        item.setAttribute('role', 'presentation');
        var b = doc.createElement('button');
        b.type = 'button';
        b.className = 'al-dropdown-opt';
        b.setAttribute('role', 'option');
        b.id = select.id + '-opt-' + idx;
        var sel = String(opt.value) === String(select.value);
        b.setAttribute('aria-selected', sel ? 'true' : 'false');
        if (opt.disabled) b.disabled = true;
        var t = doc.createElement('span');
        t.className = 'al-dropdown-opt-label';
        t.textContent = labelOf(opt);
        b.appendChild(t);
        var check = doc.createElement('i');
        check.className = 'fa-solid fa-check';
        check.setAttribute('aria-hidden', 'true');
        b.appendChild(check);
        b.addEventListener('click', function () { pick(idx); });
        b.addEventListener('mousemove', function () { setActive(idx, false); });
        item.appendChild(b);
        panel.appendChild(item);
      });
      syncActive();
    }

    function optButtons() {
      return Array.prototype.slice.call(panel.querySelectorAll('.al-dropdown-opt'));
    }

    function setActive(idx, scroll) {
      inst.activeIdx = idx;
      var btns = optButtons();
      btns.forEach(function (b, i) {
        if (i === idx) {
          b.classList.add('is-active');
          panel.setAttribute('aria-activedescendant', b.id);
          if (scroll !== false) { try { b.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
        } else b.classList.remove('is-active');
      });
    }

    function syncActive() {
      var opts = options();
      var at = -1;
      for (var i = 0; i < opts.length; i++) {
        if (String(opts[i].value) === String(select.value)) { at = i; break; }
      }
      setActive(at, false);
    }

    function isOpen() { return wrap.classList.contains('open'); }

    function open() {
      if (select.disabled) return;
      if (openInst && openInst !== inst) openInst.close(true);
      syncButton();
      buildPanel();
      var r = wrap.getBoundingClientRect();
      var spaceBelow = (global.innerHeight || 800) - r.bottom;
      wrap.classList.toggle('is-up', spaceBelow < 260 && r.top > 260);
      wrap.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
      openInst = inst;
      syncActive();
    }

    function close(silent) {
      wrap.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
      if (openInst === inst) openInst = null;
      if (!silent) { try { btn.focus(); } catch (e) {} }
    }
    inst.close = close;

    function pick(idx) {
      var opts = options();
      var opt = opts[idx];
      if (!opt || opt.disabled) return;
      if (String(select.value) !== String(opt.value)) {
        select.value = opt.value;
        var ev;
        try { ev = new Event('change', { bubbles: true }); }
        catch (e) { ev = doc.createEvent('HTMLEvents'); ev.initEvent('change', true, false); }
        select.dispatchEvent(ev);
      }
      syncButton();
      buildPanel();
      close();
    }

    btn.addEventListener('click', function () {
      if (isOpen()) close(true);
      else open();
    });

    btn.addEventListener('keydown', function (e) {
      var key = e.key;
      if (key === 'ArrowDown' || key === 'Enter' || key === ' ') {
        e.preventDefault();
        if (!isOpen()) { open(); setActive(Math.max(0, inst.activeIdx), true); }
        else pick(inst.activeIdx >= 0 ? inst.activeIdx : 0);
      } else if (key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen()) open();
      } else if (key === 'Escape' && isOpen()) {
        e.preventDefault();
        close();
      } else if (key === 'Tab' && isOpen()) {
        close(true);
      }
    });

    panel.addEventListener('keydown', function (e) {
      var btns = optButtons();
      if (!btns.length) return;
      var key = e.key;
      if (key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(btns.length - 1, inst.activeIdx + 1), true); }
      else if (key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, inst.activeIdx - 1), true); }
      else if (key === 'Enter' || key === ' ') { e.preventDefault(); pick(inst.activeIdx); }
      else if (key === 'Escape') { e.preventDefault(); close(); }
    });

    doc.addEventListener('pointerdown', function (e) {
      if (isOpen() && !wrap.contains(e.target)) close(true);
    }, true);

    // Dynamic fills rewrite innerHTML / flip disabled — rebuild to match.
    try {
      var mo = new MutationObserver(function () { syncButton(); if (isOpen()) buildPanel(); });
      mo.observe(select, { childList: true, attributes: true, attributeFilter: ['disabled'] });
    } catch (e) {}

    syncButton();
    return inst;
  }

  function enhanceAll(scope) {
    var root = scope || document;
    var nodes = root.querySelectorAll ? root.querySelectorAll('select[data-al-dropdown]') : [];
    Array.prototype.forEach.call(nodes, enhance);
  }

  global.AssemblyLabDropdown = { enhance: enhance, enhanceAll: enhanceAll };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { enhanceAll(document); });
    } else {
      enhanceAll(document);
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
