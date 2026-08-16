function setText(id, value) {
  const el = document.getElementById(id);
  if (el) {
    el.innerText = value;
  }
}
const SHARED_SIDEBAR_COLLAPSED_KEY = "sharedSidebarCollapsed";

function applySavedThemeImmediately() {
  const savedTheme = localStorage.getItem("dashboardTheme") || "light";
  document.body.classList.toggle("dark-mode", savedTheme === "dark");
}

applySavedThemeImmediately();

function getDashboardProfileCacheKey(uid) {
  if (typeof window.getDashboardProfileCacheKey === 'function') return window.getDashboardProfileCacheKey(uid);
  return "dashboardProfileCache_" + uid;
}

function readDashboardProfileCache(uid) {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(getDashboardProfileCacheKey(uid));
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn("Failed to read cached dashboard profile:", error);
    return null;
  }
}

function writeDashboardProfileCache(userData) {
  if (typeof window.writeDashboardProfileCache === 'function') return window.writeDashboardProfileCache(userData);
  if (!userData || !userData.uid) return;
  const cacheData = {
    uid: userData.uid,
    firstname: userData.firstname || "",
    lastname: userData.lastname || "",
    email: userData.email || "",
    role: userData.role || "student",
    profilePhotoDataUrl: userData.profilePhotoDataUrl || "",
    profilePhotoUrl: userData.profilePhotoUrl || "",
    profilePhotoPath: userData.profilePhotoPath || ""
  };
  try { localStorage.setItem(getDashboardProfileCacheKey(userData.uid), JSON.stringify(cacheData)); }
  catch (error) { console.warn("Failed to write cached dashboard profile:", error); }
}

function getAuthFirstName(user) {
  if (typeof window.getAuthFirstName === 'function') return window.getAuthFirstName(user);
  const displayName = (user && user.displayName ? user.displayName : "").trim();
  if (displayName) return displayName.split(/\s+/)[0];
  const emailPrefix = ((user && user.email ? user.email : "").split("@")[0] || "").trim();
  return emailPrefix || "there";
}

function setDashboardSidebarState(collapsed) {
  const app =
    document.querySelector(".student-app.dashboard-dynamic") ||
    document.querySelector(".student-app.emulator-app") ||
    document.querySelector(".emulator-app");
  const toggleButton =
    document.getElementById("dashboardSidebarToggle") ||
    document.getElementById("sidebar-toggle");
  const toggleIcon =
    document.getElementById("dashboardSidebarToggleIcon") ||
    document.getElementById("sidebar-toggle-icon");

  if (!app || !toggleButton || !toggleIcon) {
    return;
  }

  app.classList.toggle("sidebar-collapsed", collapsed);
  app.classList.toggle("sidebar-expanded", !collapsed);

  toggleButton.setAttribute("aria-pressed", collapsed ? "false" : "true");
  toggleButton.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
  toggleButton.setAttribute("title", collapsed ? "Expand sidebar" : "Collapse sidebar");
  toggleIcon.className = collapsed ? "fa-solid fa-angles-right" : "fa-solid fa-angles-left";

  const stateValue = collapsed ? "true" : "false";
  localStorage.setItem(SHARED_SIDEBAR_COLLAPSED_KEY, stateValue);
  localStorage.setItem("studentDashboardSidebarCollapsed", stateValue);
  localStorage.setItem("emulatorSidebarCollapsed", stateValue);
}

function toggleDashboardSidebar() {
  const app =
    document.querySelector(".student-app.dashboard-dynamic") ||
    document.querySelector(".student-app.emulator-app") ||
    document.querySelector(".emulator-app");
  if (!app) {
    return;
  }

  closeProfileMenu();
  const collapsed = app.classList.contains("sidebar-collapsed");
  setDashboardSidebarState(!collapsed);
}

function toggleEmulatorSidebar() {
  toggleDashboardSidebar();
}

