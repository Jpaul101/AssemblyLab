// Shared profile modal logic centralized so modal behavior is consistent across pages.
// This file provides globals used by the app: currentDashboardUser, openProfileModal(),
// closeProfileModal(), saveProfileChanges(), clearProfilePhoto(), handleProfilePhotoUpload(),
// syncProfileUI(), and uploadPendingProfilePhoto().

// Guarded initialization: this file can execute at any point during page
// load (dynamically injected), so never clobber state another script
// (e.g. dashboard.js initDashboard) has already populated.
var currentDashboardUser = window.currentDashboardUser || null;
var pendingProfilePhotoFile = window.pendingProfilePhotoFile || null;
var pendingProfilePhotoPreviewUrl = window.pendingProfilePhotoPreviewUrl || "";
// Staged photo removal (profile page only): preview-only until Save.
var stagedPhotoRemoved = false;
// Baseline snapshot for unsaved-changes detection (profile page only).
var profileBaseline = null;

function isProfilePageStaging() {
  try { return !!document.getElementById("profilePageTitle"); } catch (e) { return false; }
}

function profileFieldValue(id) {
  try {
    var el = document.getElementById(id);
    return el ? String(el.value || "") : "";
  } catch (e) { return ""; }
}

function photoKeyOf(u) {
  if (!u) return "";
  return [u.profilePhotoDataUrl || "", u.profilePhotoUrl || "", u.profilePhotoPath || "", u.profilePhotoPreviewUrl || ""].join("|");
}

function snapshotProfileBaseline() {
  if (!isProfilePageStaging()) return;
  profileBaseline = {
    firstname: profileFieldValue("profileFirstName"),
    lastname: profileFieldValue("profileLastName"),
    hasPendingFile: !!pendingProfilePhotoFile,
    removed: !!stagedPhotoRemoved,
    photoKey: (typeof currentDashboardUser !== "undefined" && currentDashboardUser) ? photoKeyOf(currentDashboardUser) : ""
  };
}

function isProfilePageDirty() {
  if (!isProfilePageStaging() || !profileBaseline) return false;
  if (profileFieldValue("profileFirstName") !== profileBaseline.firstname) return true;
  if (profileFieldValue("profileLastName") !== profileBaseline.lastname) return true;
  if (!!pendingProfilePhotoFile !== profileBaseline.hasPendingFile) return true;
  if (!!stagedPhotoRemoved !== profileBaseline.removed) return true;
  var key = (typeof currentDashboardUser !== "undefined" && currentDashboardUser) ? photoKeyOf(currentDashboardUser) : "";
  if (key !== profileBaseline.photoKey) return true;
  return false;
}

function notifyProfileDirty() {
  try { window.dispatchEvent(new Event("profile-dirty-change")); } catch (e) {}
}

function getDashboardProfileCacheKey(uid) {
  return "dashboardProfileCache_" + uid;
}

function readDashboardProfileCache(uid) {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(getDashboardProfileCacheKey(uid));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn("Failed to read cached dashboard profile:", e);
    return null;
  }
}

function writeDashboardProfileCache(userData) {
  if (!userData || !userData.uid) return;
  const cacheData = {
    uid: userData.uid,
    firstname: userData.firstname || "",
    lastname: userData.lastname || "",
    email: userData.email || "",
    role: userData.role || "student",
    student_id: userData.student_id || "",
    program: userData.program || "",
    section: userData.section || "",
    year_level: userData.year_level ?? "",
    rejected: userData.rejected === true,
    decision_note: userData.decision_note || "",
    role_requested_at: userData.role_requested_at || "",
    updated_at: userData.updated_at || "",
    created_at: userData.created_at || "",
    profilePhotoDataUrl: userData.profilePhotoDataUrl || "",
    profilePhotoUrl: userData.profilePhotoUrl || "",
    profilePhotoPath: userData.profilePhotoPath || ""
  };
  try {
    localStorage.setItem(getDashboardProfileCacheKey(userData.uid), JSON.stringify(cacheData));
  } catch (e) {
    console.warn("Failed to write cached dashboard profile:", e);
  }
}

