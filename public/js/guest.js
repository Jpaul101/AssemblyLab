/* ============================================================
   AssemblyLab guest.js — shared guest-mode UX
   Pairs with migration 028 (guest accounts) and
   supabase-config.js AssemblyLabAuth.continueAsGuest().

   Exposes window.AssemblyLabGuest:
     isGuest()            sync guest check (cached role / marker)
     isGuestSession()     async guest check (anonymous Supabase session)
     signInUrl(next)      login.html?reason=guest-mode&next=<page>
     gate(actionLabel)    "Sign in to <action>" modal ([Sign in] / [Not now])
     welcomeOnce()        one-time-per-session welcome modal
     startSession(opts)   entry point for "Continue as guest" buttons
     aiRemaining()        Promise<{quiz_left, lesson_left}> (guest_ai_remaining RPC)
     friendlyError(err)   maps GUEST_* / guest_daily_quota errors to plain text
     handleLimitError(err, feedbackFn)  friendly message + sign-in CTA for limits
   ============================================================ */
(function () {
  'use strict';

  var global = window;

  /* ---------- identity ---------- */

  function isGuest() {
    try {
      if (String(localStorage.getItem('userRole') || '').toLowerCase() === 'guest') return true;
    } catch (e) { /* storage unavailable */ }
    return false;
  }

  var cachedAnon = null; // tri-state: null = unknown, true/false = session answer
  function isGuestSession() {
    if (cachedAnon !== null) return Promise.resolve(cachedAnon);
    if (!global.supabase || !global.supabase.auth) return Promise.resolve(isGuest());
    return global.supabase.auth.getSession().then(function (result) {
      var session = result && result.data && result.data.session;
      cachedAnon = !!(session && session.user && session.user.is_anonymous);
      if (cachedAnon) {
        try { localStorage.setItem('userRole', 'guest'); } catch (e) { /* best effort */ }
      }
      return cachedAnon;
    }).catch(function () {
      return isGuest();
    });
  }

  /* ---------- sign-in URL ---------- */

  function currentPageForNext() {
    var path = String(global.location.pathname || '');
    var file = path.substring(path.lastIndexOf('/') + 1) || 'student-home.html';
    return file + String(global.location.search || '') + String(global.location.hash || '');
  }

  function signInUrl(next) {
    var target = next || currentPageForNext();
    return 'login.html?reason=guest-mode&next=' + encodeURIComponent(target);
  }

  /* ---------- modal plumbing (mirrors the #confirmModal pattern) ---------- */

  var modalCssInjected = false;
  function ensureModalCss() {
    if (modalCssInjected) return;
    modalCssInjected = true;
    var style = document.createElement('style');
    style.textContent = [
      '#alGuestModal{position:fixed;inset:0;z-index:15000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(15,23,42,.55);font-family:inherit;}',
      '#alGuestModal[hidden]{display:none;}',
      '#alGuestModal .al-guest-box{background:#fff;color:#0f172a;border-radius:16px;max-width:420px;width:100%;padding:26px 24px 22px;box-shadow:0 24px 60px -18px rgba(2,6,23,.5);}',
      '#alGuestModal .al-guest-title{margin:0 0 8px;font-size:19px;font-weight:800;}',
      '#alGuestModal .al-guest-body{margin:0;font-size:13.5px;line-height:1.65;color:#334155;}',
      '#alGuestModal .al-guest-body ul{margin:8px 0 0;padding-left:20px;}',
      '#alGuestModal .al-guest-body li{margin:3px 0;}',
      '#alGuestModal .al-guest-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:20px;}',
      '#alGuestModal .al-guest-actions button{font:inherit;font-weight:700;border-radius:10px;padding:9px 16px;cursor:pointer;}',
      '#alGuestModal .al-guest-ghost{background:transparent;border:1px solid #cbd5e1;color:#334155;}',
      '#alGuestModal .al-guest-solid{background:#1d4ed8;border:1px solid #1d4ed8;color:#fff;}',
      '.dark-mode #alGuestModal .al-guest-box{background:#0f172a;color:#e2e8f0;}',
      '.dark-mode #alGuestModal .al-guest-body{color:#94a3b8;}',
      '.dark-mode #alGuestModal .al-guest-ghost{border-color:#334155;color:#cbd5e1;}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function focusables(root) {
    return Array.prototype.slice.call(root.querySelectorAll('button, [href], input, select, textarea')).filter(function (el) {
      return !el.disabled && el.offsetParent !== null;
    });
  }

  var openModal = null;

  function showGuestModal(config) {
    if (openModal) closeGuestModal();
    ensureModalCss();

    var overlay = document.createElement('div');
    overlay.id = 'alGuestModal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'alGuestModalTitle');
    overlay.innerHTML =
      '<div class="al-guest-box" role="document">' +
      '  <h3 class="al-guest-title" id="alGuestModalTitle"></h3>' +
      '  <div class="al-guest-body"></div>' +
      '  <div class="al-guest-actions">' +
      '    <button type="button" class="al-guest-ghost"></button>' +
      '    <button type="button" class="al-guest-solid"></button>' +
      '  </div>' +
      '</div>';

    overlay.querySelector('.al-guest-title').textContent = config.title || 'Guest mode';
    var body = overlay.querySelector('.al-guest-body');
    if (typeof config.bodyHtml === 'string') body.innerHTML = config.bodyHtml;
    else body.textContent = config.body || '';

    var ghost = overlay.querySelector('.al-guest-ghost');
    var solid = overlay.querySelector('.al-guest-solid');
    ghost.textContent = config.dismissText || 'Not now';
    solid.textContent = config.confirmText || 'Sign in';

    var lastFocused = document.activeElement;
    var done = false;

    function close() {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      openModal = null;
      if (lastFocused && typeof lastFocused.focus === 'function') {
        try { lastFocused.focus(); } catch (e) { /* element may be gone */ }
      }
    }

    function onKey(event) {
      if (event.key === 'Escape' || event.key === 'Esc') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === 'Tab') {
        var items = focusables(overlay);
        if (!items.length) return;
        var first = items[0];
        var last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    ghost.addEventListener('click', function () {
      close();
      if (typeof config.onDismiss === 'function') config.onDismiss();
    });
    solid.addEventListener('click', function () {
      var keep = typeof config.onConfirm === 'function' ? config.onConfirm() : false;
      if (!keep) close();
    });
    overlay.addEventListener('mousedown', function (event) {
      if (event.target === overlay) {
        close();
        if (typeof config.onDismiss === 'function') config.onDismiss();
      }
    });
    document.addEventListener('keydown', onKey, true);

    document.body.appendChild(overlay);
    openModal = { close: close };
    window.setTimeout(function () { try { ghost.focus(); } catch (e) { /* focus is best-effort */ } }, 30);
    return { close: close };
  }

  /* ---------- gate: "Sign in to <action>" ---------- */

  function gate(actionLabel) {
    var action = String(actionLabel || 'continue').trim();
    return showGuestModal({
      title: 'Sign in to ' + action,
      body: 'You are in guest mode. Sign in with your AssemblyLab account to ' + action + ' — everything you created as a guest stays on this device\u2019s guest session.',
      confirmText: 'Sign in',
      dismissText: 'Not now',
      onConfirm: function () {
        global.location.href = signInUrl();
        return true; // keep the modal open while the page navigates away
      }
    });
  }

  /* ---------- welcome modal (once per session) ---------- */

  function welcomeOnce() {
    var flag = 'al_guest_welcome_pending';
    try {
      if (sessionStorage.getItem(flag) !== '1') return;
      sessionStorage.removeItem(flag);
    } catch (e) { /* storage unavailable — skip rather than nag every load */ return; }

    showGuestModal({
      title: 'Welcome to guest mode',
      bodyHtml: 'Explore AssemblyLab with a temporary account:<ul>' +
        '<li>Create <b>1 lesson</b> with the lesson builder</li>' +
        '<li>Draft <b>1 AI quiz</b> and <b>1 AI lesson</b> per day</li>' +
        '<li>Keep <b>1 private class</b> as your sandbox</li>' +
        '<li>Use the <b>8086 emulator</b> freely</li>' +
        '</ul>Sign in any time to keep your work on a real account.',
      confirmText: 'Sign in',
      dismissText: 'Start exploring'
    });
  }

  /* ---------- entry point for "Continue as guest" buttons ---------- */

  function reportStartError(message) {
    if (typeof global.showAuthAlert === 'function') {
      global.showAuthAlert('Guest mode unavailable', message);
      return;
    }
    try { global.alert(message); } catch (e) { /* alert blocked */ }
  }

  /* js/auth.js exposes the login page's Turnstile widget helpers; pages without
     that widget (or without Supabase CAPTCHA protection) behave as before. */
  function captchaHelper() {
    var api = global.alLoginCaptcha;
    return api && typeof api.wait === 'function' ? api : null;
  }

  function startSession(options) {
    var settings = options || {};
    var busy = settings.busyElement || null;
    if (!global.AssemblyLabAuth || typeof global.AssemblyLabAuth.continueAsGuest !== 'function') {
      reportStartError('Guest mode is unavailable on this page.');
      return Promise.resolve(false);
    }
    var previousLabel = null;
    if (busy) {
      previousLabel = busy.textContent;
      busy.disabled = true;
      busy.textContent = 'Setting up guest mode...';
    }
    /* Supabase's CAPTCHA protection gates anonymous sign-in too: reuse the
       page's Turnstile widget (js/auth.js) when it is present. */
    var captcha = captchaHelper();
    return (captcha ? captcha.wait() : Promise.resolve(''))
      .then(function (token) {
        if (captcha && !token) {
          try { captcha.reset(); } catch (e) { /* widget already gone */ }
          reportStartError('Please complete the verification challenge, then try again.');
          return false;
        }
        return global.AssemblyLabAuth
          .continueAsGuest({ redirectTo: settings.redirectTo || 'student-home.html', captchaToken: token || '' })
          .then(function () { return true; });
      })
      .catch(function (error) {
        var message = String((error && error.message) || 'Guest sign-in failed.');
        /* Supabase surfaces disabled anonymous sign-ins as "Anonymous sign-ins are
           disabled". Match that exact wording: a looser /anonymous/i test also
           catches unrelated TypeErrors like "signInAnonymously is not a function"
           (an outdated supabase-js build) and blames a setting that is fine. */
        if (/anonymous sign-?ins are disabled/i.test(message)) {
          message = 'Guest access is not enabled on this AssemblyLab deployment. Ask your administrator, or sign in with your account.';
        } else if (typeof message === 'string' && /is not a function/i.test(message)) {
          message = 'Guest mode needs a newer Supabase library build. Reload the page to pick up the update, then try again.';
        } else if (captcha && /captcha/i.test(message)) {
          message = 'Verification failed. Please complete the verification challenge and try again.';
          try { captcha.reset(); } catch (e) { /* widget already gone */ }
        } else if (/captcha/i.test(message)) {
          /* This page has no challenge widget (the landing page), and Supabase's
             CAPTCHA protection is on, so a tokenless anonymous sign-in can never
             succeed here: hand the visitor to the sign-in page, which has one. */
          try { global.location.href = signInUrl(); return false; } catch (redirectError) { /* fall through */ }
        }
        reportStartError(message);
        return false;
      })
      .finally(function () {
        if (busy) {
          busy.disabled = false;
          busy.textContent = previousLabel || 'Continue as guest';
        }
      });
  }

  /* ---------- AI quota helper ---------- */

  function aiRemaining() {
    if (!global.supabase || !global.supabase.rpc) return Promise.resolve(null);
    return global.supabase.rpc('guest_ai_remaining').then(function (result) {
      var data = result && result.data;
      if (!data) return null;
      return {
        quiz_left: Number(data.quiz_left || 0),
        lesson_left: Number(data.lesson_left || 0)
      };
    }).catch(function () {
      return null; // migration missing or not a guest — hints fall back to static text
    });
  }

  /* ---------- error mapping ---------- */

  function friendlyError(error) {
    var text = String((error && error.message) || error || '');
    var code = String((error && error.code) || '');
    if (code === 'guest_daily_quota' || /guest_daily_quota/i.test(text)) {
      return 'You have used your daily guest AI generation. Sign in with a real account to keep drafting.';
    }
    if (/GUEST_LESSON_LIMIT/.test(text)) {
      return 'Guests can create one lesson. Sign in with a real account to create more.';
    }
    if (/GUESTS_CANNOT_JOIN/.test(text)) {
      return 'Guests cannot join classes. Sign in with a real account to join.';
    }
    if (/CLASS_PRIVATE/.test(text)) {
      return 'This class is a guest sandbox \u2014 students cannot join it.';
    }
    return '';
  }

  function handleLimitError(error, feedbackFn) {
    var friendly = friendlyError(error);
    if (!friendly || !isGuest()) return false;
    if (typeof feedbackFn === 'function') {
      try { feedbackFn(friendly, true); } catch (e) { /* feedback is best-effort */ }
    }
    gate(friendly.indexOf('lesson') !== -1 && friendly.indexOf('daily') === -1
      ? 'create more lessons'
      : 'keep drafting with AI');
    return true;
  }

  /* ---------- auto-init ---------- */

  function bindContinueButtons() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-guest-continue]'), function (el) {
      if (el.getAttribute('data-guest-bound') === '1') return;
      el.setAttribute('data-guest-bound', '1');
      el.addEventListener('click', function (event) {
        event.preventDefault();
        startSession({ busyElement: el.matches('button') ? el : null });
      });
    });
  }

  function init() {
    bindContinueButtons();
    isGuestSession().then(function (guest) {
      if (!guest) return;
      welcomeOnce();
      bindContinueButtons(); // buttons may render after the session resolves
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.AssemblyLabGuest = {
    isGuest: isGuest,
    isGuestSession: isGuestSession,
    signInUrl: signInUrl,
    gate: gate,
    welcomeOnce: welcomeOnce,
    startSession: startSession,
    aiRemaining: aiRemaining,
    friendlyError: friendlyError,
    handleLimitError: handleLimitError
  };
})();