function initDashboardSidebar() {
  const app =
    document.querySelector(".student-app.dashboard-dynamic") ||
    document.querySelector(".student-app.emulator-app") ||
    document.querySelector(".emulator-app");
  if (!app) {
    return;
  }

  if (window.matchMedia("(max-width: 980px)").matches) {
    setDashboardSidebarState(false);
    return;
  }

  const saved =
    localStorage.getItem(SHARED_SIDEBAR_COLLAPSED_KEY) ||
    localStorage.getItem("studentDashboardSidebarCollapsed") ||
    localStorage.getItem("emulatorSidebarCollapsed");
  const shouldCollapse = saved === "true";
  setDashboardSidebarState(shouldCollapse);
}

function initEmulatorSidebar() {
  initDashboardSidebar();
}

function closeProfileMenu() {
  const menu = document.getElementById("profileMenu");
  const trigger = document.getElementById("profileMenuTrigger");
  const themeTrigger = document.getElementById("themeMenuTrigger");
  const themeFlyout = document.getElementById("themeFlyout");
  if (menu) {
    menu.classList.remove("show");
    try {
      menu.style.position = '';
      menu.style.left = '';
      menu.style.top = '';
      menu.style.right = '';
      menu.style.transform = '';
      menu.style.width = '';
      menu.style.minWidth = '';
      menu.style.maxWidth = '';
      menu.style.boxSizing = '';
      menu.style.padding = '';
      menu.style.borderRadius = '';
      menu.style.zIndex = '';
      menu.style.background = '';
      menu.style.boxShadow = '';
    } catch (e) { }
    if (menu._outsideHandler) {
      try {
        document.removeEventListener('mousedown', menu._outsideHandler, true);
        document.removeEventListener('touchstart', menu._outsideHandler, true);
      } catch (e) { }
      menu._outsideHandler = null;
    }
    try { menu.style.display = 'none'; } catch (e) { }
  }
  if (trigger) trigger.classList.remove("menu-open");
  if (themeTrigger) themeTrigger.classList.remove("open");
  if (themeFlyout) themeFlyout.classList.remove("show");
}