function getAuthFirstName(user) {
  const displayName = (user && user.displayName ? user.displayName : "").trim();
  if (displayName) return displayName.split(/\s+/)[0];
  const emailPrefix = ((user && user.email ? user.email : "").split("@")[0] || "").trim();
  return emailPrefix || "there";
}

function clearPendingProfilePhotoPreview() {
  if (pendingProfilePhotoPreviewUrl) {
    URL.revokeObjectURL(pendingProfilePhotoPreviewUrl);
    pendingProfilePhotoPreviewUrl = "";
  }
}

function getDisplayName(userData) {
  return [userData.firstname, userData.lastname].filter(Boolean).join(" ").trim();
}

function displayRoleName(role) {
  var v = String(role || "").trim().toLowerCase();
  if (v === "professor" || v === "teacher") return "Teacher";
  if (v === "teacher_pending") return "Teacher (pending)";
  if (v === "admin" || v === "administrator") return "Administrator";
  if (v === "guest") return "Guest";
  return "Student";
}

// Local text setter: dashboard.js owns setText on dashboard pages, but the
// standalone profile page never loads it — so fall back to direct DOM writes.
// Without this, preview name/role/academic values silently stay stale.
function setProfileText(id, value) {
  if (typeof setText === "function") {
    try { setText(id, value); return; } catch (e) {}
  }
  var el = document.getElementById(id);
  if (el) {
    try { el.innerText = value; } catch (e2) {}
  }
}

function getInitials(firstname, lastname) {
  const first = (firstname || "").trim().charAt(0);
  const last = (lastname || "").trim().charAt(0);
  return (first + last).toUpperCase() || "U";
}

function getAvatarFallback(userData) {
  const initials = getInitials(userData.firstname, userData.lastname);
  if (initials !== "U") return initials;
  const emailPrefix = (userData.email || "").split("@")[0].trim();
  return (emailPrefix.charAt(0) || "U").toUpperCase();
}

function renderAvatar(target, userData) {
  if (!target) return;
  const photo = userData.profilePhotoPreviewUrl || userData.profilePhotoUrl || userData.profilePhotoDataUrl || "";
  target.style.backgroundImage = photo ? "url('" + photo + "')" : "none";
  if (photo) {
    target.innerHTML = "";
    target.dataset.hasPhoto = "true";
  } else {
    target.innerHTML = '<i class="fa-solid fa-user" aria-hidden="true"></i>';
    target.dataset.hasPhoto = "false";
  }
  target.setAttribute("aria-hidden", "true");
}

/* The footer sub-label names the workspace the user is actually in, not their
   database role. A guest - or an approved teacher who switched - working in the
   teacher workspace must read "Teacher workspace", which is what
   shared-sidebar.js already prints in the brand line right above it. Deriving
   this from userData.role instead made the two disagree: a guest in the teacher
   workspace showed "Teacher workspace" up top and "Student workspace" below.
   AssemblyLabWorkspace.getActive() is the canonical resolver; the fallback
   mirrors its rules for the standalone profile page. */
function resolveProfileWorkspaceLabel(role) {
  var dbRole = String(role || "student").trim().toLowerCase();
  var workspace = "";
  try {
    if (window.AssemblyLabWorkspace && typeof window.AssemblyLabWorkspace.getActive === "function") {
      workspace = window.AssemblyLabWorkspace.getActive(dbRole);
    }
  } catch (e) {}
  if (workspace !== "professor" && workspace !== "student") {
    var canUseTeacher = dbRole === "professor" || dbRole === "teacher" || dbRole === "guest";
    if (!canUseTeacher) {
      workspace = "student";
    } else {
      try {
        workspace = localStorage.getItem("assemblyLabActiveWorkspace") === "student" ? "student" : "professor";
      } catch (e2) { workspace = "professor"; }
    }
  }
  return workspace === "professor" ? "Teacher workspace" : "Student workspace";
}

