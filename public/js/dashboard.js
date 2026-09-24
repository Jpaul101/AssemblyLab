function setText(id, value) {
  const el = document.getElementById(id);
  if (el) {
    el.innerText = value;
  }
}
const SHARED_SIDEBAR_COLLAPSED_KEY = "sharedSidebarCollapsed";

function applySavedThemeImmediately() {
  const savedTheme = localStorage.getItem("dashboardTheme") || "light";
  document.documentElement.classList.toggle("dark-mode", savedTheme === "dark");
}

applySavedThemeImmediately();

// Profile cache/user helpers (readDashboardProfileCache, syncProfileUI,
// openProfileModal, saveProfileChanges, etc.) live exclusively in
// js/shared-profile.js, which shared-sidebar.js injects on every page.
// Never redeclare them here.

function setDashboardSidebarState(collapsed, animate) {
  const app =
    document.querySelector(".student-app.dashboard-dynamic") ||
    document.querySelector(".student-app.emulator-app") ||
    document.querySelector(".emulator-app") ||
    document.querySelector(".student-app");
  const toggleButton =
    document.getElementById("dashboardSidebarToggle") ||
    document.getElementById("sidebar-toggle");
  const toggleIcon =
    document.getElementById("dashboardSidebarToggleIcon") ||
    document.getElementById("sidebar-toggle-icon");

  if (!app || !toggleButton || !toggleIcon) {
    return;
  }

  // Initial restores must never animate: the grid-column transition is for
  // user-initiated toggles only. Without suppression, every page load whose
  // markup default differs from the stored preference plays a width slide.
  if (animate === false) {
    try {
      app.style.setProperty("transition", "none", "important");
      app.classList.toggle("sidebar-collapsed", collapsed);
      app.classList.toggle("sidebar-expanded", !collapsed);
      void app.offsetWidth;
      app.style.removeProperty("transition");
    } catch (e) {
      app.classList.toggle("sidebar-collapsed", collapsed);
      app.classList.toggle("sidebar-expanded", !collapsed);
    }
  } else {
    app.classList.toggle("sidebar-collapsed", collapsed);
    app.classList.toggle("sidebar-expanded", !collapsed);
  }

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
    document.querySelector(".emulator-app") ||
    document.querySelector(".student-app");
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
    document.querySelector(".emulator-app") ||
    document.querySelector(".student-app");
  if (!app) {
    return;
  }

  if (window.matchMedia("(max-width: 980px)").matches) {
    setDashboardSidebarState(false, false);
    return;
  }

  const saved =
    localStorage.getItem(SHARED_SIDEBAR_COLLAPSED_KEY) ||
    localStorage.getItem("studentDashboardSidebarCollapsed") ||
    localStorage.getItem("emulatorSidebarCollapsed");
  const shouldCollapse = saved === "true";
  setDashboardSidebarState(shouldCollapse, false);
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
      menu.style.maxHeight = '';
      menu.style.overflowY = '';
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
        if (sidebarEl && (document.querySelector('.student-app.dashboard-dynamic') || document.querySelector('.student-app.emulator-app') || document.querySelector('.emulator-app') || document.querySelector('.student-app')).classList.contains('sidebar-collapsed')) {
          const sb = sidebarEl.getBoundingClientRect();
          left = Math.max(margin, sb.right + margin);
        }
      } catch (e) { }
      let width = Math.min(desiredWidth, Math.max(160, vw - margin * 2));
      if (left + width + margin > vw) left = Math.max(margin, vw - width - margin);
      if (left < margin) left = margin;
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
      /* Measure the real height after layout instead of assuming 220px: the
         guest menu adds two rows and wraps items onto two lines, so the old
         fixed budget left "Exit guest mode" below the viewport. */
      const menuHeight = menu.getBoundingClientRect().height;
      if (menuHeight > vh - margin * 2) {
        menu.style.maxHeight = (vh - margin * 2) + 'px';
        menu.style.overflowY = 'auto';
        top = margin;
      } else if (top + menuHeight + margin > vh) {
        top = Math.max(margin, vh - menuHeight - margin);
      }
      menu.style.top = top + 'px';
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
          menu.style.maxHeight = '';
          menu.style.overflowY = '';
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
      const appEl = document.querySelector('.student-app.dashboard-dynamic') || document.querySelector('.student-app.emulator-app') || document.querySelector('.emulator-app') || document.querySelector('.student-app');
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
    document.documentElement.classList.add("dark-mode");
  } else {
    document.documentElement.classList.remove("dark-mode");
  }
  localStorage.setItem("dashboardTheme", theme === "dark" ? "dark" : "light");
  updateThemeMenuState();
  refreshOverlayColors();
  if (typeof window.syncSidebarTheme === 'function') {
    try { window.syncSidebarTheme(theme === 'dark'); } catch (e) {}
  }
}

/* Briefly enable the CSS cross-fade (body.is-theming, see dashboard.css) so
   a user-initiated switch animates instead of snapping. Never used on page
   load — the initial setTheme(savedTheme) in initDashboard stays instant. */