function toggleProfileMenu(event) {
  if (event) event.stopPropagation();
  const menu = document.getElementById("profileMenu");
  const trigger = document.getElementById("profileMenuTrigger");
  if (!menu || !trigger) return;

  const willShow = !menu.classList.contains("show");
  closeProfileMenu();

  if (willShow) {
    if (menu.parentNode !== document.body) {
      document.body.appendChild(menu);
    }
    try {
      const trigRect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const desiredWidth = 220;
      const margin = 12;
      let left = trigRect.right + margin;
      let top = trigRect.top;
      try {
        const sidebarEl = document.querySelector('.student-sidebar');
        if (sidebarEl && (document.querySelector('.student-app.dashboard-dynamic') || document.querySelector('.student-app.emulator-app') || document.querySelector('.emulator-app')).classList.contains('sidebar-collapsed')) {
          const sb = sidebarEl.getBoundingClientRect();
          left = Math.max(margin, sb.right + margin);
        }
      } catch (e) { }
      let width = Math.min(desiredWidth, Math.max(160, vw - margin * 2));
      if (left + width + margin > vw) left = Math.max(margin, vw - width - margin);
      if (left < margin) left = margin;
      if (top + 220 > vh) top = Math.max(margin, vh - 220 - margin);
      menu.style.position = 'fixed';
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
      menu.style.bottom = 'auto';
      menu.style.right = 'auto';
      menu.style.transform = 'none';
      menu.style.width = width + 'px';
      menu.style.minWidth = '220px';
      menu.style.maxWidth = 'calc(100vw - 56px)';
      menu.style.boxSizing = 'border-box';
      menu.style.padding = '8px';
      menu.style.borderRadius = '12px';
      menu.style.zIndex = 3000;
      menu.style.background = getComputedStyle(document.body).getPropertyValue('--surface') || '#ffffff';
      menu.style.boxShadow = '0 10px 30px rgba(2,6,23,0.12)';
      menu.style.display = 'grid';
      menu.style.overflow = 'visible';
    } catch (e) { }
    menu.classList.add("show");
    trigger.classList.add("menu-open");
    try {
      if (menu._outsideHandler) {
        document.removeEventListener('mousedown', menu._outsideHandler, true);
        document.removeEventListener('touchstart', menu._outsideHandler, true);
      }
      menu._outsideHandler = function (ev) {
        var tgt = ev.target;
        if (!menu) return;
        var themeFly = document.getElementById('themeFlyout');
        if (menu.contains(tgt) || trigger.contains(tgt) || (themeFly && themeFly.contains(tgt))) return;
        try { menu.classList.remove('show'); } catch (e) { }
        try {
          menu.style.position = '';
          menu.style.left = '';
          menu.style.top = '';
          menu.style.bottom = '';
          menu.style.right = '';
          menu.style.transform = '';
          menu.style.width = '';
          menu.style.minWidth = '';
          menu.style.maxWidth = '';
          menu.style.boxSizing = '';
          menu.style.padding = '';
          menu.style.borderRadius = '';
          menu.style.zIndex = '';
          menu.style.background = '';
          menu.style.boxShadow = '';
        } catch (e) { }
        try { trigger.classList.remove('menu-open'); } catch (e) { }
        document.removeEventListener('mousedown', menu._outsideHandler, true);
        document.removeEventListener('touchstart', menu._outsideHandler, true);
        menu._outsideHandler = null;
      };
      setTimeout(function () {
        document.addEventListener('mousedown', menu._outsideHandler, true);
        document.addEventListener('touchstart', menu._outsideHandler, true);
      }, 0);
    } catch (e) { }
  }
}

function openProfileModalFromMenu() {
  closeProfileMenu();
  openProfileModal();
}