function syncProfileUI(userData) {
  if (!userData) return;
  const isProfessor = (userData.role === "professor" || userData.role === "teacher");
  const fullName = getDisplayName(userData) || (isProfessor ? "Teacher User" : "Student User");
  const role = userData.role || "student";
  setProfileText("sidebarProfileName", fullName);
  setProfileText("sidebarProfileSub", resolveProfileWorkspaceLabel(role));
  setProfileText("profilePreviewName", fullName);
  setProfileText("profilePreviewSub", displayRoleName(role));

  const sidebarAvatar = document.getElementById("sidebarAvatar");
  const profileAvatar = document.getElementById("profileAvatar");
  renderAvatar(sidebarAvatar, userData);
  renderAvatar(profileAvatar, userData);

  const firstNameField = document.getElementById("profileFirstName");
  const lastNameField = document.getElementById("profileLastName");
  const emailField = document.getElementById("profileEmail");
  const photoInput = document.getElementById("profilePhotoInput");

  if (firstNameField) firstNameField.value = userData.firstname || "";
  if (lastNameField) lastNameField.value = userData.lastname || "";
  if (emailField) emailField.value = userData.email || "";
  if (photoInput) photoInput.value = "";

  // Role is a readonly input: it needs a value, not innerText.
  var roleField = document.getElementById("profileRole");
  if (roleField) {
    try { roleField.value = displayRoleName(role); } catch (e) {}
  }

  // Guest profiles are read-only (the database blocks guest updates too).
  // Instead of the teacher-role request card, guests get a sign-in prompt.
  applyGuestProfileState(String(role || "").trim().toLowerCase());

  // Academic records belong to students (plus pending teacher requests,
  // who are still students). Teachers and admins never see this block.
  var academicSection = document.getElementById("profileAcademicSection");
  if (academicSection) {
    var normalizedRole = String(role || "").trim().toLowerCase();
    var showAcademic = normalizedRole !== "professor" && normalizedRole !== "teacher" && normalizedRole !== "admin" && normalizedRole !== "administrator";
    academicSection.style.display = showAcademic ? "" : "none";
  }

  // Academic records provisioned by the administrator (read-only here).
  setAcademicValue("profileStudentId", userData.student_id);
  setAcademicValue("profileProgram", userData.program);
  setAcademicValue("profileSection", userData.section);
  setAcademicValue(
    "profileYearLevel",
    userData.year_level === "" || userData.year_level === null || userData.year_level === undefined
      ? "" : String(userData.year_level)
  );

  // Teaching section: students may request the teacher role, pending users
  // see their status (plus when it was submitted), and rejected users see
  // the admin's reason with a re-apply action.
  const teacherSection = document.getElementById("profileTeacherSection");
  const teacherForm = document.getElementById("teacherRequestForm");
  const teacherPending = document.getElementById("teacherRequestPending");
  const teacherRejected = document.getElementById("teacherRequestRejected");
  if (teacherSection) {
    const normalizedRole = String(role || "").trim().toLowerCase();
    const isRejectedStudent = normalizedRole === "student" && userData.rejected === true;
    const showSection = normalizedRole === "student" || normalizedRole === "teacher_pending" || isRejectedStudent;
    teacherSection.style.display = showSection ? "" : "none";
    if (teacherForm) teacherForm.style.display = (normalizedRole === "student" && !isRejectedStudent) ? "" : "none";
    if (teacherPending) teacherPending.style.display = normalizedRole === "teacher_pending" ? "" : "none";
    if (teacherRejected) teacherRejected.style.display = isRejectedStudent ? "" : "none";
    if (isRejectedStudent) {
      const reason = String(userData.decision_note || "").trim() || "No reason provided.";
      setProfileText("requestRejectReason", "Reason: " + reason);
    }
    if (normalizedRole === "teacher_pending") {
      const submitted = userData.role_requested_at || userData.updated_at || userData.created_at || "";
      let when = "";
      if (submitted) {
        try {
          when = new Date(submitted).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
        } catch (e) { when = ""; }
      }
      setProfileText("requestPendingMeta", when ? "Submitted " + when + "." : "");
    }
  }

  // Init notification bell in sidebar (students + teachers).
  // Teachers skip the student deadline checker — it would manufacture
  // meaningless "Quiz missed" rows in the teacher inbox.
  if (userData.uid && typeof window.AssemblyLabNotifications !== 'undefined' && typeof window.AssemblyLabNotifications.init === 'function') {
    window.AssemblyLabNotifications.init(userData.uid, 'notifMount', { skipDeadlines: isProfessor });
    window.AssemblyLabNotifications.init(userData.uid, 'mobileNotifMount', { skipDeadlines: isProfessor });
  }
}