let themingTimer = null;
function pulseThemeTransition() {
  let reduceMotion = false;
  try {
    reduceMotion = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (e) { /* ignore */ }
  if (reduceMotion) return;
  document.body.classList.add("is-theming");
  if (themingTimer) window.clearTimeout(themingTimer);
  themingTimer = window.setTimeout(function () {
    document.body.classList.remove("is-theming");
    themingTimer = null;
  }, 400);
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
  const isDark = document.documentElement.classList.contains("dark-mode");
  const lightOption = document.getElementById("themeLightOption");
  const darkOption = document.getElementById("themeDarkOption");
  if (lightOption) lightOption.classList.toggle("is-active", !isDark);
  if (darkOption) darkOption.classList.toggle("is-active", isDark);
  if (typeof window.syncSidebarTheme === 'function') {
    try { window.syncSidebarTheme(isDark); } catch (e) {}
  } else {
    // No sidebar script yet — it renders landing-style SVG icons and syncs
    // its own label via shared-sidebar.js, so nothing to swap here.
    var btn = document.getElementById('sidebarThemeToggle');
    if (btn) {
      btn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      btn.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    }
  }
}

function setThemeFromMenu(theme) {
  pulseThemeTransition();
  setTheme(theme);
}

function logoutFromMenu() {
  closeProfileMenu();
  logoutUser();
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
  const nextTheme = document.documentElement.classList.contains("dark-mode") ? "light" : "dark";
  pulseThemeTransition();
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
  const lastFocusedElement = document.activeElement;
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.textContent = body;
  if (confirmBtn) confirmBtn.textContent = confirmText || 'Confirm';
  modal.classList.remove('hidden');

  const getFocusables = () => Array.from(modal.querySelectorAll('button, [href], input, textarea, select'))
    .filter(el => !el.closest('.hidden') && el.offsetParent !== null);

  setTimeout(() => {
    try { cancelBtn.focus(); } catch (e) {}
  }, 30);

  function cleanup() {
    modal.classList.add('hidden');
    confirmBtn.onclick = null;
    cancelBtn.onclick = null;
    modal.onkeydown = null;
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
      try { lastFocusedElement.focus(); } catch (e) {}
    }
  }

  cancelBtn.onclick = cleanup;
  confirmBtn.onclick = function () {
    cleanup();
    onConfirm();
  };

  // Focus trap + Escape to close (mirrors admin modal pattern)
  modal.onkeydown = function (e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusables = getFocusables();
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
}

function logoutUser() {
  const isGuestSession = String(localStorage.getItem("userRole") || "").toLowerCase() === "guest";
  showConfirmModal(
    isGuestSession ? 'Exit guest mode?' : 'Sign Out?',
    isGuestSession
      ? 'Are you sure you want to exit guest mode? Anything you made as a guest stays in that guest session, but you will need to return to it from this browser. Your AI Tutor conversation is cleared.'
      : 'Are you sure you want to sign out? Your AI Tutor conversation is cleared. You will be redirected to the landing page.',
    isGuestSession ? 'Exit guest mode' : 'Sign Out',
    async function () {
      try {
        if (!window.AssemblyLabAuth) throw new Error("Authentication is unavailable.");
        await window.AssemblyLabAuth.signOut({ redirectTo: "/" });
      } catch (error) {
        console.error("Logout error:", error);
        alert("Logout failed. Your session is still active. Please try again.");
      }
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
  return path.indexOf("student-home.html") !== -1 || path.indexOf("professor-home.html") !== -1 || path.indexOf("student-dashboard.html") !== -1 || path.indexOf("professor-dashboard.html") !== -1;
}

function escDashHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderTimelineItems(items) {
  const timeline = document.querySelector(".timeline");
  if (!timeline || !Array.isArray(items) || !items.length) return;
  timeline.innerHTML = items.map(function (item) {
    return "<div><p>" + escDashHtml(item.message || "Activity recorded") + "</p><span>" + escDashHtml(item.time || "Recently") + "</span></div>";
  }).join("");
}

function renderTaskList(items) {
  const taskList = document.querySelector(".task-list");
  if (!taskList || !Array.isArray(items) || !items.length) return;
  taskList.innerHTML = items.map(function (item) {
    return "<li><strong>" + escDashHtml(item.title || "Task") + "</strong><span>" + escDashHtml(item.detail || "") + "</span></li>";
  }).join("");
}

function dashboardElement(id) {
  return document.getElementById(id);
}

function setDashboardHtml(id, html) {
  const element = dashboardElement(id);
  if (element) element.innerHTML = html;
}

// The Continue-learning container itself carries .continue-card (flex + surface).
// When it holds a full lesson card we switch it to a plain block so the card
// stretches to the panel width instead of shrinking as a flex item.
function setContinueCard(html, isLessonCard) {
  const element = dashboardElement("studentContinueCard");
  if (!element) return;
  element.innerHTML = html;
  if (element.classList) element.classList.toggle("continue-card--lesson", !!isLessonCard);
}

function dashboardTimestamp(value) {
  return getSubmittedMs(value) ? formatShortTimestamp(value) : "Recently";
}

function dashboardShortDate(value) {
  const ms = getSubmittedMs(value);
  if (!ms) return "";
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}

// A stored lesson_progress row carries a progress_percent that older sessions
// wrote as the cursor's position, not work done (opening a lesson stored 33%).
// Recompute from the lesson's real steps when we have the content; fall back to
// the stored value only when the content is unavailable.
function dashboardLessonPercent(row, content) {
  const stored = Math.max(0, Math.min(100, Number(row && row.progress_percent) || 0));
  const sections = Array.isArray(content) ? content : [];
  if (!sections.length) return stored;
  const checks = (row && row.progress_data && row.progress_data.section_checks) || {};
  function idAt(section, index) { return String((section && section.content_id) || ("section_" + (index + 1))); }
  function isChallenge(section) { return Boolean(section && section.interaction && String(section.interaction.type || "none") !== "none"); }
  function isSolved(section, index) {
    const entry = checks[idAt(section, index)];
    return Boolean(entry && entry.solved);
  }
  var challengeCount = 0, challengeSolved = 0, stepDone = 0;
  sections.forEach(function (section, index) {
    const challenge = isChallenge(section);
    const solved = isSolved(section, index);
    if (challenge) {
      challengeCount += 1;
      if (solved) challengeSolved += 1;
    }
    if (!challenge || solved) stepDone += 1;
  });
  if (challengeCount) return Math.round((challengeSolved / challengeCount) * 100);
  return Math.round((stepDone / sections.length) * 100);
}

function dashboardAttemptQuizId(attempt) {
  return String((attempt && (attempt.quizId || attempt.quiz_id)) || "");
}

function dashboardAttemptStudentKey(attempt) {
  return String((attempt && (attempt.studentName || attempt.userEmail || attempt.user_id || attempt.userId)) || "Student");
}

function dashboardPercent(attempt) {
  const direct = Number(attempt.percent);
  if (Number.isFinite(direct)) return Math.max(0, Math.min(100, Math.round(direct)));
  const score = Number(attempt.score);
  if (Number.isFinite(score)) return Math.max(0, Math.min(100, Math.round(score <= 1 ? score * 100 : score)));
  const earned = Number(attempt.earnedPoints);
  const total = Number(attempt.totalPoints);
  return total > 0 ? Math.max(0, Math.min(100, Math.round((earned / total) * 100))) : null;
}

/* Three-tier score color so low scores never read as neutral. */
function dashboardScoreClass(percent) {
  if (percent === null || percent === undefined) return "";
  if (window.AssemblyLabGrading.isPass(percent)) return "value-positive";
  if (percent >= 40) return "value-warning";
  return "value-danger";
}

/* SR text equivalent for color-coded scores: sighted users get hue + %,
   SR users hear "72 percent, needs review". Visual text unchanged. */
function dashboardScoreStatus(percent) {
  if (percent === null || percent === undefined) return "awaiting grade";
  if (window.AssemblyLabGrading.isPass(percent)) return "passing";
  if (percent >= 40) return "needs review";
  return "needs support";
}
function dashboardScoreLabel(percent) {
  if (percent === null || percent === undefined) return "Pending, awaiting grade";
  return Math.max(0, Math.min(100, Math.round(percent))) + " percent, " + dashboardScoreStatus(percent);
}
function dashboardScoreValueHtml(percent, extraClass) {
  var cls = "list-row-value" + (extraClass ? " " + extraClass : "");
  var visual = percent === null ? "Pending" : percent + "%";
  return "<b class='" + cls + "'><span aria-hidden='true'>" + visual + "</span><span class='sr-only'>" + dashboardScoreLabel(percent) + "</span></b>";
}

/* Quiet monochrome Feather-style line glyphs (same language as landing
   feature cards / register step cards): 21px, stroke-width 2, currentColor,
   aria-hidden. Ink-colored via CSS, no tile backgrounds. Color variants are
   intentionally collapsed — green/amber/red live only on .list-row-value. */
function dashboardFeatherSvg(inner, size) {
  var s = size || 21;
  return "<svg width=\"" + s + "\" height=\"" + s + "\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\">" + inner + "</svg>";
}
function dashboardActionSvg(name) {
  var maps = {
    "fa-list-check": "<polyline points=\"9 11 12 14 22 4\"></polyline><path d=\"M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11\"></path>",
    "fa-book-open-reader": "<path d=\"M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z\"></path><path d=\"M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z\"></path>",
    "fa-book-open": "<path d=\"M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z\"></path><path d=\"M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z\"></path>",
    "fa-arrow-trend-up": "<polyline points=\"23 6 13.5 15.5 8.5 10.5 1 18\"></polyline><polyline points=\"17 6 23 6 23 12\"></polyline>",
    "fa-microchip": "<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"2\" ry=\"2\"></rect><rect x=\"9\" y=\"9\" width=\"6\" height=\"6\"></rect><line x1=\"9\" y1=\"1\" x2=\"9\" y2=\"4\"></line><line x1=\"15\" y1=\"1\" x2=\"15\" y2=\"4\"></line><line x1=\"9\" y1=\"20\" x2=\"9\" y2=\"23\"></line><line x1=\"15\" y1=\"20\" x2=\"15\" y2=\"23\"></line><line x1=\"20\" y1=\"9\" x2=\"23\" y2=\"9\"></line><line x1=\"20\" y1=\"14\" x2=\"23\" y2=\"14\"></line><line x1=\"1\" y1=\"9\" x2=\"4\" y2=\"9\"></line><line x1=\"1\" y1=\"14\" x2=\"4\" y2=\"14\"></line>"
  };
  return dashboardFeatherSvg(maps[name] || maps["fa-list-check"], 21);
}

function dashboardRows(rows) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter(function (row) {
    const key = String(row.id || ((row.quizId || row.quiz_id || "") + ":" + (row.submittedAt || row.finished_at || row.created_at || "")));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/* Harden: power-user loops + load-failure recovery (Operate mode).
   Additive only — existing render logic, IDs, Supabase wiring,
   skeleton/aria behavior, and type/color tokens stay untouched. */
var DASHBOARD_RETRY_STATE = { student: null, professor: null };
var __dashboardLastError = {};
var __dashboardErrorBound = false;
var __dashboardKeysBound = false;
var __dashboardGAt = 0;

function isDashboardTypingTarget(el) {
  if (!el || !el.tagName) return false;
  var tag = String(el.tagName).toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  try {
    if (el.isContentEditable) return true;
  } catch (e) {}
  return false;
}

function isDashboardModalOpen() {
  try {
    var confirm = document.getElementById("confirmModal");
    if (confirm && !confirm.classList.contains("hidden")) return true;
    var overlay = document.getElementById("profileOverlay");
    if (overlay && overlay.classList.contains("show")) return true;
    var manual = document.querySelector(".manual-review-modal.show");
    if (manual) return true;
    var flyout = document.getElementById("themeFlyout");
    if (flyout && flyout.classList.contains("show")) return true;
    var menu = document.getElementById("profileMenu");
    if (menu && menu.classList.contains("show")) return true;
  } catch (e) {}
  return false;
}

function dashboardSetBusy(id, busy) {
  var el = document.getElementById(id);
  if (el) el.setAttribute("aria-busy", busy ? "true" : "false");
}

/* Distill: N-new badges on disclosure summaries. Wired to the same data that
   renders the lists (recentQuizzes / recentAttempts in renderProfessorDashboard).
   Visual "N new" is aria-hidden; SR hears "N recent assessments/submissions".
   Hidden when empty, loading, or in error so summaries never carry stale counts.
   Additive only — IDs, aria-live/aria-busy, retry/empty, keyboard loop untouched. */
function clearDisclosureCount(badgeId) {
  var badge = document.getElementById(badgeId);
  if (!badge) return;
  try { badge.setAttribute("hidden", ""); } catch (e) {}
  badge.innerHTML = "";
}

function setDisclosureCount(badgeId, count, singular, plural) {
  var badge = document.getElementById(badgeId);
  if (!badge) return;
  var n = Number(count);
  if (!Number.isFinite(n) || n <= 0) {
    clearDisclosureCount(badgeId);
    return;
  }
  var visual = String(Math.floor(n)) + " new";
  var sr = String(Math.floor(n)) + " " + (Math.floor(n) === 1 ? singular : plural);
  try { badge.removeAttribute("hidden"); } catch (e) {}
  badge.innerHTML = "<span aria-hidden='true'>" + escDashHtml(visual) + "</span><span class='sr-only'>" + escDashHtml(sr) + "</span>";
}

function dashboardSkeletonFor(id) {
  if (id === "studentContinueCard") {
    return "<div class='skel-row'><span class='skel skel-ic' aria-hidden='true'></span><span class='skel skel-ln' aria-hidden='true'></span></div><span class='sr-only'>Loading…</span>";
  }
  if (id === "studentDueList") {
    return "<div class='home-lib-rail' aria-hidden='true'>"
      + "<div class='home-lib-card skel'><span class='home-cover'></span><div class='home-card-body'><span class='skel skel-ln'></span><span class='skel skel-ln skel-short'></span></div></div>"
      + "<div class='home-lib-card skel'><span class='home-cover'></span><div class='home-card-body'><span class='skel skel-ln'></span><span class='skel skel-ln skel-short'></span></div></div>"
      + "<div class='home-lib-card skel'><span class='home-cover'></span><div class='home-card-body'><span class='skel skel-ln'></span><span class='skel skel-ln skel-short'></span></div></div>"
      + "</div><span class='sr-only'>Loading…</span>";
  }
  if (id === "studentGradesList" || id === "studentUpNext" || id === "studentLatestWork") {
    return "<div class='skel-row'><span class='skel skel-ic' aria-hidden='true'></span><span class='skel skel-ln' aria-hidden='true'></span></div><div class='skel-row'><span class='skel skel-ic' aria-hidden='true'></span><span class='skel skel-ln' aria-hidden='true'></span></div><div class='skel-row'><span class='skel skel-ic' aria-hidden='true'></span><span class='skel skel-ln' aria-hidden='true'></span></div>";
  }
  if (id === "studentActivityRail") {
    return "<div class='wg-card skel' aria-hidden='true'><span class='wg-cover'></span><span class='skel skel-ln'></span></div><div class='wg-card skel' aria-hidden='true'><span class='wg-cover'></span><span class='skel skel-ln'></span></div><div class='wg-card skel' aria-hidden='true'><span class='wg-cover'></span><span class='skel skel-ln'></span></div><div class='wg-card skel' aria-hidden='true'><span class='wg-cover'></span><span class='skel skel-ln'></span></div><span class='sr-only'>Loading…</span>";
  }
  return "<div class='skel-row'><span class='skel skel-ic' aria-hidden='true'></span><span class='skel skel-ln' aria-hidden='true'></span></div><div class='skel-row'><span class='skel skel-ic' aria-hidden='true'></span><span class='skel skel-ln' aria-hidden='true'></span></div>";
}

function dashboardErrorHtml(title, message, containerId, details) {
  return "<div class='dashboard-error' role='alert'>"
    + "<p class='dashboard-error-title'>" + dashboardFeatherSvg("<circle cx='12' cy='12' r='10'></circle><line x1='12' y1='8' x2='12' y2='12'></line><line x1='12' y1='16' x2='12.01' y2='16'></line>", 16) + "<span>" + escDashHtml(title) + "</span></p>"
    + "<p>" + escDashHtml(message) + "</p>"
    + (details ? "<p class='dashboard-error-details'>" + escDashHtml(String(details).slice(0, 220)) + "</p>" : "")
    + "<div class='dashboard-error-actions'>"
    + "<button type='button' class='dashboard-btn dashboard-btn-secondary dashboard-btn-small' data-dashboard-retry='" + escDashHtml(containerId) + "'>Try again</button>"
    + "<button type='button' class='dashboard-error-copy' data-dashboard-copy='" + escDashHtml(containerId) + "'>Copy details</button>"
    + "</div></div>";
}

function renderDashboardListError(containerId, title, message, details) {
  __dashboardLastError[containerId] = details || message || title;
  dashboardSetBusy(containerId, false);
  // Error/empty states use the plain .continue-card treatment.
  if (containerId === "studentContinueCard") setContinueCard(dashboardErrorHtml(title, message, containerId, details), false);
  else setDashboardHtml(containerId, dashboardErrorHtml(title, message, containerId, details));
  bindDashboardErrorActions();
}

function dashboardShowLoading(containerId) {
  dashboardSetBusy(containerId, true);
  if (containerId === "studentContinueCard") {
    // Skeleton uses the plain .continue-card treatment, not the lesson card.
    setContinueCard(dashboardSkeletonFor(containerId), false);
    return;
  }
  setDashboardHtml(containerId, dashboardSkeletonFor(containerId));
}

function bindDashboardErrorActions() {
  if (__dashboardErrorBound) return;
  __dashboardErrorBound = true;
  document.addEventListener("click", function (event) {
    var retryBtn = event.target && event.target.closest ? event.target.closest("[data-dashboard-retry]") : null;
    if (retryBtn) {
      var rid = retryBtn.getAttribute("data-dashboard-retry");
      handleDashboardRetry(rid, retryBtn);
      return;
    }
    var copyBtn = event.target && event.target.closest ? event.target.closest("[data-dashboard-copy]") : null;
    if (copyBtn) {
      var cid = copyBtn.getAttribute("data-dashboard-copy");
      handleDashboardCopy(cid, copyBtn);
    }
  });
}

function handleDashboardRetry(containerId, btn) {
  var isProf = containerId === "professorRecentActivity" || containerId === "professorNeedsAttention" || containerId === "professorSectionsSnapshot";
  var isStud = containerId === "studentContinueCard" || containerId === "studentDueList" || containerId === "studentGradesList" || containerId === "studentActivityRail" || containerId === "studentUpNext";
  try {
    if (btn) { btn.disabled = true; btn.textContent = "Retrying…"; }
  } catch (e) {}
  if (isProf && DASHBOARD_RETRY_STATE.professor) {
    var st = DASHBOARD_RETRY_STATE.professor;
    ["professorNeedsAttention", "professorRecentActivity", "professorSectionsSnapshot"].forEach(dashboardShowLoading);
    loadProfessorStats(st.userId, st.supabaseClient).catch(function (err) {
      renderProfessorLoadFailure(err);
    });
    return;
  }
  if (isStud && DASHBOARD_RETRY_STATE.student) {
    var ss = DASHBOARD_RETRY_STATE.student;
    ["studentContinueCard", "studentDueList", "studentGradesList", "studentActivityRail", "studentUpNext"].forEach(dashboardShowLoading);
    loadStudentStats(ss.userId, ss.supabaseClient).catch(function (err) {
      renderStudentLoadFailure(err);
    });
    return;
  }
  try {
    if (btn) { btn.disabled = false; btn.textContent = "Try again"; }
  } catch (e) {}
}

function handleDashboardCopy(containerId, btn) {
  var text = __dashboardLastError[containerId] || "Dashboard load failed";
  var done = function () {
    try {
      var orig = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(function () { try { btn.textContent = orig; } catch (e) {} }, 1600);
    } catch (e) {}
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(String(text)).then(done, function () { fallbackDashboardCopy(text, done); });
    } else {
      fallbackDashboardCopy(text, done);
    }
  } catch (e) {
    fallbackDashboardCopy(text, done);
  }
}

function fallbackDashboardCopy(text, done) {
  try {
    var ta = document.createElement("textarea");
    ta.value = String(text);
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  } catch (e) {}
  if (typeof done === "function") done();
}

function dashboardFailureCopy(listLabel, error) {
  var msg = error && (error.message || error.error_description || error.code) ? String(error.message || error.error_description || error.code) : String(error || "Request failed");
  return { message: msg, details: listLabel + ": " + msg };
}

/* Professor priority queue removed — quizzes are auto-graded (2026-09-10). */

function renderProfessorLoadFailure(error) {
  var parts3 = dashboardFailureCopy("Submissions", error);
  renderDashboardListError("professorRecentActivity", "Could not load recent submissions", "Check your connection and try again.", parts3.details);
  var parts2 = dashboardFailureCopy("Attention", error);
  renderDashboardListError("professorNeedsAttention", "Could not load attention list", "Check your connection and try again.", parts2.details);
  var parts4 = dashboardFailureCopy("Sections", error);
  renderDashboardListError("professorSectionsSnapshot", "Could not load sections", "Check your connection and try again.", parts4.details);
  setText("professorStat1Hint", "Could not load — try again");
  setText("professorStat2Hint", "Could not load — try again");
}

function renderStudentLoadFailure(error) {
  var p1 = dashboardFailureCopy("Continue learning", error);
  renderDashboardListError("studentContinueCard", "Could not load your next lesson", "Check your connection and try again.", p1.details);
  var p2 = dashboardFailureCopy("Ongoing quizzes", error);
  renderDashboardListError("studentDueList", "Could not load ongoing quizzes", "Check your connection and try again.", p2.details);
  var p3 = dashboardFailureCopy("Grades", error);
  renderDashboardListError("studentGradesList", "Could not load recent grades", "Check your connection and try again.", p3.details);
  var p4 = dashboardFailureCopy("Activity", error);
  renderDashboardListError("studentActivityRail", "Could not load recent activity", "Check your connection and try again.", p4.details);
}

function bindDashboardKeys() {
  if (__dashboardKeysBound) return;
  __dashboardKeysBound = true;
  document.addEventListener("keydown", function (event) {
    try {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isDashboardModalOpen()) return;
      var path = (window.location.pathname || "").toLowerCase();
      var isStud = path.indexOf("student-home.html") !== -1 || path.indexOf("student-dashboard.html") !== -1;
      var target = event.target;
      var typing = isDashboardTypingTarget(target);
      if (isStud) {
        if (typing) return;
        var now = Date.now();
        if (event.key === "g" || event.key === "G") {
          __dashboardGAt = now;
          return;
        }
        if (now - __dashboardGAt < 800) {
          if (event.key === "l" || event.key === "L") {
            event.preventDefault();
            __dashboardGAt = 0;
            window.location.href = "studentLesson.html";
          } else if (event.key === "r" || event.key === "R") {
            event.preventDefault();
            __dashboardGAt = 0;
            window.location.href = "pastResults.html";
          }
        }
      }
    } catch (e) {}
  });
}

// Stable 0-3 cover index for a lesson key (same hash as the Lessons hub's
// stableCoverIndex) so cover art stays consistent across pages.
function dashboardCoverIndex(key) {
  const s = String(key || "");
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % 4;
}

// Bite question count: lesson_content items that carry an interaction — same
// rule the teacher Lessons page uses for its topic cards.
function dashboardCountQuestions(lesson) {
  const content = Array.isArray(lesson && lesson.lesson_content) ? lesson.lesson_content : [];
  return content.filter(function (x) {
    return x && x.interaction && String(x.interaction.type || "none") !== "none";
  }).length;
}

function renderStudentDashboard(data) {
  const progress = data.progress || [];
  const attempts = data.attempts || [];
  const completedLessons = progress.filter(function (item) { return Boolean(item.completed); }).length;
  const inProgressLessons = progress.filter(function (item) { return !item.completed; });
  const graded = attempts.map(dashboardPercent).filter(function (v) { return v !== null; });
  const avg = graded.length ? Math.round(graded.reduce(function (s, v) { return s + v; }, 0) / graded.length) : null;

  // Posted work carries where it came from: the section(s), the teacher, and
  // when it was posted or last updated. Resolve it once from the assignment
  // links so the Continue card and the rails can name the origin, the way the
  // lesson hub cards do.
  var assigned = (data.assignments && typeof data.assignments === "object") ? data.assignments : null;
  var assignedQuizzes = assigned && Array.isArray(assigned.quizzes) ? assigned.quizzes : [];
  var assignedLessons = assigned && Array.isArray(assigned.lessons) ? assigned.lessons : [];
  var dashClassById = {};
  if (assigned && Array.isArray(assigned.classes)) {
    assigned.classes.forEach(function (c) { if (c && c.id) dashClassById[String(c.id)] = c; });
  }
  var dashProfMap = (assigned && assigned.profMap) || {};
  var dashLessonSeries = (data.lessonSeries && typeof data.lessonSeries === "object") ? data.lessonSeries : {};
  function railLinks(kind) {
    if (!assigned) return [];
    if (kind === "quiz") return Array.isArray(assigned.quizLinks) ? assigned.quizLinks : [];
    return Array.isArray(assigned.lessonLinks) ? assigned.lessonLinks : [];
  }
  function railOrigin(kind, id) {
    var key = kind === "quiz" ? "quiz_id" : "lesson_id";
    // A lesson inside a posted topic has no lesson link of its own; fall back to
    // the topic's link so the card can still name the section and the teacher.
    var seriesId = (kind !== "quiz") ? String(dashLessonSeries[String(id)] || "") : "";
    var out = { section: "", author: "", at: 0, word: "posted" };
    railLinks(kind).forEach(function (link) {
      if (!link) return;
      var matches = String(link[key] || "") === String(id)
        || (seriesId && String(link.series_id || "") === seriesId);
      if (!matches) return;
      var cls = dashClassById[String(link.class_id || "")];
      if (cls) {
        var title = String(cls.title || "").trim();
        if (title && out.section.indexOf(title) === -1) out.section = out.section ? out.section + ", " + title : title;
        var name = dashProfMap[cls.professor_id];
        if (name && out.author.indexOf(name) === -1) out.author = out.author ? out.author + ", " + name : name;
      }
      var posted = getSubmittedMs(link.created_at);
      var updated = getSubmittedMs(link.content_updated_at);
      var best = Math.max(posted, updated);
      if (best > out.at) { out.at = best; out.word = updated > posted ? "updated" : "posted"; }
    });
    return out;
  }
  function railAuthorLine(origin) {
    return (origin && origin.author) ? "<small>By " + escDashHtml(origin.author) + "</small>" : "";
  }
  function railPostedLine(origin) {
    return (origin && origin.at)
      ? "<small>" + (origin.word === "updated" ? "Updated " : "Posted ") + dashboardTimestamp(origin.at) + "</small>"
      : "";
  }

  // Hero pill
  const heroPill = document.getElementById("heroPill");
  if (heroPill) {
    heroPill.textContent = !progress.length
      ? "Join your first lesson"
      : (inProgressLessons.length ? inProgressLessons.length + " in progress" : "All caught up");
  }
  // Strip
  try {
    var sc = document.getElementById("stripCompleted");
    if (sc) sc.textContent = String(completedLessons);
    var si = document.getElementById("stripInProgress");
    if (si) si.textContent = String(inProgressLessons.length);
    var sa = document.getElementById("stripAvg");
    if (sa) sa.textContent = avg === null ? "--" : avg + "%";
    var sq = document.getElementById("stripStreak");
    if (sq) sq.textContent = String(attempts.length);
  } catch(e){}

  const nextLesson = progress.slice().sort(function (a, b) {
    return getSubmittedMs(b.last_accessed_at || b.updated_at) - getSubmittedMs(a.last_accessed_at || a.updated_at);
  }).find(function (item) { return !item.completed; }) || progress[0];

  if (nextLesson) {
    const nextLessonId = String(nextLesson.lesson_id || "");
    const computedPercent = (data.lessonProgress && Object.prototype.hasOwnProperty.call(data.lessonProgress, nextLessonId))
      ? Number(data.lessonProgress[nextLessonId])
      : null;
    const progressPercent = (computedPercent === null || !isFinite(computedPercent))
      ? Math.max(0, Math.min(100, Number(nextLesson.progress_percent) || 0))
      : Math.max(0, Math.min(100, computedPercent));
    // Render the SAME unified lesson card used by the Lessons hub and the
    // teacher Lessons page (pastel cover band, title, progress, Continue).
    // Same deterministic cover hash so the art matches everywhere.
    const lessonCover = "cover-" + dashboardCoverIndex(nextLesson.lesson_id || nextLesson.lesson_title);
    // A continued lesson inside a POSTED topic is represented by its topic
    // (the lesson-hub rule): the card shows the topic title, whole-topic
    // progress, and opens the series. Anything else keeps the lone-lesson
    // card that opens the lesson directly.
    const nextSeriesId = String(dashLessonSeries[nextLessonId] || "");
    const dashSeriesTotals = (data.seriesLessonTotals && typeof data.seriesLessonTotals === "object") ? data.seriesLessonTotals : {};
    var continueSeries = null;
    if (nextSeriesId && assigned && Array.isArray(assigned.series)) {
      continueSeries = assigned.series.filter(function (s) { return s && String(s.id) === nextSeriesId; })[0] || null;
    }
    const lessonOrigin = railOrigin("lesson", nextLesson.lesson_id);
    var lessonMeta = [];
    if (lessonOrigin.author) lessonMeta.push("By " + escDashHtml(lessonOrigin.author));
    if (lessonOrigin.section) lessonMeta.push("Class: " + escDashHtml(lessonOrigin.section));
    if (lessonOrigin.at) lessonMeta.push((lessonOrigin.word === "updated" ? "Updated " : "Posted ") + dashboardTimestamp(lessonOrigin.at));
    var seriesMemberRows = [];
    if (continueSeries) {
      seriesMemberRows = progress.filter(function (r) { return String(dashLessonSeries[String((r && r.lesson_id) || "")] || "") === nextSeriesId; });
    }
    var seriesTotal = continueSeries ? (Number(dashSeriesTotals[nextSeriesId]) || seriesMemberRows.length) : 0;
    if (continueSeries && seriesTotal > 0) {
      const seriesDone = seriesMemberRows.filter(function (r) { return !!r.completed; }).length;
      const seriesComplete = seriesDone >= seriesTotal;
      const seriesLatestMs = seriesMemberRows.reduce(function (acc, r) { return Math.max(acc, getSubmittedMs(r.last_accessed_at || r.updated_at)); }, 0);
      const seriesTitle = String(continueSeries.title || "Untitled topic");
      const seriesDesc = seriesComplete
        ? "Completed. Review the topic anytime."
        : (seriesDone + " of " + seriesTotal + " lessons done" + (seriesLatestMs ? " \u00b7 Last opened " + dashboardTimestamp(seriesLatestMs) : ""));
      setContinueCard(
        "<a class='dashboard-lesson-card' href='series-take.html?seriesId=" + encodeURIComponent(nextSeriesId) + "' aria-label='" + (seriesComplete ? "Review topic: " : "Continue topic: ") + escDashHtml(seriesTitle) + "'>"
        + "<div class='lesson-card-cover cover-" + dashboardCoverIndex("series:" + nextSeriesId) + "' aria-hidden='true'><i class='fa-solid fa-book-open'></i></div>"
        + "<div class='lesson-card-main'>"
        + "<h4 class='library-title'>" + escDashHtml(seriesTitle) + "</h4>"
        + "<p class='library-desc'>" + seriesDesc + "</p>"
        + (lessonMeta.length ? "<p class='card-meta'>" + lessonMeta.join(" \u00b7 ") + "</p>" : "")
        + "</div></a>", true);
    } else {
      const lessonHref = "lesson-take.html?lessonId=" + encodeURIComponent(nextLesson.lesson_id || "");
      // "Complete" means the lesson is finished. An opened-but-unfinished lesson
      // reads as in progress so a partial section count is not mistaken for a
      // finished lesson.
      const lessonDesc = nextLesson.completed
        ? "Completed. Review the lesson anytime."
        : (progressPercent > 0
          ? progressPercent + "% done \u00b7 Last opened " + dashboardTimestamp(nextLesson.last_accessed_at)
          : "In progress \u00b7 Last opened " + dashboardTimestamp(nextLesson.last_accessed_at));
      setContinueCard(
        "<a class='dashboard-lesson-card' href='" + lessonHref + "' aria-label='" + (nextLesson.completed ? "Review lesson: " : "Continue lesson: ") + escDashHtml(nextLesson.lesson_title || "Untitled Lesson") + "'>"
        + "<div class='lesson-card-cover " + lessonCover + "' aria-hidden='true'><i class='fa-solid fa-book-open'></i></div>"
        + "<div class='lesson-card-main'>"
        + "<h4 class='library-title'>" + escDashHtml(nextLesson.lesson_title || "Untitled Lesson") + "</h4>"
        + "<p class='library-desc'>" + lessonDesc + "</p>"
        + (lessonMeta.length ? "<p class='card-meta'>" + lessonMeta.join(" \u00b7 ") + "</p>" : "")
        + "</div></a>", true);
    }
  } else {
    setContinueCard("<div class='continue-card-icon' aria-hidden='true'>" + dashboardFeatherSvg("<circle cx=\"12\" cy=\"12\" r=\"10\"></circle><polygon points=\"16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76\"></polygon>", 21) + "</div><div class='continue-card-copy'><strong>Start your first lesson</strong><span>Join a lesson from the Lessons hub to begin building your learning history.</span></div><a class='dashboard-btn dashboard-btn-primary dashboard-btn-small' href='studentLesson.html'>Browse lessons " + dashboardFeatherSvg("<line x1=\"5\" y1=\"12\" x2=\"19\" y2=\"12\"></line><polyline points=\"12 5 19 12 12 19\"></polyline>", 14) + "</a>", false);
  }

  // Deadlines pool: assigned quizzes that carry a due date and have no attempt
  // yet. Lessons have no due dates in the data model, so they never qualify.
  // Shared by the Ongoing panel (cards) and the Recent activity rail.
  var attemptedQuizIds = {};
  attempts.forEach(function (a) {
    var qid = dashboardAttemptQuizId(a);
    if (qid) attemptedQuizIds[qid] = true;
  });
  var doneLessonIds = {};
  progress.forEach(function (item) {
    if (item && item.completed && item.lesson_id) doneLessonIds[String(item.lesson_id)] = true;
  });
  var nowMs = Date.now();
  var datedDue = [];
  assignedQuizzes.forEach(function (q) {
    if (!q || !q.id || attemptedQuizIds[String(q.id)]) return;
    var dueMs = getSubmittedMs(q.dueAt);
    if (!dueMs) return;
    datedDue.push({ ref: q, dueMs: dueMs });
  });
  datedDue.sort(function (a, b) { return a.dueMs - b.dueMs; });

  // Recent grades: latest attempts with color-coded scores.
  const recentAttempts = attempts.slice().sort(function (a, b) { return getSubmittedMs(b.submittedAt || b.finished_at || b.created_at) - getSubmittedMs(a.submittedAt || a.finished_at || a.created_at); }).slice(0, 3);
  var gradesHtml = recentAttempts.length ? recentAttempts.map(function (attempt) {
    const percent = dashboardPercent(attempt);
    return "<div class='dashboard-list-row'><div class='list-row-icon' aria-hidden='true'>" + dashboardFeatherSvg("<polyline points=\"9 11 12 14 22 4\"></polyline><path d=\"M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11\"></path>", 21) + "</div><div class='list-row-copy'><strong>" + escDashHtml(attempt.quizTitle || attempt.quiz_title || "Quiz attempt") + "</strong><span>" + dashboardTimestamp(attempt.submittedAt || attempt.finished_at || attempt.created_at) + "</span></div>" + dashboardScoreValueHtml(percent, dashboardScoreClass(percent)) + "</div>";
  }).join("") : "<div class='dashboard-empty-state'>" + dashboardFeatherSvg("<circle cx=\"12\" cy=\"12\" r=\"10\"></circle><polyline points=\"12 6 12 12 16 14\"></polyline>", 16) + "<span>No graded quizzes yet — scores land here.</span></div>";
  setDashboardHtml("studentGradesList", gradesHtml);

  // Recent activity rail: cover cards, Wayground-style. Unattempted assigned
  // work first (actionable), then latest graded attempts with accuracy bars.
  var coverIdx = 0;
  function nextStudentCover() { var c = coverIdx; coverIdx = (coverIdx + 1) % 4; return c; }
  function railAssignedCard(kind, href, title, sub, dueMs, origin) {
    var dueBadge = "";
    if (kind === "quiz") {
      dueBadge = !dueMs ? "Assigned quiz"
        : (dueMs < nowMs ? "Overdue · " + dashboardShortDate(dueMs)
        : "Due " + dashboardShortDate(dueMs));
    } else {
      dueBadge = "Assigned lesson";
    }
    var iconClass = kind === "quiz" ? "fa-clipboard-list" : "fa-book-open";
    return "<a class='home-lib-card' href='" + href + "' aria-label='Open " + kind + ": " + escDashHtml(title) + "'>"
      + "<span class='home-cover cover-" + nextStudentCover() + "' aria-hidden='true'>"
      + "<i class='fa-solid " + iconClass + "'></i>"
      + "<span class='cover-qs'>" + escDashHtml(dueBadge) + "</span>"
      + "</span>"
      + "<div class='home-card-body'>"
      + "<strong>" + escDashHtml(title) + "</strong>"
      + "<small>" + escDashHtml(sub) + "</small>"
      + railAuthorLine(origin)
      + railPostedLine(origin)
      + "</div>"
      + "</a>";
  }
  var railCards = [];
  datedDue.slice(0, 4).forEach(function (entry) {
    var q = entry.ref;
    var qOrigin = railOrigin("quiz", q.id);
    railCards.push(railAssignedCard("quiz", "quiz-take.html?quiz=" + encodeURIComponent(q.id), q.title || "Quiz", qOrigin.section ? "Class: " + qOrigin.section : "Assigned quiz", getSubmittedMs(q.dueAt), qOrigin));
  });
  var railUndated = assignedQuizzes.filter(function (q) { return q && q.id && !attemptedQuizIds[String(q.id)] && !getSubmittedMs(q.dueAt); }).slice(0, 2)
    .concat(assignedLessons.filter(function (l) { return l && l.id && !doneLessonIds[String(l.id)]; }).slice(0, 2));
  railUndated.forEach(function (item) {
    var isQuiz = attemptedQuizIds !== null && assignedQuizzes.indexOf(item) !== -1;
    if (isQuiz) {
      var iOrigin = railOrigin("quiz", item.id);
      railCards.push(railAssignedCard("quiz", "quiz-take.html?quiz=" + encodeURIComponent(item.id), item.title || "Quiz", iOrigin.section ? "Class: " + iOrigin.section : "Assigned quiz", 0, iOrigin));
    } else {
      railCards.push(railAssignedCard("lesson", "lesson-take.html?lessonId=" + encodeURIComponent(item.id), item.title || "Lesson", "Assigned lesson", 0, railOrigin("lesson", item.id)));
    }
  });
  attempts.slice().sort(function (a, b) { return getSubmittedMs(b.submittedAt || b.finished_at || b.created_at) - getSubmittedMs(a.submittedAt || a.finished_at || a.created_at); }).slice(0, 6).forEach(function (attempt) {
    var pct = dashboardPercent(attempt);
    var gradePill = pct === null ? "Graded" : (pct + "% accuracy");
    var attemptQuizId = dashboardAttemptQuizId(attempt);
    var aOrigin = railOrigin("quiz", attemptQuizId);
    var subText = (aOrigin.section ? aOrigin.section + " \u00b7 " : "") + dashboardTimestamp(attempt.submittedAt || attempt.finished_at || attempt.created_at);
    // Open the quiz itself — its attempt strip carries this score — rather than
    // the standalone records page, so every rail card lands on a quiz.
    var attemptHref = attemptQuizId ? "quiz-take.html?quiz=" + encodeURIComponent(attemptQuizId) : "studentQuiz.html";
    railCards.push("<a class='home-lib-card' href='" + attemptHref + "' aria-label='Open quiz: " + escDashHtml(attempt.quizTitle || attempt.quiz_title || "Quiz attempt") + "'>"
      + "<span class='home-cover cover-" + nextStudentCover() + "' aria-hidden='true'>"
      + "<i class='fa-solid fa-clipboard-check'></i>"
      + "<span class='cover-qs'>" + escDashHtml(gradePill) + "</span>"
      + "</span>"
      + "<div class='home-card-body'>"
      + "<strong>" + escDashHtml(attempt.quizTitle || attempt.quiz_title || "Quiz attempt") + "</strong>"
      + "<small>" + escDashHtml(subText) + "</small>"
      + railAuthorLine(aOrigin)
      + "</div>"
      + "</a>");
  });
  var railHtml = railCards.slice(0, 8).join("");
  if (!railHtml) {
    railHtml = "<div class='dashboard-empty-state dashboard-empty-state--panel'>"
      + "<span class='dashboard-empty-icon' aria-hidden='true'>" + dashboardFeatherSvg("<polyline points=\"22 12 18 12 15 21 9 3 6 12 2 12\"></polyline>", 26) + "</span>"
      + "<strong>Nothing here yet</strong><span class='dashboard-empty-copy'>Join a class with your class code to see your quizzes and lessons here.</span>"
      + "</div>";
  }
  setDashboardHtml("studentActivityRail", railHtml);

  // Ongoing panel: assigned quizzes whose deadline has NOT passed. A past
  // deadline means the quiz is ended (same vocabulary as the teacher quiz
  // tabs), so ended quizzes drop off this panel entirely. Cover cards, so the
  // panel reads like the Recent activity rail instead of a table of rows.
  var ongoingDue = datedDue.filter(function (entry) { return entry.dueMs > nowMs; });
  var ongoingHtml = ongoingDue.slice(0, 6).map(function (entry) {
    var q = entry.ref;
    var ongoingOrigin = railOrigin("quiz", q.id);
    return railAssignedCard("quiz", "quiz-take.html?quiz=" + encodeURIComponent(q.id), q.title || "Quiz", ongoingOrigin.section ? "Class: " + ongoingOrigin.section : "Assigned quiz", entry.dueMs, ongoingOrigin);
  }).join("");
  if (ongoingHtml) {
    ongoingHtml = "<div class='home-lib-rail' id='studentDueRail'>" + ongoingHtml + "</div>";
  } else {
    ongoingHtml = "<div class='dashboard-empty-state dashboard-empty-state--panel'>"
      + "<span class='dashboard-empty-icon' aria-hidden='true'>" + dashboardFeatherSvg("<circle cx=\"12\" cy=\"12\" r=\"10\"></circle><polyline points=\"12 6 12 12 16 14\"></polyline>", 26) + "</span>"
      + (assigned
        ? "<strong>Nothing ongoing right now</strong><span class='dashboard-empty-copy'>Assigned quizzes stay here until their deadline passes.</span>"
        : "<strong>No assigned work yet</strong><span class='dashboard-empty-copy'>Join a class to see your assigned quizzes and lessons here.</span>")
      + "</div>";
  }
  setDashboardHtml("studentDueList", ongoingHtml);
  try {
    var dueHint = document.getElementById("studentDueHint");
    if (dueHint) {
      // The empty state already explains the situation — drop the duplicate hint.
      dueHint.textContent = ongoingDue.length ? "Nearest deadline first." : "";
      dueHint.style.display = ongoingDue.length ? "" : "none";
    }
  } catch(e){}

  wireHomeLibRailControls();

  ["studentContinueCard", "studentDueList", "studentGradesList", "studentActivityRail"].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.setAttribute("aria-busy", "false");
  });
}

async function loadStudentStats(userId, supabaseClient) {
  DASHBOARD_RETRY_STATE.student = { userId: userId, supabaseClient: supabaseClient };
  bindDashboardErrorActions();
  bindDashboardKeys();
  const results = await Promise.all([
    supabaseClient.from("lesson_progress").select("*").eq("student_id", userId).order("last_accessed_at", { ascending: false }).limit(50),
    supabaseClient.from("quiz_attempts").select("*").eq("user_id", userId).limit(50),
    supabaseClient.from("quiz_attempts").select("*").eq("userId", userId).limit(50)
  ]);
  const progressError = Boolean(results[0].error);
  const attemptsError = Boolean(results[1].error && results[2].error);
  if (progressError) {
    var perr = dashboardFailureCopy("Continue learning", results[0].error);
    __dashboardLastError["studentContinueCard"] = perr.details;
    __dashboardLastError["studentDueList"] = perr.details;
    renderStudentLoadFailure(results[0].error);
    return;
  }
  const attempts = (results[1].error ? [] : (results[1].data || [])).concat(results[2].error ? [] : (results[2].data || []));
  const attemptRows = dashboardRows(attempts);
  // Progress rows name a lesson, not the topic it belongs to. Look the topics
  // up so a lesson posted inside a topic can still resolve its section origin
  // from the topic's assignment link.
  const progressRows = results[0].error ? [] : (results[0].data || []);
  var lessonSeries = {};
  var lessonProgress = {};
  try {
    var progressLessonIds = progressRows.map(function (row) { return String((row && row.lesson_id) || ""); }).filter(Boolean);
    if (progressLessonIds.length) {
      const lessonRes = await supabaseClient.from("lessons").select("id,series_id,lesson_content").in("id", progressLessonIds);
      var lessonContentById = {};
      (lessonRes && lessonRes.data ? lessonRes.data : []).forEach(function (l) {
        if (!l || !l.id) return;
        if (l.series_id) lessonSeries[String(l.id)] = String(l.series_id);
        lessonContentById[String(l.id)] = l.lesson_content;
      });
      // Stored percentages were written as the cursor position, so recompute
      // each from the lesson's real solved steps before showing it.
      progressRows.forEach(function (row) {
        var id = String((row && row.lesson_id) || "");
        if (id) lessonProgress[id] = dashboardLessonPercent(row, lessonContentById[id]);
      });
    }
  } catch (e) { lessonSeries = {}; lessonProgress = {}; }
  // Total published lessons per topic, so a continued lesson inside a topic
  // can roll up to whole-topic progress ("N of M lessons done", the same rule
  // series-take.html uses). Same query shape as the lesson hub; without the
  // counts the card falls back to the lessons the student has opened.
  var seriesLessonTotals = {};
  try {
    var touchedSeriesIds = [];
    Object.keys(lessonSeries).forEach(function (lid) {
      var sid = String(lessonSeries[lid] || "");
      if (sid && touchedSeriesIds.indexOf(sid) === -1) touchedSeriesIds.push(sid);
    });
    if (touchedSeriesIds.length) {
      const totalsRes = await supabaseClient.from("lessons").select("id,series_id").in("series_id", touchedSeriesIds).eq("status", "published");
      (totalsRes && totalsRes.data ? totalsRes.data : []).forEach(function (row) {
        if (!row || !row.series_id) return;
        var key = String(row.series_id);
        seriesLessonTotals[key] = (seriesLessonTotals[key] || 0) + 1;
      });
    }
  } catch (e) { seriesLessonTotals = {}; }
  var assignments = null;
  try {
    if (window.AssemblyLabSections && typeof window.AssemblyLabSections.myAssignments === "function") {
      assignments = await window.AssemblyLabSections.myAssignments(userId);
    }
  } catch (e) { assignments = null; }
  renderStudentDashboard({ progress: progressRows, attempts: attemptRows, assignments: assignments, lessonSeries: lessonSeries, lessonProgress: lessonProgress, seriesLessonTotals: seriesLessonTotals });
  if (attemptsError) {
    var aerr = dashboardFailureCopy("Grades", results[1].error || results[2].error);
    renderDashboardListError("studentGradesList", "Could not load recent grades", "Check your connection and try again.", aerr.details);
  }
}

// ---- Home library carousel (Published lessons & quizzes) ----
// Horizontal snap rail + prev/next arrows + mouse drag-to-scroll + eased
// wheel glide (same interaction set as the quiz carousel on studentQuiz.html).
const homeLibRail = { track: null, prev: null, next: null, dragging: false, moved: false, ticking: false, startX: 0, startLeft: 0, wheelAnim: 0, wheelTarget: 0, lastWheelTs: 0, wheelAccum: 0 };

function homeLibRailReducedMotion() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function homeLibRailStep() {
  const track = homeLibRail.track;
  if (!track) return 210;
  const card = track.querySelector(".home-lib-card");
  const w = card ? card.getBoundingClientRect().width + 12 : 210;
  return Math.max(180, Math.round(w * 2));
}

// One card (plus gap) — the wheel advances exactly one card per notch.
function homeLibRailCardStep() {
  const track = homeLibRail.track;
  if (!track) return 220;
  const card = track.querySelector(".home-lib-card");
  return card ? Math.max(140, Math.round(card.getBoundingClientRect().width + 12)) : 220;
}

function homeLibRailUpdate() {
  const track = homeLibRail.track;
  if (!track || !homeLibRail.prev || !homeLibRail.next) return;
  const max = track.scrollWidth - track.clientWidth;
  const can = max > 8;
  homeLibRail.prev.disabled = !can || track.scrollLeft <= 4;
  homeLibRail.next.disabled = !can || track.scrollLeft >= max - 4;
}

function homeLibRailSnapTarget(track, target) {
  const cards = track.querySelectorAll(".home-lib-card");
  if (cards.length === 0) return target;
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < cards.length; i++) {
    const edge = cards[i].offsetLeft;
    const dist = Math.abs(edge - target);
    if (dist < bestDist) { bestDist = dist; best = edge; }
  }
  return best;
}

