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
    birthday: userData.birthday || "",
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
  target.textContent = photo ? "" : getAvatarFallback(userData);
  target.dataset.hasPhoto = photo ? "true" : "false";
}

function syncProfileUI(userData) {
  if (!userData) return;
  const isProfessor = (userData.role === "professor" || userData.role === "teacher");
  const fullName = getDisplayName(userData) || (isProfessor ? "Professor User" : "Student User");
  const role = userData.role || "student";
  if (typeof setText === 'function') {
    setText("sidebarProfileName", fullName);
    setText("sidebarProfileSub", isProfessor ? "Professor workspace" : "Student workspace");
    setText("profilePreviewName", fullName);
    setText("profilePreviewSub", role);
    setText("profileRole", role);
  }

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

  // Academic records provisioned by the administrator (read-only here).
  setAcademicValue("profileStudentId", userData.student_id);
  setAcademicValue("profileProgram", userData.program);
  setAcademicValue("profileSection", userData.section);
  setAcademicValue(
    "profileYearLevel",
    userData.year_level === "" || userData.year_level === null || userData.year_level === undefined
      ? "" : String(userData.year_level)
  );
  setAcademicValue(
    "profileBirthday",
    userData.birthday ? String(userData.birthday).slice(0, 10) : ""
  );

  // Teaching section: students may request the teacher role, pending users
  // see their status, everyone else (teachers/admins) sees nothing.
  const teacherSection = document.getElementById("profileTeacherSection");
  const teacherForm = document.getElementById("teacherRequestForm");
  const teacherPending = document.getElementById("teacherRequestPending");
  if (teacherSection) {
    const normalizedRole = String(role || "").trim().toLowerCase();
    const showSection = normalizedRole === "student" || normalizedRole === "teacher_pending";
    teacherSection.style.display = showSection ? "" : "none";
    if (teacherForm) teacherForm.style.display = normalizedRole === "student" ? "" : "none";
    if (teacherPending) teacherPending.style.display = normalizedRole === "teacher_pending" ? "" : "none";
  }
}

function setAcademicValue(id, value) {
  if (typeof setText !== "function") return;
  const text = value === "" || value === null || value === undefined ? "—" : String(value);
  setText(id, text);
}

function openProfileModal() {
  const overlay = document.getElementById("profileOverlay");
  if (!overlay) return;
  overlay.classList.add("show");
  if (currentDashboardUser) syncProfileUI(currentDashboardUser);
}

function closeProfileModal() {
  const overlay = document.getElementById("profileOverlay");
  if (!overlay) return;
  overlay.classList.remove("show");
}

/* Teacher role request from inside the profile modal (student workspace).
   Shared here so it works from any page with the sidebar, not just the
   student dashboard. Mirrors the old dashboard-panel flow. */
function submitTeacherRoleRequest() {
  const submitBtn = document.getElementById("submitTeacherRequestBtn");
  const statusMsg = document.getElementById("requestStatusMessage");
  if (!submitBtn || submitBtn.disabled) return;

  function showStatus(kind, text) {
    if (!statusMsg) return;
    statusMsg.className = "request-status-msg " + kind;
    statusMsg.innerText = text;
    statusMsg.style.display = "";
  }

  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';
  showStatus("info", "Submitting your request...");

  const client = window.supabase;
  if (!client || !client.auth || typeof client.auth.getSession !== "function") {
    showStatus("error", "Sign-in session unavailable. Please reload and try again.");
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Submit role request';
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
          if (!response.ok) throw new Error((body && body.error) || "Failed to submit request");
        });
      });
    })
    .then(function () {
      showStatus("success", "Request submitted successfully! Redirecting...");
      if (currentDashboardUser) {
        currentDashboardUser.role = "teacher_pending";
        writeDashboardProfileCache(currentDashboardUser);
      }
      try { localStorage.setItem("userRole", "teacher_pending"); } catch (e) {}
      setTimeout(function () { window.location.href = "teacher-pending.html"; }, 1500);
    })
    .catch(function (error) {
      console.error("Failed to submit teacher request:", error);
      showStatus("error", (error && error.message) || "An error occurred");
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Submit role request';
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
  if (!currentDashboardUser || !currentDashboardUser.uid) return;
  const firstname = document.getElementById("profileFirstName")?.value.trim() || "";
  const lastname = document.getElementById("profileLastName")?.value.trim() || "";
  if (!firstname || !lastname) { alert("Please enter both first and last name."); return; }
  uploadPendingProfilePhoto()
    .then(function(photoChanged) {
      const client = window.supabase;
      if (!client || !client.from) throw new Error("Supabase client unavailable.");
      const updateData = { firstname: firstname, lastname: lastname };
      if (photoChanged || currentDashboardUser.profilePhotoDataUrl) {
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
      if (typeof setText === 'function') setText("welcomeName", "Welcome back, " + firstname);
      closeProfileModal();
    })
    .catch(function(error) {
      console.error("Failed to save profile:", error);
      alert("Could not save profile changes. Please try again.");
    });
}

function clearProfilePhoto() {
  if (!currentDashboardUser || !currentDashboardUser.uid) return;
  pendingProfilePhotoFile = null;
  clearPendingProfilePhotoPreview();
  currentDashboardUser.profilePhotoPreviewUrl = "";
  const client = window.supabase;
  if (!client || !client.from) {
    alert("Could not remove the profile photo. Please try again.");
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
      alert("Could not remove the profile photo. Please try again.");
    });
}

function handleProfilePhotoUpload(file) {
  if (!file || !currentDashboardUser) return;
  if (!file.type || !file.type.startsWith("image/")) { alert("Please choose an image file."); return; }
  if (file.size > 10 * 1024 * 1024) { alert("Please choose an image smaller than 10 MB."); return; }
  pendingProfilePhotoFile = file;
  clearPendingProfilePhotoPreview();
  pendingProfilePhotoPreviewUrl = URL.createObjectURL(file);
  currentDashboardUser.profilePhotoPreviewUrl = pendingProfilePhotoPreviewUrl;
  syncProfileUI(currentDashboardUser);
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
    const isDashboardPage = path.indexOf("student-dashboard.html") !== -1 || path.indexOf("professor-dashboard.html") !== -1;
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
