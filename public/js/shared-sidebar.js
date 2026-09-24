 (function() {
  // Ensure the shared sidebar stylesheet is loaded on pages that use this script.
  // This avoids editing every HTML file; the CSS will be appended to <head>
  // and the unified sidebar design will apply across pages.
  function ensureSharedSidebarCSS() {
    // Prefix-match so a versioned <link href="...?v=…"> counts as present —
    // otherwise we'd append a second, unversioned copy later in cascade order
    // and a stale HTTP-cached copy could override fresh rules.
    var href = 'css/shared-sidebar.css';
    if (!document.querySelector('link[href^="css/shared-sidebar.css"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }
    // Critical grid must exist before first paint even if external CSS is
    // still fetching. Inline fallback prevents the "sidebar gone then back"
    // CLS and the button jumping from far-right to center.
    if (!document.getElementById('sidebar-grid-fallback')) {
      var style = document.createElement('style');
      style.id = 'sidebar-grid-fallback';
      style.textContent = '@media(min-width:769px){.student-app,.professor-app,.emulator-app{display:grid!important;grid-template-columns:76px minmax(0,1fr)!important} .student-app.sidebar-expanded,.professor-app.sidebar-expanded,.emulator-app.sidebar-expanded{grid-template-columns:280px minmax(0,1fr)!important}} #sharedSidebarMount{display:contents}';
      document.head.appendChild(style);
    }
  }
  ensureSharedSidebarCSS();
  // Ensure shared profile behavior is available as early as possible.
  // Prefix-match so versioned URLs (?v=…) count as present — no duplicates.
  if (!document.querySelector('script[src^="js/shared-profile.js"]')) {
    var _sp = document.createElement('script');
    _sp.src = 'js/shared-profile.js?v=20260922a';
    _sp.defer = true;
    document.head.appendChild(_sp);
  }
  // Guest-mode helpers (gate modal, welcome, sign-in URLs). Pages that load
  // js/guest.js themselves are skipped.
  if (!document.querySelector('script[src="js/guest.js"]')) {
    var _gj = document.createElement('script');
    _gj.src = 'js/guest.js';
    _gj.defer = true;
    document.head.appendChild(_gj);
  }

  function normalizeRole(value) {
    return String(value || '').trim().toLowerCase();
  }

  function isApprovedTeacherRole(value) {
    var role = normalizeRole(value);
    return role === 'professor' || role === 'teacher';
  }

  function isGuestRole(value) {
    return normalizeRole(value) === 'guest';
  }

  function getDatabaseRole() {
    return normalizeRole(localStorage.getItem('userRole') || sessionStorage.getItem('cachedRole') || 'student');
  }

  // Guests may use the teacher workspace (that is the point of guest mode).
  // Approved teachers always work in the teacher workspace: they can no longer
  // switch to the student workspace.
  function canUseTeacherWorkspace(databaseRole) {
    return isApprovedTeacherRole(databaseRole) || isGuestRole(databaseRole);
  }

  // Only guests get the workspace switch; teachers are pinned to their own.
  function workspaceSwitchAllowed(databaseRole) {
    return isGuestRole(databaseRole);
  }

  function getActiveWorkspace(databaseRole) {
    var dbRole = normalizeRole(databaseRole || getDatabaseRole());
    if (!canUseTeacherWorkspace(dbRole)) return 'student';
    if (isApprovedTeacherRole(dbRole)) return 'professor';
    return localStorage.getItem('assemblyLabActiveWorkspace') === 'student' ? 'student' : 'professor';
  }

  function switchWorkspace(workspace) {
    var dbRole = getDatabaseRole();
    if (!workspaceSwitchAllowed(dbRole)) return;
    var next = workspace === 'student' ? 'student' : 'professor';
    localStorage.setItem('assemblyLabActiveWorkspace', next);
    window.location.href = next === 'student' ? 'student-home.html' : 'professor-dashboard.html';
  }

  window.AssemblyLabWorkspace = {
    getDatabaseRole: getDatabaseRole,
    getActive: getActiveWorkspace,
    isApprovedTeacher: isApprovedTeacherRole,
    canAccessStudent: function (role) {
      var value = normalizeRole(role);
      return value === 'student' || value === 'teacher_pending' || value === 'guest'
        || (isApprovedTeacherRole(value) && getActiveWorkspace(value) === 'student');
    },
    canAccessTeacher: function (role) {
      var value = normalizeRole(role);
      return (isApprovedTeacherRole(value) || value === 'guest') && getActiveWorkspace(value) === 'professor';
    },
    switchTo: switchWorkspace
  };
  window.switchAssemblyLabWorkspace = switchWorkspace;

  function getCurrentRole() {
    const storedRole = getDatabaseRole();
    if (canUseTeacherWorkspace(storedRole)) return getActiveWorkspace(storedRole);

    const bodyRole = (document.body && document.body.getAttribute("data-role")) || "";
    if (bodyRole) return bodyRole.toLowerCase();
    if (storedRole) return storedRole;

    // Finally check cached profile
    const cachedRole = sessionStorage.getItem("cachedRole");
    if (cachedRole) {
      return cachedRole.toLowerCase();
    }

    return "student";
  }

  // Global fallback so pages without js/dashboard.js still open the page.
  // Defined on window now; dashboard.js overrides with a version that also
  // closes the menu first. Both navigate to profile.html (no modal).
  window.openProfileModalFromMenu = window.openProfileModalFromMenu || function () {
    try { if (typeof closeProfileMenu === 'function') closeProfileMenu(); } catch (e) {}
    try {
      var file = String(window.location.pathname || '').split('/').pop() || '';
      window.location.href = 'profile.html' + (file ? '?return=' + encodeURIComponent(file) : '');
    } catch (e2) { window.location.href = 'profile.html'; }
  };

  // Guest menu actions: "Sign in" and a gated "Edit profile". Both defer to
  // js/guest.js when present and degrade to a plain login redirect otherwise.
  window.alGuestSignInFromSidebar = function () {
    try { if (typeof closeProfileMenu === 'function') closeProfileMenu(); } catch (e) {}
    if (window.AssemblyLabGuest && typeof window.AssemblyLabGuest.gate === 'function') {
      window.AssemblyLabGuest.gate('save your work');
    } else {
      window.location.href = 'login.html?reason=guest-mode';
    }
  };
  window.alOpenProfileFromMenu = function () {
    try { if (typeof closeProfileMenu === 'function') closeProfileMenu(); } catch (e) {}
    if (isGuestRole(getDatabaseRole()) && window.AssemblyLabGuest && typeof window.AssemblyLabGuest.gate === 'function') {
      window.AssemblyLabGuest.gate('edit your profile');
      return;
    }
    if (typeof window.openProfileModalFromMenu === 'function') window.openProfileModalFromMenu();
  };

  function getActivePage() {
    const mount = document.getElementById("sharedSidebarMount");
    if (mount && mount.dataset.activePage) {
      return mount.dataset.activePage;
    }

    const path = (window.location.pathname || "").toLowerCase();
    if (path.endsWith("student-home.html")) return "dashboard";
    if (path.endsWith("professor-dashboard.html")) return "dashboard";
    // Class pages (both workspaces) highlight the "Class" nav item.
    if (path.endsWith("teacherquiz.html")) return "quiz";
    if (path.endsWith("teacherquiz-create.html")) return "quiz";
    if (path.endsWith("studentquiz.html")) return "quiz";
    if (path.endsWith("teacherlesson.html")) return "lesson";
    if (path.endsWith("professor-sections.html")) return "class";
    if (path.endsWith("teacher-reports.html")) return "reports";
    if (path.endsWith("class-detail.html")) return "class";
    if (path.endsWith("class-activity.html")) return "class";
    if (path.endsWith("my-class.html")) return "class";
    if (path.endsWith("student-class-view.html")) return "class";
    if (path.endsWith("teacherlesson-create.html")) return "lesson";
    if (path.endsWith("studentlesson.html")) return "lesson";
    if (path.endsWith("lesson-take.html")) return "lesson";
    if (path.endsWith("emulator.html")) return "emulator";
    return "dashboard";
  }

  function activeClass(page, target) {
    return page === target ? " is-active" : "";
  }

  function getPageTitle(page) {
    var titles = {
      dashboard: "Home",
      emulator: "Emulator",
      lesson: "Lessons",
      quiz: "Quiz",
      class: "Class",
      reports: "Reports"
    };
    return titles[page] || "Home";
  }

  function buildSidebarMarkup() {
    const activePage = getActivePage();
    const role = getCurrentRole();
    const isProfessor = role === "professor" || role === "teacher";
    const databaseRole = getDatabaseRole();
    const isGuest = isGuestRole(databaseRole);
    const canSwitchWorkspace = workspaceSwitchAllowed(databaseRole);
    const brandSub = isProfessor ? "Teacher workspace" : "Student workspace";

    const links = isProfessor
      ? [
          { href: "professor-dashboard.html", label: "Home", icon: "fa-house", page: "dashboard" },
          { href: "emulator.html", label: "8086 Emulator", icon: "fa-microchip", page: "emulator" },
          { href: "teacherLesson.html", label: "Lessons", icon: "fa-book-open", page: "lesson" },
          { href: "teacherQuiz.html", label: "Quiz", icon: "fa-list-check", page: "quiz" },
          { href: "teacherPrograms.html", label: "Programs", icon: "fa-code", page: "programs" },
          { href: "professor-sections.html", label: "Class", icon: "fa-user-group", page: "class" },
          { href: "teacher-reports.html", label: "Reports", icon: "fa-chart-line", page: "reports" }
        ]
      : [
          { href: "student-home.html", label: "Home", icon: "fa-house", page: "dashboard" },
          { href: "emulator.html", label: "8086 Emulator", icon: "fa-microchip", page: "emulator" },
          { href: "studentLesson.html", label: "Lessons", icon: "fa-book-open-reader", page: "lesson" },
          { href: "studentQuiz.html", label: "Quiz", icon: "fa-list-check", page: "quiz" },
          { href: "my-class.html", label: "Class", icon: "fa-user-group", page: "class" }
        ];

    // Short labels keep the mobile bottom bar on one row (Wayground-style).
    function mobileLabel(label) {
      if (label === '8086 Emulator') return 'Emulator';
      return label;
    }

    var mobileNavItems = links.map(function (link) {
      return '    <a href="' + link.href + '" aria-label="' + link.label + '" class="mobile-bottom-item' + activeClass(activePage, link.page) + '"><i class="fa-solid ' + link.icon + '" aria-hidden="true"></i><span>' + mobileLabel(link.label) + '</span></a>';
    }).join("\n");

    var mobileNotifItem = '';

    // Mobile hamburger dropdown: profile + theme + logout only (nav lives in
    // the bottom bar). Mirrors the desktop profile menu actions so behavior
    // stays identical across breakpoints.
    var mobileMenuItems = [
      isGuest
        ? '      <div class="mobile-profile-note"><i class="fa-solid fa-user-secret" aria-hidden="true"></i><span>Guest mode &mdash; work is temporary</span></div>'
        : '',
      isGuest
        ? '      <button type="button" class="mobile-profile-item" onclick="alGuestSignInFromSidebar()"><i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i><span>Sign in</span></button>'
        : '',
      '      <button type="button" class="mobile-profile-item" onclick="alOpenProfileFromMenu()">',
      '        <i class="fa-solid fa-user" aria-hidden="true"></i>',
      '        <span>Profile</span>',
      '      </button>',
      '      <button type="button" class="mobile-profile-item" onclick="toggleSidebarTheme(event)" aria-label="Toggle dark mode">',
      '        <span class="sidebar-theme-svg" aria-hidden="true"><svg class="icon moon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg><svg class="icon sun" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg></span>',
      '        <span id="mobileThemeLabel">Theme</span>',
      '      </button>',
      canSwitchWorkspace
        ? '      <button type="button" class="mobile-profile-item" onclick="switchAssemblyLabWorkspace(\'' + (isProfessor ? 'student' : 'professor') + '\')"><i class="fa-solid fa-repeat" aria-hidden="true"></i><span>Switch to ' + (isProfessor ? 'student' : 'teacher') + '</span></button>'
        : '',
      '      <button type="button" class="mobile-profile-item danger" onclick="logoutFromMenu()">',
      '        <i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i>',
      '        <span>' + (isGuest ? 'Exit guest mode' : 'Logout') + '</span>',
      '      </button>'
    ].join("\n");

    return [
      '<aside class="student-sidebar">',
      '  <div class="student-brand">',
      '    <span class="sidebar-logo-container">',
      '      <img src="assets/images/assemblylab-logo.png" alt="AssemblyLab Logo">',
      '    </span>',
      '    <div>',
      '      <div class="student-brand-title">Assembly Lab</div>',
      '      <div class="student-brand-sub">' + brandSub + (isGuest ? ' &middot; guest' : '') + '</div>',
      '    </div>',
      '  </div>',
      '',
      '  <button class="sidebar-toggle-btn" id="sidebar-toggle" onclick="toggleEmulatorSidebar()" title="Expand sidebar" aria-label="Expand sidebar" aria-pressed="false">',
      '    <i class="fa-solid fa-angles-right" id="sidebar-toggle-icon"></i>',
      '  </button>',
      '',
      '  <nav class="student-nav">',
      links.map(function(link) {
        return '    <a href="' + link.href + '" title="' + link.label + '" aria-label="' + link.label + '" class="' + activeClass(activePage, link.page) + '"><i class="fa-solid ' + link.icon + '"></i><span>' + link.label + '</span></a>';
      }).join("\n"),
      '  </nav>',
      '',
      '  <div class="student-side-actions">',
      '    <div id="notifMount" class="notif-mount sidebar-notif"></div>',
      '    <button id="sidebarThemeToggle" class="sidebar-theme-toggle" type="button" onclick="toggleSidebarTheme(event)" aria-label="Toggle dark mode" aria-pressed="false" title="Toggle theme">',
      '      <span class="sidebar-theme-svg" aria-hidden="true"><svg class="icon moon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg><svg class="icon sun" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg></span>',
      '    </button>',
      '    <button id="profileMenuTrigger" class="student-profile card student-profile-btn" type="button" onclick="toggleProfileMenu(event)" aria-label="Open account menu">',
      '      <div class="student-profile-avatar" id="sidebarAvatar" data-has-photo="false" aria-hidden="true"><i class="fa-solid fa-user" aria-hidden="true"></i></div>',
      '      <div class="student-profile-meta">',
      '        <div class="student-profile-name" id="sidebarProfileName">' + (isProfessor ? "Teacher User" : "Student User") + '</div>',
      '        <div class="student-profile-sub" id="sidebarProfileSub">' + (isGuest ? 'Guest session' : (isProfessor ? "Teacher workspace" : "Account details")) + '</div>',
      '      </div>',
      '      <i class="fa-solid fa-chevron-up profile-caret"></i>',
      '    </button>',
      '',
      '    <div class="profile-menu" id="profileMenu">',
      isGuest
        ? '      <div class="profile-menu-item" style="cursor:default;opacity:.75;"><i class="fa-solid fa-user-secret"></i><span>Guest mode &mdash; work is temporary</span></div>'
        : '',
      isGuest
        ? '      <button type="button" class="profile-menu-item" onclick="alGuestSignInFromSidebar()"><i class="fa-solid fa-right-to-bracket"></i><span>Sign in</span></button>'
        : '',
      '      <button type="button" class="profile-menu-item" onclick="alOpenProfileFromMenu()">',
      '        <i class="fa-solid fa-user"></i>',
      '        <span>Edit profile</span>',
      '      </button>',
      canSwitchWorkspace
        ? '      <button type="button" class="profile-menu-item" onclick="switchAssemblyLabWorkspace(\'' + (isProfessor ? 'student' : 'professor') + '\')"><i class="fa-solid fa-repeat"></i><span>Switch to ' + (isProfessor ? 'student' : 'teacher') + ' workspace</span></button>'
        : '',
      '      <button type="button" class="profile-menu-item danger" onclick="logoutFromMenu()">',
      '        <i class="fa-solid fa-right-from-bracket"></i>',
      '        <span>' + (isGuest ? 'Exit guest mode' : 'Logout') + '</span>',
      '      </button>',
      '    </div>',
      '',
      '  </div>',
      '  </div>',
      '</aside>',
      '<nav class="mobile-bottom-nav" aria-label="Primary">',
      mobileNavItems,
      mobileNotifItem,
      '</nav>',
      '<div class="mobile-topbar">',
      '  <span class="mobile-topbar-title">' + getPageTitle(activePage) + '</span>',
      '  <div id="mobileNotifMount" class="mobile-topbar-notif sidebar-notif" aria-label="Notifications"></div>',
      '  <button id="mobileNavToggle" class="mobile-nav-toggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="mobileProfileMenu">',
      '    <i class="fa-solid fa-bars" aria-hidden="true"></i>',
      '  </button>',
      '  <div id="mobileProfileMenu" class="mobile-profile-menu" hidden>',
      '    <div class="mobile-profile-head">',
      '      <div class="student-profile-avatar" id="mobileAvatar" data-has-photo="false" aria-hidden="true"><i class="fa-solid fa-user" aria-hidden="true"></i></div>',
      '      <div class="mobile-profile-meta">',
      '        <div class="mobile-profile-name" id="mobileProfileName">' + (isProfessor ? "Teacher User" : "Student User") + '</div>',
      '        <div class="mobile-profile-sub" id="mobileProfileSub">' + (isGuest ? 'Guest session' : (isProfessor ? "Teacher workspace" : "Account details")) + '</div>',
      '      </div>',
      '    </div>',
      mobileMenuItems,
      '  </div>',
      '</div>'
    ].join("\n");
  }

  function injectSharedSidebar() {
    const mount = document.getElementById("sharedSidebarMount");
    if (!mount || mount.dataset.sidebarInjected === "true") {
      return;
    }

    // Cached sidebar HTML is scoped per role so a professor never gets a
    // student sidebar flashed (or vice versa) after switching accounts.
    const cacheKey = 'cachedSharedSidebar_' + getCurrentRole();
    let cachedSidebar = null;
    try {
      cachedSidebar = localStorage.getItem(cacheKey);
      localStorage.removeItem('cachedSharedSidebar'); // legacy unscoped cache
      // Invalidate any cached sidebar still containing the retired profile modal.
      if (cachedSidebar && cachedSidebar.indexOf('profileOverlay') !== -1) {
        localStorage.removeItem(cacheKey);
        cachedSidebar = null;
      }
      // Invalidate caches rendered before the Dashboard -> Home rename.
      if (cachedSidebar && cachedSidebar.indexOf('>Dashboard</span>') !== -1) {
        localStorage.removeItem(cacheKey);
        cachedSidebar = null;
      }
      // Invalidate caches rendered before the top-right theme toggle move
      // (sidebar no longer owns the button; the row + bottom stack are gone).
      if (cachedSidebar && cachedSidebar.indexOf('sidebar-bottom-stack') !== -1) {
        localStorage.removeItem(cacheKey);
        cachedSidebar = null;
      }
      // Invalidate caches rendered before the Reports nav item was added.
      if (cachedSidebar && cachedSidebar.indexOf('teacher-reports.html') === -1) {
        localStorage.removeItem(cacheKey);
        cachedSidebar = null;
      }
      // Invalidate caches rendered before the Wayground-style mobile bottom
      // nav + top-right hamburger (profile/theme/logout) was added.
      if (cachedSidebar && cachedSidebar.indexOf('mobile-bottom-nav') === -1) {
        localStorage.removeItem(cacheKey);
        cachedSidebar = null;
      }
      // Invalidate caches rendered before the notification bell was added.
      if (cachedSidebar && cachedSidebar.indexOf('notifMount') === -1) {
        localStorage.removeItem(cacheKey);
        cachedSidebar = null;
      }
      // Strip the retired entrance-animation class from cached markup so a
      // stale cache can never replay the sidebar slide-in on navigation.
      if (cachedSidebar && cachedSidebar.indexOf('student-sidebar reveal') !== -1) {
        cachedSidebar = cachedSidebar.split('student-sidebar reveal').join('student-sidebar');
      }
      try {
        ['student', 'professor', 'teacher'].forEach(function (r) {
          var k = 'cachedSharedSidebar_' + r;
          if (k === cacheKey) return;
          var v = localStorage.getItem(k);
          if (v && v.indexOf('>JS</div>') !== -1) localStorage.removeItem(k);
        });
      } catch (e2) {}
    } catch (e) {
      // ignore storage errors
    }

    // If an inline preload script already injected the cached HTML (head
    // executes before first paint), don't overwrite it with the same value . 
    // keep the pre-painted sidebar to avoid a second layout.
    var hasPreload = mount.innerHTML && mount.innerHTML.trim().length > 0;
    if (!hasPreload) {
      try {
        if (cachedSidebar) {
          mount.innerHTML = cachedSidebar;
        }
      } catch (e) {
        // ignore storage errors
      }
    } else {
      // Preload already painted; treat it as the cached value.
      cachedSidebar = mount.innerHTML;
    }

    // Build fresh markup and replace only if it differs (prevents repaint
    // when the cached version is already current). Also update cache.
    // Defensive: the retired entrance-animation class must never survive,
    // whether it came from cache, preload, or a stale template.
    // The global top-right theme toggle is injected separately (below) so it
    // exists on every page exactly once, even with a cached sidebar.
    try {
      var animated = mount.querySelector('.student-sidebar.reveal');
      if (animated) animated.classList.remove('reveal');
    } catch (e) {}
    const fresh = buildSidebarMarkup();
    if (fresh !== mount.innerHTML) {
      mount.innerHTML = fresh;
    }
    try { localStorage.setItem(cacheKey, fresh); } catch (e) {}
    // Fixed 40px square chip in every state (collapsed AND expanded) so the
    // logo never renders as a stretched bar. Geometry lives here because
    // inline styles are re-applied on collapse/expand; the chip background
    // itself stays in CSS so it can stay theme-dependent (shared-sidebar.css).
    const sidebar = mount.querySelector('.student-sidebar');
    const logoContainer = mount.querySelector('.sidebar-logo-container');
    const logoImg = logoContainer ? logoContainer.querySelector('img') : null;
    function enforceLogoSize() {
      if (!logoContainer || !logoImg) return;
      logoContainer.style.width = '40px';
      logoContainer.style.height = '40px';
      logoContainer.style.minWidth = '40px';
      logoContainer.style.minHeight = '40px';
      logoContainer.style.maxWidth = '40px';
      logoContainer.style.maxHeight = '40px';
      logoContainer.style.display = 'inline-flex';
      logoContainer.style.alignItems = 'center';
      logoContainer.style.justifyContent = 'center';
      logoContainer.style.padding = '3px';
      logoContainer.style.boxSizing = 'border-box';
      logoContainer.style.borderRadius = '10px';
      logoImg.style.width = 'auto';
      logoImg.style.maxWidth = '100%';
      logoImg.style.height = 'auto';
      logoImg.style.maxHeight = '100%';
      logoImg.style.objectFit = 'contain';
      logoImg.style.objectPosition = 'center';
      logoImg.style.display = 'block';
    }
    enforceLogoSize();
    // Also listen for sidebar collapse/expand
    const observer = new MutationObserver(enforceLogoSize);
    if (sidebar) {
      observer.observe(sidebar, { attributes: true, attributeFilter: ['class'] });
    }
    mount.dataset.sidebarInjected = "true";
    // Remove any legacy cached modal markup (profile now lives on profile.html).
    try {
      var legacyOverlay = document.getElementById('profileOverlay');
      if (legacyOverlay) legacyOverlay.remove();
    } catch (e) {}
    // Inject the shared confirmation modal on pages that don't already have
    // their own markup, so logout (and any confirm flow) shows the styled
    // modal everywhere instead of falling back to window.confirm().
    if (!document.getElementById('confirmModal')) {
      var confirmModal = document.createElement('div');
      confirmModal.id = 'confirmModal';
      confirmModal.className = 'modal-overlay hidden';
      confirmModal.setAttribute('role', 'dialog');
      confirmModal.setAttribute('aria-modal', 'true');
      confirmModal.setAttribute('aria-labelledby', 'modalTitle');
      confirmModal.innerHTML = [
        '<div class="modal-box">',
        '  <h3 id="modalTitle" class="modal-title">Sign Out?</h3>',
        '  <p id="modalBody" class="modal-body">Are you sure you want to sign out?</p>',
        '  <div class="modal-actions">',
        '    <button id="modalCancelBtn" class="ghost-btn" type="button">Cancel</button>',
        '    <button id="modalConfirmBtn" class="solid-btn modal-confirm-danger" type="button">Sign Out</button>',
        '  </div>',
        '</div>'
      ].join("\n");
      document.body.appendChild(confirmModal);
    }
    // Restore saved collapsed/expanded sidebar state so user preference persists.
    try {
      const stateValue =
        localStorage.getItem('sharedSidebarCollapsed') ||
        localStorage.getItem('studentDashboardSidebarCollapsed') ||
        localStorage.getItem('emulatorSidebarCollapsed');

      const shouldCollapse = stateValue === null ? null : stateValue === 'true';
      const app =
        document.querySelector('.student-app.dashboard-dynamic') ||
        document.querySelector('.student-app.emulator-app') ||
        document.querySelector('.student-app') ||
        document.querySelector('.professor-app');

      // On phones the sidebar is an off-canvas drawer (shared-sidebar.css <=768px);
      // never apply the persisted desktop expanded/collapsed column state there.
      const isMobileViewport = window.matchMedia('(max-width: 768px)').matches;
      if (app && shouldCollapse !== null && !isMobileViewport) {
        // Apply the persisted width with transitions suppressed: the grid
        // column animation must only ever play for user-initiated toggles,
        // never as a post-paint snap when entering a page whose markup
        // default differs from the stored preference.
        try {
          app.style.setProperty('transition', 'none', 'important');
          app.classList.toggle('sidebar-collapsed', shouldCollapse);
          app.classList.toggle('sidebar-expanded', !shouldCollapse);
          void app.offsetWidth;
          app.style.removeProperty('transition');
        } catch (e) {
          app.classList.toggle('sidebar-collapsed', shouldCollapse);
          app.classList.toggle('sidebar-expanded', !shouldCollapse);
        }
      }

      // Update toggle button state/icon if present
      const toggleBtn = document.getElementById('sidebar-toggle');
      const toggleIcon = document.getElementById('sidebar-toggle-icon');
      if (toggleBtn) toggleBtn.setAttribute('aria-pressed', shouldCollapse ? 'false' : 'true');
      if (toggleBtn) toggleBtn.setAttribute('title', shouldCollapse ? 'Expand sidebar' : 'Collapse sidebar');
      if (toggleIcon) toggleIcon.className = shouldCollapse ? 'fa-solid fa-angles-right' : 'fa-solid fa-angles-left';
    } catch (e) {
      // ignore storage errors
    }
    // Mobile (Wayground-style): bottom tab bar carries the nav links, and a
    // top-right hamburger opens a small dropdown with profile/theme/logout
    // only. Markup ships inside buildSidebarMarkup(); here we only wire it.
    (function attachMobileNav() {
      var btn = mount.querySelector('#mobileNavToggle') || document.getElementById('mobileNavToggle');
      var menu = mount.querySelector('#mobileProfileMenu') || document.getElementById('mobileProfileMenu');
      if (!btn || !menu) return;
      // Remove legacy off-canvas leftovers from older cached sidebars.
      try {
        var legacyBackdrop = document.getElementById('mobileNavBackdrop');
        if (legacyBackdrop) legacyBackdrop.remove();
      } catch (e) {}

      function setMenuState(open) {
        if (open) menu.hidden = false;
        document.body.classList.toggle('mobile-nav-open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
        btn.innerHTML = open
          ? '<i class="fa-solid fa-xmark" aria-hidden="true"></i>'
          : '<i class="fa-solid fa-bars" aria-hidden="true"></i>';
        if (open) {
          requestAnimationFrame(function () {
            menu.classList.add('show');
          });
        } else {
          menu.classList.remove('show');
          // Keep it focusable-friendly: hide after the fade-out.
          setTimeout(function () {
            if (!document.body.classList.contains('mobile-nav-open')) menu.hidden = true;
          }, 180);
        }
      }

      window.closeMobileProfileMenu = function () { setMenuState(false); };

      if (btn.dataset.mobileWired === 'true') return;
      btn.dataset.mobileWired = 'true';

      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        setMenuState(!document.body.classList.contains('mobile-nav-open'));
      });

      menu.addEventListener('click', function (e) {
        // Any action inside the dropdown dismisses it (navigation happens
        // via the inline onclick handlers like alOpenProfileFromMenu).
        if (e.target.closest('button, a')) {
          // Theme toggles keep the menu open-feel snappy: close anyway so
          // the user sees the result.
          setMenuState(false);
        }
        e.stopPropagation();
      });

      document.addEventListener('click', function (e) {
        if (!document.body.classList.contains('mobile-nav-open')) return;
        var t = e.target;
        if (menu.contains(t) || btn.contains(t)) return;
        setMenuState(false);
      }, true);

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' || e.key === 'Esc') setMenuState(false);
      });

      // Growing past the mobile breakpoint must drop the dropdown state.
      window.addEventListener('resize', function () {
        if (window.innerWidth > 768) setMenuState(false);
      });

      // Mirror desktop profile data into the mobile header. shared-profile.js
      // only writes sidebarProfileName/Sub + sidebarAvatar, so wrap it once.
      function syncMobileProfileHeader() {
        try {
          var srcName = document.getElementById('sidebarProfileName');
          var srcSub = document.getElementById('sidebarProfileSub');
          var srcAvatar = document.getElementById('sidebarAvatar');
          var dstName = document.getElementById('mobileProfileName');
          var dstSub = document.getElementById('mobileProfileSub');
          var dstAvatar = document.getElementById('mobileAvatar');
          if (srcName && dstName) dstName.textContent = srcName.textContent;
          if (srcSub && dstSub) dstSub.textContent = srcSub.textContent;
          if (srcAvatar && dstAvatar) {
            dstAvatar.innerHTML = srcAvatar.innerHTML;
            var hasPhoto = srcAvatar.getAttribute('data-has-photo');
            if (hasPhoto) dstAvatar.setAttribute('data-has-photo', hasPhoto);
            var bg = srcAvatar.style && srcAvatar.style.backgroundImage;
            if (bg) dstAvatar.style.backgroundImage = bg;
          }
        } catch (e) {}
      }
      try {
        if (typeof window.syncProfileUI === 'function' && !window.syncProfileUI.__mobileMirrored) {
          var origSync = window.syncProfileUI;
          var wrapped = function (userData) {
            var out = origSync.apply(this, arguments);
            syncMobileProfileHeader();
            return out;
          };
          wrapped.__mobileMirrored = true;
          window.syncProfileUI = wrapped;
          if (typeof syncProfileUI === 'function') {
            try { syncProfileUI = wrapped; } catch (e2) {}
          }
        }
      } catch (e) {}
      // Initial paint + late profile loads (dashboard.js fetches async).
      syncMobileProfileHeader();
      try {
        var mo = new MutationObserver(syncMobileProfileHeader);
        var sName = document.getElementById('sidebarProfileName');
        var sAvatar = document.getElementById('sidebarAvatar');
        if (sName) mo.observe(sName, { childList: true, characterData: true, subtree: true });
        if (sAvatar) mo.observe(sAvatar, { childList: true, attributes: true, subtree: true });
      } catch (e) {}
      document.addEventListener('DOMContentLoaded', syncMobileProfileHeader);
    })();

    // Note: shared-profile.js is only loaded once (deferred, injected at the
    // top of this file). Injecting it again here would re-execute the file
    // and reset currentDashboardUser back to null mid-session.

    // Close flyouts/menus when clicking or tapping outside them.
    // This ensures the theme flyout/profile menu close on outside clicks.
    (function attachGlobalCloseHandlers() {
      function closeAllMenus() {
        try {
          var themeFlyout = document.getElementById('themeFlyout');
          var themeTrigger = document.getElementById('themeMenuTrigger');
          var profileMenu = document.getElementById('profileMenu');
          var profileTrigger = document.getElementById('profileMenuTrigger');

          if (themeFlyout) themeFlyout.classList.remove('show');
          if (themeTrigger) themeTrigger.classList.remove('open');
          if (profileMenu) profileMenu.classList.remove('show');
          if (profileTrigger) profileTrigger.classList.remove('menu-open');
          try {
            if (typeof window.closeMobileProfileMenu === 'function') window.closeMobileProfileMenu();
            else {
              document.body.classList.remove('mobile-nav-open');
              var mm = document.getElementById('mobileProfileMenu');
              var mb = document.getElementById('mobileNavToggle');
              if (mm) { mm.classList.remove('show'); mm.hidden = true; }
              if (mb) { mb.setAttribute('aria-expanded', 'false'); mb.setAttribute('aria-label', 'Open menu'); }
            }
          } catch (e2) {}
          try { document.documentElement.style.overflowX = ''; } catch (e) {}
        } catch (e) {
          // ignore
        }
      }

      // Click/tap outside handler
      // NOTE: the mobile hamburger dropdown MUST be exempt here. These run in
      // the capture phase, i.e. before the tapped button's own onclick. Without
      // the exemption, a touchstart inside the open dropdown closes it (and
      // flips it to pointer-events:none) before the tap's click dispatches, so
      // every Profile/Theme/Logout tap is swallowed and appears to do nothing.
      document.addEventListener('click', function (e) {
        var target = e.target;
        // If click is inside theme flyout or its trigger, ignore
        var themeFlyout = document.getElementById('themeFlyout');
        var themeTrigger = document.getElementById('themeMenuTrigger');
        var profileMenu = document.getElementById('profileMenu');
        var profileTrigger = document.getElementById('profileMenuTrigger');
        var mobileMenu = document.getElementById('mobileProfileMenu');
        var mobileBtn = document.getElementById('mobileNavToggle');

        if (themeFlyout && (themeFlyout.contains(target) || (themeTrigger && themeTrigger.contains(target)))) return;
        if (profileMenu && (profileMenu.contains(target) || (profileTrigger && profileTrigger.contains(target)))) return;
        if (mobileMenu && mobileMenu.contains(target)) return;
        if (mobileBtn && mobileBtn.contains(target)) return;

        closeAllMenus();
      }, true);

      // Touch support
      document.addEventListener('touchstart', function (e) {
        var target = e.target;
        var themeFlyout = document.getElementById('themeFlyout');
        var themeTrigger = document.getElementById('themeMenuTrigger');
        var profileMenu = document.getElementById('profileMenu');
        var profileTrigger = document.getElementById('profileMenuTrigger');
        var mobileMenu = document.getElementById('mobileProfileMenu');
        var mobileBtn = document.getElementById('mobileNavToggle');
        if (themeFlyout && (themeFlyout.contains(target) || (themeTrigger && themeTrigger.contains(target)))) return;
        if (profileMenu && (profileMenu.contains(target) || (profileTrigger && profileTrigger.contains(target)))) return;
        if (mobileMenu && mobileMenu.contains(target)) return;
        if (mobileBtn && mobileBtn.contains(target)) return;
        closeAllMenus();
      }, true);

      // Escape key closes menus
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' || e.key === 'Esc') {
          closeAllMenus();
        }
      });
    })();
  }

  window.injectSharedSidebar = injectSharedSidebar;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectSharedSidebar);
  } else {
    injectSharedSidebar();
  }

  // ── Theme toggle lives in the sidebar, right above the profile button ──
  // Same icon language as the landing header (inline moon + sun SVGs, CSS
  // shows the right glyph) so the icon never drifts across surfaces. It is
  // part of the shared sidebar markup now — no per-page injection, nothing
  // floats over content. _syncSidebarThemeUI keeps its aria/title state.
  var _sidebarThemingTimer = null;

  function _getSidebarTheme() {
    try { return localStorage.getItem('dashboardTheme') || 'light'; } catch (e) { return 'light'; }
  }

  function _pulseSidebarTheming() {
    if (typeof window.pulseThemeTransition === 'function') {
      try { window.pulseThemeTransition(); return; } catch (e) {}
    }
    var reduceMotion = false;
    try { reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    if (reduceMotion) return;
    document.body.classList.add('is-theming');
    if (_sidebarThemingTimer) clearTimeout(_sidebarThemingTimer);
    _sidebarThemingTimer = setTimeout(function () {
      document.body.classList.remove('is-theming');
      _sidebarThemingTimer = null;
    }, 400);
  }

  function _applySidebarTheme(theme) {
    var isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark-mode', isDark);
    try { localStorage.setItem('dashboardTheme', isDark ? 'dark' : 'light'); } catch (e) {}
    // Keep emulator's legacy key in sync if present
    try {
      if (localStorage.getItem('emulator_theme')) localStorage.setItem('emulator_theme', isDark ? 'dark' : 'light');
    } catch (e) {}
    _syncSidebarThemeUI(isDark);
    // Notify dashboard.js overlays (profile menu bg) if it exists
    if (typeof window.refreshOverlayColors === 'function') {
      try { window.refreshOverlayColors(); } catch (e) {}
    }
    if (typeof window.updateThemeMenuState === 'function') {
      try { window.updateThemeMenuState(); } catch (e) {}
    }
  }

  function _syncSidebarThemeUI(isDark) {
    if (typeof isDark !== 'boolean') isDark = document.documentElement.classList.contains('dark-mode');
    // Sidebar theme toggle above the profile (landing-style SVG): both moon +
    // sun stay mounted; CSS (.sidebar-theme-toggle .sun/.moon) shows the glyph.
    var btn = document.getElementById('sidebarThemeToggle');
    if (btn) {
      btn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      btn.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    }
    var lightOpt = document.getElementById('themeLightOption');
    var darkOpt = document.getElementById('themeDarkOption');
    if (lightOpt) lightOpt.classList.toggle('is-active', !isDark);
    if (darkOpt) darkOpt.classList.toggle('is-active', isDark);
  }

  window.toggleSidebarTheme = function (e) {
    if (e) { try { e.preventDefault(); e.stopPropagation(); } catch (ex) {} }
    // Prefer the canonical dashboard.js path when available (single write, cross-fade)
    if (typeof window.setTheme === 'function' && typeof window.setThemeFromMenu !== 'undefined' || typeof window.toggleTheme === 'function') {
      var isDarkNow = document.documentElement.classList.contains('dark-mode');
      var next = isDarkNow ? 'light' : 'dark';
      if (typeof window.setThemeFromMenu === 'function') {
        window.setThemeFromMenu(next);
        _syncSidebarThemeUI(next === 'dark');
        return;
      }
      if (typeof window.toggleTheme === 'function') {
        window.toggleTheme();
        _syncSidebarThemeUI();
        return;
      }
      if (typeof window.setTheme === 'function') {
        if (typeof window.pulseThemeTransition === 'function') try { window.pulseThemeTransition(); } catch (er) {}
        else _pulseSidebarTheming();
        window.setTheme(next);
        _syncSidebarThemeUI(next === 'dark');
        return;
      }
    }
    _pulseSidebarTheming();
    var next2 = document.documentElement.classList.contains('dark-mode') ? 'light' : 'dark';
    _applySidebarTheme(next2);
  };

  // Expose sync for dashboard.js to call after its own setTheme
  window.syncSidebarTheme = _syncSidebarThemeUI;

  // Apply saved theme before first paint if body hasn't already (emulator does its own)
  (function _initSidebarTheme() {
    try {
      var saved = _getSidebarTheme();
      // Don't clobber if another script already applied (e.g. dashboard.js immediate apply)
      // Just sync the icon to whatever body has, or apply saved if body has no class yet.
      var hasDark = document.documentElement.classList.contains('dark-mode');
      var shouldBeDark = saved === 'dark';
      if (hasDark !== shouldBeDark) {
        // If body already has a theme class, trust it and sync UI; otherwise apply saved.
        // Detect if page sets theme via <script> before this file — then hasDark is intentional.
        // We treat mismatch as "apply saved" only if no explicit prior apply was detected.
        // Heuristic: if localStorage saved differs from body, but body class was set very early,
        // the early script wins — just sync UI. We sync UI regardless.
        _syncSidebarThemeUI(hasDark);
      } else {
        _syncSidebarThemeUI(shouldBeDark);
      }
    } catch (e) {}
    function onReadySync() { _syncSidebarThemeUI(); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReadySync);
    else onReadySync();
    // Cross-tab sync
    try {
      window.addEventListener('storage', function (ev) {
        if (ev && ev.key === 'dashboardTheme') _syncSidebarThemeUI(ev.newValue === 'dark');
      });
    } catch (e) {}
  })();
})();