function homeLibRailCancelGlide() {
  const rail = homeLibRail;
  if (rail.wheelAnim) { cancelAnimationFrame(rail.wheelAnim); rail.wheelAnim = 0; }
  if (rail.track) rail.track.classList.remove("gliding");
}

// Glide with the browser's own smooth scrolling rather than a hand-rolled rAF
// loop, so the library rail feels exactly like the student rail (which relies
// on native scrolling + CSS scroll-snap). The destination is always a card edge,
// so scroll-snap stays satisfied and re-targeting mid-flight stays smooth.
function homeLibRailWheelTo(track, target) {
  const rail = homeLibRail;
  const max = track.scrollWidth - track.clientWidth;
  const dest = Math.max(0, Math.min(max, homeLibRailSnapTarget(track, target)));
  rail.wheelTarget = dest;
  homeLibRailCancelGlide();
  if (homeLibRailReducedMotion()) {
    track.scrollLeft = dest;
    homeLibRailUpdate();
    return;
  }
  try {
    track.scrollTo({ left: dest, behavior: "smooth" });
  } catch (e) {
    track.scrollLeft = dest;
  }
  homeLibRailUpdate();
}

function wireHomeLibRailControls() {
  // Professor rail (arrows) + student rail (native swipe/drag/wheel only).
  // Both share .home-lib-rail drag/wheel wiring; arrows are professor-only.
  var studentTrack = document.getElementById("studentActivityRail");
  if (studentTrack) wireHomeLibRailTrack(studentTrack, null, null);
  var dueTrack = document.getElementById("studentDueRail");
  if (dueTrack) wireHomeLibRailTrack(dueTrack, null, null);
  const track = document.getElementById("professorLibRail");
  const prev = document.getElementById("libRailPrev");
  const next = document.getElementById("libRailNext");
  if (!track || !prev || !next) return;
  wireHomeLibRailTrack(track, prev, next);
}