function toggleThemeOptions(event) {
  if (event) event.stopPropagation();
  const themeTrigger = document.getElementById("themeMenuTrigger");
  const themeFlyout = document.getElementById("themeFlyout");
  if (!themeTrigger || !themeFlyout) return;
  const willShow = !themeFlyout.classList.contains("show");
  if (willShow) {
    const triggerRect = themeTrigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const desiredWidth = 220;
    const margin = 12;
    if (themeFlyout.parentNode !== document.body) {
      document.body.appendChild(themeFlyout);
    }
    themeFlyout.style.position = 'fixed';
    themeFlyout.style.bottom = 'auto';
    let left = triggerRect.right + margin;
    let top = triggerRect.top;
    try {
      const appEl = document.querySelector('.student-app.dashboard-dynamic') || document.querySelector('.student-app.emulator-app') || document.querySelector('.emulator-app');
      const sidebarEl = document.querySelector('.student-sidebar');
      if (appEl && appEl.classList.contains('sidebar-collapsed') && sidebarEl) {
        const sb = sidebarEl.getBoundingClientRect();
        left = Math.max(margin, sb.right + margin);
      }
    } catch (e) { }
    let width = Math.min(desiredWidth, Math.max(160, vw - margin * 2));
    if (left + width + margin > vw) left = Math.max(margin, vw - width - margin);
    if (left < margin) left = margin;
    if (top + 200 > vh) top = Math.max(margin, vh - 200 - margin);
    themeFlyout.style.left = left + 'px';
    themeFlyout.style.top = top + 'px';
    themeFlyout.style.right = 'auto';
    themeFlyout.style.transform = 'none';
    themeFlyout.style.width = width + 'px';
    themeFlyout.style.minWidth = '220px';
    themeFlyout.style.maxWidth = 'calc(100vw - 56px)';
    themeFlyout.style.boxSizing = 'border-box';
    themeFlyout.style.padding = '8px';
    themeFlyout.style.borderRadius = '12px';
    themeFlyout.style.zIndex = 3000;
    themeFlyout.style.fontSize = '13px';
    themeFlyout.style.display = 'grid';
    themeFlyout.style.gridAutoRows = 'min-content';
    themeFlyout.style.gap = '6px';
    themeFlyout.style.overflow = 'visible';
    try {
      var docStyle = getComputedStyle(document.body);
      themeFlyout.style.background = docStyle.getPropertyValue('--surface') || '#0f172a';
    } catch (e) {
      themeFlyout.style.background = '#0f172a';
    }
    themeFlyout.style.boxShadow = '0 10px 30px rgba(2,6,23,0.18)';
    themeFlyout.classList.add("show");
    try { document.documentElement.style.overflowX = 'hidden'; } catch (e) { }
    try {
      if (themeFlyout._outsideHandler) {
        document.removeEventListener('mousedown', themeFlyout._outsideHandler, true);
        document.removeEventListener('touchstart', themeFlyout._outsideHandler, true);
      }
      if (themeFlyout._escapeHandler) {
        document.removeEventListener('keydown', themeFlyout._escapeHandler, true);
      }
      themeFlyout._outsideHandler = function (ev) {
        var tgt = ev.target;
        if (!themeFlyout || !themeTrigger) return;
        if (themeFlyout.contains(tgt) || themeTrigger.contains(tgt)) return;
        try { themeFlyout.classList.remove('show'); } catch (e) { }
        try {
          themeFlyout.style.position = '';
          themeFlyout.style.left = '';
          themeFlyout.style.right = '';
          themeFlyout.style.top = '';
          themeFlyout.style.bottom = '';
          themeFlyout.style.maxWidth = '';
          themeFlyout.style.transform = '';
          themeFlyout.style.width = '';
          themeFlyout.style.minWidth = '';
          themeFlyout.style.boxSizing = '';
          themeFlyout.style.padding = '';
          themeFlyout.style.borderRadius = '';
          themeFlyout.style.zIndex = '';
          themeFlyout.style.fontSize = '';
          themeFlyout.style.display = '';
          themeFlyout.style.gridAutoRows = '';
          themeFlyout.style.gap = '';
          themeFlyout.style.overflow = '';
          themeFlyout.style.background = '';
          themeFlyout.style.boxShadow = '';
        } catch (e) { }
        try { document.documentElement.style.overflowX = ''; } catch (e) { }
        if (themeTrigger) themeTrigger.classList.remove('open');
        document.removeEventListener('mousedown', themeFlyout._outsideHandler, true);
        document.removeEventListener('touchstart', themeFlyout._outsideHandler, true);
        if (themeFlyout._escapeHandler) {
          document.removeEventListener('keydown', themeFlyout._escapeHandler, true);
          themeFlyout._escapeHandler = null;
        }
        themeFlyout._outsideHandler = null;
      };
      themeFlyout._escapeHandler = function (ev) {
        if (ev.key === 'Escape' || ev.key === 'Esc') {
          if (themeFlyout && themeFlyout._outsideHandler) themeFlyout._outsideHandler(ev);
        }
      };
      setTimeout(function () {
        document.addEventListener('mousedown', themeFlyout._outsideHandler, true);
        document.addEventListener('touchstart', themeFlyout._outsideHandler, true);
        document.addEventListener('keydown', themeFlyout._escapeHandler, true);
      }, 0);
    } catch (e) { }
  } else {
    themeFlyout.classList.remove("show");
    themeFlyout.style.position = '';
    themeFlyout.style.left = '';
    themeFlyout.style.right = '';
    themeFlyout.style.top = '';
    themeFlyout.style.bottom = '';
    themeFlyout.style.maxWidth = '';
    themeFlyout.style.transform = '';
    themeFlyout.style.width = '';
    themeFlyout.style.minWidth = '';
    themeFlyout.style.boxSizing = '';
    themeFlyout.style.padding = '';
    themeFlyout.style.borderRadius = '';
    themeFlyout.style.zIndex = '';
    themeFlyout.style.fontSize = '';
    themeFlyout.style.display = '';
    themeFlyout.style.gridAutoRows = '';
    themeFlyout.style.gap = '';
    themeFlyout.style.overflow = '';
    themeFlyout.style.background = '';
    themeFlyout.style.boxShadow = '';
    try { themeFlyout.style.display = 'none'; } catch (e) { }
    try {
      if (themeFlyout._outsideHandler) {
        document.removeEventListener('mousedown', themeFlyout._outsideHandler, true);
        document.removeEventListener('touchstart', themeFlyout._outsideHandler, true);
        themeFlyout._outsideHandler = null;
      }
      if (themeFlyout._escapeHandler) {
        document.removeEventListener('keydown', themeFlyout._escapeHandler, true);
        themeFlyout._escapeHandler = null;
      }
    } catch (e) { }
    try { document.documentElement.style.overflowX = ''; } catch (e) { }
  }
  themeTrigger.classList.toggle("open", willShow);
}

