/* AssemblyLab emulator first-run guided tour.
 * Auto-starts once (localStorage `emulatorTourSeenV1`); replay anytime via
 * the header ? button, which calls window.startEmulatorTour(true).
 * Dependency-free: dim layer + spotlight cutout + step card. Skips targets
 * that are hidden (mobile views, collapsed rails) instead of breaking.
 */
(function () {
  'use strict';

  var SEEN_KEY = 'emulatorTourSeenV1';
  var PAD = 8; // breathing room around the spotlight box

  var STEPS = [
    {
      kicker: 'Welcome',
      title: 'Learn 8086 by stepping through it',
      body: 'This emulator runs real 8086 assembly in your browser. The loop is simple: <strong>write code, step one instruction, watch the machine change.</strong> This quick tour shows where everything lives.',
      nextLabel: 'Take the tour'
    },
    {
      target: '#asm-editor',
      kicker: 'Step 1 of 7 &middot; Editor',
      title: 'Write your program here',
      body: 'A sample program is already loaded. Edit freely &mdash; mistakes are flagged inline with plain explanations, and nothing runs until you say so.'
    },
    {
      target: '#btn-step',
      kicker: 'Step 2 of 7 &middot; Execute',
      title: 'Step one instruction at a time',
      body: 'Press <kbd>Step</kbd> (or <kbd>F10</kbd>) to run a single instruction. <strong>Run</strong> executes everything, <strong>Back</strong> rewinds one step.'
    },
    {
      target: '#panel-cpu',
      kicker: 'Step 3 of 7 &middot; CPU state',
      title: 'Watch registers, flags and memory',
      body: 'Every step updates this panel live &mdash; changed values flash so you can see exactly what each instruction did.'
    },
    {
      target: '#tab-steps',
      kicker: 'Step 4 of 7 &middot; Steps feed',
      title: 'Read what just happened',
      body: 'Each executed instruction lands here with a plain-English explanation. Stuck on one? Its explain button asks the AI Tutor for you.'
    },
    {
      target: '#terminal',
      kicker: 'Step 5 of 7 &middot; Output',
      title: 'See your program\u2019s output here',
      body: 'Anything your program prints appears in this console, with a <strong>VGA text screen</strong> for graphics programs and a <strong>Log</strong> tab for the full execution trace.'
    },
    {
      target: '#side-tab-tutor',
      kicker: 'Step 6 of 7 &middot; AI Tutor',
      title: 'Ask the AI Tutor anything',
      body: 'This tab opens a tutor that sees your code and your latest run. Ask why a flag changed, what an instruction does, or how to fix an error.'
    },
    {
      target: '#toggle-examples',
      kicker: 'Step 7 of 7 &middot; Learn more',
      title: 'Learn from sample programs',
      body: 'This button opens runnable examples from basic arithmetic to loops and stack operations &mdash; the fastest way to pick up new instructions.',
      nextLabel: 'Start coding'
    }
  ];

  var idx = -1;
  var dimEl = null, spotEl = null, cardEl = null;
  var onKey = null, onResize = null;

  function seen() {
    try { return !!localStorage.getItem(SEEN_KEY); } catch (e) { return true; }
  }
  function markSeen() {
    try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) {}
  }

  function isVisible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    try {
      var cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    } catch (e) {}
    return true;
  }

  function targetFor(step) {
    if (!step.target) return null;
    var el = null;
    try { el = document.querySelector(step.target); } catch (e) {}
    return isVisible(el) ? el : null;
  }

  function buildDom() {
    if (cardEl) return;
    dimEl = document.createElement('div');
    dimEl.className = 'tour-dim';
    dimEl.setAttribute('aria-hidden', 'true');

    spotEl = document.createElement('div');
    spotEl.className = 'tour-spot';
    spotEl.setAttribute('aria-hidden', 'true');

    cardEl = document.createElement('div');
    cardEl.className = 'tour-card';
    cardEl.setAttribute('role', 'dialog');
    cardEl.setAttribute('aria-modal', 'true');
    cardEl.setAttribute('aria-labelledby', 'tourTitle');
    cardEl.innerHTML =
      '<p class="tour-kicker" id="tourKicker"></p>' +
      '<h2 class="tour-title" id="tourTitle"></h2>' +
      '<p class="tour-body" id="tourBody"></p>' +
      '<div class="tour-foot">' +
        '<span class="tour-count" id="tourCount" aria-hidden="true"></span>' +
        '<span class="spacer"></span>' +
        '<button type="button" class="tour-skip" id="tourSkip">Skip</button>' +
        '<button type="button" class="btn" id="tourBack">Back</button>' +
        '<button type="button" class="btn primary" id="tourNext">Next</button>' +
      '</div>';

    document.body.appendChild(dimEl);
    document.body.appendChild(spotEl);
    document.body.appendChild(cardEl);

    document.getElementById('tourSkip').addEventListener('click', function () { finish(false); });
    document.getElementById('tourBack').addEventListener('click', function () { go(idx - 1); });
    document.getElementById('tourNext').addEventListener('click', function () { go(idx + 1); });
  }

  function place(target) {
    var vw = window.innerWidth, vh = window.innerHeight;
    if (!target) {
      dimEl.style.display = 'block';
      spotEl.style.display = 'none';
      cardEl.style.left = Math.max(12, (vw - Math.min(340, vw - 24)) / 2) + 'px';
      cardEl.style.top = Math.max(12, vh * 0.22) + 'px';
      return;
    }
    var r = target.getBoundingClientRect();
    spotEl.style.display = 'block';
    spotEl.style.left = Math.max(4, r.left - PAD) + 'px';
    spotEl.style.top = Math.max(4, r.top - PAD) + 'px';
    spotEl.style.width = (r.width + PAD * 2) + 'px';
    spotEl.style.height = (r.height + PAD * 2) + 'px';
    dimEl.style.display = 'none'; // spot carries its own dim ring

    var cw = Math.min(340, vw - 24);
    var ch = cardEl.offsetHeight || 220;
    var left = Math.min(Math.max(12, r.left), vw - cw - 12);
    var below = r.bottom + PAD + 12;
    var above = r.top - PAD - 12 - ch;
    cardEl.style.left = left + 'px';
    cardEl.style.top = (below + ch <= vh - 12 ? below : (above >= 12 ? above : Math.max(12, vh - ch - 12))) + 'px';
  }

  function render() {
    var step = STEPS[idx];
    var target = targetFor(step);
    document.getElementById('tourKicker').innerHTML = step.kicker;
    document.getElementById('tourTitle').textContent = step.title;
    document.getElementById('tourBody').innerHTML = step.body;
    document.getElementById('tourNext').textContent = step.nextLabel || (idx === lastVisibleIndex() ? 'Done' : 'Next');
    document.getElementById('tourBack').style.display = idx === 0 ? 'none' : '';
    document.getElementById('tourSkip').textContent = idx === lastVisibleIndex() ? 'Close' : 'Skip';
    // live count over visible steps only
    document.getElementById('tourCount').textContent = (visiblePosition(idx) + 1) + ' of ' + visibleCount();
    place(target);
    try {
      var nextBtn = document.getElementById('tourNext');
      if (nextBtn) nextBtn.focus({ preventScroll: true });
    } catch (e) {}
  }

  function visibleIndexes() {
    var out = [];
    for (var i = 0; i < STEPS.length; i++) {
      if (!STEPS[i].target || targetFor(STEPS[i])) out.push(i);
    }
    return out;
  }
  function visibleCount() { return visibleIndexes().length; }
  function visiblePosition(i) { return visibleIndexes().indexOf(i); }
  function lastVisibleIndex() {
    var v = visibleIndexes();
    return v.length ? v[v.length - 1] : STEPS.length - 1;
  }

  function go(n) {
    // walk to the next index whose target is visible (or has no target)
    var dir = n >= idx ? 1 : -1;
    var i = n;
    while (i >= 0 && i < STEPS.length) {
      if (!STEPS[i].target || targetFor(STEPS[i])) break;
      i += dir;
    }
    if (i < 0) i = 0;
    if (i >= STEPS.length) { finish(true); return; }
    idx = i;
    render();
  }

  function finish(completed) {
    markSeen(); // first-run only ever auto-shows once; replay stays manual
    teardown();
    if (completed) {
      try {
        var ed = document.getElementById('asm-editor');
        if (ed && ed.scrollIntoView) ed.scrollIntoView({ block: 'nearest' });
      } catch (e) {}
    }
  }

  function teardown() {
    idx = -1;
    if (onKey) { try { document.removeEventListener('keydown', onKey, true); } catch (e) {} onKey = null; }
    if (onResize) { try { window.removeEventListener('resize', onResize); } catch (e) {} onResize = null; }
    [dimEl, spotEl, cardEl].forEach(function (el) {
      if (el && el.parentNode) { try { el.parentNode.removeChild(el); } catch (e) {} }
    });
    dimEl = spotEl = cardEl = null;
  }

  function start(manual) {
    if (idx !== -1) return; // already running
    if (!manual && seen()) return;
    buildDom();
    idx = -1;
    onKey = function (e) {
      if (!cardEl) return;
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(idx + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(idx - 1); }
      else if (e.key === 'Tab') {
        // keep focus inside the card while touring
        try {
          var f = cardEl.querySelectorAll('button');
          if (!f.length) return;
          var first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        } catch (err) {}
      }
    };
    onResize = function () { if (idx !== -1 && cardEl) render(); };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    go(0);
  }

  window.startEmulatorTour = start;

  // First-run auto-start (short delay so layout/fonts settle).
  // If the emulator JS hasn't painted yet or reduced motion is on, the
  // tour still works — it only reads geometry at step time.
  function autoStart() {
    if (seen()) return;
    window.setTimeout(function () {
      try { start(false); } catch (e) {}
    }, 900);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoStart);
  } else {
    autoStart();
  }
})();