function wireHomeLibRailTrack(track, prev, next) {
  if (!track) return;
  if (track.dataset.libRailWired === "true") {
    // Re-render replaced innerHTML: re-point shared state, refresh arrows.
    if (track.id === "professorLibRail") {
      homeLibRail.track = track;
      homeLibRail.prev = prev || homeLibRail.prev;
      homeLibRail.next = next || homeLibRail.next;
      homeLibRailUpdate();
    }
    return;
  }
  track.dataset.libRailWired = "true";
  if (track.id === "professorLibRail") {
    homeLibRail.track = track;
    homeLibRail.prev = prev;
    homeLibRail.next = next;
  }

  if (__homeLibRailWired.prev !== prev && prev) {
    __homeLibRailWired.prev = prev;
    prev.addEventListener("click", function () {
      if (homeLibRail.track) homeLibRailWheelTo(homeLibRail.track, homeLibRail.track.scrollLeft - homeLibRailStep());
      setTimeout(homeLibRailUpdate, 350);
    });
  }
  if (__homeLibRailWired.next !== next && next) {
    __homeLibRailWired.next = next;
    next.addEventListener("click", function () {
      if (homeLibRail.track) homeLibRailWheelTo(homeLibRail.track, homeLibRail.track.scrollLeft + homeLibRailStep());
      setTimeout(homeLibRailUpdate, 350);
    });
  }

  // Per-track listeners use the closure `track` (never the shared singleton),
  // so the student rail scrolls its own cards even though the professor
  // arrows drive homeLibRail.track. Shared drag state still routes through
  // homeLibRail, but only while THIS track is the drag source.
  var isProfTrack = track.id === "professorLibRail";
  track.addEventListener("scroll", function () {
    if (!isProfTrack) return;
    if (homeLibRail.ticking) return;
    homeLibRail.ticking = true;
    requestAnimationFrame(function () { homeLibRail.ticking = false; homeLibRailUpdate(); });
  }, { passive: true });

  track.addEventListener("wheel", function (e) {
    if (e.ctrlKey) return;
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const max = track.scrollWidth - track.clientWidth;
    if (max <= 8) return;
    const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? track.clientWidth : 1);
    const delta = e.deltaY * unit;
    if (!delta) return;
    const now = Date.now();
    if (now - homeLibRail.lastWheelTs > 400) homeLibRail.wheelAccum = 0;
    if (homeLibRail.wheelAccum && (homeLibRail.wheelAccum > 0) !== (delta > 0)) homeLibRail.wheelAccum = 0;
    const dir = delta > 0 ? 1 : -1;
    const base = track.scrollLeft;
    // At either end, hand the wheel back to the page instead of swallowing it.
    if ((dir > 0 && base >= max - 1) || (dir < 0 && base <= 1)) return;
    homeLibRail.lastWheelTs = now;
    homeLibRail.wheelAccum += delta;
    e.preventDefault();
    // Accumulate small trackpad deltas; one full notch moves one card so the
    // rail never snaps back to where it started.
    const threshold = 60;
    if (Math.abs(homeLibRail.wheelAccum) < threshold) return;
    homeLibRail.wheelAccum -= dir * threshold;
    const wheelCard = track.querySelector(".home-lib-card");
    const wheelStep = wheelCard ? Math.max(140, Math.round(wheelCard.getBoundingClientRect().width + 12)) : 220;
    const target = Math.max(0, Math.min(max, base + dir * wheelStep));
    homeLibRailWheelTo(track, target);
  }, { passive: false });

  track.addEventListener("pointerdown", function (e) {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    homeLibRail.dragging = true;
    homeLibRail.moved = false;
    homeLibRail.startX = e.clientX;
    homeLibRail.startLeft = track.scrollLeft;
    homeLibRail.dragTrack = track;
  });

  track.addEventListener("click", function (e) {
    if (homeLibRail.moved && homeLibRail.dragTrack === track) {
      e.stopPropagation();
      e.preventDefault();
      homeLibRail.moved = false;
    }
  }, true);

  if (isProfTrack) {
    homeLibRailUpdate();
    if (window.requestAnimationFrame) {
      window.requestAnimationFrame(function () { homeLibRailUpdate(); });
    }
  }
}