function setTheme(theme) {
  if (theme === "dark") {
    document.body.classList.add("dark-mode");
  } else {
    document.body.classList.remove("dark-mode");
  }
  localStorage.setItem("dashboardTheme", theme === "dark" ? "dark" : "light");
  updateThemeMenuState();
  refreshOverlayColors();
}

function refreshOverlayColors() {
  try {
    const bodyStyle = getComputedStyle(document.body);
    const surface = bodyStyle.getPropertyValue('--surface') || '';
    const boxShadow = '0 10px 30px rgba(2,6,23,0.18)';
    const profileMenu = document.getElementById('profileMenu');
    const themeFlyout = document.getElementById('themeFlyout');
    if (profileMenu) {
      profileMenu.style.background = surface || '';
      profileMenu.style.boxShadow = boxShadow;
    }
    if (themeFlyout) {
      themeFlyout.style.background = surface || '';
      themeFlyout.style.boxShadow = boxShadow;
    }
  } catch (e) { }
}

function updateThemeMenuState() {
  const isDark = document.body.classList.contains("dark-mode");
  const lightOption = document.getElementById("themeLightOption");
  const darkOption = document.getElementById("themeDarkOption");
  if (lightOption) lightOption.classList.toggle("is-active", !isDark);
  if (darkOption) darkOption.classList.toggle("is-active", isDark);
}

function setThemeFromMenu(theme) {
  setTheme(theme);
}

