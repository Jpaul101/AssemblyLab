/* ============================================================
   AssemblyLab landing page behaviour
   - theme bootstrap (same storage key/target as js/dashboard.js)
   - mobile nav drawer (mirrors js/shared-sidebar.js:332-381)
   - sticky header state + active section highlighting
   - [data-reveal] scroll reveals (NOT .reveal, which is shared)
   - deterministic 8086 hero demo replay
   ============================================================ */
(function () {
  'use strict';

  var MOBILE_BP = 768;
  var reduceMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  /* ---------- theme: match the dashboards (body class, default light) ---------- */
  function isDarkStored() {
    try { return localStorage.getItem('dashboardTheme') === 'dark'; } catch (e) { return false; }
  }

  function syncThemeButtons(dark) {
    Array.prototype.forEach.call(
      document.querySelectorAll('.theme-toggle'),
      function (btn) {
        btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
        btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
        btn.setAttribute('title', dark ? 'Switch to light mode' : 'Switch to dark mode');
      }
    );
  }

  function applyTheme() {
    var dark = isDarkStored();
    document.documentElement.classList.toggle('dark-mode', dark);
    syncThemeButtons(dark);
    return dark;
  }

  var themingTimer = null;

  /* Briefly enable the CSS cross-fade (body.is-theming) so the flip
     animates like the admin dashboard instead of snapping. Skipped on
     initial load — only for user-initiated or cross-tab switches. */
  function paintTheme(dark, animate) {
    if (animate && !reduceMotion.matches) {
      document.body.classList.add('is-theming');
      if (themingTimer) window.clearTimeout(themingTimer);
      themingTimer = window.setTimeout(function () {
        document.body.classList.remove('is-theming');
        themingTimer = null;
      }, 400);
    }
    document.documentElement.classList.toggle('dark-mode', dark);
    syncThemeButtons(dark);
  }

  function setTheme(dark) {
    try { localStorage.setItem('dashboardTheme', dark ? 'dark' : 'light'); } catch (e) {}
    paintTheme(dark, true);
  }

  function initThemeToggle() {
    Array.prototype.forEach.call(
      document.querySelectorAll('.theme-toggle'),
      function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          setTheme(!document.documentElement.classList.contains('dark-mode'));
        });
      }
    );
    // A dashboard tab changing the theme carries over live (animated).
    window.addEventListener('storage', function (e) {
      if (e && e.key === 'dashboardTheme') paintTheme(e.newValue === 'dark', true);
    });
  }

  /* ---------- mobile drawer ---------- */
  function initNav() {
    var header = document.getElementById('siteHeader');
    var toggle = document.getElementById('navToggle');
    var icon = document.getElementById('navToggleIcon');
    var menu = document.getElementById('mobileMenu');
    var backdrop = document.getElementById('navBackdrop');
    if (!toggle || !menu || !backdrop) return;

    var BARS = '<path d="M3 6h18M3 12h18M3 18h18"></path>';
    var CLOSE = '<path d="M6 6l12 12M18 6 6 18"></path>';

    function setMenuState(open) {
      document.body.classList.toggle('landing-nav-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      if (icon) icon.innerHTML = open ? CLOSE : BARS;
      if (open) {
        var first = menu.querySelector('a');
        if (first) first.focus();
      }
    }

    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      setMenuState(!document.body.classList.contains('landing-nav-open'));
    });

    backdrop.addEventListener('click', function () { setMenuState(false); });

    document.addEventListener('keydown', function (e) {
      if ((e.key === 'Escape' || e.key === 'Esc') &&
          document.body.classList.contains('landing-nav-open')) {
        setMenuState(false);
        toggle.focus();
      }
    });

    // Tapping a link should reveal the target, not leave the drawer over it.
    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) setMenuState(false);
    });

    // Growing past the breakpoint must drop the drawer state.
    window.addEventListener('resize', function () {
      if (window.innerWidth > MOBILE_BP) setMenuState(false);
    });

    // Sticky header gets its border/shadow only once scrolled.
    if (header) {
      var ticking = false;
      var onScroll = function () {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(function () {
          header.classList.toggle('is-scrolled', window.scrollY > 8);
          ticking = false;
        });
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
  }

  /* ---------- scroll reveals (bidirectional) ---------- */
  function initReveals() {
    var nodes = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
    if (!nodes.length) return;

    // Stagger: explicit data-reveal-delay wins, otherwise index within a
    // [data-reveal-group], capped so long groups never feel sluggish.
    document.querySelectorAll('[data-reveal-group]').forEach(function (group) {
      var items = group.querySelectorAll('[data-reveal]');
      Array.prototype.forEach.call(items, function (item, i) {
        if (!item.hasAttribute('data-reveal-delay')) {
          item.style.setProperty('--reveal-delay', Math.min(i * 90, 360) + 'ms');
        }
      });
    });
    nodes.forEach(function (node) {
      var d = node.getAttribute('data-reveal-delay');
      if (d) node.style.setProperty('--reveal-delay', parseInt(d, 10) + 'ms');
    });

    if (reduceMotion.matches || !('IntersectionObserver' in window)) {
      nodes.forEach(function (n) { n.classList.add('is-in'); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var el = entry.target;
        if (entry.isIntersecting) {
          el.classList.remove('is-out');
          el.classList.add('is-in');
        } else {
          // When scrolling back up past an element, remove is-in to trigger reverse.
          // Add is-out so reverse transition skips the stagger delay.
          el.classList.add('is-out');
          el.classList.remove('is-in');
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });

    nodes.forEach(function (node) {
      io.observe(node);
    });
  }

  /* ---------- active nav link ---------- */
  function initActiveNav() {
    if (!('IntersectionObserver' in window)) return;
    var links = document.querySelectorAll('.nav-desktop a[href^="#"]');
    if (!links.length) return;

    var byId = {};
    var order = [];
    Array.prototype.forEach.call(links, function (a) {
      var id = a.getAttribute('href').slice(1);
      byId[id] = a;
    });

    // Ratio thresholds don't work here: #about is taller than the viewport, so
    // its visible fraction never reaches a high threshold and the link would
    // never light up. Instead watch a thin band across the middle of the screen
    // and mark whichever section is crossing it (topmost wins on overlap).
    var crossing = {};
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        crossing[entry.target.id] = entry.isIntersecting;
      });
      var current = null;
      for (var i = 0; i < order.length; i++) {
        if (crossing[order[i]]) { current = order[i]; break; }
      }
      Array.prototype.forEach.call(links, function (a) { a.removeAttribute('aria-current'); });
      if (current && byId[current]) byId[current].setAttribute('aria-current', 'true');
    }, { threshold: 0, rootMargin: '-45% 0px -45% 0px' });

    Object.keys(byId).forEach(function (id) {
      var section = document.getElementById(id);
      if (section) { order.push(id); io.observe(section); }
    });
    // Document order, so overlapping sections resolve to the upper one.
    order.sort(function (a, b) {
      var na = document.getElementById(a), nb = document.getElementById(b);
      return na.compareDocumentPosition(nb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }

  /* ---------- hero demo ----------
     Replay of the "Basic Arithmetic" sample program that ships in
     js/8086-emulator.js. Every value below is the real result of the
     instruction on that line, in the emulator's own 0000h formatting. */
  var STEPS = [
    { ip: '0100h', regs: { AX: '000Ah' } },
    { ip: '0103h', regs: { BX: '0005h' } },
    { ip: '0106h', regs: { AX: '000Fh' }, flags: { ZF: 0, CF: 0, SF: 0, OF: 0 } },
    { ip: '0108h', regs: { CX: '000Fh' } },
    { ip: '010Ah', regs: { CX: '000Ch' } },
    { ip: '010Dh', flags: { ZF: 0, CF: 0, SF: 0, OF: 0 } },
    { ip: '010Fh', halt: true }
  ];

  function initDemo() {
    var demo = document.getElementById('heroDemo');
    if (!demo) return;

    var lines = demo.querySelectorAll('.demo-code .line');
    var ipOut = document.getElementById('demoIp');
    var statusOut = document.getElementById('demoStatus');
    var timer = null;
    var index = 0;
    var visible = !document.hidden;
    var onScreen = true;

    function regEl(name) { return document.getElementById('reg-' + name); }

    function setReg(name, value, flash) {
      var row = regEl(name);
      if (!row) return;
      var out = row.querySelector('.rv');
      var sub = row.querySelector('.rs');
      if (out) out.textContent = value;
      if (sub) {
        var hex = value.replace(/h$/i, '').toUpperCase();
        var high = name.charAt(0) + 'H=' + hex.slice(0, 2);
        var low = name.charAt(0) + 'L=' + hex.slice(2, 4);
        sub.textContent = high + ' ' + low;
      }
      if (flash) {
        row.classList.remove('flash');
        // Force a reflow so the keyframe restarts on repeat writes.
        void row.offsetWidth;
        row.classList.add('flash');
      }
    }

    function setFlag(name, value) {
      var box = document.getElementById('flag-' + name);
      if (!box) return;
      var out = box.querySelector('.fv');
      if (out) out.textContent = String(value);
      box.classList.toggle('on', value === 1);
    }

    function reset() {
      ['AX', 'BX', 'CX', 'DX'].forEach(function (r) { setReg(r, '0000h', false); });
      ['ZF', 'CF', 'SF', 'OF'].forEach(function (f) { setFlag(f, 0); });
      Array.prototype.forEach.call(lines, function (l) {
        l.classList.remove('is-active', 'is-done');
      });
      if (ipOut) ipOut.textContent = 'IP: 0100h';
      if (statusOut) statusOut.innerHTML = 'stepping&hellip;';
      index = 0;
    }

    function renderStep(i, animate) {
      var step = STEPS[i];
      if (!step) return;

      Array.prototype.forEach.call(lines, function (line, li) {
        line.classList.toggle('is-active', li === i);
        line.classList.toggle('is-done', li < i);
      });

      if (step.regs) {
        Object.keys(step.regs).forEach(function (r) { setReg(r, step.regs[r], animate); });
      }
      if (step.flags) {
        Object.keys(step.flags).forEach(function (f) { setFlag(f, step.flags[f]); });
      }
      if (ipOut) ipOut.textContent = 'IP: ' + step.ip;
      if (statusOut) {
        statusOut.innerHTML = step.halt ? 'halted: <b>7 steps</b>' : 'stepping&hellip;';
      }
    }

    function renderFinalState() {
      reset();
      for (var i = 0; i < STEPS.length; i++) renderStep(i, false);
    }

    function tick() {
      renderStep(index, true);
      var last = index === STEPS.length - 1;
      index = last ? 0 : index + 1;
      timer = window.setTimeout(function () {
        if (last) reset();
        tick();
      }, last ? 2200 : 900);
    }

    function start() {
      if (timer || reduceMotion.matches) return;
      timer = window.setTimeout(tick, 450);
    }

    function stop() {
      if (!timer) return;
      window.clearTimeout(timer);
      timer = null;
    }

    function sync() {
      if (visible && onScreen) start();
      else stop();
    }

    if (reduceMotion.matches) {
      renderFinalState();
      return;
    }

    document.addEventListener('visibilitychange', function () {
      visible = !document.hidden;
      sync();
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        onScreen = entries[0].isIntersecting;
        sync();
      }, { threshold: 0.2 }).observe(demo);
    }

    if (reduceMotion.addEventListener) {
      reduceMotion.addEventListener('change', function () {
        if (reduceMotion.matches) { stop(); renderFinalState(); }
        else sync();
      });
    }

    sync();
  }

  /* ---------- 3D card tilt ---------- */
  function initCardTilt() {
    if (reduceMotion.matches) return;
    var cards = document.querySelectorAll('.feature');
    cards.forEach(function (card) {
      card.addEventListener('mousemove', function (e) {
        var rect = card.getBoundingClientRect();
        var x = e.clientX - rect.left;
        var y = e.clientY - rect.top;
        var cx = rect.width / 2;
        var cy = rect.height / 2;
        var rotateX = ((y - cy) / cy) * -8;
        var rotateY = ((x - cx) / cx) * 8;
        card.style.transition = 'none';
        card.style.transform = 'perspective(800px) rotateX(' + rotateX + 'deg) rotateY(' + rotateY + 'deg) scale3d(1.02, 1.02, 1.02)';
      });
      card.addEventListener('mouseleave', function () {
        card.style.transition = 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)';
        card.style.transform = 'perspective(800px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
      });
    });
  }

  /* ---------- magnetic buttons ---------- */
  function initMagneticButtons() {
    if (reduceMotion.matches) return;
    var btns = document.querySelectorAll('.hero-actions .btn, .cta-buttons .btn');
    btns.forEach(function (btn) {
      btn.classList.add('is-magnetic');
      btn.addEventListener('mousemove', function (e) {
        var rect = btn.getBoundingClientRect();
        var x = e.clientX - rect.left - rect.width / 2;
        var y = e.clientY - rect.top - rect.height / 2;
        btn.style.transform = 'translate(' + (x * 0.3) + 'px, ' + (y * 0.3) + 'px)';
      });
      btn.addEventListener('mouseleave', function () {
        btn.style.transform = 'translate(0px, 0px)';
      });
    });
  }

  /* ---------- demo 3D tilt ---------- */
  function initDemoTilt() {
    if (reduceMotion.matches) return;
    var demo = document.getElementById('heroDemo');
    if (!demo) return;
    demo.addEventListener('mousemove', function (e) {
      var rect = demo.getBoundingClientRect();
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      var cx = rect.width / 2;
      var cy = rect.height / 2;
      var rotateX = ((y - cy) / cy) * -5;
      var rotateY = ((x - cx) / cx) * 5;
      demo.style.transition = 'none';
      demo.style.transform = 'perspective(800px) rotateX(' + rotateX + 'deg) rotateY(' + rotateY + 'deg) scale3d(1.01, 1.01, 1.01)';
    });
    demo.addEventListener('mouseleave', function () {
      demo.style.transition = 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)';
      demo.style.transform = 'perspective(800px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
    });
  }

  function init() {
    applyTheme();
    initThemeToggle();
    initNav();
    initReveals();
    initActiveNav();
    initDemo();
    initCardTilt();
    initMagneticButtons();
    initDemoTilt();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