function setAcademicValue(id, value) {
  const text = value === "" || value === null || value === undefined ? ". " : String(value);
  setProfileText(id, text);
}

// Guest mode: lock the editable fields, hide the save control, and show a
// banner where the teacher-role request card would be. Non-guests are fully
// restored (banner removed, fields writable).
function applyGuestProfileState(normalizedRole) {
  var isGuest = normalizedRole === "guest";
  var ids = ["profileFirstName", "profileLastName"];
  for (var i = 0; i < ids.length; i++) {
    var field = document.getElementById(ids[i]);
    if (field) field.readOnly = isGuest;
  }
  var saveBtn = document.getElementById("profileSaveBtn");
  if (saveBtn) saveBtn.style.display = isGuest ? "none" : "";

  var banner = document.getElementById("profileGuestBanner");
  if (!isGuest) {
    if (banner) banner.remove();
    return;
  }
  if (banner) return;
  var anchor = document.getElementById("profileFirstName");
  var host = anchor ? (anchor.closest(".input-group") || anchor.parentNode) : null;
  if (!host || !host.parentNode) return;
  banner = document.createElement("div");
  banner.id = "profileGuestBanner";
  banner.setAttribute("role", "note");
  banner.style.cssText = "grid-column:1/-1;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:12px 14px;border:1px solid #fcd34d;border-radius:12px;background:#fffbeb;color:#92400e;font-size:12.5px;line-height:1.5;";
  var text = document.createElement("span");
  text.innerHTML = "<strong>Guest mode.</strong> Profiles are read-only for guests, and teacher access needs a real account.";
  var signIn = document.createElement("button");
  signIn.type = "button";
  signIn.className = "solid-btn primary";
  signIn.style.cssText = "padding:8px 14px;font-size:12.5px;";
  signIn.textContent = "Sign in";
  signIn.addEventListener("click", function () {
    if (window.AssemblyLabGuest && window.AssemblyLabGuest.gate) {
      window.AssemblyLabGuest.gate("edit your profile");
    } else {
      window.location.href = "login.html?reason=guest-mode";
    }
  });
  banner.appendChild(text);
  banner.appendChild(signIn);
  host.parentNode.insertBefore(banner, host);
}