function logoutFromMenu() {
  closeProfileMenu();
  logoutUser();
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
  setText("sidebarProfileName", fullName);
  setText("sidebarProfileSub", isProfessor ? "Professor workspace" : "Student workspace");
  setText("profilePreviewName", fullName);
  setText("profilePreviewSub", role);
  setText("profileRole", role);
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

function saveProfileChanges() {
  if (!currentDashboardUser || !currentDashboardUser.uid) return;
  const firstname = document.getElementById("profileFirstName")?.value.trim() || "";
  const lastname = document.getElementById("profileLastName")?.value.trim() || "";
  if (!firstname || !lastname) {
    alert("Please enter both first and last name.");
    return;
  }
  currentDashboardUser.firstname = firstname;
  currentDashboardUser.lastname = lastname;
  writeDashboardProfileCache(currentDashboardUser);
  syncProfileUI(currentDashboardUser);
  setText("welcomeName", "Welcome back, " + firstname);
  closeProfileModal();
}

function clearProfilePhoto() {
  // Profile photo management is deprecated without Firebase
  console.warn("Profile photo management unavailable (Firebase not loaded)");
}

function handleProfilePhotoUpload(file) {
  alert("Profile photo upload is currently unavailable.");
}

function fileToCompressedDataUrl(file, maxSize, quality) {
  return Promise.reject(new Error("File compression unavailable"));
}

function uploadPendingProfilePhoto() {
  return Promise.resolve();
}

function isProfessorRole(r) {
  const role = String(r || "").trim().toLowerCase();
  return role === "professor" || role === "teacher";
}

function roleRoute(role) {
  if (isProfessorRole(role)) return "professor-dashboard.html";
  return "student-dashboard.html";
}

function toggleTheme() {
  const nextTheme = document.body.classList.contains("dark-mode") ? "light" : "dark";
  setTheme(nextTheme);
}

function showConfirmModal(title, body, confirmText, onConfirm) {
  const modal = document.getElementById('confirmModal');
  const titleEl = document.getElementById('modalTitle');
  const bodyEl = document.getElementById('modalBody');
  const confirmBtn = document.getElementById('modalConfirmBtn');
  const cancelBtn = document.getElementById('modalCancelBtn');
  if (!modal || !confirmBtn || !cancelBtn) {
    // Fallback if modal HTML not present
    if (confirm(body)) onConfirm();
    return;
  }
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.textContent = body;
  if (confirmBtn) confirmBtn.textContent = confirmText || 'Confirm';
  modal.classList.remove('hidden');

  function cleanup() {
    modal.classList.add('hidden');
    confirmBtn.onclick = null;
    cancelBtn.onclick = null;
  }

  cancelBtn.onclick = cleanup;
  confirmBtn.onclick = function () {
    cleanup();
    onConfirm();
  };
}

function logoutUser() {
  showConfirmModal(
    'Sign Out?',
    'Are you sure you want to sign out? You will be redirected to the landing page.',
    'Sign Out',
    function () {
      try {
        if (window.supabase && typeof window.supabase.auth.signOut === 'function') {
          window.supabase.auth.signOut().then(function () {
            localStorage.removeItem("userRole");
            window.location.href = "landingPage.html";
          }).catch(function () {
            localStorage.removeItem("userRole");
            window.location.href = "landingPage.html";
          });
          return;
        }
      } catch (e) { }
      localStorage.removeItem("userRole");
      window.location.href = "landingPage.html";
    }
  );
}

function getSubmittedMs(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  const dt = value ? new Date(value) : null;
  return dt && !Number.isNaN(dt.getTime()) ? dt.getTime() : 0;
}

function formatShortTimestamp(value) {
  const ms = getSubmittedMs(value);
  if (!ms) return "Recently";
  return new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function isDashboardLandingPage() {
  const path = (window.location.pathname || "").toLowerCase();
  return path.indexOf("student-dashboard.html") !== -1 || path.indexOf("professor-dashboard.html") !== -1;
}

function renderTimelineItems(items) {
  const timeline = document.querySelector(".timeline");
  if (!timeline || !Array.isArray(items) || !items.length) return;
  timeline.innerHTML = items.map(function (item) {
    return "<div><p>" + (item.message || "Activity recorded") + "</p><span>" + (item.time || "Recently") + "</span></div>";
  }).join("");
}

function renderTaskList(items) {
  const taskList = document.querySelector(".task-list");
  if (!taskList || !Array.isArray(items) || !items.length) return;
  taskList.innerHTML = items.map(function (item) {
    return "<li><strong>" + (item.title || "Task") + "</strong><span>" + (item.detail || "") + "</span></li>";
  }).join("");
}

// Safe stats loader that doesn't depend on Firebase
function loadStudentStats(userId) {
  // Firebase is not loaded — just show placeholder data
  setText("stat1", "--");
  setText("stat2", "--");
  setText("stat3", "On Track");
  if (isDashboardLandingPage()) {
    const hints = document.querySelectorAll(".student-stat-hint");
    if (hints[0]) hints[0].textContent = "No attempts yet";
    if (hints[1]) hints[1].textContent = "Awaiting graded results";
    if (hints[2]) hints[2].textContent = "Start with your first quiz attempt";
    renderTimelineItems([{ message: "No activity yet. Start a quiz or emulator session.", time: "Now" }]);
    renderTaskList([
      { title: "Take your first quiz", detail: "Open Student Quiz and submit your first attempt." },
      { title: "Practice in emulator", detail: "Run one guided example to build baseline skills." },
      { title: "Review feedback", detail: "Come back here to track accuracy and weak areas." }
    ]);
  }
}

function loadProfessorStats(userId) {
  // Firebase is not loaded — just show placeholder data
  setText("stat1", "0");
  setText("stat2", "--");
  setText("stat3", "0");
  if (isDashboardLandingPage()) {
    const statHints = document.querySelectorAll(".stats-grid .stat-card span");
    if (statHints[0]) statHints[0].textContent = "No attempts yet";
    if (statHints[1]) statHints[1].textContent = "Awaiting graded submissions";
    if (statHints[2]) statHints[2].textContent = "No pending manual reviews";
    renderTimelineItems([{ message: "No assessment activity yet.", time: "Now" }]);
    renderTaskList([
      { title: "Publish next quiz set", detail: "Open Assessments and publish your next checkpoint." },
      { title: "Monitor class performance", detail: "Collect at least one graded submission per class." },
      { title: "Use emulator evidence", detail: "Guide weak topics using deterministic trace explanations." }
    ]);
  }
}

// Initialize dashboard with Supabase session
async function initDashboard() {
  // Only run on actual dashboard pages
  const path = (window.location.pathname || "").toLowerCase();
  const isDashboardPage = path.indexOf("student-dashboard.html") !== -1 || path.indexOf("professor-dashboard.html") !== -1;
  if (!isDashboardPage) {
    return;
  }

  try {
    const supabaseClient = window.supabase;
    if (!supabaseClient) {
      console.error("Dashboard: supabase client not found on window");
      window.location.href = "login.html";
      return;
    }

    const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();

    if (sessionError || !session || !session.user) {
      window.location.href = "login.html";
      return;
    }

    const user = session.user;
    const expectedRole = document.body.getAttribute("data-role");
    const localStorageRole = (localStorage.getItem("userRole") || "").toLowerCase();
    const cachedProfile = readDashboardProfileCache(user.id) || {};

    // Priority: localStorage (set at login) > page data-role > cached profile role
    // This ensures professor pages show professor UI even with stale cache
    const pageRole = (expectedRole || "student").toLowerCase();
    const verifiedRole = localStorageRole || pageRole || cachedProfile.role || "student";

    currentDashboardUser = {
      uid: user.id,
      firstname: cachedProfile.firstname || "",
      lastname: cachedProfile.lastname || "",
      email: cachedProfile.email || user.email || "",
      role: verifiedRole,
      profilePhotoDataUrl: cachedProfile.profilePhotoDataUrl || "",
      profilePhotoUrl: cachedProfile.profilePhotoUrl || "",
      profilePhotoPath: cachedProfile.profilePhotoPath || "",
      profilePhotoPreviewUrl: ""
    };

    // Show appropriate fallback based on role (use page role for initial display)
    const welcomeFallback = (verifiedRole === "professor" || verifiedRole === "teacher") ? "Professor" : "Student";
    setText("welcomeName", "Welcome back, " + (currentDashboardUser.firstname || welcomeFallback));
    syncProfileUI(currentDashboardUser);

    if (verifiedRole === "professor" || verifiedRole === "teacher") {
      setText("welcomeLine", "Create and publish quizzes, track submissions, complete manual reviews, and use results to guide your next lesson.");
    }

    // Fetch user profile from Supabase user_profiles table
    const { data: profileData, error: profileError } = await supabaseClient
      .from("user_profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || !profileData) {
      console.error("Dashboard: profile not found in user_profiles", profileError);
      window.location.href = "login.html";
      return;
    }

    const role = profileData.role || "student";
    const isProfessor = (role === "professor" || role === "teacher");
    const isPendingTeacher = (role === "teacher_pending");
    const firstName = profileData.firstname || (isProfessor ? "Professor" : "Student");

    currentDashboardUser = {
      uid: user.id,
      firstname: profileData.firstname || "",
      lastname: profileData.lastname || "",
      email: profileData.email || user.email || "",
      role: role,
      profilePhotoDataUrl: profileData.profilePhotoDataUrl || "",
      profilePhotoUrl: profileData.profilePhotoUrl || "",
      profilePhotoPath: profileData.profilePhotoPath || "",
      profilePhotoPreviewUrl: ""
    };

    writeDashboardProfileCache(currentDashboardUser);
    localStorage.setItem("userRole", role);

    // Role matches the expected page type (professor/teacher can access professor-dashboard, student can access student-dashboard)
    // teacher_pending is treated as student for dashboard access purposes
    const effectiveRole = (role === "teacher_pending") ? "student" : role;
    if (expectedRole && effectiveRole !== expectedRole && !((expectedRole === "professor" || expectedRole === "teacher") && isProfessorRole(role))) {
      window.location.href = roleRoute(effectiveRole);
      return;
    }

    setText("welcomeName", "Welcome back, " + firstName);
    syncProfileUI(currentDashboardUser);

    const photoInput = document.getElementById("profilePhotoInput");
    if (photoInput) {
      photoInput.onchange = function () {
        const file = photoInput.files && photoInput.files[0];
        handleProfilePhotoUpload(file);
      };
    }

    if (role === "professor" || role === "teacher") {
      loadProfessorStats(user.id);
    } else {
      loadStudentStats(user.id);
    }

    // Teacher request button listener
    const submitBtn = document.getElementById("submitTeacherRequestBtn");
    const statusMsg = document.getElementById("requestStatusMessage");

    if (submitBtn) {
      submitBtn.addEventListener("click", async () => {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';

        if (statusMsg) {
          statusMsg.className = "request-status-msg info";
          statusMsg.innerText = "Submitting your request...";
          statusMsg.classList.remove("hidden");
        }

        try {
          const response = await fetch("http://localhost:3000/api/request-teacher-role", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": "Bearer " + session.access_token
            }
          });

          const result = await response.json();

          if (!response.ok) {
            throw new Error(result.error || "Failed to submit request");
          }

          if (statusMsg) {
            statusMsg.className = "request-status-msg success";
            statusMsg.innerText = "Request submitted successfully! Redirecting...";
          }

          // Force local cache update before redirect
          currentDashboardUser.role = "teacher_pending";
          writeDashboardProfileCache(currentDashboardUser);
          localStorage.setItem("userRole", "teacher_pending");

          setTimeout(() => {
            window.location.href = "teacher-pending.html";
          }, 1500);

        } catch (err) {
          if (statusMsg) {
            statusMsg.className = "request-status-msg error";
            statusMsg.innerText = err.message || "An error occurred";
          }
          submitBtn.disabled = false;
          submitBtn.innerText = "Submit Role Request";
        }
      });
    }

    const savedTheme = localStorage.getItem("dashboardTheme") || "light";
    setTheme(savedTheme);

  } catch (error) {
    console.error("Dashboard init error:", error);
    window.location.href = "login.html";
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDashboard);
} else {
  initDashboard();
}

document.addEventListener("click", function (event) {
  const menu = document.getElementById("profileMenu");
  const trigger = document.getElementById("profileMenuTrigger");
  const themeFlyout = document.getElementById("themeFlyout");
  if (!menu || !trigger) return;
  if (!menu.contains(event.target) && !trigger.contains(event.target) && (!themeFlyout || !themeFlyout.contains(event.target))) {
    closeProfileMenu();
  }
});

initDashboardSidebar();