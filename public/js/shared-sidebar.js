 (function() {
  // Ensure the shared sidebar stylesheet is loaded on pages that use this script.
  // This avoids editing every HTML file; the CSS will be appended to <head>
  // and the unified sidebar design will apply across pages.
  function ensureSharedSidebarCSS() {
    var href = 'css/shared-sidebar.css';
    if (!document.querySelector('link[href="' + href + '"]')) {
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
  if (!document.querySelector('script[src="js/shared-profile.js"]')) {
    var _sp = document.createElement('script');
    _sp.src = 'js/shared-profile.js';
    _sp.defer = true;
    document.head.appendChild(_sp);
  }

  function normalizeRole(value) {
    return String(value || '').trim().toLowerCase();
  }

  function isApprovedTeacherRole(value) {
    var role = normalizeRole(value);
    return role === 'professor' || role === 'teacher';
  }

  function getDatabaseRole() {
    return normalizeRole(localStorage.getItem('userRole') || sessionStorage.getItem('cachedRole') || 'student');
  }

  function getActiveWorkspace(databaseRole) {
    var dbRole = normalizeRole(databaseRole || getDatabaseRole());
    if (!isApprovedTeacherRole(dbRole)) return 'student';
    return localStorage.getItem('assemblyLabActiveWorkspace') === 'student' ? 'student' : 'professor';
  }

  function switchWorkspace(workspace) {
    var dbRole = getDatabaseRole();
    if (!isApprovedTeacherRole(dbRole)) return;
    var next = workspace === 'student' ? 'student' : 'professor';
    localStorage.setItem('assemblyLabActiveWorkspace', next);
    window.location.href = next === 'student' ? 'student-dashboard.html' : 'professor-dashboard.html';
  }

  window.AssemblyLabWorkspace = {
    getDatabaseRole: getDatabaseRole,
    getActive: getActiveWorkspace,
    isApprovedTeacher: isApprovedTeacherRole,
    canAccessStudent: function (role) {
      var value = normalizeRole(role);
      return value === 'student' || value === 'teacher_pending'
        || (isApprovedTeacherRole(value) && getActiveWorkspace(value) === 'student');
    },
    canAccessTeacher: function (role) {
      return isApprovedTeacherRole(role) && getActiveWorkspace(role) === 'professor';
    },
    switchTo: switchWorkspace
  };
  window.switchAssemblyLabWorkspace = switchWorkspace;

  function getCurrentRole() {
    const storedRole = getDatabaseRole();
    if (isApprovedTeacherRole(storedRole)) return getActiveWorkspace(storedRole);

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

  function getActivePage() {
    const mount = document.getElementById("sharedSidebarMount");
    if (mount && mount.dataset.activePage) {
      return mount.dataset.activePage;
    }

    const path = (window.location.pathname || "").toLowerCase();
    if (path.endsWith("student-dashboard.html")) return "dashboard";
    if (path.endsWith("professor-dashboard.html")) return "dashboard";
    // removed classes page mapping for professors (classes feature removed)
    if (path.endsWith("teacherquiz.html")) return "quiz";
    if (path.endsWith("teacherquiz-create.html")) return "quiz";
    if (path.endsWith("studentquiz.html")) return "quiz";
    if (path.endsWith("teacherlesson.html")) return "lesson";
    if (path.endsWith("teacherlesson-create.html")) return "lesson";
    if (path.endsWith("studentlesson.html")) return "lesson";
    if (path.endsWith("lesson-take.html")) return "lesson";
    if (path.endsWith("emulator.html")) return "emulator";
    return "dashboard";
  }

  function activeClass(page, target) {
    return page === target ? " is-active" : "";
  }

  function buildSidebarMarkup() {
    const activePage = getActivePage();
    const role = getCurrentRole();
const isProfessor = role === "professor" || role === "teacher";
    const databaseRole = getDatabaseRole();
    const canSwitchWorkspace = isApprovedTeacherRole(databaseRole);
    const brandSub = isProfessor ? "Professor workspace" : "Student workspace";

    const links = isProfessor
      ? [
          { href: "professor-dashboard.html", label: "Dashboard", icon: "fa-house", page: "dashboard" },
          { href: "teacherQuiz.html", label: "Quiz", icon: "fa-list-check", page: "quiz" },
          { href: "teacherLesson.html", label: "Lessons", icon: "fa-book-open", page: "lesson" },
          { href: "emulator.html", label: "8086 Emulator", icon: "fa-microchip", page: "emulator" }
        ]
      : [
          { href: "student-dashboard.html", label: "Dashboard", icon: "fa-house", page: "dashboard" },
          { href: "studentLesson.html", label: "Lessons", icon: "fa-book-open-reader", page: "lesson" },
          { href: "emulator.html", label: "8086 Emulator", icon: "fa-microchip", page: "emulator" },
          { href: "studentQuiz.html", label: "Quiz", icon: "fa-list-check", page: "quiz" }
        ];

    return [
      '<aside class="student-sidebar reveal">',
      '  <div class="student-brand">',
      '    <span class="sidebar-logo-container">',
      '      <img src="assets/images/assemblylab-logo.png" alt="AssemblyLab Logo">',
      '    </span>',
      '    <div>',
      '      <div class="student-brand-title">Assembly Lab</div>',
      '      <div class="student-brand-sub">' + brandSub + '</div>',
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
      '    <button id="profileMenuTrigger" class="student-profile card student-profile-btn" type="button" onclick="toggleProfileMenu(event)" aria-label="Open account menu">',
      '      <div class="student-profile-avatar" id="sidebarAvatar">JS</div>',
      '      <div class="student-profile-meta">',
      '        <div class="student-profile-name" id="sidebarProfileName">' + (isProfessor ? "Professor User" : "Student User") + '</div>',
      '        <div class="student-profile-sub" id="sidebarProfileSub">' + (isProfessor ? "Professor workspace" : "Account details") + '</div>',
      '      </div>',
      '      <i class="fa-solid fa-chevron-up profile-caret"></i>',
      '    </button>',
      '',
      '    <div class="profile-menu" id="profileMenu">',
      '      <button type="button" class="profile-menu-item" onclick="openProfileModalFromMenu()">',
      '        <i class="fa-regular fa-user"></i>',
      '        <span>Edit profile</span>',
      '      </button>',
      canSwitchWorkspace
        ? '      <button type="button" class="profile-menu-item" onclick="switchAssemblyLabWorkspace(\'' + (isProfessor ? 'student' : 'professor') + '\')"><i class="fa-solid fa-repeat"></i><span>Switch to ' + (isProfessor ? 'student' : 'teacher') + ' workspace</span></button>'
        : '',
      '      <button type="button" id="themeMenuTrigger" class="profile-menu-item profile-menu-parent" onclick="toggleThemeOptions(event)">',
      '        <i class="fa-regular fa-moon"></i>',
      '        <span>Theme</span>',
      '        <i class="fa-solid fa-chevron-right nested-caret"></i>',
      '      </button>',
      '      <button type="button" class="profile-menu-item danger" onclick="logoutFromMenu()">',
      '        <i class="fa-solid fa-right-from-bracket"></i>',
      '        <span>Logout</span>',
      '      </button>',
      '    </div>',
      '',
      '    <div id="themeFlyout" class="profile-theme-flyout">',
      '      <button id="themeLightOption" type="button" class="profile-menu-item" onclick="setThemeFromMenu(\'light\')">',
      '        <i class="fa-regular fa-sun"></i>',
      '        <span>Light</span>',
      '      </button>',
      '      <button id="themeDarkOption" type="button" class="profile-menu-item" onclick="setThemeFromMenu(\'dark\')">',
      '        <i class="fa-regular fa-moon"></i>',
      '        <span>Dark</span>',
      '      </button>',
      '    </div>',
      '  </div>',
      '  </div>',
      '</aside>',
      // Shared profile modal (injected once with the sidebar so it's available across pages)
      '<div id="profileOverlay" class="profile-overlay">',
      '  <div class="profile-modal card">',
      '    <div class="profile-modal-head">',
      '      <div>',
      '        <p class="eyebrow">Account Profile</p>',
      '        <h2>Manage your account</h2>',
      '      </div>',
      '      <button class="icon-btn" onclick="closeProfileModal()" aria-label="Close profile">×</button>',
      '    </div>',
      '',
      '    <div class="profile-modal-body">',
      '      <div class="profile-preview">',
      '        <div class="student-profile-avatar profile-large" id="profileAvatar">JS</div>',
      '        <div>',
      '          <div class="profile-preview-name" id="profilePreviewName">' + (isProfessor ? "Professor User" : "Student User") + '</div>',
      '          <div class="profile-preview-sub" id="profilePreviewSub">' + (isProfessor ? "professor" : "student") + '</div>',
      '        </div>',
      '      </div>',
      '',
      '      <div class="profile-photo-actions">',
      '        <label class="upload-btn" for="profilePhotoInput">',
      '          <i class="fa-regular fa-image"></i>',
      '          Upload profile photo',
      '        </label>',
      '        <button class="ghost-btn" type="button" onclick="clearProfilePhoto()">',
      '          <i class="fa-regular fa-trash-can"></i>',
      '          Remove photo',
      '        </button>',
      '        <input id="profilePhotoInput" type="file" accept="image/*" hidden>',
      '      </div>',
      '',
      '      <p class="profile-note">',
      '        Uploading a photo replaces the initials/avatar display in the app. Your email stays in the profile panel only.',
      '      </p>',
      '',
      '      <div class="profile-form-grid">',
      '        <label class="profile-field">',
      '          <span>First name</span>',
      '          <input id="profileFirstName" type="text" placeholder="First name">',
      '        </label>',
      '        <label class="profile-field">',
      '          <span>Last name</span>',
      '          <input id="profileLastName" type="text" placeholder="Last name">',
      '        </label>',
      '        <label class="profile-field full">',
      '          <span>Email</span>',
      '          <input id="profileEmail" type="email" readonly>',
      '        </label>',
      '        <label class="profile-field full">',
      '          <span>Role</span>',
      '          <input id="profileRole" type="text" readonly>',
      '        </label>',
      '      </div>',
      '',
      '      <p class="profile-section-title">Academic information</p>',
      '      <p class="profile-note">Provisioned by your administrator — contact them to correct these records.</p>',
      '      <div class="profile-form-grid">',
      '        <div class="profile-field"><span>Student ID</span><div class="profile-value" id="profileStudentId">—</div></div>',
      '        <div class="profile-field"><span>Program</span><div class="profile-value" id="profileProgram">—</div></div>',
      '        <div class="profile-field"><span>Section</span><div class="profile-value" id="profileSection">—</div></div>',
      '        <div class="profile-field"><span>Year level</span><div class="profile-value" id="profileYearLevel">—</div></div>',
      '        <div class="profile-field full"><span>Birthday</span><div class="profile-value" id="profileBirthday">—</div></div>',
      '      </div>',
      '',
      '      <div id="profileTeacherSection">',
      '        <p class="profile-section-title">Teaching</p>',
      '        <div id="teacherRequestForm">',
      '          <p class="profile-note">Manage classes, create assessments, and review student progress as a teacher.</p>',
      '          <button class="solid-btn" type="button" id="submitTeacherRequestBtn" onclick="submitTeacherRoleRequest()">',
      '            <i class="fa-solid fa-paper-plane"></i> Submit role request',
      '          </button>',
      '          <p id="requestStatusMessage" class="request-status-msg" style="display:none" role="status"></p>',
      '        </div>',
      '        <div id="teacherRequestPending" style="display:none">',
      '          <p class="profile-note">Your teacher request is pending review. You will gain access once an administrator approves it.</p>',
      '        </div>',
      '      </div>',
      '',
      '      <div class="profile-actions">',
      '        <button class="solid-btn" onclick="saveProfileChanges()"><i class="fa-solid fa-floppy-disk"></i> Save changes</button>',
      '      </div>',
      '    </div>',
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
    } catch (e) {
      // ignore storage errors
    }

    // If an inline preload script already injected the cached HTML (head
    // executes before first paint), don't overwrite it with the same value —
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
    // Attach the profile overlay to document.body so the shared modal
    // is available and styled consistently across all pages (including quiz).
    var profileOverlay = mount.querySelector('#profileOverlay');
    if (profileOverlay) {
      if (profileOverlay.parentNode !== document.body) {
        document.body.appendChild(profileOverlay);
      }
    }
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
        '    <button id="modalConfirmBtn" class="solid-btn" type="button" style="background:linear-gradient(120deg,#ef4444,#dc2626);">Sign Out</button>',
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
        app.classList.toggle('sidebar-collapsed', shouldCollapse);
        app.classList.toggle('sidebar-expanded', !shouldCollapse);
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
    // Mobile off-canvas drawer: floating hamburger + backdrop (shown only <=768px via CSS).
    (function attachMobileNav() {
      if (document.getElementById('mobileNavToggle')) return;

      var btn = document.createElement('button');
      btn.id = 'mobileNavToggle';
      btn.className = 'mobile-nav-toggle';
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Open menu');
      btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = '<i class="fa-solid fa-bars" aria-hidden="true"></i>';

      var backdrop = document.createElement('div');
      backdrop.id = 'mobileNavBackdrop';
      backdrop.className = 'mobile-nav-backdrop';

      function setMenuState(open) {
        document.body.classList.toggle('mobile-nav-open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
        btn.innerHTML = open
          ? '<i class="fa-solid fa-xmark" aria-hidden="true"></i>'
          : '<i class="fa-solid fa-bars" aria-hidden="true"></i>';
      }

      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        setMenuState(!document.body.classList.contains('mobile-nav-open'));
      });
      backdrop.addEventListener('click', function () { setMenuState(false); });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' || e.key === 'Esc') setMenuState(false);
      });

      // Close the drawer after tapping a nav link so the target page is visible.
      var nav = mount.querySelector('.student-nav');
      if (nav) {
        nav.addEventListener('click', function (e) {
          if (e.target.closest('a')) setMenuState(false);
        });
      }

      // Growing past the mobile breakpoint must drop the drawer state.
      window.addEventListener('resize', function () {
        if (window.innerWidth > 768) setMenuState(false);
      });

      document.body.appendChild(backdrop);
      document.body.appendChild(btn);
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
          try { document.documentElement.style.overflowX = ''; } catch (e) {}
        } catch (e) {
          // ignore
        }
      }

      // Click/tap outside handler
      document.addEventListener('click', function (e) {
        var target = e.target;
        // If click is inside theme flyout or its trigger, ignore
        var themeFlyout = document.getElementById('themeFlyout');
        var themeTrigger = document.getElementById('themeMenuTrigger');
        var profileMenu = document.getElementById('profileMenu');
        var profileTrigger = document.getElementById('profileMenuTrigger');

        if (themeFlyout && (themeFlyout.contains(target) || (themeTrigger && themeTrigger.contains(target)))) return;
        if (profileMenu && (profileMenu.contains(target) || (profileTrigger && profileTrigger.contains(target)))) return;

        closeAllMenus();
      }, true);

      // Touch support
      document.addEventListener('touchstart', function (e) {
        var target = e.target;
        var themeFlyout = document.getElementById('themeFlyout');
        var themeTrigger = document.getElementById('themeMenuTrigger');
        var profileMenu = document.getElementById('profileMenu');
        var profileTrigger = document.getElementById('profileMenuTrigger');
        if (themeFlyout && (themeFlyout.contains(target) || (themeTrigger && themeTrigger.contains(target)))) return;
        if (profileMenu && (profileMenu.contains(target) || (profileTrigger && profileTrigger.contains(target)))) return;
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
})();