// Styled info dialog replacing native alert(). Prefers the dashboard
// showInfoModal when present; otherwise drives whichever page-level
// confirm modal exists, in OK-only mode, fully restored afterwards.
// Native alert remains only when the page has no dialog markup at all.
var profileAlertModalId = null;
var profileAlertRefs = null;
function profileAlertClose() {
  if (!profileAlertModalId && !profileAlertRefs) return;
  try {
    var r = profileAlertRefs;
    if (r) {
      if (r.modal) r.modal.classList.add("hidden");
      if (r.ok) {
        r.ok.textContent = r.okText;
        r.ok.style.background = r.okBg;
        if (r.okDanger) r.ok.classList.add("modal-confirm-danger");
        else r.ok.classList.remove("modal-confirm-danger");
      }
      if (r.cancel) r.cancel.style.display = r.cancelDisplay;
    } else if (profileAlertModalId) {
      var m = document.getElementById(profileAlertModalId);
      if (m) m.classList.add("hidden");
    }
  } catch (e) {}
  profileAlertModalId = null;
  profileAlertRefs = null;
}
function driveProfileInfoModal(ids, title, body) {
  var modal = document.getElementById(ids.modal);
  var titleEl = document.getElementById(ids.title);
  var bodyEl = document.getElementById(ids.body);
  var okBtn = document.getElementById(ids.ok);
  var cancelBtn = ids.cancel ? document.getElementById(ids.cancel) : null;
  if (!modal || !titleEl || !bodyEl || !okBtn) return false;
  profileAlertClose();
  profileAlertRefs = {
    modal: modal,
    ok: okBtn,
    cancel: cancelBtn,
    okText: okBtn.textContent,
    okBg: okBtn.style.background,
    okDanger: okBtn.classList.contains("modal-confirm-danger"),
    cancelDisplay: cancelBtn ? cancelBtn.style.display : ""
  };
  profileAlertModalId = ids.modal;
  titleEl.textContent = title || "Notice";
  bodyEl.textContent = body || "";
  okBtn.textContent = "OK";
  okBtn.style.background = "";
  okBtn.classList.remove("modal-confirm-danger");
  if (cancelBtn) cancelBtn.style.display = "none";
  modal.classList.remove("hidden");
  try { okBtn.focus(); } catch (e) {}
  okBtn.addEventListener("click", function onProfileAlertOk() {
    if (profileAlertModalId !== ids.modal) return;
    profileAlertClose();
  }, { once: true });
  return true;
}
function showProfileAlert(title, body) {
  if (typeof showInfoModal === "function") {
    try { showInfoModal(title, body); return; } catch (e) {}
  }
  var driven =
    driveProfileInfoModal({ modal: "profileConfirmModal", title: "profileConfirmTitle", body: "profileConfirmBody", ok: "profileConfirmOk", cancel: "profileConfirmCancel" }, title, body) ||
    driveProfileInfoModal({ modal: "lessonConfirmModal", title: "lessonConfirmTitle", body: "lessonConfirmBody", ok: "lessonConfirmOk", cancel: "lessonConfirmCancel" }, title, body) ||
    driveProfileInfoModal({ modal: "quizConfirmModal", title: "quizConfirmTitle", body: "quizConfirmBody", ok: "quizConfirmOkBtn", cancel: "quizConfirmCancelBtn" }, title, body) ||
    driveProfileInfoModal({ modal: "confirmModal", title: "modalTitle", body: "modalBody", ok: "modalConfirmBtn", cancel: "modalCancelBtn" }, title, body);
  if (!driven) {
    try { window.alert(String(title ? title + ". " : "") + String(body || "")); } catch (e) {}
  }
}
if (!window.__profileAlertWired) {
  window.__profileAlertWired = true;
  document.addEventListener("click", function (e) {
    if (!profileAlertModalId) return;
    try {
      var m = document.getElementById(profileAlertModalId);
      if (m && e.target === m) profileAlertClose();
    } catch (err) {}
  }, true);
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Escape" || e.key === "Esc") && profileAlertModalId) profileAlertClose();
  });
}

function openProfileModal() {
  const overlay = document.getElementById("profileOverlay");
  if (overlay) {
    overlay.classList.add("show");
    if (currentDashboardUser) syncProfileUI(currentDashboardUser);
    return;
  }
  goToProfilePage();
}

function closeProfileModal() {
  const overlay = document.getElementById("profileOverlay");
  if (!overlay) return;
  overlay.classList.remove("show");
}

