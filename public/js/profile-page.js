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
        try { if (typeof snapshotProfileBaseline === "function") snapshotProfileBaseline(); } catch (e) {}
        setStatus('');
      });
    }).catch(function (err) {
      console.error('Profile page session failed:', err);
      showError('Could not verify your session. Please sign in again.');
    });
  }

  function init() {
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
