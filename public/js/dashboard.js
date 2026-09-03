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

// Profile cache/user helpers (readDashboardProfileCache, syncProfileUI,
// openProfileModal, saveProfileChanges, etc.) live exclusively in
// js/shared-profile.js, which shared-sidebar.js injects on every page.
// Never redeclare them here.

function setDashboardSidebarState(collapsed) {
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
        if (sidebarEl && (document.querySelector('.student-app.dashboard-dynamic') || document.querySelector('.student-app.emulator-app') || document.querySelector('.emulator-app') || document.querySelector('.student-app')).classList.contains('sidebar-collapsed')) {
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
    document.body.classList.add("dark-mode");
  } else {
    document.body.classList.remove("dark-mode");
  }
  localStorage.setItem("dashboardTheme", theme === "dark" ? "dark" : "light");
  updateThemeMenuState();
  refreshOverlayColors();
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
  const isDark = document.body.classList.contains("dark-mode");
  const lightOption = document.getElementById("themeLightOption");
  const darkOption = document.getElementById("themeDarkOption");
  if (lightOption) lightOption.classList.toggle("is-active", !isDark);
  if (darkOption) darkOption.classList.toggle("is-active", isDark);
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
  const nextTheme = document.body.classList.contains("dark-mode") ? "light" : "dark";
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
    async function () {
      try {
        if (!window.AssemblyLabAuth) throw new Error("Authentication is unavailable.");
        await window.AssemblyLabAuth.signOut({ redirectTo: "landingPage.html" });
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
  return path.indexOf("student-dashboard.html") !== -1 || path.indexOf("professor-dashboard.html") !== -1;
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

function dashboardTimestamp(value) {
  return getSubmittedMs(value) ? formatShortTimestamp(value) : "Recently";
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
  if (percent >= 70) return "value-positive";
  if (percent >= 40) return "value-warning";
  return "value-danger";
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

function renderStudentDashboard(data) {
  const progress = data.progress || [];
  const attempts = data.attempts || [];
  const completedLessons = progress.filter(function (item) { return Boolean(item.completed); }).length;
  const graded = attempts.map(dashboardPercent).filter(function (value) { return value !== null; });
  const average = graded.length ? Math.round(graded.reduce(function (sum, value) { return sum + value; }, 0) / graded.length) : null;

  setText("stat1", String(completedLessons));
  setText("stat2", average === null ? "--" : average + "%");
  const inProgressLessons = progress.filter(function (item) { return !item.completed; });
  setText("stat3", String(inProgressLessons.length));
  setText("studentStat1Hint", completedLessons ? completedLessons + " lesson" + (completedLessons === 1 ? "" : "s") + " completed" : "Start your first lesson");
  setText("studentStat2Hint", average === null ? "Awaiting your first graded quiz" : graded.length + " graded attempt" + (graded.length === 1 ? "" : "s") + (attempts.length !== graded.length ? " · " + attempts.length + " total" : ""));
  setText("studentStat3Hint", inProgressLessons.length ? inProgressLessons.length + " to finish" : (progress.length ? "All lessons complete" : "Join a lesson to begin"));

  const nextLesson = progress.slice().sort(function (a, b) {
    return getSubmittedMs(b.last_accessed_at || b.updated_at) - getSubmittedMs(a.last_accessed_at || a.updated_at);
  }).find(function (item) { return !item.completed; }) || progress[0];

  // The in-progress card deep-links straight back into the lesson.
  const stat3Card = document.getElementById("stat3Card");
  if (stat3Card) {
    stat3Card.href = (nextLesson && !nextLesson.completed && nextLesson.lesson_id)
      ? "lesson-take.html?lessonId=" + encodeURIComponent(nextLesson.lesson_id)
      : "studentLesson.html";
  }

  // Banner pill mirrors the quiz/lesson hubs: status only, no actions.
  const heroPill = document.getElementById("heroPill");
  if (heroPill) {
    heroPill.textContent = !progress.length
      ? "Join your first lesson"
      : (inProgressLessons.length ? inProgressLessons.length + " in progress" : "All caught up");
  }

  if (nextLesson) {
    const progressPercent = Math.max(0, Math.min(100, Number(nextLesson.progress_percent) || 0));
    setDashboardHtml("studentContinueCard", "<div class='continue-card-icon'><i class='fa-solid fa-book-open-reader'></i></div><div class='continue-card-copy'><strong>" + escDashHtml(nextLesson.lesson_title || "Untitled Lesson") + "</strong><span>" + (nextLesson.completed ? "Completed. Review the lesson anytime." : progressPercent + "% complete · Last opened " + dashboardTimestamp(nextLesson.last_accessed_at)) + "</span><div class='continue-progress'><span style='width:" + progressPercent + "%'></span></div></div><a class='dashboard-btn dashboard-btn-primary dashboard-btn-small' href='lesson-take.html?lessonId=" + encodeURIComponent(nextLesson.lesson_id || "") + "'>" + (nextLesson.completed ? "Review" : "Resume") + " <i class='fa-solid fa-arrow-right'></i></a>");
  } else {
    setDashboardHtml("studentContinueCard", "<div class='continue-card-icon'><i class='fa-solid fa-compass'></i></div><div class='continue-card-copy'><strong>Start your first lesson</strong><span>Join a lesson from the Lessons hub to begin building your learning history.</span></div><a class='dashboard-btn dashboard-btn-primary dashboard-btn-small' href='studentLesson.html'>Browse lessons <i class='fa-solid fa-arrow-right'></i></a>");
  }

  const recentAttempts = attempts.slice().sort(function (a, b) { return getSubmittedMs(b.submittedAt || b.finished_at || b.created_at) - getSubmittedMs(a.submittedAt || a.finished_at || a.created_at); }).slice(0, 4);

  // One merged activity feed (quiz scores + lesson events, newest first) so
  // the dashboard never lists the same event in two panels.
  const feed = [];
  recentAttempts.forEach(function (attempt) {
    const percent = dashboardPercent(attempt);
    feed.push({
      time: getSubmittedMs(attempt.submittedAt || attempt.finished_at || attempt.created_at),
      html: "<div class='dashboard-list-row'><div class='list-row-icon list-row-icon-blue'><i class='fa-solid fa-list-check'></i></div><div class='list-row-copy'><strong>" + escDashHtml(attempt.quizTitle || attempt.quiz_title || "Quiz attempt") + "</strong><span>" + dashboardTimestamp(attempt.submittedAt || attempt.finished_at || attempt.created_at) + "</span></div><b class='list-row-value " + dashboardScoreClass(percent) + "'>" + (percent === null ? "Pending" : percent + "%") + "</b></div>"
    });
  });
  progress.slice().sort(function (a, b) { return getSubmittedMs(b.last_accessed_at) - getSubmittedMs(a.last_accessed_at); }).slice(0, 3).forEach(function (item) {
    const done = Boolean(item.completed);
    feed.push({
      time: getSubmittedMs(item.last_accessed_at),
      html: "<div class='dashboard-list-row'><div class='list-row-icon " + (done ? "list-row-icon-green" : "list-row-icon-amber") + "'><i class='fa-solid " + (done ? "fa-circle-check" : "fa-book-open") + "'></i></div><div class='list-row-copy'><strong>" + escDashHtml((done ? "Completed " : "Opened ") + (item.lesson_title || "a lesson")) + "</strong><span>" + dashboardTimestamp(item.last_accessed_at) + "</span></div></div>"
    });
  });
  feed.sort(function (a, b) { return (b.time || 0) - (a.time || 0); });
  setDashboardHtml("studentLatestWork", feed.length ? feed.slice(0, 6).map(function (entry) { return entry.html; }).join("") : "<div class='dashboard-empty-state'><i class='fa-regular fa-clock'></i><span>Start a lesson or quiz to see activity here.</span></div>");

  const nextSteps = [];
  if (!attempts.length) nextSteps.push({ icon: "fa-list-check", title: "Take your first quiz", detail: "Use a quiz code from your teacher to begin.", href: "studentQuiz.html" });
  if (!progress.length) nextSteps.push({ icon: "fa-book-open-reader", title: "Browse lesson library", detail: "Open a lesson and create your first progress record.", href: "studentLesson.html" });
  if (average !== null && average < 70) nextSteps.push({ icon: "fa-arrow-trend-up", title: "Review your quiz feedback", detail: "Revisit lessons before your next attempt.", href: "studentLesson.html" });
  if (!nextSteps.length) nextSteps.push({ icon: "fa-microchip", title: "Practice in the emulator", detail: "Reinforce your next 8086 concept with a short run.", href: "emulator.html" });
  setDashboardHtml("studentNextSteps", nextSteps.slice(0, 3).map(function (item) { return "<li><i class='fa-solid " + item.icon + "'></i><a href='" + item.href + "'><strong>" + item.title + "</strong><span>" + item.detail + "</span></a></li>"; }).join(""));
}

async function loadStudentStats(userId, supabaseClient) {
  const results = await Promise.all([
    supabaseClient.from("lesson_progress").select("*").eq("student_id", userId).order("last_accessed_at", { ascending: false }).limit(50),
    supabaseClient.from("quiz_attempts").select("*").eq("user_id", userId).limit(50),
    supabaseClient.from("quiz_attempts").select("*").eq("userId", userId).limit(50)
  ]);
  const attempts = (results[1].error ? [] : (results[1].data || [])).concat(results[2].error ? [] : (results[2].data || []));
  renderStudentDashboard({ progress: results[0].error ? [] : (results[0].data || []), attempts: dashboardRows(attempts) });
}

function renderProfessorDashboard(data) {
  const quizzes = data.quizzes || [];
  const attempts = data.attempts || [];
  const published = quizzes.filter(function (quiz) { return String(quiz.status || "").toLowerCase() === "published"; });
  const pending = attempts.filter(function (attempt) { return String(attempt.status || "").toLowerCase() === "pending_review"; });
  const scores = attempts.map(dashboardPercent).filter(function (value) { return value !== null; });
  const average = scores.length ? Math.round(scores.reduce(function (sum, value) { return sum + value; }, 0) / scores.length) : null;

  setText("stat1", String(published.length));
  setText("stat2", String(attempts.length));
  setText("stat3", String(pending.length));
  setText("professorStat1Hint", quizzes.length ? quizzes.length + " total assessment" + (quizzes.length === 1 ? "" : "s") : "Create your first assessment");
  setText("professorStat2Hint", average === null ? "Awaiting graded submissions" : "Class average " + average + "%");
  setText("professorStat3Hint", pending.length ? "Manual grading needs attention" : "Nothing waiting for review");

  const priorityRows = pending.slice().sort(function (a, b) { return getSubmittedMs(b.submittedAt || b.created_at) - getSubmittedMs(a.submittedAt || a.created_at); }).slice(0, 4);
  setDashboardHtml("professorPriorities", priorityRows.length ? priorityRows.map(function (attempt) {
    return "<div class='dashboard-list-row'><div class='list-row-icon list-row-icon-amber'><i class='fa-solid fa-flag'></i></div><div class='list-row-copy'><strong>" + escDashHtml(attempt.quizTitle || "Quiz submission") + "</strong><span>" + escDashHtml(attempt.studentName || attempt.userEmail || "Student") + " · " + dashboardTimestamp(attempt.submittedAt || attempt.created_at) + "</span></div><b class='list-row-value value-warning'>Review</b></div>";
  }).join("") : "<div class='dashboard-empty-state'><i class='fa-solid fa-check'></i><span>No manual reviews are waiting. Your queue is clear.</span></div>");

  const recentQuizzes = quizzes.slice().sort(function (a, b) { return getSubmittedMs(b.createdAt || b.created_at) - getSubmittedMs(a.createdAt || a.created_at); }).slice(0, 4);
  setDashboardHtml("professorRecentAssessments", recentQuizzes.length ? recentQuizzes.map(function (quiz) {
    const status = String(quiz.status || "draft");
    return "<div class='dashboard-list-row'><div class='list-row-icon list-row-icon-blue'><i class='fa-solid fa-file-pen'></i></div><div class='list-row-copy'><strong>" + escDashHtml(quiz.title || "Untitled quiz") + "</strong><span>" + escDashHtml(status.charAt(0).toUpperCase() + status.slice(1)) + " · " + dashboardTimestamp(quiz.createdAt || quiz.created_at) + "</span></div><b class='list-row-value'>" + (Array.isArray(quiz.questions) ? quiz.questions.length + " Q" : "Quiz") + "</b></div>";
  }).join("") : "<div class='dashboard-empty-state'><i class='fa-regular fa-folder-open'></i><span>Create a quiz to start your assessment library.</span></div>");

  const recentAttempts = attempts.slice().sort(function (a, b) { return getSubmittedMs(b.submittedAt || b.created_at) - getSubmittedMs(a.submittedAt || a.created_at); }).slice(0, 4);
  setDashboardHtml("professorRecentActivity", recentAttempts.length ? recentAttempts.map(function (attempt) {
    const percent = dashboardPercent(attempt);
    return "<div class='dashboard-list-row'><div class='list-row-icon list-row-icon-neutral'><i class='fa-solid fa-user-check'></i></div><div class='list-row-copy'><strong>" + escDashHtml(attempt.studentName || attempt.userEmail || "Student submission") + "</strong><span>" + escDashHtml(attempt.quizTitle || "Quiz") + " · " + dashboardTimestamp(attempt.submittedAt || attempt.created_at) + "</span></div><b class='list-row-value'>" + (percent === null ? "Pending" : percent + "%") + "</b></div>";
  }).join("") : "<div class='dashboard-empty-state'><i class='fa-regular fa-clock'></i><span>Student submissions will appear here.</span></div>");
}

async function loadProfessorStats(userId, supabaseClient) {
  const quizResults = await Promise.all([
    supabaseClient.from("quizzes").select("*").eq("createdBy", userId).limit(80),
    supabaseClient.from("quizzes").select("*").eq("created_by", userId).limit(80)
  ]);
  const quizzes = dashboardRows((quizResults[0].error ? [] : (quizResults[0].data || [])).concat(quizResults[1].error ? [] : (quizResults[1].data || [])));
  const quizIds = quizzes.map(function (quiz) { return quiz.id; }).filter(Boolean);
  let attempts = [];
  if (quizIds.length) {
    const attemptResults = await Promise.all([
      supabaseClient.from("quiz_attempts").select("*").in("quizId", quizIds).limit(100),
      supabaseClient.from("quiz_attempts").select("*").in("quiz_id", quizIds).limit(100)
    ]);
    attempts = dashboardRows((attemptResults[0].error ? [] : (attemptResults[0].data || [])).concat(attemptResults[1].error ? [] : (attemptResults[1].data || [])));
  }
  renderProfessorDashboard({ quizzes: quizzes, attempts: attempts });
}

// Initialize dashboard with Supabase session
async function initDashboard() {
  const path = (window.location.pathname || "").toLowerCase();
  const isDashboardPage = path.indexOf("student-dashboard.html") !== -1 || path.indexOf("professor-dashboard.html") !== -1;
  const isProtectedPage = Boolean(document.body && document.body.getAttribute("data-role"));
  if (!isDashboardPage && !isProtectedPage) {
    return;
  }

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
      birthday: cachedProfile.birthday || "",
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
      student_id: profileData.student_id || "",
      program: profileData.program || "",
      section: profileData.section || "",
      year_level: profileData.year_level ?? "",
      birthday: profileData.birthday || "",
      profilePhotoDataUrl: profileData.profilePhotoDataUrl || "",
      profilePhotoUrl: profileData.profilePhotoUrl || "",
      profilePhotoPath: profileData.profilePhotoPath || "",
      profilePhotoPreviewUrl: ""
    };

    writeDashboardProfileCache(currentDashboardUser);
    localStorage.setItem("userRole", role);
    const activeWorkspace = String(localStorage.getItem("assemblyLabActiveWorkspace") || "").trim().toLowerCase();

    // Resolve the dashboard target once from the database role and the
    // selected workspace. Do not let the database role override a deliberate
    // student-workspace selection for an approved teacher.
    const isApprovedTeacher = isProfessorRole(role) && profileData.approved !== false;
    const effectiveWorkspace = isApprovedTeacher
      ? (activeWorkspace === "student" ? "student" : "professor")
      : "student";
    const targetDashboard = effectiveWorkspace === "professor"
      ? "professor-dashboard.html"
      : "student-dashboard.html";
    const currentDashboard = expectedRole === "professor"
      ? "professor-dashboard.html"
      : "student-dashboard.html";

    if (currentDashboard !== targetDashboard) {
      if (isApprovedTeacher) {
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
      loadProfessorStats(user.id, supabaseClient).catch(function (error) {
        console.error("Dashboard: unable to load professor data", error);
        renderProfessorDashboard({ quizzes: [], attempts: [] });
      });
    } else {
      loadStudentStats(user.id, supabaseClient).catch(function (error) {
        console.error("Dashboard: unable to load student data", error);
        renderStudentDashboard({ progress: [], attempts: [] });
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

initDashboardSidebar();