// Navigate to the full-screen profile sub-page, preserving a return target
// so the back link can restore the originating page.
function goToProfilePage() {
  try {
    var file = String(window.location.pathname || "").split("/").pop() || "";
    window.location.href = "profile.html" + (file ? "?return=" + encodeURIComponent(file) : "");
  } catch (e) {
    window.location.href = "profile.html";
  }
}

/* Teacher role request from inside the profile modal (student workspace).
   Shared here so it works from any page with the sidebar, not just the
   student dashboard. Mirrors the old dashboard-panel flow. */
function submitTeacherRoleRequest(srcBtn) {
  var inRejected = !!(srcBtn && srcBtn.id === "requestReapplyBtn");
  var submitBtn = inRejected ? srcBtn : document.getElementById("submitTeacherRequestBtn");
  var statusMsg = document.getElementById(inRejected ? "reapplyStatusMessage" : "requestStatusMessage");
  var defaultLabel = '<i class="fa-solid fa-paper-plane"></i> Submit role request';
  var reapplyLabel = '<i class="fa-solid fa-rotate-right"></i> Submit a new request';
  if (!submitBtn || submitBtn.disabled) return;

  function showStatus(kind, text) {
    if (!statusMsg) return;
    statusMsg.className = "request-status-msg " + kind;
    statusMsg.innerText = text;
    statusMsg.style.display = "";
  }
  function restoreBtn() {
    submitBtn.disabled = false;
    submitBtn.innerHTML = inRejected ? reapplyLabel : defaultLabel;
  }
  // 429 lockout: hold the button with a live countdown instead of letting
  // rapid clicks hammer the endpoint (the server answers 429 regardless).
  function lockoutCooldown(seconds) {
    var remaining = Math.max(1, Math.ceil(Number(seconds) || 60));
    submitBtn.disabled = true;
    submitBtn.innerHTML = "Wait " + remaining + "s";
    var timer = setInterval(function () {
      remaining--;
      if (remaining <= 0) {
        clearInterval(timer);
        restoreBtn();
        return;
      }
      submitBtn.innerHTML = "Wait " + remaining + "s";
    }, 1000);
  }

  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';
  showStatus("info", "Submitting your request...");

  const client = window.supabase;
  if (!client || !client.auth || typeof client.auth.getSession !== "function") {
    showStatus("error", "Sign-in session unavailable. Please reload and try again.");
    restoreBtn();
    return;
  }

  client.auth.getSession()
    .then(function (result) {
      const session = result && result.data && result.data.session;
      if (!session || !session.access_token) throw new Error("You are signed out. Please sign in again.");
      const apiBase = (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase) || "";
      return fetch(apiBase + "/api/request-teacher-role", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + session.access_token
        }
      }).then(function (response) {
        return response.json().then(function (body) {
          if (response.status === 429) {
            const err = new Error((body && body.error) || "Please wait before submitting another request.");
            err.isCooldown = true;
            throw err;
          }
          if (!response.ok) throw new Error((body && body.error) || "Failed to submit request");
        });
      });
    })
    .then(function () {
      showStatus("success", "Request submitted. Track the status in your profile below.");
      if (currentDashboardUser) {
        currentDashboardUser.role = "teacher_pending";
        writeDashboardProfileCache(currentDashboardUser);
        try { syncProfileUI(currentDashboardUser); } catch (e) {}
      }
      try { localStorage.setItem("userRole", "teacher_pending"); } catch (e) {}
    })
    .catch(function (error) {
      console.error("Failed to submit teacher request:", error);
      const message = (error && error.message) || "An error occurred";
      showStatus("error", message);
      if (error && error.isCooldown) {
        const m = String(message).match(/(\d+)\s*seconds?/);
        lockoutCooldown(m ? m[1] : 60);
      } else {
        restoreBtn();
      }
    });
}