var __homeLibRailWired = { prev: null, next: null };

(function bindHomeLibRailGlobal() {
  if (window.__homeLibRailGlobal) return;
  window.__homeLibRailGlobal = true;
  window.addEventListener("pointermove", function (e) {
    const rail = homeLibRail;
    if (!rail.dragging || !rail.dragTrack) return;
    const dx = e.clientX - rail.startX;
    if (Math.abs(dx) > 6) {
      rail.moved = true;
      rail.dragTrack.classList.add("dragging");
    }
    if (rail.moved) rail.dragTrack.scrollLeft = rail.startLeft - dx;
  });
  window.addEventListener("pointerup", function () {
    const rail = homeLibRail;
    rail.dragging = false;
    if (rail.dragTrack) rail.dragTrack.classList.remove("dragging");
    rail.dragTrack = null;
  });
  window.addEventListener("resize", function () { homeLibRailUpdate(); });
})();

function renderProfessorDashboard(data) {
  const quizzes = data.quizzes || [];
  const attempts = data.attempts || [];
  const published = quizzes.filter(function (quiz) { return String(quiz.status || "").toLowerCase() === "published"; });
  const scores = attempts.map(dashboardPercent).filter(function (value) { return value !== null; });
  const average = scores.length ? Math.round(scores.reduce(function (sum, value) { return sum + value; }, 0) / scores.length) : null;

  setText("stat1", String(published.length));
  setText("stat2", String(attempts.length));
  setText("professorStat1Hint", quizzes.length ? quizzes.length + " total assessment" + (quizzes.length === 1 ? "" : "s") : "Create your first assessment");
  setText("professorStat2Hint", average === null ? "Awaiting graded submissions" : "Class average " + average + "% — " + attempts.length + " submission" + (attempts.length === 1 ? "" : "s"));

  const recentAttempts = attempts.slice().sort(function (a, b) { return getSubmittedMs(b.submittedAt || b.created_at) - getSubmittedMs(a.submittedAt || a.created_at); }).slice(0, 4);
  const studentProfiles = data.studentProfileMap || {};
  setDashboardHtml("professorRecentActivity", recentAttempts.length ? recentAttempts.map(function (attempt) {
    const percent = dashboardPercent(attempt);
    const uid = String(attempt.user_id || attempt.userId || "");
    const prof = uid ? studentProfiles[uid] : null;
    const pfp = prof ? (prof.profilePhotoDataUrl || prof.profilePhotoUrl) : (attempt.profilePhotoDataUrl || attempt.profilePhotoUrl || "");
    const name = attempt.studentName || (prof ? (prof.firstname + " " + prof.lastname).trim() : "") || attempt.userEmail || "Student submission";
    const initials = name.split(" ").map(function (n) { return n[0]; }).filter(Boolean).slice(0, 2).join("").toUpperCase() || "S";
    const avatarHtml = pfp
      ? "<img class='list-row-avatar' src='" + escDashHtml(pfp) + "' alt='" + escDashHtml(name) + "' />"
      : "<div class='list-row-avatar list-row-avatar-initials' aria-hidden='true'>" + escDashHtml(initials) + "</div>";
    return "<div class='dashboard-list-row'>" + avatarHtml + "<div class='list-row-copy'><strong>" + escDashHtml(name) + "</strong><span>" + escDashHtml(attempt.quizTitle || "Quiz") + " \u00b7 " + dashboardTimestamp(attempt.submittedAt || attempt.created_at) + "</span></div>" + dashboardScoreValueHtml(percent, "") + "</div>";
  }).join("") : "<div class='dashboard-empty-state'>" + dashboardFeatherSvg("<circle cx=\"12\" cy=\"12\" r=\"10\"></circle><polyline points=\"12 6 12 12 16 14\"></polyline>", 16) + "<span>Publish a quiz, share the code, submissions land here.</span></div>");


  // Needs attention: low-pass-rate quizzes (2+ attempts, average below the pass
  // mark) and struggling students (2+ attempts, avg under 60). Auto-graded only.
  var quizGroups = {};
  attempts.forEach(function (attempt) {
    var qid = dashboardAttemptQuizId(attempt);
    var pct = dashboardPercent(attempt);
    if (!qid || pct === null) return;
    if (!quizGroups[qid]) quizGroups[qid] = { title: attempt.quizTitle || attempt.quiz_title || "Quiz", scores: [] };
    quizGroups[qid].scores.push(pct);
  });
  var weakQuizzes = Object.keys(quizGroups).map(function (qid) {
    var g = quizGroups[qid];
    var avgQ = Math.round(g.scores.reduce(function (s, v) { return s + v; }, 0) / g.scores.length);
    return { id: qid, title: g.title, avg: avgQ, n: g.scores.length };
  }).filter(function (q) { return q.n >= 2 && !window.AssemblyLabGrading.isPass(q.avg); })
    .sort(function (a, b) { return a.avg - b.avg; }).slice(0, 2);
  var studentGroups = {};
  attempts.forEach(function (attempt) {
    var key = dashboardAttemptStudentKey(attempt);
    var pct2 = dashboardPercent(attempt);
    if (pct2 === null) return;
    if (!studentGroups[key]) studentGroups[key] = { scores: [] };
    studentGroups[key].scores.push(pct2);
  });
  var weakStudents = Object.keys(studentGroups).map(function (key) {
    var g2 = studentGroups[key];
    var avgS = Math.round(g2.scores.reduce(function (s, v) { return s + v; }, 0) / g2.scores.length);
    return { name: key, avg: avgS, n: g2.scores.length };
  }).filter(function (s) { return s.n >= 2 && s.avg < 60; })
    .sort(function (a, b) { return a.avg - b.avg; }).slice(0, 2);
  var attentionHtml = ""
    + weakQuizzes.map(function (q) {
      return "<a class='dashboard-list-row dashboard-list-link' href='teacherQuiz.html'><div class='list-row-icon' aria-hidden='true'>" + dashboardFeatherSvg("<circle cx='12' cy='12' r='10'></circle><line x1='12' y1='8' x2='12' y2='12'></line><line x1='12' y1='16' x2='12.01' y2='16'></line>", 21) + "</div><div class='list-row-copy'><strong>" + escDashHtml("Low pass rate \u2014 " + q.title) + "</strong><span>" + q.n + " submissions \u00b7 review the lesson</span></div>" + dashboardScoreValueHtml(q.avg, dashboardScoreClass(q.avg)) + "</a>";
    }).join("")
    + weakStudents.map(function (s) {
      return "<a class='dashboard-list-row dashboard-list-link' href='class-activity.html'><div class='list-row-icon' aria-hidden='true'>" + dashboardFeatherSvg("<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"></path><circle cx=\"9\" cy=\"7\" r=\"4\"></circle><polyline points=\"16 11 18 13 22 9\"></polyline>", 21) + "</div><div class='list-row-copy'><strong>" + escDashHtml(s.name) + "</strong><span>May need support \u00b7 " + s.n + " attempts</span></div>" + dashboardScoreValueHtml(s.avg, dashboardScoreClass(s.avg)) + "</a>";
    }).join("");
  if (!attentionHtml) {
    attentionHtml = "<div class='dashboard-empty-state'>" + dashboardFeatherSvg("<polyline points=\"20 6 9 17 4 12\"></polyline>", 16) + "<span>" + (attempts.length ? "No warning signs \u2014 class is on track." : "Publish a quiz, share the code, signals land here.") + "</span></div>";
  }
  setDashboardHtml("professorNeedsAttention", attentionHtml);

  // Per-section snapshot: students, submissions, and average per class.
  var teachClasses = Array.isArray(data.classes) ? data.classes : [];
  var quizClassMap = (data.quizClassMap && typeof data.quizClassMap === "object") ? data.quizClassMap : {};
  var classStudentCounts = (data.classStudentCounts && typeof data.classStudentCounts === "object") ? data.classStudentCounts : {};
  var sectionsHtml = teachClasses.slice(0, 4).map(function (cls) {
    var cid = String((cls && cls.id) || "");
    var title = (cls && cls.title) || "Section";
    var students = Number(classStudentCounts[cid] || 0);
    var classSubs = 0;
    attempts.forEach(function (attempt) {
      var qid = dashboardAttemptQuizId(attempt);
      if (qid && quizClassMap[qid] === cid) classSubs++;
    });
    var sub = students + (students === 1 ? " student" : " students") + " \u00b7 " + classSubs + (classSubs === 1 ? " submission" : " submissions");
    return "<a class='dashboard-list-row dashboard-list-link' href='class-detail.html?classId=" + encodeURIComponent(cid) + "'><div class='list-row-icon' aria-hidden='true'><i class='fa-solid fa-user-group'></i></div><div class='list-row-copy'><strong>" + escDashHtml(title) + "</strong><span>" + escDashHtml(sub) + "</span></div></a>";
  }).join("");
  if (!sectionsHtml) {
    sectionsHtml = "<div class='dashboard-empty-state'><i class='fa-solid fa-user-group' aria-hidden='true'></i><span>No sections yet \u2014 create one in My Sections.</span></div>";
  }
  setDashboardHtml("professorSectionsSnapshot", sectionsHtml);
  setDashboardHtml("professorClassPreview", sectionsHtml);

  // Published lessons & quizzes -> horizontal snap rail carousel.
  var publishedQuizzes = quizzes.filter(function (q) { return String(q.status || "").toLowerCase() === "published"; });
  var publishedLessons = Array.isArray(data.lessons) ? data.lessons.filter(function (l) { return String(l.status || "").toLowerCase() === "published"; }) : [];
  // The library mirrors the teacher Lessons page: a card is a whole TOPIC
  // (lesson_series) with its bites inside, not an individual bite. Group the
  // published bites by series; bites whose series is gone fall back to a card.
  var teacherSeries = Array.isArray(data.series) ? data.series : [];
  var seriesById = {};
  teacherSeries.forEach(function (s) { if (s && s.id) seriesById[String(s.id)] = s; });
  var bitesBySeries = {};
  var ungroupedBites = [];
  publishedLessons.forEach(function (lesson) {
    var sid = lesson && lesson.series_id ? String(lesson.series_id) : "";
    if (sid && seriesById[sid]) (bitesBySeries[sid] = bitesBySeries[sid] || []).push(lesson);
    else ungroupedBites.push(lesson);
  });
  var coverIdx = 0;
  function nextCover() { var c = coverIdx; coverIdx = (coverIdx + 1) % 4; return c; }
  var publishedItems = [];
  publishedQuizzes.forEach(function (quiz) {
    var title = quiz.title || quiz.name || "Untitled quiz";
    var qCount = Array.isArray(quiz.questions) ? quiz.questions.length : (quiz.question_count || 0);
    publishedItems.push({
      ts: getSubmittedMs(quiz.createdAt || quiz.created_at || quiz.updatedAt),
      html: "<a class='home-lib-card' href='teacherQuiz.html' aria-label='Open quiz: " + escDashHtml(title) + "'>"
        + "<span class='home-cover cover-" + nextCover() + "' aria-hidden='true'>"
        + "<i class='fa-solid fa-clipboard-list'></i>"
        + "<span class='cover-qs'>" + (qCount === 1 ? "1 question" : qCount + " questions") + "</span>"
        + "</span>"
        + "<div class='home-card-body'>"
        + "<strong>" + escDashHtml(title) + "</strong>"
        + "<small>Quiz &middot; " + qCount + " question" + (qCount === 1 ? "" : "s") + "</small>"
        + "</div>"
        + "</a>"
    });
  });
  Object.keys(bitesBySeries).forEach(function (sid) {
    var series = seriesById[sid];
    var bites = bitesBySeries[sid];
    var title = series.title || "Untitled topic";
    var qTotal = bites.reduce(function (n, b) { return n + dashboardCountQuestions(b); }, 0);
    publishedItems.push({
      ts: getSubmittedMs(series.updated_at || series.created_at),
      html: "<a class='home-lib-card' href='teacherLesson.html' aria-label='Open topic: " + escDashHtml(title) + "'>"
        + "<span class='home-cover cover-" + nextCover() + "' aria-hidden='true'>"
        + "<i class='fa-solid fa-book-open'></i>"
        + "<span class='cover-qs'>" + bites.length + (bites.length === 1 ? " lesson" : " lessons") + "</span>"
        + "</span>"
        + "<div class='home-card-body'>"
        + "<strong>" + escDashHtml(title) + "</strong>"
        + "<small>Topic &middot; " + qTotal + " question" + (qTotal === 1 ? "" : "s") + "</small>"
        + "</div>"
        + "</a>"
    });
  });
  ungroupedBites.forEach(function (lesson) {
    var title = lesson.title || lesson.name || "Untitled lesson";
    publishedItems.push({
      ts: getSubmittedMs(lesson.createdAt || lesson.created_at || lesson.updatedAt),
      html: "<a class='home-lib-card' href='teacherLesson.html' aria-label='Open lesson: " + escDashHtml(title) + "'>"
        + "<span class='home-cover cover-" + nextCover() + "' aria-hidden='true'>"
        + "<i class='fa-solid fa-book-open'></i>"
        + "</span>"
        + "<div class='home-card-body'>"
        + "<strong>" + escDashHtml(title) + "</strong>"
        + "<small>Lesson</small>"
        + "</div>"
        + "</a>"
    });
  });
  publishedItems.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
  var publishedHtml = publishedItems.length
    ? "<div class='home-lib-rail' id='professorLibRail' aria-label='Published lessons and quizzes'>" + publishedItems.map(function (item) { return item.html; }).join("") + "</div>"
    : "<div class='dashboard-empty-state'>" + dashboardFeatherSvg("<circle cx='12' cy='12' r='10'></circle><line x1='12' y1='8' x2='12' y2='12'></line><line x1='12' y1='16' x2='12.01' y2='16'></line>", 21) + "</div><div class='dashboard-empty-state'>" + dashboardFeatherSvg("<circle cx='12' cy='12' r='10'></circle><line x1='12' y1='8' x2='12' y2='12'></line><line x1='12' y1='16' x2='12.01' y2='16'></line>", 16) + "<span>Nothing published yet — finish a draft to see it here.</span></div>";
  setDashboardHtml("professorPublishedList", publishedHtml);
  wireHomeLibRailControls();
  var ppEl = document.getElementById("professorPublishedList");
  if (ppEl) ppEl.setAttribute("aria-busy", "false");

  ["professorNeedsAttention", "professorRecentActivity", "professorSectionsSnapshot"].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.setAttribute("aria-busy", "false");
  });
}

