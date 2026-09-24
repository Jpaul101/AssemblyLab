// Profile sub-page controller. Reuses the shared profile data layer in
// js/shared-profile.js (syncProfileUI, saveProfileChanges, photo + teacher
// request flows) but renders it as a full-screen page instead of a modal.
(function () {
  var RETURN_ALLOWLIST = [
    'student-home.html', 'professor-dashboard.html',
    'emulator.html', 'studentLesson.html', 'studentQuiz.html',
    'teacherLesson.html', 'teacherQuiz.html', 'my-class.html',
    'professor-sections.html', 'class-detail.html', 'pastResults.html'
  ];

  function getReturnTarget() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var ret = (params.get('return') || params.get('from') || '').trim();
      if (!ret) return '';
      if (/^https?:\/\//i.test(ret) || ret.indexOf('//') === 0) return '';
      var file = ret.split('?')[0].split('#')[0].split('/').pop();
      if (RETURN_ALLOWLIST.indexOf(file) !== -1) return file;
    } catch (e) {}
    return '';
  }

  function defaultHome() {
    var role = '';
    try { role = String(localStorage.getItem('userRole') || '').toLowerCase(); } catch (e) {}
    if (role === 'professor' || role === 'teacher') return 'professor-dashboard.html';
    return 'student-home.html';
  }

  function showError(msg) {
    var el = document.getElementById('profilePageError');
    if (!el) return;
    el.textContent = msg;
    el.style.display = '';
  }

  function setStatus(msg) {
    var el = document.getElementById("profilePageStatus");
    if (el) el.textContent = msg || "";
  }

  function showProfileToast(msg, kind) {
    var region = document.getElementById("profileToastRegion");
    if (!region) { setStatus(msg); return; }
    var toast = document.createElement("div");
    toast.className = "profile-toast profile-toast--" + (kind || "info");
    toast.setAttribute("role", "status");
    var icon = kind === "success" ? "fa-solid fa-circle-check"
      : kind === "error" ? "fa-solid fa-circle-exclamation"
      : "fa-solid fa-circle-info";
    toast.innerHTML = '<i class="' + icon + '" aria-hidden="true"></i><span></span>';
    toast.querySelector("span").textContent = msg || "";
    region.appendChild(toast);
    setTimeout(function () {
      try { toast.classList.add("is-leaving"); } catch (e) {}
      setTimeout(function () { try { toast.remove(); } catch (e2) {} }, 260);
    }, 3500);
  }

  var profileNavigatingAway = false;
  var confirmOnConfirm = null;
  var confirmLastFocus = null;

  function openProfileConfirm(opts) {
    var modal = document.getElementById("profileConfirmModal");
    var titleEl = document.getElementById("profileConfirmTitle");
    var bodyEl = document.getElementById("profileConfirmBody");
    var okBtn = document.getElementById("profileConfirmOk");
    var cancelBtn = document.getElementById("profileConfirmCancel");
    if (!modal || !okBtn || !cancelBtn) return;
    confirmLastFocus = document.activeElement;
    if (titleEl) titleEl.textContent = opts.title || "Are you sure?";
    if (bodyEl) bodyEl.textContent = opts.body || "";
    okBtn.textContent = opts.confirmText || "Confirm";
    try { okBtn.classList.toggle("modal-confirm-danger", !!opts.danger); } catch (e) {}
    confirmOnConfirm = (typeof opts.onConfirm === "function") ? opts.onConfirm : null;
    modal.classList.remove("hidden");
    setTimeout(function () { try { cancelBtn.focus(); } catch (e) {} }, 30);
  }

  function closeProfileConfirm() {
    var modal = document.getElementById("profileConfirmModal");
    if (modal) modal.classList.add("hidden");
    confirmOnConfirm = null;
    if (confirmLastFocus && typeof confirmLastFocus.focus === "function") {
      try { confirmLastFocus.focus(); } catch (e) {}
    }
    confirmLastFocus = null;
  }

  function updateDirtyUi() {
    var dirty = false;
    try { dirty = (typeof isProfilePageDirty === "function") && isProfilePageDirty(); } catch (e) {}
    if (dirty) setStatus("Unsaved changes.");
    else {
      var el = document.getElementById("profilePageStatus");
      if (el && el.textContent === "Unsaved changes.") setStatus("");
    }
  }

  function waitForSharedProfile(done) {
    var tries = 0;
    (function poll() {
      if (typeof syncProfileUI === 'function' && typeof saveProfileChanges === 'function') { done(); return; }
      if (++tries > 100) { showError('Profile scripts failed to load. Please reload.'); return; }
      setTimeout(poll, 50);
    })();
  }

  /* ---- Photo lightbox --------------------------------------------------- */
  function initPhotoLightbox() {
    var avatar = document.getElementById('profileAvatar');
    var lightbox = document.getElementById('profilePhotoLightbox');
    var lightboxImg = document.getElementById('profilePhotoLightboxImg');
    var closeBtn = document.getElementById('profilePhotoLightboxClose');
    if (!avatar || !lightbox || !lightboxImg) return;

    function getPhotoSrc() {
      var bg = avatar.style.backgroundImage || '';
      var match = bg.match(/url\(["']?(.+?)["']?\)/);
      return match ? match[1] : '';
    }

    function openLightbox() {
      if (avatar.dataset.hasPhoto !== 'true') return;
      var src = getPhotoSrc();
      if (!src) return;
      lightboxImg.src = src;
      lightbox.classList.add('is-open');
      document.body.style.overflow = 'hidden';
      closeBtn.focus();
    }

    function closeLightbox() {
      lightbox.classList.remove('is-open');
      document.body.style.overflow = '';
      avatar.focus();
    }

    avatar.style.cursor = 'pointer';
    avatar.addEventListener('click', openLightbox);
    avatar.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLightbox(); }
    });
    closeBtn.addEventListener('click', closeLightbox);
    lightbox.addEventListener('click', function (e) {
      if (e.target === lightbox) closeLightbox();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && lightbox.classList.contains('is-open')) closeLightbox();
    });
  }

  /* ---- Tab switching ---------------------------------------------------- */
  function initTabs() {
    var tabs = document.querySelectorAll('.profile-tab');
    var panels = document.querySelectorAll('.profile-tab-panel');
    if (!tabs.length || !panels.length) return;

    function switchTab(target) {
      tabs.forEach(function (t) {
        var isActive = t.dataset.tab === target;
        t.classList.toggle('is-active', isActive);
        t.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      panels.forEach(function (p) {
        var id = p.id.replace('panel-', '');
        var isActive = id === target;
        p.classList.toggle('is-active', isActive);
        p.hidden = !isActive;
      });
      // Update URL hash without scrolling
      try { history.replaceState(null, '', '#' + target); } catch (e) {}
    }

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        switchTab(tab.dataset.tab);
      });
      // Keyboard nav: arrow keys between tabs
      tab.addEventListener('keydown', function (e) {
        var tabList = Array.from(tabs);
        var idx = tabList.indexOf(tab);
        var next = -1;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % tabList.length;
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + tabList.length) % tabList.length;
        if (next >= 0) { e.preventDefault(); tabList[next].focus(); tabList[next].click(); }
      });
    });

    // Deep-link from URL hash
    var hash = (window.location.hash || '').replace('#', '');
    if (hash && document.getElementById('panel-' + hash)) {
      switchTab(hash);
    }
  }

  /* ---- Show/hide Academic tab based on role ----------------------------- */
  function syncAcademicTab(role) {
    var normalizedRole = String(role || '').trim().toLowerCase();
    var showAcademic = normalizedRole !== 'professor' && normalizedRole !== 'teacher'
      && normalizedRole !== 'admin' && normalizedRole !== 'administrator';
    var tab = document.getElementById('tab-academic');
    if (tab) tab.style.display = showAcademic ? '' : 'none';
    // If academic tab is hidden but active, switch to profile
    if (!showAcademic) {
      var activeTab = document.querySelector('.profile-tab.is-active');
      if (activeTab && activeTab.dataset.tab === 'academic') {
        document.getElementById('tab-profile').click();
      }
    }
  }

  /* ---- Change password ---------------------------------------------------
     A signed-in user can replace their own password here. The password is
     changed through Supabase Auth; the first-sign-in flag (for accounts that
     still use an admin-issued temporary password) is cleared with the
     complete_password_setup() RPC, since the browser cannot write that column. */
  var passwordPolicy = {
    length: function (value) { return value.length >= 8; },
    upper: function (value) { return /[A-Z]/.test(value); },
    number: function (value) { return /\d/.test(value); },
    special: function (value) { return /[!@#$%^&*]/.test(value); }
  };

  function setPasswordStatus(msg, kind) {
    var el = document.getElementById('profilePasswordStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'profile-page-status' + (msg && kind ? ' is-' + kind : '');
  }

  function updatePasswordRequirements() {
    var password = document.getElementById('profileNewPassword');
    var confirmation = document.getElementById('profileConfirmPassword');
    var button = document.getElementById('profileChangePasswordBtn');
    if (!password || !confirmation || !button) return null;
    var value = password.value || '';
    var confirm = confirmation.value || '';
    var checks = {
      profileReqLength: passwordPolicy.length(value),
      profileReqUpper: passwordPolicy.upper(value),
      profileReqNumber: passwordPolicy.number(value),
      profileReqSpecial: passwordPolicy.special(value),
      profileReqMatch: Boolean(value) && value === confirm
    };
    Object.keys(checks).forEach(function (id) {
      var item = document.getElementById(id);
      if (item) item.className = checks[id] ? 'valid' : 'invalid';
    });
    button.disabled = !(checks.profileReqLength && checks.profileReqUpper && checks.profileReqNumber && checks.profileReqSpecial && checks.profileReqMatch);
    return checks;
  }

  async function clearPasswordFlag() {
    try {
      var result = await window.supabase.rpc('complete_password_setup');
      if (result && result.error) console.warn('Password flag not cleared:', result.error.message || result.error);
    } catch (error) {
      console.warn('Password flag not cleared:', error);
    }
  }

  function setupPasswordSection(user) {
    var section = document.getElementById('profilePasswordSection');
    if (!section) return;
    var role = String((user && user.role) || '').toLowerCase();
    if (role === 'guest') { section.style.display = 'none'; return; }

    var password = document.getElementById('profileNewPassword');
    var confirmation = document.getElementById('profileConfirmPassword');
    var button = document.getElementById('profileChangePasswordBtn');
    if (!password || !confirmation || !button) return;

    if (!section.dataset.wired) {
      section.dataset.wired = 'true';
      password.addEventListener('input', updatePasswordRequirements);
      confirmation.addEventListener('input', updatePasswordRequirements);
      button.addEventListener('click', async function () {
        var checks = updatePasswordRequirements();
        if (!checks || !(checks.profileReqLength && checks.profileReqUpper && checks.profileReqNumber && checks.profileReqSpecial && checks.profileReqMatch)) {
          setPasswordStatus('Choose a password that meets all requirements and confirm it.', 'error');
          return;
        }
        var label = button.innerHTML;
        button.disabled = true;
        button.textContent = 'Updating...';
        setPasswordStatus('', '');
        try {
          var result = await window.supabase.auth.updateUser({ password: password.value });
          if (result && result.error) throw result.error;
          await clearPasswordFlag();
          password.value = '';
          confirmation.value = '';
          setPasswordStatus('Password updated.', 'success');
          showProfileToast('Password updated.', 'success');
        } catch (error) {
          console.error('Password update failed:', error);
          setPasswordStatus('Could not update your password. Please try again.', 'error');
          showProfileToast('Could not update your password.', 'error');
        } finally {
          button.innerHTML = label;
          updatePasswordRequirements();
        }
      });
    }
    updatePasswordRequirements();
  }

  function loadUser() {
    var client = window.supabase;
    if (!client || typeof client.auth.getSession !== 'function') {
      showError('Sign-in service unavailable. Please reload.');
      return;
    }
    client.auth.getSession().then(function (result) {
      var session = result && result.data && result.data.session;
      var user = session && session.user;
      if (!user || !user.id) { window.location.href = 'login.html'; return; }
      var cached = null;
      try { cached = (typeof readDashboardProfileCache === 'function') ? readDashboardProfileCache(user.id) : null; } catch (e) {}
      if (cached && cached.uid) {
        cached.profilePhotoPreviewUrl = '';
        try {
          window.currentDashboardUser = cached;
          currentDashboardUser = cached;
        } catch (e) { window.currentDashboardUser = cached; }
        syncProfileUI(cached);
        syncAcademicTab(cached.role);
        try { if (typeof snapshotProfileBaseline === "function") snapshotProfileBaseline(); } catch (e) {}
      }
      client.from('user_profiles').select('*').eq('id', user.id).single().then(function (res) {
        if (res && res.error) {
          console.error('Profile page load failed:', res.error);
          if (!cached || !cached.uid) showError('Could not load your profile. Check connection or RLS (see migration 026).');
          return;
        }
        var row = (res && res.data) || {};
        var full = {
          uid: user.id,
          firstname: row.firstname || '', lastname: row.lastname || '',
          email: row.email || user.email || '', role: row.role || 'student',
          student_id: row.student_id || '', program: row.program || '',
          section: row.section || '', year_level: row.year_level ?? '',
          rejected: row.rejected === true, decision_note: row.decision_note || '',
          role_requested_at: row.role_requested_at || '', updated_at: row.updated_at || '',
          created_at: row.created_at || '', profilePhotoDataUrl: row.profilePhotoDataUrl || '',
          profilePhotoUrl: row.profilePhotoUrl || '', profilePhotoPath: row.profilePhotoPath || ''
        };
        try {
          window.currentDashboardUser = full;
          currentDashboardUser = full;
        } catch (e) { window.currentDashboardUser = full; }
        try { if (typeof writeDashboardProfileCache === 'function') writeDashboardProfileCache(full); } catch (e) {}
        syncProfileUI(full);
        syncAcademicTab(full.role);
        setupPasswordSection(full);
        try { if (typeof snapshotProfileBaseline === "function") snapshotProfileBaseline(); } catch (e) {}
        setStatus('');
      });
    }).catch(function (err) {
      console.error('Profile page session failed:', err);
      showError('Could not verify your session. Please sign in again.');
    });
  }

  function init() {
    initTabs();
    initPhotoLightbox();
    var ret = getReturnTarget();
    var back = document.getElementById("profilePageBack");
    if (back) {
      back.href = ret || defaultHome();
      back.addEventListener("click", function (ev) {
        var dirty = false;
        try { dirty = (typeof isProfilePageDirty === "function") && isProfilePageDirty(); } catch (e) {}
        if (!dirty || profileNavigatingAway) return;
        ev.preventDefault();
        openProfileConfirm({
          title: "Discard unsaved changes?",
          body: "You have unsaved changes. Leaving now will lose them.",
          confirmText: "Discard changes",
          danger: true,
          onConfirm: function () {
            profileNavigatingAway = true;
            window.location.href = back.href;
          }
        });
      });
    }
    var title = document.getElementById("profilePageTitle");
    if (title) { try { title.focus({ preventScroll: true }); } catch (e) {} }
    setStatus('Loading your profile...');
    var saveBtn = document.getElementById("profileSaveBtn");
    if (saveBtn) saveBtn.addEventListener('click', function () {
      var dirty = false;
      try { dirty = (typeof isProfilePageDirty === "function") && isProfilePageDirty(); } catch (e) {}
      if (!dirty) { setStatus('No changes to save.'); showProfileToast('No changes to save.', 'info'); return; }
      openProfileConfirm({
        title: "Save changes?",
        body: "Update your name and profile photo with these changes?",
        confirmText: "Save changes",
        onConfirm: function () {
          setStatus('Saving...');
          try {
            var r = saveProfileChanges();
            if (r && typeof r.then === 'function') {
              r.then(function (ok) {
                if (ok) {
                  try { if (typeof snapshotProfileBaseline === "function") snapshotProfileBaseline(); } catch (e) {}
                  setStatus('Saved.');
                  showProfileToast('Profile saved.', 'success');
                } else { setStatus('Could not save. Try again.'); showProfileToast('Could not save. Try again.', 'error'); }
              }, function () { setStatus('Could not save. Try again.'); showProfileToast('Could not save. Try again.', 'error'); });
            }
          } catch (e) { setStatus('Could not save. Try again.'); showProfileToast('Could not save. Try again.', 'error'); }
        }
      });
    });
    ["profileFirstName", "profileLastName"].forEach(function (id) {
      var field = document.getElementById(id);
      if (field) field.addEventListener("input", function () {
        try { window.dispatchEvent(new Event("profile-dirty-change")); } catch (e) {}
      });
    });
    window.addEventListener("profile-dirty-change", updateDirtyUi);
    var okBtn = document.getElementById("profileConfirmOk");
    if (okBtn) okBtn.addEventListener("click", function () {
      var fn = confirmOnConfirm;
      closeProfileConfirm();
      if (fn) { try { fn(); } catch (e) {} }
    });
    var cancelBtn = document.getElementById("profileConfirmCancel");
    if (cancelBtn) cancelBtn.addEventListener("click", closeProfileConfirm);
    var modal = document.getElementById("profileConfirmModal");
    if (modal) modal.addEventListener("keydown", function (e) {
      if (e.key === "Escape" || e.key === "Esc") { e.preventDefault(); closeProfileConfirm(); }
    });
    window.addEventListener("beforeunload", function (e) {
      if (profileNavigatingAway) return;
      var dirty = false;
      try { dirty = (typeof isProfilePageDirty === "function") && isProfilePageDirty(); } catch (err) {}
      if (dirty) { e.preventDefault(); e.returnValue = ""; }
    });
    waitForSharedProfile(loadUser);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