function fileToCompressedDataUrl(file, maxSize, quality) {  return new Promise(function(resolve, reject) {
    const reader = new FileReader();
    reader.onload = function() {
      const img = new Image();
      img.onload = function() {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;
        if (width > height && width > maxSize) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else if (height >= width && height > maxSize) {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = function() { reject(new Error("Invalid image file.")); };
      img.src = reader.result;
    };
    reader.onerror = function() { reject(new Error("Could not read image file.")); };
    reader.readAsDataURL(file);
  });
}

function uploadPendingProfilePhoto() {
  if (!pendingProfilePhotoFile || !currentDashboardUser) return Promise.resolve(false);
  return fileToCompressedDataUrl(pendingProfilePhotoFile, 320, 0.78)
    .then(function(dataUrl) {
      if (!dataUrl || dataUrl.length > 900000) throw new Error("Image is still too large after compression.");
      currentDashboardUser.profilePhotoDataUrl = dataUrl;
      currentDashboardUser.profilePhotoUrl = "";
      currentDashboardUser.profilePhotoPath = "";
      currentDashboardUser.profilePhotoPreviewUrl = "";
      pendingProfilePhotoFile = null;
      clearPendingProfilePhotoPreview();
      return true;
    });
}

function saveProfileChanges() {
  if (!currentDashboardUser || !currentDashboardUser.uid) return Promise.resolve(false);
  const firstname = document.getElementById("profileFirstName")?.value.trim() || "";
  const lastname = document.getElementById("profileLastName")?.value.trim() || "";
  if (!firstname || !lastname) { showProfileAlert("Names required", "Please enter both first and last name."); return Promise.resolve(false); }
  var removeStagedPhoto = isProfilePageStaging() && stagedPhotoRemoved && !pendingProfilePhotoFile;
  return uploadPendingProfilePhoto()
    .then(function(photoChanged) {
      const client = window.supabase;
      if (!client || !client.from) throw new Error("Supabase client unavailable.");
      const updateData = { firstname: firstname, lastname: lastname };
      if (removeStagedPhoto) {
        updateData.profilePhotoDataUrl = null;
        updateData.profilePhotoUrl = null;
        updateData.profilePhotoPath = null;
        currentDashboardUser.profilePhotoDataUrl = "";
        currentDashboardUser.profilePhotoUrl = "";
        currentDashboardUser.profilePhotoPath = "";
        stagedPhotoRemoved = false;
      } else if (photoChanged || currentDashboardUser.profilePhotoDataUrl) {
        updateData.profilePhotoDataUrl = currentDashboardUser.profilePhotoDataUrl;
      }
      if (photoChanged) {
        updateData.profilePhotoUrl = null;
        updateData.profilePhotoPath = null;
      }
      return client.from("user_profiles").update(updateData).eq("id", currentDashboardUser.uid)
        .then(function(res) {
          if (res && res.error) throw res.error;
        });
    })
    .then(function() {
      currentDashboardUser.firstname = firstname;
      currentDashboardUser.lastname = lastname;
      currentDashboardUser.profilePhotoPreviewUrl = "";
      writeDashboardProfileCache(currentDashboardUser);
      syncProfileUI(currentDashboardUser);
      setProfileText("welcomeName", "Welcome back, " + firstname);
      closeProfileModal();
      try {
        var status = document.getElementById("profilePageStatus");
        if (status) status.textContent = "Saved.";
      } catch (e) {}
      return true;
    })
    .catch(function(error) {
      console.error("Failed to save profile:", error);
      showProfileAlert("Could not save", "Could not save profile changes. Please try again.");
      return false;
    });
}

function clearProfilePhoto() {
  if (!currentDashboardUser || !currentDashboardUser.uid) return;
  if (isProfilePageStaging()) {
    // Stage the removal: update the preview only. Nothing is written
    // until the user confirms Save changes.
    pendingProfilePhotoFile = null;
    clearPendingProfilePhotoPreview();
    stagedPhotoRemoved = true;
    var staged = Object.assign({}, currentDashboardUser, {
      profilePhotoPreviewUrl: "", profilePhotoDataUrl: "",
      profilePhotoUrl: "", profilePhotoPath: ""
    });
    syncProfileUI(staged);
    notifyProfileDirty();
    return;
  }
  pendingProfilePhotoFile = null;
  clearPendingProfilePhotoPreview();
  currentDashboardUser.profilePhotoPreviewUrl = "";
  const client = window.supabase;
  if (!client || !client.from) {
    showProfileAlert("Could not remove photo", "Could not remove the profile photo. Please try again.");
    return;
  }
  client.from("user_profiles")
    .update({
      profilePhotoDataUrl: null,
      profilePhotoUrl: null,
      profilePhotoPath: null
    })
    .eq("id", currentDashboardUser.uid)
    .then(function(res) {
      if (res && res.error) return Promise.reject(res.error);
      currentDashboardUser.profilePhotoDataUrl = "";
      currentDashboardUser.profilePhotoUrl = "";
      currentDashboardUser.profilePhotoPath = "";
      writeDashboardProfileCache(currentDashboardUser);
      syncProfileUI(currentDashboardUser);
    })
    .catch(function(error) {
      console.error("Failed to clear profile photo:", error);
      showProfileAlert("Could not remove photo", "Could not remove the profile photo. Please try again.");
    });
}

function handleProfilePhotoUpload(file) {
  if (!file || !currentDashboardUser) return;
  if (!file.type || !file.type.startsWith("image/")) { showProfileAlert("Invalid file", "Please choose an image file."); return; }
  if (file.size > 10 * 1024 * 1024) { showProfileAlert("File too large", "Please choose an image smaller than 10 MB."); return; }
  pendingProfilePhotoFile = file;
  clearPendingProfilePhotoPreview();
  pendingProfilePhotoPreviewUrl = URL.createObjectURL(file);
  currentDashboardUser.profilePhotoPreviewUrl = pendingProfilePhotoPreviewUrl;
  if (isProfilePageStaging()) stagedPhotoRemoved = false;
  syncProfileUI(currentDashboardUser);
  if (isProfilePageStaging()) notifyProfileDirty();
}

function bindProfilePhotoInput() {
  const photoInput = document.getElementById('profilePhotoInput');
  if (photoInput) photoInput.onchange = function() { const f = photoInput.files && photoInput.files[0]; handleProfilePhotoUpload(f); };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindProfilePhotoInput);
} else {
  bindProfilePhotoInput();
}

// Expose compatibility globals for other scripts that referenced the functions
window.uploadPendingProfilePhotoShared = uploadPendingProfilePhoto;
window.writeDashboardProfileCache = writeDashboardProfileCache;
window.readDashboardProfileCache = readDashboardProfileCache;

// Populate currentDashboardUser on every page (not just the dashboards) so
// the shared profile modal shows the same real user data anywhere it opens.
// Dashboards are skipped: initDashboard() in dashboard.js loads the full
// profile from user_profiles and would race this bootstrap.
(function bootstrapSharedProfileUser() {
  function start() {
    const path = (window.location.pathname || "").toLowerCase();
    const isDashboardPage = path.indexOf("student-home.html") !== -1 || path.indexOf("professor-dashboard.html") !== -1;
    if (isDashboardPage) return;

    const client = window.supabase;
    if (!client || typeof client.auth.getSession !== "function") return;

    client.auth.getSession()
      .then(function(result) {
        const session = result && result.data && result.data.session;
        const uid = session && session.user && session.user.id;
        if (!uid || currentDashboardUser) return;
        const cached = readDashboardProfileCache(uid);
        if (cached && cached.uid) {
          cached.profilePhotoPreviewUrl = "";
          currentDashboardUser = cached;
          syncProfileUI(currentDashboardUser);
        }
      })
      .catch(function(error) {
        console.warn("Shared profile bootstrap skipped:", error);
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