async function loadProfessorStats(userId, supabaseClient) {
  DASHBOARD_RETRY_STATE.professor = { userId: userId, supabaseClient: supabaseClient };
  bindDashboardErrorActions();
  bindDashboardKeys();
  const quizResults = await Promise.all([
    supabaseClient.from("quizzes").select("*").eq("createdBy", userId).limit(80),
    supabaseClient.from("quizzes").select("*").eq("created_by", userId).limit(80),
    supabaseClient.from("lessons").select("*").eq("created_by", userId).limit(80),
    supabaseClient.from("lesson_series").select("*").eq("created_by", userId).limit(80)
  ]);
  const quizzesFailed = Boolean(quizResults[0].error && quizResults[1].error);
  if (quizzesFailed) {
    renderProfessorLoadFailure(quizResults[0].error || quizResults[1].error);
    return;
  }
  const quizzes = dashboardRows((quizResults[0].error ? [] : (quizResults[0].data || [])).concat(quizResults[1].error ? [] : (quizResults[1].data || [])));
  const lessons = dashboardRows((quizResults[2] && !quizResults[2].error) ? (quizResults[2].data || []) : []);
  const series = dashboardRows((quizResults[3] && !quizResults[3].error) ? (quizResults[3].data || []) : []);
  const quizIds = quizzes.map(function (quiz) { return quiz.id; }).filter(Boolean);
  let attempts = [];
  let attemptsFailed = false;
  let attemptsError = null;
  if (quizIds.length) {
    const attemptResults = await Promise.all([
      supabaseClient.from("quiz_attempts").select("*").in("quizId", quizIds).limit(100),
      supabaseClient.from("quiz_attempts").select("*").in("quiz_id", quizIds).limit(100)
    ]);
    attemptsFailed = Boolean(attemptResults[0].error && attemptResults[1].error);
    attemptsError = attemptResults[0].error || attemptResults[1].error;
    attempts = dashboardRows((attemptResults[0].error ? [] : (attemptResults[0].data || [])).concat(attemptResults[1].error ? [] : (attemptResults[1].data || [])));
  }
  var teacherClasses = [];
  var quizClassMap = {};
  var classStudentCounts = {};
  try {
    var classRes = await supabaseClient.from("classes").select("id,title").eq("professor_id", userId).limit(30);
    if (!classRes.error && Array.isArray(classRes.data)) teacherClasses = classRes.data;
    var teachClassIds = teacherClasses.map(function (c) { return c.id; }).filter(Boolean);
    if (quizIds.length) {
      try {
        var qaRes = await supabaseClient.from("quiz_assignments").select("quiz_id,class_id").in("quiz_id", quizIds).limit(200);
        (qaRes.data || []).forEach(function (r) { if (r && r.quiz_id) quizClassMap[String(r.quiz_id)] = String(r.class_id); });
      } catch (e2) {}
    }
    if (teachClassIds.length) {
      try {
        var csRes = await supabaseClient.from("class_students").select("class_id,student_id").in("class_id", teachClassIds).limit(500);
        (csRes.data || []).forEach(function (r) {
          var k = String(r.class_id);
          classStudentCounts[k] = (classStudentCounts[k] || 0) + 1;
        });
      } catch (e3) {}
    }
  } catch (e) {}
  var studentProfileMap = {};
  if (attempts.length) {
    try {
      var studentUserIds = Array.from(new Set(attempts.map(function (a) { return a.user_id || a.userId; }).filter(Boolean)));
      if (studentUserIds.length) {
        var spRes = await supabaseClient.from("user_profiles").select("id,firstname,lastname,profilePhotoUrl,profilePhotoDataUrl").in("id", studentUserIds).limit(100);
        if (!spRes.error && Array.isArray(spRes.data)) {
          spRes.data.forEach(function (p) { if (p && p.id) studentProfileMap[String(p.id)] = p; });
        }
      }
    } catch (ePfp) {}
  }
  renderProfessorDashboard({ quizzes: quizzes, attempts: attemptsFailed ? [] : attempts, classes: teacherClasses, quizClassMap: quizClassMap, classStudentCounts: classStudentCounts, lessons: lessons, series: series, studentProfileMap: studentProfileMap });
  if (attemptsFailed) {
    var aerr = dashboardFailureCopy("Submissions", attemptsError);
    renderDashboardListError("professorRecentActivity", "Could not load recent submissions", "Check your connection and try again.", aerr.details);
    setText("professorStat2Hint", "Could not load — try again");
  }
  // If quizzes loaded but no attempts yet, ensure assessments list still renders (already done in renderProfessorDashboard)
  
}

// Initialize dashboard with Supabase session
/* Panel-carousel page dots (professor home): one dot per panel in
   #profPanelCarousel. Active dot follows swipe position; tapping a dot
   scroll-snaps to that panel. Dots hide themselves when the rail can't
   scroll (desktop uses display:contents there, so this only runs on
   mobile widths). */
function wirePanelCarouselDots() {
  var carousel = document.getElementById("profPanelCarousel");
  var dotsWrap = document.getElementById("profPanelCarouselDots");
  if (!carousel || !dotsWrap || carousel.dataset.carouselWired === "true") return;

  var pages = Array.prototype.slice.call(carousel.children);
  if (pages.length < 2) return;

  function maxScroll() { return carousel.scrollWidth - carousel.clientWidth; }
  function currentIndex() {
    var max = maxScroll();
    if (max <= 2) return 0;
    var idx = Math.round((carousel.scrollLeft / max) * (pages.length - 1));
    return Math.max(0, Math.min(pages.length - 1, idx));
  }
  function render() {
    var idx = currentIndex();
    dots.forEach(function (dot, i) {
      var active = i === idx;
      dot.classList.toggle("active", active);
      dot.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }
  function syncVisibility() {
    var scrollable = maxScroll() > 2;
    dotsWrap.hidden = !scrollable;
  }

  carousel.dataset.carouselWired = "true";
  dotsWrap.innerHTML = "";
  var dots = pages.map(function (_, i) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "panel-carousel-dot" + (i === 0 ? " active" : "");
    b.setAttribute("aria-pressed", i === 0 ? "true" : "false");
    b.setAttribute("aria-label", "Show panel " + (i + 1) + " of " + pages.length);
    b.addEventListener("click", function () {
      var max = maxScroll();
      var target = pages.length > 1 ? (max * i) / (pages.length - 1) : 0;
      try { carousel.scrollTo({ left: target, behavior: "smooth" }); }
      catch (e) { carousel.scrollLeft = target; }
    });
    dotsWrap.appendChild(b);
    return b;
  });

  var ticking = false;
  carousel.addEventListener("scroll", function () {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () { ticking = false; render(); });
  }, { passive: true });
  window.addEventListener("resize", function () { syncVisibility(); render(); });
  syncVisibility();
  render();
}

async function initDashboard() {
  const path = (window.location.pathname || "").toLowerCase();
  const isDashboardPage = path.indexOf("student-home.html") !== -1 || path.indexOf("professor-home.html") !== -1 || path.indexOf("student-dashboard.html") !== -1 || path.indexOf("professor-dashboard.html") !== -1;
  const isProtectedPage = Boolean(document.body && document.body.getAttribute("data-role"));
  if (!isDashboardPage && !isProtectedPage) {
    return;
  }

  wirePanelCarouselDots();

  try {
    const supabaseClient = window.supabase;
    if (!supabaseClient) {
      console.error("Dashboard: supabase client not found on window");
      window.location.href = "login.html";
      return;
    }

    if (window.AssemblyLabAuth) {
      window.AssemblyLabAuth.watchForSignOut("login.html");
    }

    const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();

    if (sessionError || !session || !session.user) {
      window.location.href = "login.html";
      return;
    }

    // Feature pages that load this shared script need the session guard, but
    // dashboard-only profile and statistics setup should not run on them.
    if (!isDashboardPage) return;

    // shared-profile.js is injected dynamically and may still be loading.
    for (let i = 0; i < 100; i++) {
      if (typeof readDashboardProfileCache === "function" && typeof syncProfileUI === "function") break;
      await new Promise((resolve) => setTimeout(resolve, 20));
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
      student_id: cachedProfile.student_id || "",
      program: cachedProfile.program || "",
      section: cachedProfile.section || "",
      year_level: cachedProfile.year_level ?? "",
      profilePhotoDataUrl: cachedProfile.profilePhotoDataUrl || "",
      profilePhotoUrl: cachedProfile.profilePhotoUrl || "",
      profilePhotoPath: cachedProfile.profilePhotoPath || "",
      profilePhotoPreviewUrl: ""
    };

    // Dashboard content follows the selected workspace, while the cached
    // profile continues to preserve the user's database role.
    const isProfessorWorkspace = pageRole === "professor" || pageRole === "teacher";
    const welcomeFallback = isProfessorWorkspace ? "Professor" : "Student";
    setText("welcomeName", "Welcome back, " + (currentDashboardUser.firstname || welcomeFallback));
    syncProfileUI(currentDashboardUser);

    if (isProfessorWorkspace) {
      setText("welcomeLine", "Create and publish quizzes, track submissions, and use auto-graded results to guide your next lesson.");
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

    // Accounts provisioned with a temporary password must choose their own
    // password before entering the dashboard. Skip re-prompting when this tab
    // has already set one but the flag RPC could not clear it yet.
    if (profileData.must_change_password === true) {
      let passwordSetInTab = false;
      try { passwordSetInTab = sessionStorage.getItem("assemblyLabPasswordSetupDone") === user.id; } catch (e) {}
      if (!passwordSetInTab) {
        window.location.href = "set-password.html";
        return;
      }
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
      student_id: profileData.student_id || "",
      program: profileData.program || "",
      section: profileData.section || "",
      year_level: profileData.year_level ?? "",
      profilePhotoDataUrl: profileData.profilePhotoDataUrl || "",
      profilePhotoUrl: profileData.profilePhotoUrl || "",
      profilePhotoPath: profileData.profilePhotoPath || "",
      profilePhotoPreviewUrl: ""
    };

    writeDashboardProfileCache(currentDashboardUser);
    localStorage.setItem("userRole", role);
    const activeWorkspace = String(localStorage.getItem("assemblyLabActiveWorkspace") || "").trim().toLowerCase();

    // Resolve the dashboard target once from the database role and the
    // selected workspace. Approved teachers are pinned to the teacher
    // workspace (they can no longer switch to the student one); guests keep the
    // stored selection because teacher tools are the point of guest mode.
    const isApprovedTeacher = isProfessorRole(role) && profileData.approved !== false;
    const canUseTeacherWorkspace = isApprovedTeacher || role === "guest";
    let effectiveWorkspace = "student";
    if (isApprovedTeacher) effectiveWorkspace = "professor";
    else if (canUseTeacherWorkspace) effectiveWorkspace = activeWorkspace === "student" ? "student" : "professor";
    const targetDashboard = effectiveWorkspace === "professor"
      ? "professor-dashboard.html"
      : "student-home.html";
    const currentDashboard = expectedRole === "professor"
      ? "professor-dashboard.html"
      : "student-home.html";

    if (currentDashboard !== targetDashboard) {
      if (canUseTeacherWorkspace) {
        localStorage.setItem("assemblyLabActiveWorkspace", effectiveWorkspace);
      }
      window.location.href = targetDashboard;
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

    if (isProfessorWorkspace) {
      DASHBOARD_RETRY_STATE.professor = { userId: user.id, supabaseClient: supabaseClient };
      loadProfessorStats(user.id, supabaseClient).catch(function (error) {
        renderProfessorLoadFailure(error);
      });
    } else {
      DASHBOARD_RETRY_STATE.student = { userId: user.id, supabaseClient: supabaseClient };
      loadStudentStats(user.id, supabaseClient).catch(function (error) {
        renderStudentLoadFailure(error);
      });
    }

    // Teacher role requests now live inside the profile modal
    // (submitTeacherRoleRequest in shared-profile.js), so there is no
    // dashboard-panel binding here anymore.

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

try { bindDashboardErrorActions(); } catch (e) {}
try { bindDashboardKeys(); } catch (e) {}

// ── Reveal watchdog ─────────────────────────────────────────────────────────
// `.reveal` starts at opacity:0 and only becomes visible via the card-in
// entrance animation (dashboard.css). If that animation is suppressed or
// interrupted, the panel — e.g. the hero banner — would stay invisible.
function ensureDashboardReveals() {
  try {
    var nodes = document.querySelectorAll('.reveal');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
      // Only intervene when the entrance animation left the node transparent.
      if (cs && Number(cs.opacity) < 1) {
        el.style.opacity = '1';
        el.style.transform = 'none';
      }
    }
  } catch (e) {}
}

function scheduleDashboardReveals() {
  // 900ms > longest .reveal delay (360ms) + duration (450ms).
  setTimeout(ensureDashboardReveals, 900);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", scheduleDashboardReveals);
} else {
  scheduleDashboardReveals();
}
window.addEventListener("load", scheduleDashboardReveals);

initDashboardSidebar();