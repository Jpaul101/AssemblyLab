/* Admin dashboard client-side logic - Supabase version (refined) */

// Wait for Supabase client to be available
document.addEventListener('DOMContentLoaded', async () => {
  // Wait for supabase to be initialized
  let retries = 0;
  while (!window.supabase && retries < 50) {
    await new Promise(r => setTimeout(r, 100));
    retries++;
  }

  if (!window.supabase) {
    console.error('Supabase client not initialized');
    window.location.href = 'login.html';
    return;
  }

  const supabase = window.supabase;

  // === Theme toggle (uses shared dashboard.css dark-mode palette) ===
  const themeToggle = document.getElementById('themeToggle');
  function applyAdminTheme(theme) {
    const dark = theme === 'dark';
    document.documentElement.classList.toggle('dark-mode', dark);
    if (themeToggle) {
      themeToggle.innerHTML = dark ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
      themeToggle.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
      themeToggle.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    }
  }
  let savedTheme = 'light';
  try { savedTheme = localStorage.getItem('dashboardTheme') || 'light'; } catch (e) { /* storage unavailable */ }
  applyAdminTheme(savedTheme);
  themeToggle?.addEventListener('click', () => {
    const next = document.documentElement.classList.contains('dark-mode') ? 'light' : 'dark';
    try { localStorage.setItem('dashboardTheme', next); } catch (e) { /* ignore */ }
    applyAdminTheme(next);
  });

  if (window.AssemblyLabAuth) {
    window.AssemblyLabAuth.watchForSignOut('login.html');
  }

  // Check auth state
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();

  if (sessionError || !session) {
    window.location.href = 'login.html';
    return;
  }

  const GOVERNANCE_API = ((window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase) || '') + '/api/admin-governance';

  async function governanceRequest(body = null, query = '') {
    const response = await fetch(GOVERNANCE_API + query, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + session.access_token
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Governance request failed');
    return payload;
  }

  // Get user profile and verify admin role
  const { data: profile, error: profileError } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('id', session.user.id)
    .single();

  if (profileError || !profile) {
    console.error('Profile error:', profileError);
    window.location.href = 'login.html';
    return;
  }

  const normalizedRole = String(profile.role || '').trim().toLowerCase();
  if (normalizedRole !== 'admin') {
    showToast('Access denied. Admins only.', 'error');
    setTimeout(() => { window.location.href = '/'; }, 1500);
    return;
  }

  // === DOM References ===
  const pendingListEl = document.getElementById('pendingList');
  const pendingCountEl = document.getElementById('pendingCount');
  const approvedCountEl = document.getElementById('approvedCount');
  const rejectedCountEl = document.getElementById('rejectedCount');
  const totalCountEl = document.getElementById('totalCount');
  const studentCountEl = document.getElementById('studentCount');
  const recentActionsEl = document.getElementById('recentActions');
  const lastSyncedEl = document.getElementById('lastSynced');
  const searchInputEl = document.getElementById('searchInput');
  const sortSelectEl = document.getElementById('sortSelect');
  const signOutBtn = document.getElementById('signOut');
  const recentDecisionsBtn = document.getElementById('recentDecisionsBtn');
  const recentDecisionsDropdown = document.getElementById('recentDecisionsDropdown');

  // Dashboard-3 panel: Recent Requests table
  const recentRequestsBody = document.getElementById('recentRequestsBody');

  // Bulk action refs
  const bulkBar = document.getElementById('bulkBar');
  const selectAllCheck = document.getElementById('selectAllCheck');
  const selectedCountEl = document.getElementById('selectedCount');
  const bulkApproveBtn = document.getElementById('bulkApproveBtn');
  const bulkRejectBtn = document.getElementById('bulkRejectBtn');

  // Pagination refs
  const paginationBar = document.getElementById('paginationBar');
  const prevPageBtn = document.getElementById('prevPageBtn');
  const nextPageBtn = document.getElementById('nextPageBtn');
  const pageInfoEl = document.getElementById('pageInfo');

  // Modal refs
  const confirmModal = document.getElementById('confirmModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalBody = document.getElementById('modalBody');
  const modalConfirmBtn = document.getElementById('modalConfirmBtn');
  const modalCancelBtn = document.getElementById('modalCancelBtn');

  // Admin profile
  const adminAvatar = document.getElementById('adminAvatar');
  const adminName = document.getElementById('adminName');

  // === Set admin profile ===
  function setAdminProfile(userProfile) {
    const first = (userProfile.firstname || 'A')[0].toUpperCase();
    if (adminAvatar) adminAvatar.textContent = first;
    if (adminName) adminName.textContent = (userProfile.firstname || 'Admin') + ' ' + (userProfile.lastname || '');
    const welcomeName = document.getElementById('welcomeName');
    if (welcomeName) welcomeName.textContent = userProfile.firstname || 'Admin';
  }
  setAdminProfile(profile);

  // === Admin sidebar (collapse rail on desktop, off-canvas drawer on mobile) ===
  // Mirrors the student/teacher sidebar behaviour (js/dashboard.js) but is scoped to
  // the admin shell. Desktop collapse persists to localStorage; on <=860px the same
  // toggle opens/closes the off-canvas drawer + backdrop (admin-dashboard.css).
  const adminShell = document.querySelector('.admin-shell');
  const adminSidebarToggle = document.getElementById('sidebarToggle');
  const adminSidebarToggleIcon = adminSidebarToggle && adminSidebarToggle.querySelector('i');
  const ADMIN_SIDEBAR_KEY = 'adminSidebarCollapsed';
  const adminMobileQuery = window.matchMedia('(max-width: 860px)');

  function setAdminSidebarState(collapsed) {
    if (!adminShell) return;
    adminShell.classList.toggle('sidebar-collapsed', collapsed);
    adminShell.classList.toggle('sidebar-expanded', !collapsed);
    if (adminSidebarToggle && adminSidebarToggleIcon) {
      adminSidebarToggle.setAttribute('aria-pressed', collapsed ? 'false' : 'true');
      adminSidebarToggle.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
      adminSidebarToggle.setAttribute('title', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
      adminSidebarToggleIcon.className = collapsed ? 'fas fa-angles-right' : 'fas fa-angles-left';
    }
    try { localStorage.setItem(ADMIN_SIDEBAR_KEY, collapsed ? 'true' : 'false'); } catch (e) { /* ignore */ }
  }

  function setAdminDrawerState(open) {
    if (!adminShell) return;
    // Drawer mode: the desktop collapsed/expanded rail is irrelevant on phones;
    // drop its classes so the drawer always shows the full labels (brand + tabs).
    if (adminMobileQuery.matches) {
      adminShell.classList.remove('sidebar-collapsed', 'sidebar-expanded');
    }
    adminShell.classList.toggle('sidebar-open', open);
    document.body.classList.toggle('admin-nav-open', open);
    if (adminSidebarToggle && adminSidebarToggleIcon) {
      adminSidebarToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      adminSidebarToggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
      adminSidebarToggle.setAttribute('title', open ? 'Close navigation menu' : 'Open navigation menu');
      adminSidebarToggleIcon.className = open ? 'fas fa-xmark' : 'fas fa-bars';
    }
  }

  // Mobile drawer backdrop (rendered once; shown only <=860px via CSS).
  (function initAdminNavBackdrop() {
    if (document.getElementById('adminNavBackdrop')) return;
    const backdrop = document.createElement('div');
    backdrop.id = 'adminNavBackdrop';
    backdrop.className = 'admin-nav-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.addEventListener('click', function () { setAdminDrawerState(false); });
    document.body.appendChild(backdrop);
  })();

  function initAdminSidebar() {
    if (!adminShell || !adminSidebarToggle) return;

    // Desktop: restore the persisted collapsed/expanded preference.
    // Mobile: the rail is irrelevant — keep the drawer closed and show labels via .sidebar-open.
    if (adminMobileQuery.matches) {
      setAdminDrawerState(false);
    } else {
      let saved = null;
      try { saved = localStorage.getItem(ADMIN_SIDEBAR_KEY); } catch (e) { /* ignore */ }
      setAdminSidebarState(saved === 'true');
    }

    // One toggle button, two behaviours depending on viewport.
    adminSidebarToggle.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (adminMobileQuery.matches) {
        setAdminDrawerState(!adminShell.classList.contains('sidebar-open'));
      } else {
        setAdminSidebarState(!adminShell.classList.contains('sidebar-collapsed'));
      }
    });

    // Tapping a section closes the drawer so the target is visible.
    document.querySelectorAll('.main-tab').forEach(function (tab) {
      tab.addEventListener('click', function () { setAdminDrawerState(false); });
    });

    // Escape closes the drawer.
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' || event.key === 'Esc') setAdminDrawerState(false);
    });

    // Crossing the 860px boundary drops the drawer state cleanly and re-applies
    // the persisted desktop preference.
    const onAdminViewportChange = function (event) {
      if (event.matches) {
        setAdminDrawerState(false);
      } else {
        setAdminDrawerState(false);
        let saved = null;
        try { saved = localStorage.getItem(ADMIN_SIDEBAR_KEY); } catch (err) { /* ignore */ }
        setAdminSidebarState(saved === 'true');
      }
    };
    if (typeof adminMobileQuery.addEventListener === 'function') {
      adminMobileQuery.addEventListener('change', onAdminViewportChange);
    } else if (typeof adminMobileQuery.addListener === 'function') {
      adminMobileQuery.addListener(onAdminViewportChange);
    }
  }

  initAdminSidebar();

  // === State ===
  let pendingUsersCache = [];
  let allTeachersCache = [];
  let selectedUids = new Set();
  let currentPage = 1;
  const PAGE_SIZE = 10;
  const TEACHER_REFRESH_INTERVAL_MS = 15000;
  let teacherLoadPromise = null;
  let teacherReloadQueued = false;
  let teacherRealtimeConnected = false;
  let lastTeacherLoadAt = 0;
  // Which queue tab is active: 'pending' | 'approved' | 'rejected'
  let currentTab = 'pending';

  // === Toast System ===
  // Supports an optional trailing action button, e.g. Undo:
  //   showToast('Teacher rejected.', 'success', 6000, { label: 'Undo', onClick: fn })
  function showToast(message, type, duration = 4000, action = null) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const icons = { success: '✓', error: '✗', info: 'ℹ' };
    const toast = document.createElement('div');
    toast.className = 'toast toast-' + (type || 'info');
    toast.innerHTML = '<span class="toast-icon">' + (icons[type] || icons.info) + '</span><span class="toast-msg">' + escapeHtml(message) + '</span>';

    let exitTimer = null;
    function exitToast() {
      if (exitTimer) clearTimeout(exitTimer);
      toast.classList.add('toast-exit');
      setTimeout(() => toast.remove(), 300);
    }

    if (action && action.label) {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'toast-action';
      actionBtn.textContent = action.label;
      actionBtn.addEventListener('click', () => {
        exitToast();
        if (typeof action.onClick === 'function') action.onClick();
      });
      toast.appendChild(actionBtn);
    }

    container.appendChild(toast);
    exitTimer = setTimeout(exitToast, duration);
  }

  // === Modal System ===
  // options.showReason reveals an optional "reason" textarea; its value is
  // passed as the first argument to onConfirm.
  let lastFocusedElement = null;

  function showModal(title, body, confirmText, confirmClass, onConfirm, options = {}) {
    if (!confirmModal) return;
    lastFocusedElement = document.activeElement;

    modalTitle.textContent = title;
    modalBody.textContent = body;
    modalBody.style.display = body ? '' : 'none';
    modalConfirmBtn.textContent = confirmText || 'Confirm';
    modalConfirmBtn.className = 'btn ' + (confirmClass || 'btn-approve');

    const reasonWrap = document.getElementById('modalReasonWrap');
    const reasonInput = document.getElementById('modalReasonInput');
    if (reasonWrap && reasonInput) {
      reasonWrap.classList.toggle('hidden', !options.showReason);
      reasonInput.value = '';
    }

    confirmModal.classList.remove('hidden');

    const getFocusables = () => Array.from(confirmModal.querySelectorAll('button, [href], input, textarea, select'))
      .filter(el => !el.closest('.hidden') && el.offsetParent !== null);

    setTimeout(() => {
      if (options.showReason && reasonInput && !reasonWrap.classList.contains('hidden')) {
        reasonInput.focus();
      } else {
        modalCancelBtn.focus();
      }
    }, 30);

    function cleanup() {
      confirmModal.classList.add('hidden');
      modalConfirmBtn.onclick = null;
      modalCancelBtn.onclick = null;
      confirmModal.onkeydown = null;
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
      }
      lastFocusedElement = null;
    }

    modalCancelBtn.onclick = cleanup;
    modalConfirmBtn.onclick = () => {
      const reason = (options.showReason && reasonInput) ? reasonInput.value.trim() : '';
      cleanup();
      onConfirm(reason);
    };

    // Focus trap + Escape to close
    confirmModal.onkeydown = (e) => {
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

  // === Skeleton Loading ===
  function setLoadingState(elements, isLoading) {
    elements.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (isLoading) {
        el.classList.remove('loaded');
      } else {
        el.classList.add('loaded');
      }
    });
  }

  function hideAllSkeletons() {
    setLoadingState(['pendingCount', 'approvedCount', 'rejectedCount', 'totalCount', 'studentCount'], false);
  }

  // === Helper: escape HTML ===
  function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  // === Format date ===
  function formatDate(value) {
    if (!value) return 'Unknown date';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown date';
    return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }

  // === Format relative time ("2h ago") ===
  function formatDateRelative(value) {
    if (!value) return 'Unknown date';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown date';
    const diffMs = Date.now() - date.getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + 'h ago';
    const days = Math.floor(hours / 24);
    if (days < 7) return days + 'd ago';
    return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(date);
  }

  // === Update last synced ===
  function updateLastSynced() {
    if (!lastSyncedEl) return;
    const now = new Date();
    lastSyncedEl.textContent = 'Live updates · Synced ' + new Intl.DateTimeFormat('en-US', { timeStyle: 'short' }).format(now);
  }

  // === Filter & sort pending users ===
  function getFilteredPendingUsers(users) {
    const keyword = String(searchInputEl && searchInputEl.value ? searchInputEl.value : '').trim().toLowerCase();
    const sortMode = String(sortSelectEl && sortSelectEl.value ? sortSelectEl.value : 'newest');

    let filtered = users.filter(u => {
      if (!keyword) return true;
      const fullName = (u.firstname + ' ' + u.lastname).toLowerCase();
      const email = String(u.email || '').toLowerCase();
      return fullName.includes(keyword) || email.includes(keyword);
    });

    filtered.sort((a, b) => {
      if (sortMode === 'name') {
        return (a.firstname + ' ' + a.lastname).localeCompare(b.firstname + ' ' + b.lastname);
      }
      const aTime = a.role_requested_at || a.created_at;
      const bTime = b.role_requested_at || b.created_at;
      const aTimestamp = aTime ? new Date(aTime).getTime() : 0;
      const bTimestamp = bTime ? new Date(bTime).getTime() : 0;
      return sortMode === 'oldest' ? aTimestamp - bTimestamp : bTimestamp - aTimestamp;
    });

    return filtered;
  }

  // === Pagination helpers ===
  function getPaginatedItems(items) {
    const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const start = (currentPage - 1) * PAGE_SIZE;
    const end = start + PAGE_SIZE;
    return {
      pageItems: items.slice(start, end),
      totalPages,
      total: items.length,
      start: start + 1,
      end: Math.min(end, items.length)
    };
  }

  function updatePagination(totalPages, total) {
    if (!paginationBar) return;
    if (totalPages <= 1) {
      paginationBar.classList.add('hidden');
      return;
    }
    paginationBar.classList.remove('hidden');
    if (pageInfoEl) pageInfoEl.textContent = 'Page ' + currentPage + ' of ' + totalPages + ' (' + total + ' total)';
    if (prevPageBtn) prevPageBtn.disabled = currentPage <= 1;
    if (nextPageBtn) nextPageBtn.disabled = currentPage >= totalPages;
  }

  // === Bulk actions ===
  function updateBulkBar() {
    if (!bulkBar) return;
    if (currentTab !== 'pending') {
      bulkBar.classList.add('hidden');
      if (selectAllCheck) selectAllCheck.checked = false;
      return;
    }
    const hasPending = pendingUsersCache.length > 0;
    bulkBar.classList.toggle('hidden', !hasPending);
    if (!hasPending) return;

    if (selectedCountEl) selectedCountEl.textContent = selectedUids.size + ' selected';
    if (bulkApproveBtn) bulkApproveBtn.disabled = selectedUids.size === 0;
    if (bulkRejectBtn) bulkRejectBtn.disabled = selectedUids.size === 0;
    if (selectAllCheck) {
      selectAllCheck.checked = selectedUids.size > 0 && selectedUids.size === pendingUsersCache.length;
    }
  }

  function toggleSelectAll() {
    const checked = selectAllCheck.checked;
    selectedUids.clear();
    if (checked) {
      pendingUsersCache.forEach(u => selectedUids.add(u.id || u.uid));
    }
    updateBulkBar();
    refreshQueueView();
  }

  function toggleSelectOne(uid) {
    if (selectedUids.has(uid)) {
      selectedUids.delete(uid);
    } else {
      selectedUids.add(uid);
    }
    updateBulkBar();
    // Update checkbox visual in the rendered list
    const cb = document.querySelector('.queue-checkbox[data-uid="' + uid + '"]');
    if (cb) cb.checked = selectedUids.has(uid);
  }

  async function submitTeacherDecision(userIds, action, reason = '') {
    const ids = Array.isArray(userIds) ? userIds : [userIds];
    const API_URL = ((window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase) || '') + '/api/decide-teacher';
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + session.access_token
      },
      body: JSON.stringify({ userIds: ids, action, reason })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result.error || 'Teacher decision failed (HTTP ' + response.status + ')');
    }
    return result;
  }

  async function bulkAction(action) {
    if (selectedUids.size === 0) return;

    const actionLabel = action === 'approve' ? 'Approve' : 'Reject';
    const count = selectedUids.size;
    const names = [];
    pendingUsersCache.forEach(u => {
      if (selectedUids.has(u.id || u.uid)) {
        names.push((u.firstname || '') + ' ' + (u.lastname || ''));
      }
    });

    const nameList = names.slice(0, 3).join(', ') + (names.length > 3 ? '...' : '');

    showModal(
      actionLabel + ' ' + count + ' Teacher' + (count > 1 ? 's' : '') + '?',
      'This will ' + action.toLowerCase() + ': ' + nameList,
      actionLabel + ' All',
      action === 'approve' ? 'btn-approve' : 'btn-reject',
      async (reason) => {
        showToast(actionLabel + 'ing ' + count + ' teacher' + (count > 1 ? 's' : '') + '...', 'info');
        let successCount = 0;
        let failCount = count;
        try {
          const result = await submitTeacherDecision([...selectedUids], action, reason);
          successCount = result.succeeded?.length || 0;
          failCount = result.failed?.length || 0;
        } catch (error) {
          showToast(actionLabel + ' failed: ' + error.message, 'error');
          return;
        }

        selectedUids.clear();
        updateBulkBar();

        if (failCount === 0) {
          showToast(actionLabel + 'ed ' + successCount + ' teacher' + (successCount > 1 ? 's' : '') + ' successfully.', 'success');
        } else {
          showToast(actionLabel + 'ed ' + successCount + ', ' + failCount + ' failed.', 'error');
        }
        await loadTeachers();
        await loadStudentCount();
      },
      action === 'reject' ? { showReason: true } : {}
    );
  }

  // === Render recent actions ===
  function renderRecentActions(users) {
    if (!recentActionsEl) return;

    const decisions = users
      .filter(u => u.approved === true || u.rejected === true)
      .map(u => {
        const isApproved = u.approved === true;
        const actionDate = isApproved ? u.approved_at : u.rejected_at;
        return {
          uid: u.id || u.uid,
          firstname: u.firstname || '',
          lastname: u.lastname || '',
          email: u.email || '',
          decision: isApproved ? 'approved' : 'rejected',
          actionDate: actionDate
        };
      })
      .sort((a, b) => {
        const aTime = a.actionDate ? new Date(a.actionDate).getTime() : 0;
        const bTime = b.actionDate ? new Date(b.actionDate).getTime() : 0;
        return bTime - aTime;
      })
      .slice(0, 8);

    if (!decisions.length) {
      recentActionsEl.innerHTML = '<div class="recent-item muted">No approvals or rejections yet.</div>';
      return;
    }

    recentActionsEl.innerHTML = '';
    decisions.forEach((item, idx) => {
      const el = document.createElement('div');
      el.className = 'recent-item';
      el.style.animationDelay = (idx * 40) + 'ms';
      el.innerHTML = `
        <div class="recent-main">
          <p class="recent-name">${escapeHtml(item.firstname)} ${escapeHtml(item.lastname)}</p>
          <p class="recent-sub">${escapeHtml(item.email)} · ${formatDateRelative(item.actionDate)}</p>
        </div>
        <span class="decision-chip ${item.decision}">${item.decision}</span>
      `;
      recentActionsEl.appendChild(el);
    });
  }

  // === Render Recent Requests table (dashboard-3 "Recent tickets" analog) ===
  function renderRecentRequests(users) {
    if (!recentRequestsBody) return;

    const requests = users
      .map(u => ({
        name: ((u.firstname || '') + ' ' + (u.lastname || '')).trim() || 'Unnamed',
        email: u.email || '',
        status: u.approved === true ? 'approved' : (u.rejected === true ? 'rejected' : 'pending'),
        submittedAt: u.role_requested_at || u.created_at || null
      }))
      .sort((a, b) => {
        const aTime = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
        const bTime = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
        return bTime - aTime;
      })
      .slice(0, 8);

    if (!requests.length) {
      recentRequestsBody.innerHTML = '<tr><td colspan="4" class="table-empty"><i class="fas fa-inbox" aria-hidden="true"></i>No teacher requests yet.</td></tr>';
      return;
    }

    recentRequestsBody.innerHTML = requests.map(r => {
      const chipClass = r.status === 'pending' ? 'status-chip pending' : 'decision-chip ' + r.status;
      return `
        <tr>
          <td class="request-name">${escapeHtml(r.name)}</td>
          <td class="request-email">${escapeHtml(r.email)}</td>
          <td class="cell-num">${escapeHtml(formatDateRelative(r.submittedAt))}</td>
          <td class="cell-num"><span class="${chipClass}">${r.status}</span></td>
        </tr>
      `;
    }).join('');
  }

  // === Render queue items for the active tab ===
  function renderQueue(allItems) {
    if (!allItems.length) {
      const emptyMsg = currentTab === 'pending'
        ? 'No pending teacher requests right now.'
        : currentTab === 'approved'
          ? 'No approved teachers yet.'
          : 'No rejected requests.';
      pendingListEl.innerHTML = '<div class="queue-item queue-empty">' + emptyMsg + '</div>';
      if (paginationBar) paginationBar.classList.add('hidden');
      return;
    }

    const { pageItems, totalPages, total } = getPaginatedItems(allItems);

    pendingListEl.innerHTML = '';
    pageItems.forEach((u, idx) => {
      const uid = u.id || u.uid;
      const displayName = ((u.firstname || '') + ' ' + (u.lastname || '')).trim() || 'Unnamed';
      const safeName = escapeHtml(displayName);
      const el = document.createElement('div');
      el.className = 'queue-item';
      el.style.animationDelay = (idx * 50) + 'ms';
      el.dataset.uid = uid;

      if (currentTab === 'pending') {
        el.innerHTML = `
        <div class="queue-left">
          <input type="checkbox" class="queue-checkbox" data-uid="${uid}" aria-label="Select ${safeName}" ${selectedUids.has(uid) ? 'checked' : ''}>
          <div class="queue-info">
            <p class="queue-name">${safeName}</p>
            <p class="queue-email">${escapeHtml(u.email || '')}</p>
            <p class="queue-meta"><span class="status-chip pending">Pending</span> Submitted ${formatDateRelative(u.role_requested_at || u.created_at)}</p>
          </div>
        </div>
        <div class="queue-actions">
          <button class="btn btn-approve btn-sm" data-uid="${uid}"><i class="fas fa-check"></i> Approve</button>
          <button class="btn btn-reject btn-sm" data-uid="${uid}"><i class="fas fa-times"></i> Reject</button>
        </div>
      `;
      } else {
        const isApproved = currentTab === 'approved';
        const decidedAt = isApproved ? u.approved_at : u.rejected_at;
        const note = u.decision_note ? escapeHtml(u.decision_note) : '';
        el.innerHTML = `
        <div class="queue-left">
          ${userAvatarHtml(u)}
          <div class="queue-info">
            <p class="queue-name">${safeName}</p>
            <p class="queue-email">${escapeHtml(u.email || '')}</p>
            <p class="queue-meta"><span class="status-chip ${isApproved ? 'approved' : 'rejected'}">${isApproved ? 'Approved' : 'Rejected'}</span> ${isApproved ? 'Approved' : 'Rejected'} ${formatDateRelative(decidedAt)}</p>
            ${note ? '<p class="decision-note"><i class="fas fa-comment-dots"></i> ' + note + '</p>' : ''}
          </div>
        </div>
        ${!isApproved ? `
        <div class="queue-actions">
          <button class="btn btn-approve btn-sm" data-approve-uid="${uid}" aria-label="Approve ${safeName}"><i class="fas fa-rotate-left"></i> Approve instead</button>
        </div>` : ''}
      `;
      }
      pendingListEl.appendChild(el);

      // Wire checkbox
      const cb = el.querySelector('.queue-checkbox');
      if (cb) cb.onchange = () => toggleSelectOne(uid);
    });

    // Wire action buttons (single approve = instant action + undo toast; reject asks for an optional reason)
    pendingListEl.querySelectorAll('[data-uid].btn-approve').forEach(b => {
      b.onclick = () => approveTeacher(b.dataset.uid);
    });
    pendingListEl.querySelectorAll('.btn-reject').forEach(b => {
      b.onclick = () => {
        const uid = b.dataset.uid;
        const user = allItems.find(u => (u.id || u.uid) === uid);
        const name = ((user ? (user.firstname || '') + ' ' + (user.lastname || '') : '').trim()) || 'this teacher';
        showModal('Reject Teacher?', 'Reject ' + name + "'s request to become a teacher?", 'Reject', 'btn-reject', (reason) => {
          rejectTeacher(uid, reason);
        }, { showReason: true });
      };
    });
    pendingListEl.querySelectorAll('[data-approve-uid]').forEach(b => {
      b.onclick = () => approveTeacher(b.dataset.approveUid);
    });

    updatePagination(totalPages, total);
  }

  // === Set pending count ===
  function setPendingCount(value) {
    if (pendingCountEl) pendingCountEl.textContent = String(value);
  }

  function setStudentCount(value) {
    if (studentCountEl) studentCountEl.textContent = String(value);
  }

  function setSummaryCounts(summary) {
    if (approvedCountEl) approvedCountEl.textContent = String(summary.approved);
    if (rejectedCountEl) rejectedCountEl.textContent = String(summary.rejected);
    if (totalCountEl) totalCountEl.textContent = String(summary.total);
  }

  // === Approve single teacher (instant action with Undo toast) ===
  async function approveTeacher(uid) {
    const prev = allTeachersCache.find(t => (t.id || t.uid) === uid);
    const previousState = prev ? {
      role: prev.role,
      approved: !!prev.approved,
      rejected: !!prev.rejected,
      approved_at: prev.approved_at,
      rejected_at: prev.rejected_at,
      decision_note: prev.decision_note || null
    } : null;
    const wasPending = !!(previousState && previousState.role === 'teacher_pending' && !previousState.approved && !previousState.rejected);

    try {
      await submitTeacherDecision(uid, 'approve');
    } catch (error) {
      showToast('Failed to approve: ' + error.message, 'error');
      return;
    }

    await loadTeachers();
    await loadStudentCount();

    showToast('Teacher approved.', 'success', 6000, {
      label: 'Undo',
      onClick: async () => {
        try {
          const restoreAction = wasPending ? 'reopen' : 'reject';
          await submitTeacherDecision(uid, restoreAction, previousState?.decision_note || '');
          showToast('Approval reverted.', 'info');
          await loadTeachers();
          await loadStudentCount();
        } catch (error) {
          showToast('Undo failed: ' + error.message, 'error');
        }
      }
    });
  }

  // === Reject single teacher (instant action with Undo toast + optional reason) ===
  async function rejectTeacher(uid, reason) {
    const prev = allTeachersCache.find(t => (t.id || t.uid) === uid);
    const previousState = prev ? {
      role: prev.role,
      approved: !!prev.approved,
      rejected: !!prev.rejected,
      approved_at: prev.approved_at,
      rejected_at: prev.rejected_at,
      decision_note: prev.decision_note || null
    } : null;

    try {
      await submitTeacherDecision(uid, 'reject', reason);
    } catch (error) {
      showToast('Failed to reject: ' + error.message, 'error');
      return;
    }

    await loadTeachers();
    await loadStudentCount();

    showToast(reason ? 'Teacher rejected · "' + reason + '"' : 'Teacher rejected.', 'success', 6000, {
      label: 'Undo',
      onClick: async () => {
        try {
          await submitTeacherDecision(uid, 'reopen');
          showToast('Rejection reverted.', 'info');
          await loadTeachers();
          await loadStudentCount();
        } catch (error) {
          showToast('Undo failed: ' + error.message, 'error');
        }
      }
    });
  }

  // === Refresh queue view ===
  function getUsersByTab(tab) {
    if (tab === 'approved') return allTeachersCache.filter(t => t.approved === true && ['professor', 'teacher'].includes(t.role));
    if (tab === 'rejected') return allTeachersCache.filter(t => t.rejected === true);
    return pendingUsersCache.slice();
  }

  function refreshQueueView() {
    const filtered = getFilteredPendingUsers(getUsersByTab(currentTab));
    renderQueue(filtered);
    updateBulkBar();
  }

  // === Switch queue tab programmatically ===
  function activateTab(tab, scrollToQueue = false) {
    if (!['pending', 'approved', 'rejected'].includes(tab)) return;
    currentTab = tab;
    document.querySelectorAll('.queue-tab').forEach(t => {
      const active = t.dataset.tab === tab;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
      t.setAttribute('tabindex', active ? '0' : '-1');
    });
    currentPage = 1;
    selectedUids.clear();
    refreshQueueView();
    if (scrollToQueue) {
      const queuePanel = document.querySelector('.queue-panel');
      if (queuePanel) queuePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function updateTabCounts(summary, pendingCount) {
    const counts = {
      tabPendingCount: pendingCount,
      tabApprovedCount: summary.approved,
      tabRejectedCount: summary.rejected
    };
    Object.keys(counts).forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(counts[id]);
    });
  }

  // === Student Import Functions ===

  const HEADER_ALIASES = {
    first_name: 'firstname',
    last_name: 'lastname',
    studentid: 'student_id',
    student_number: 'student_id',
    yearlevel: 'year_level'
  };

  function normalizeImportHeader(header) {
    const normalized = String(header || '')
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return HEADER_ALIASES[normalized] || normalized;
  }

  function rowsFromWorksheet(sheet) {
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
    if (!matrix.length) return [];

    const headers = matrix[0].map(normalizeImportHeader);
    if (!headers.some(Boolean)) return [];

    return matrix.slice(1)
      .filter(values => values.some(value => String(value || '').trim()))
      .map(values => {
        const row = {};
        headers.forEach((header, index) => {
          if (header) row[header] = String(values[index] ?? '').trim();
        });
        return row;
      });
  }

  // Parse Excel/CSV file
  async function parseFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = (e) => {
        try {
          if (typeof XLSX === 'undefined') {
            reject(new Error('Spreadsheet support is unavailable. Refresh the page and try again.'));
            return;
          }

          const data = e.target.result;
          const extension = file.name.split('.').pop().toLowerCase();
          const workbook = extension === 'csv'
            ? XLSX.read(data, { type: 'string' })
            : XLSX.read(data, { type: 'array', cellDates: false });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          resolve(sheet ? rowsFromWorksheet(sheet) : []);
        } catch (err) {
          reject(err);
        }
      };

      reader.onerror = () => reject(new Error('Failed to read file'));

      if (file.name.toLowerCase().endsWith('.csv')) {
        reader.readAsText(file);
      } else {
        reader.readAsArrayBuffer(file);
      }
    });
  }

  // === Drag & Drop + File Handling ===
  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('studentFileInput');
  const fileNameEl = document.getElementById('fileName');
  const fileSelectedInfo = document.getElementById('fileSelectedInfo');
  const clearFileBtn = document.getElementById('clearFileBtn');
  const importPreview = document.getElementById('importPreview');
  const previewTable = document.getElementById('previewTable');
  const previewCount = document.getElementById('previewCount');
  const confirmImportBtn = document.getElementById('confirmImportBtn');
  const cancelImportBtn = document.getElementById('cancelImportBtn');
  const importBtn = document.getElementById('importBtn'); // original import button (for fallback)
  const importProgress = document.getElementById('importProgress');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');
  const progressCount = document.getElementById('progressCount');
  const importResults = document.getElementById('importResults');

  let parsedStudents = [];
  let parsedValidation = [];

  // === Import row validation (client-side, before any network calls) ===
  function validateParsedStudents(students) {
    const seenEmails = new Set();
    const seenStudentIds = new Set();
    return students.map(student => {
      const errors = [];
      const email = String(student.email || '').trim().toLowerCase();
      if (!email) {
        errors.push('Missing email');
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push('Invalid email format');
      } else if (seenEmails.has(email)) {
        errors.push('Duplicate email in file');
      }
      if (!String(student.firstname || '').trim()) errors.push('Missing firstname');
      if (!String(student.lastname || '').trim()) errors.push('Missing lastname');
      if (!String(student.program || '').trim()) errors.push('Missing program');
      if (!String(student.section || '').trim()) errors.push('Missing section');

      const yearLevel = Number(student.year_level);
      if (!String(student.year_level || '').trim()) {
        errors.push('Missing year level');
      } else if (!Number.isInteger(yearLevel) || yearLevel < 1 || yearLevel > 6) {
        errors.push('Year level must be between 1 and 6');
      }

      const birthday = String(student.birthday || '').trim();
      if (birthday) {
        errors.push('Birthday column is no longer imported and must be removed from the file');
      }

      const sid = String(student.student_id || '').trim();
      if (!sid) {
        errors.push('Missing student ID');
      } else {
        if (seenStudentIds.has(sid)) errors.push('Duplicate student ID in file');
        else seenStudentIds.add(sid);
      }

      if (email && !seenEmails.has(email)) seenEmails.add(email);
      return { student, errors };
    });
  }

  // Drag events
  if (dropZone) {
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('drag-over');
    });
    dropZone.addEventListener('dragleave', () => {
      dropZone.classList.remove('drag-over');
    });
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      if (e.dataTransfer.files.length) {
        fileInput.files = e.dataTransfer.files;
        handleFileSelect(e.dataTransfer.files[0]);
      }
    });
    // Click on drop zone triggers file input
    dropZone.addEventListener('click', (e) => {
      if (e.target.tagName !== 'LABEL' && e.target.tagName !== 'INPUT') {
        fileInput.click();
      }
    });
  }

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      if (fileInput.files.length) {
        handleFileSelect(fileInput.files[0]);
      }
    });
  }

  function handleFileSelect(file) {
    if (!file) return;

    const extension = file.name.split('.').pop().toLowerCase();
    if (!['csv', 'xlsx', 'xls'].includes(extension)) {
      showToast('Choose a CSV or Excel file.', 'error');
      resetFileInput();
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('The import file must be 10 MB or smaller.', 'error');
      resetFileInput();
      return;
    }

    // Show selected file info
    if (fileNameEl) fileNameEl.textContent = file.name;
    if (fileSelectedInfo) fileSelectedInfo.classList.remove('hidden');
    if (dropZone) dropZone.classList.add('hidden');

    // Disable old import button if exists
    if (importBtn) importBtn.disabled = true;

    // Parse and show preview
    parseAndPreview(file);
  }

  async function parseAndPreview(file) {
    try {
      parsedStudents = await parseFile(file);

      if (!parsedStudents.length) {
        showToast('No student records found in the file.', 'error');
        return;
      }

      // Validate every row before import so problems surface early
      parsedValidation = validateParsedStudents(parsedStudents);
      // Server preflight adds database-aware duplicate checks before any Auth
      // account is created. Client validation remains useful for instant file
      // feedback if the governance endpoint is temporarily unavailable.
      try {
        const preflight = await governanceRequest({ action: 'preflight-import', students: parsedStudents });
        parsedValidation = (preflight.rows || []).map(row => ({
          student: row.normalized || row.student,
          errors: row.errors || []
        }));
      } catch (preflightError) {
        showToast('Database conflict check unavailable: ' + preflightError.message, 'error');
      }
      const invalidCount = parsedValidation.filter(v => v.errors.length).length;
      const validCount = parsedValidation.length - invalidCount;

      // Show preview
      if (previewCount) {
        previewCount.textContent = invalidCount > 0
          ? parsedStudents.length + ' records found · ' + invalidCount + ' with issues'
          : parsedStudents.length + ' records found';
      }
      renderPreviewTable(parsedValidation);
      if (importPreview) importPreview.classList.remove('hidden');

      if (confirmImportBtn) {
        if (validCount === 0) {
          confirmImportBtn.disabled = true;
          confirmImportBtn.innerHTML = '<i class="fas fa-triangle-exclamation"></i> Fix issues to enable import';
        } else if (invalidCount > 0) {
          confirmImportBtn.disabled = false;
          confirmImportBtn.innerHTML = '<i class="fas fa-upload"></i> Import ' + validCount + ' Valid Student' + (validCount > 1 ? 's' : '');
        } else {
          confirmImportBtn.disabled = false;
          confirmImportBtn.innerHTML = '<i class="fas fa-upload"></i> Import All Students';
        }
      }

      if (invalidCount > 0) {
        showToast('Parsed ' + parsedStudents.length + ' records — ' + invalidCount + ' row' + (invalidCount > 1 ? 's have' : ' has') + ' issues.', 'error');
      } else {
        showToast('Parsed ' + parsedStudents.length + ' records. Review and confirm to import.', 'info');
      }
    } catch (err) {
      showToast('Failed to parse file: ' + err.message, 'error');
      resetFileInput();
    }
  }

  function renderPreviewTable(validationResults) {
    if (!previewTable || !validationResults.length) return;

    const rows = validationResults.map(v => v.student);
    const headers = Object.keys(rows[0]);
    const hasErrors = validationResults.some(v => v.errors.length);
    const thead = previewTable.querySelector('thead');
    const tbody = previewTable.querySelector('tbody');
    const MAX_ROWS = 12;

    thead.innerHTML = '<tr>' + headers.map(h => '<th>' + escapeHtml(h) + '</th>').join('') + (hasErrors ? '<th>Issues</th>' : '') + '</tr>';
    tbody.innerHTML = validationResults.slice(0, MAX_ROWS).map(v =>
      '<tr class="' + (v.errors.length ? 'preview-row-invalid' : '') + '">' +
      headers.map(h => '<td>' + escapeHtml(String(v.student[h] || '')) + '</td>').join('') +
      (hasErrors ? '<td class="preview-errors">' + escapeHtml(v.errors.join('; ')) + '</td>' : '') +
      '</tr>'
    ).join('');

    if (validationResults.length > MAX_ROWS) {
      tbody.innerHTML += '<tr><td colspan="' + (headers.length + (hasErrors ? 1 : 0)) + '" class="preview-more">…and ' + (validationResults.length - MAX_ROWS) + ' more rows</td></tr>';
    }
  }

  function resetFileInput() {
    if (fileInput) {
      fileInput.value = '';
    }
    if (fileSelectedInfo) fileSelectedInfo.classList.add('hidden');
    if (dropZone) dropZone.classList.remove('hidden');
    if (importPreview) importPreview.classList.add('hidden');
    if (importBtn) importBtn.disabled = false;
    if (fileNameEl) fileNameEl.textContent = 'No file selected';
    parsedStudents = [];
    parsedValidation = [];
  }

  if (clearFileBtn) {
    clearFileBtn.addEventListener('click', resetFileInput);
  }

  if (cancelImportBtn) {
    cancelImportBtn.addEventListener('click', resetFileInput);
  }

  // NOTE 3: Button was clicked. Now we take only the good rows and send them one by one. Next: see importStudent below.
  // === Confirm Import ===
  if (confirmImportBtn) {
    confirmImportBtn.addEventListener('click', async () => {
      // Import only rows that passed validation
      const rowsToImport = parsedValidation.filter(v => !v.errors.length).map(v => v.student);
      if (!rowsToImport.length) return;

      const totalRows = rowsToImport.length;
      confirmImportBtn.disabled = true;
      importPreview.classList.add('hidden');
      importProgress.classList.remove('hidden');
      importResults.classList.add('hidden');
      importResults.className = 'import-results';

      const sendEmail = document.getElementById('sendEmailCheckbox')?.checked || false;

      try {
        let successCount = 0;
        let errorCount = 0;
        let emailSentCount = 0;
        const errors = [];
        const emailFailures = [];

        for (let i = 0; i < totalRows; i++) {
          const student = rowsToImport[i];
          const progress = Math.round(((i + 1) / totalRows) * 100);
          progressFill.style.width = progress + '%';
          progressText.textContent = 'Processing ' + (i + 1) + ' of ' + totalRows + '...';
          if (progressCount) progressCount.textContent = '✓ ' + successCount + ' · ✗ ' + errorCount;

          try {
            const result = await importStudent(supabase, student, sendEmail);
            successCount++;
            if (result && result.emailSent) {
              emailSentCount++;
            } else if (result && result.emailWarning) {
              emailFailures.push((student.email || 'Unknown') + ': ' + result.emailWarning);
            }
          } catch (err) {
            errorCount++;
            errors.push('Row ' + (i + 1) + ' · ' + (student.email || 'Unknown') + ': ' + (err.message || err));
          }
        }

        progressFill.style.width = '100%';
        progressText.textContent = 'Complete!';
        if (progressCount) progressCount.textContent = '✓ ' + successCount + ' · ✗ ' + errorCount;

        const emailDetails = [];
        if (sendEmail && successCount > 0) {
          if (emailSentCount > 0) {
            emailDetails.push('✓ ' + emailSentCount + ' credential email' + (emailSentCount === 1 ? '' : 's') + ' sent');
          }
          if (emailFailures.length > 0) {
            emailDetails.push('⚠ ' + emailFailures.length + ' credential email' + (emailFailures.length === 1 ? '' : 's') + ' failed:');
            emailFailures.slice(0, 5).forEach(f => emailDetails.push(escapeHtml(f)));
            if (emailFailures.length > 5) emailDetails.push('...and ' + (emailFailures.length - 5) + ' more');
            emailDetails.push('Check the backend server console for details.');
          }
          if (emailSentCount > 0) {
            emailDetails.push('Tip: students should check their spam folder if the email is not in the inbox.');
          }
        }

        importResults.classList.remove('hidden');
        if (errorCount === 0) {
          importResults.classList.add(emailFailures.length > 0 ? 'error' : 'success');
          importResults.innerHTML = '<div class="results-summary">✓ Successfully imported ' + successCount + ' students!</div>' +
            (emailDetails.length ? '<small>' + emailDetails.join('<br>') + '</small>' : '');
          if (emailFailures.length > 0) {
            showToast(successCount + ' imported, but ' + emailFailures.length + ' email(s) failed. See details below.', 'error');
          } else {
            showToast(successCount + ' students imported successfully.', 'success');
          }
        } else {
          importResults.classList.add('error');
          importResults.innerHTML = `
            <div class="results-summary">Imported ${successCount} students. ${errorCount} failed.</div>
            <small>${errors.slice(0, 5).map(e => escapeHtml(e)).join('<br>')}${errors.length > 5 ? '<br>...and ' + (errors.length - 5) + ' more' : ''}${emailDetails.length ? '<br>' + emailDetails.join('<br>') : ''}</small>
          `;
          // Downloadable CSV report of every failed row
          const reportBtn = document.createElement('button');
          reportBtn.type = 'button';
          reportBtn.className = 'ghost-btn error-report-btn';
          reportBtn.innerHTML = '<i class="fas fa-file-arrow-down"></i> Download error report';
          reportBtn.addEventListener('click', () => {
            const csvLines = ['row,email,error'].concat(errors.map(e => '"' + String(e).replace(/"/g, '""') + '"'));
            const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'student-import-error-report.csv';
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
          });
          importResults.appendChild(reportBtn);
          showToast(successCount + ' imported, ' + errorCount + ' failed. See details below.', 'error');
        }

        await loadStudentCount();
        resetFileInput();
      } catch (err) {
        importResults.classList.remove('hidden');
        importResults.classList.add('error');
        importResults.innerHTML = '<div class="results-summary">Error: ' + escapeHtml(err.message) + '</div>';
        showToast('Import failed: ' + err.message, 'error');
      } finally {
        confirmImportBtn.disabled = false;
        importProgress.classList.add('hidden');
      }
    });
  }

  // NOTE 4: This sends one student to the server. Like passing a paper. Next: go to api/import-students.js.
  // Import single student
  async function importStudent(supabase, student, sendEmail) {
    const email = (student.email || '').toLowerCase().trim();
    if (!email) throw new Error('Missing email');

    const API_URL = ((window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase) || "") + "/api/import-students";
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + session.access_token
      },
      body: JSON.stringify({
        email: student.email,
        firstname: student.firstname || student.first_name || '',
        lastname: student.lastname || student.last_name || '',
        program: student.program || '',
        section: student.section || '',
        year_level: student.year_level ? parseInt(student.year_level) : null,
        student_id: student.student_id || student.studentid || '',
        sendEmail: sendEmail
      })
    });

    if (!response.ok) {
      let errorMessage = 'HTTP ' + response.status + ': ' + response.statusText;
      try {
        const text = await response.text();
        if (text) {
          try {
            const parsed = JSON.parse(text);
            errorMessage = (parsed.error || parsed.message || parsed.details || text || errorMessage).toString();
          } catch (e) {
            errorMessage = text || errorMessage;
          }
        }
      } catch (e) {
        // ignore read errors; fallback to generic HTTP error
      }
      throw new Error(errorMessage);
    }

    try {
      return await response.json();
    } catch (e) {
      return { success: true };
    }
  }

  // Load student count
  async function loadStudentCount() {
    const { count, error } = await supabase
      .from('user_profiles')
      .select('*', { count: 'exact', head: true })
      .eq('role', 'student');

    if (error) {
      console.error('Error loading student count:', error);
      showToast('Could not load student count: ' + error.message, 'error');
      return;
    }
    if (count !== null) {
      setStudentCount(count);
    }
  }

  // === Real-time subscription ===
  const teachersSubscription = supabase
    .channel('teachers-channel')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'user_profiles',
    }, (payload) => {
      loadTeachers();
    })
    .subscribe((status) => {
      teacherRealtimeConnected = status === 'SUBSCRIBED';
      if (teacherRealtimeConnected) {
        loadTeachers();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn('Teacher queue realtime unavailable; automatic polling remains active:', status);
      }
    });

  // === Load teachers ===
  async function loadTeachers() {
    if (teacherLoadPromise) {
      teacherReloadQueued = true;
      return teacherLoadPromise;
    }

    teacherLoadPromise = (async () => {
      // Include rejected requests after their role is returned to student.
      const { data: teachers, error } = await supabase
        .from('user_profiles')
        .select('*')
        .or('role.in.(professor,teacher,teacher_pending),rejected.eq.true');

      if (error) {
        console.error('Error loading teachers:', error);
        if (pendingListEl) {
          pendingListEl.innerHTML = '<div class="queue-item queue-empty">Could not load teacher requests: '
            + escapeHtml(error.message)
            + '<br><span class="queue-hint">If counts are 0 after enabling RLS, run scripts/migrations/026_fix_user_profiles_admin_select.sql in Supabase.</span></div>';
        }
        if (typeof showToast === 'function') {
          showToast('Could not load teacher requests: ' + error.message, 'error');
        }
        hideAllSkeletons();
        return;
      }

      allTeachersCache = teachers || [];

      pendingUsersCache = allTeachersCache.filter(t => t.role === 'teacher_pending' && !t.approved && !t.rejected);
      const summary = {
        total: allTeachersCache.filter(t => t.approved === true && ['professor', 'teacher'].includes(t.role)).length,
        approved: allTeachersCache.filter(t => t.approved === true && ['professor', 'teacher'].includes(t.role)).length,
        rejected: allTeachersCache.filter(t => t.rejected === true).length
      };
      setSummaryCounts(summary);
      setPendingCount(pendingUsersCache.length);
      updateTabCounts(summary, pendingUsersCache.length);

      // Reset page when data changes
      currentPage = 1;
      refreshQueueView();
      renderRecentActions(allTeachersCache);
      renderRecentRequests(allTeachersCache);
      updateLastSynced();
      hideAllSkeletons();
      lastTeacherLoadAt = Date.now();
    })();

    try {
      await teacherLoadPromise;
    } finally {
      teacherLoadPromise = null;
      if (teacherReloadQueued) {
        teacherReloadQueued = false;
        loadTeachers();
      }
    }
  }

  function refreshTeachersIfStale(maxAgeMs) {
    if (document.visibilityState === 'hidden') return;
    if (Date.now() - lastTeacherLoadAt < maxAgeMs) return;
    loadTeachers();
  }

  // === Init ===
  await loadTeachers();
  await loadStudentCount();

  // Realtime is the primary path. Focus/visibility and polling ensure the
  // queue still updates when the table publication or websocket is unavailable.
  window.addEventListener('focus', () => refreshTeachersIfStale(2000));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshTeachersIfStale(2000);
  });
  const teacherRefreshTimer = window.setInterval(() => {
    const maxAge = teacherRealtimeConnected ? 30000 : TEACHER_REFRESH_INTERVAL_MS;
    refreshTeachersIfStale(maxAge);
  }, TEACHER_REFRESH_INTERVAL_MS);
  window.addEventListener('pagehide', () => {
    window.clearInterval(teacherRefreshTimer);
    supabase.removeChannel(teachersSubscription);
  }, { once: true });

  // Setup search/sort listeners
  searchInputEl?.addEventListener('input', () => {
    currentPage = 1;
    refreshQueueView();
  });
  sortSelectEl?.addEventListener('change', () => {
    currentPage = 1;
    refreshQueueView();
  });

  // Pagination listeners
  prevPageBtn?.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      refreshQueueView();
    }
  });
  nextPageBtn?.addEventListener('click', () => {
    const totalPages = Math.max(1, Math.ceil(getFilteredPendingUsers(getUsersByTab(currentTab)).length / PAGE_SIZE));
    if (currentPage < totalPages) {
      currentPage++;
      refreshQueueView();
    }
  });

  // Bulk action listeners
  selectAllCheck?.addEventListener('change', toggleSelectAll);
  bulkApproveBtn?.addEventListener('click', () => bulkAction('approve'));
  bulkRejectBtn?.addEventListener('click', () => bulkAction('reject'));

  // Recent decisions dropdown toggle and click-outside dismissal
  recentDecisionsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    recentDecisionsDropdown?.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (recentDecisionsDropdown && !recentDecisionsDropdown.classList.contains('hidden')) {
      const clickedInside = recentDecisionsDropdown.contains(e.target);
      const clickedBtn = recentDecisionsBtn && (recentDecisionsBtn === e.target || recentDecisionsBtn.contains(e.target));
      if (!clickedInside && !clickedBtn) {
        recentDecisionsDropdown.classList.add('hidden');
      }
    }
  });

  // === Sample template download ===
  // Designed .xls with the header kept in row 1 so the importer still reads it
  // as the header row. The birthday column was dropped in migration 024, so no
  // sample row carries it.
  document.getElementById('downloadTemplateBtn')?.addEventListener('click', () => {
    const headers = ['email', 'firstname', 'lastname', 'program', 'section', 'year_level', 'student_id'];
    const sampleRows = [
      ['juan.delacruz@example.com', 'Juan', 'Dela Cruz', 'BSIT', '3-1', '3', '2021-00123'],
      ['maria.santos@example.com', 'Maria', 'Santos', 'BSCS', '2-2', '2', '2022-00456'],
      ['pedro.reyes@example.com', 'Pedro', 'Reyes', 'BSIT', '1-1', '1', '2023-00789']
    ];
    const widths = [240, 110, 130, 100, 90, 90, 120];
    const headerCells = headers.map((header, i) => '<td width="' + widths[i]
      + '" style="background:#1d4ed8;color:#ffffff;font:700 11px Calibri, Arial, sans-serif;padding:9px 12px;border:1px solid #1e40af;">'
      + header + '</td>').join('');
    const bodyRows = sampleRows.map((row, ri) => '<tr>' + row.map((value, i) => '<td width="' + widths[i]
      + '" style="background:' + (ri % 2 ? '#f1f5f9' : '#ffffff')
      + ';color:#0f172a;font:400 11px Calibri, Arial, sans-serif;padding:7px 12px;border:1px solid #cbd5e1;mso-number-format:\\@;">'
      + String(value) + '</td>').join('') + '</tr>').join('');
    const html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8">'
      + '<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Students</x:Name>'
      + '<x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets>'
      + '</x:ExcelWorkbook></xml><![endif]--></head><body>'
      + '<table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-family:Calibri,Arial;font-size:11pt;">'
      + '<tr>' + headerCells + '</tr>' + bodyRows + '</table></body></html>';
    const blob = new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'student-import-template.xls';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { /* already gone */ } }, 500);
    showToast('Sample template downloaded.', 'success');
  });

  // === Main dashboard tabs (Overview / Teachers / Users / Reports / Activity Log) ===
  const MAIN_TABS = ['overview', 'teachers', 'users', 'reports', 'activity'];

  function switchMainTab(name) {
    if (!MAIN_TABS.includes(name)) return;
    document.querySelectorAll('.main-tab').forEach(btn => {
      const active = btn.dataset.mainTab === name;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.setAttribute('tabindex', active ? '0' : '-1');
    });
    document.querySelectorAll('.main-tab-section').forEach(section => {
      const isTarget = section.id === 'mainTab' + name.charAt(0).toUpperCase() + name.slice(1);
      section.classList.toggle('hidden', !isTarget);
    });
    // Slim-header breadcrumb mirrors the active tab (icon + title).
    const activeBtn = document.querySelector('.main-tab.active');
    const crumbIcon = document.getElementById('breadcrumbIcon');
    const crumbText = document.getElementById('breadcrumbCurrent');
    if (activeBtn) {
      const icon = activeBtn.querySelector('i');
      if (crumbIcon && icon) crumbIcon.className = icon.className;
      if (crumbText) crumbText.textContent = activeBtn.querySelector('span')?.textContent?.trim() || name;
    }
    // Charts re-fetch lazily when the Overview tab is revisited.
    if (name === 'overview' && window.AdminAnalytics?.refresh) {
      window.AdminAnalytics.refresh();
    }
    // Report history loads when the Reports tab is opened, so the dashboard's
    // initial paint never pays for a report query.
    if (name === 'reports') loadReportHistory();
  }

  document.querySelectorAll('.main-tab').forEach(btn => {
    btn.addEventListener('click', () => switchMainTab(btn.dataset.mainTab));
    btn.setAttribute('tabindex', btn.classList.contains('active') ? '0' : '-1');
  });

  // WAI-ARIA tabs pattern: arrow keys / Home / End move focus and activate.
  const mainTablist = document.querySelector('.main-tabs');
  mainTablist?.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const tabs = Array.from(mainTablist.querySelectorAll('.main-tab'));
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    tabs[next].focus();
    tabs[next].click();
  });

  // === Queue status tabs ===
  document.querySelectorAll('.queue-tab').forEach(tabBtn => {
    tabBtn.addEventListener('click', () => activateTab(tabBtn.dataset.tab));
    tabBtn.setAttribute('tabindex', tabBtn.classList.contains('active') ? '0' : '-1');
  });

  const queueTablist = document.querySelector('.queue-tabs');
  queueTablist?.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const tabs = Array.from(queueTablist.querySelectorAll('.queue-tab'));
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    tabs[next].focus();
    tabs[next].click();
  });

  // === Clickable stat cards jump to their tab ===
  document.querySelectorAll('[data-jump-tab]').forEach(card => {
    card.classList.add('stat-clickable');
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    const go = () => {
      switchMainTab('teachers');
      activateTab(card.dataset.jumpTab, true);
    };
    card.addEventListener('click', go);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        go();
      }
    });
  });

  // "View all" on the Recent Requests card jumps to the Teachers tab queue.
  document.getElementById('viewAllRequestsBtn')?.addEventListener('click', () => {
    switchMainTab('teachers');
    activateTab('pending', true);
  });

  // Header search jumps to the Teachers queue and focuses its search field.
  document.getElementById('headerSearchBtn')?.addEventListener('click', () => {
    const teachersTabBtn = document.querySelector('.main-tab[data-main-tab="teachers"]');
    if (teachersTabBtn && !teachersTabBtn.classList.contains('active')) {
      switchMainTab('teachers');
    }
    searchInputEl?.focus();
  });

  // Header support button points admins to the help channel.
  document.getElementById('headerSupportBtn')?.addEventListener('click', () => {
    showToast('Need help? Reach the AssemblyLab team from your school administrator.', 'info');
  });

  // === Keyboard shortcut: "/" focuses the queue search ===
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/') return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    // The queue search lives on the Teachers tab — switch to it first so "/"
    // keeps working no matter which dashboard tab is currently visible.
    const teachersTabBtn = document.querySelector('.main-tab[data-main-tab="teachers"]');
    if (teachersTabBtn && !teachersTabBtn.classList.contains('active')) {
      switchMainTab('teachers');
    }
    e.preventDefault();
    searchInputEl?.focus();
  });

  // === Users Panel ===
  const usersSearchInput = document.getElementById('usersSearchInput');
  const usersRoleFilter = document.getElementById('usersRoleFilter');
  const usersStatusFilter = document.getElementById('usersStatusFilter');
  const usersProgramFilter = document.getElementById('usersProgramFilter');
  const usersSectionFilter = document.getElementById('usersSectionFilter');
  const usersYearFilter = document.getElementById('usersYearFilter');
  const usersListEl = document.getElementById('usersList');
  const usersPaginationBar = document.getElementById('usersPaginationBar');
  const usersPrevPageBtn = document.getElementById('usersPrevPageBtn');
  const usersNextPageBtn = document.getElementById('usersNextPageBtn');
  const usersPageInfoEl = document.getElementById('usersPageInfo');
  const usersTotalTag = document.getElementById('usersTotalTag');

  let allUsersCache = [];
  let usersCurrentPage = 1;
  const USERS_PAGE_SIZE = 10;

  async function loadUsers() {
    if (!usersListEl) return;
    const { data: users, error } = await supabase
      .from('user_profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error loading users:', error);
      usersListEl.innerHTML = '<div class="queue-item queue-empty">Failed to load users: '
        + escapeHtml(error.message)
        + '<br><span class="queue-hint">If the directory is empty after enabling RLS, run scripts/migrations/026_fix_user_profiles_admin_select.sql in Supabase.</span></div>';
      return;
    }

    // The signed-in administrator is never shown in the directory: they cannot
    // govern their own account, and the server rejects a self-suspension anyway.
    allUsersCache = (users || []).filter(user => String(user.id) !== String(session.user.id));
    if (usersTotalTag) usersTotalTag.textContent = allUsersCache.length + ' accounts';
    syncDirectoryAttributeFilters();
    renderUsers();
  }

  function distinctAttributeValues(key) {
    const seen = new Map();
    allUsersCache.forEach(u => {
      const raw = String(u[key] ?? '').trim();
      if (!raw) return;
      const lower = raw.toLowerCase();
      if (!seen.has(lower)) seen.set(lower, raw);
    });
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }

  function syncDirectoryAttributeFilters() {
    [[usersProgramFilter, 'program'], [usersSectionFilter, 'section']].forEach(([select, key]) => {
      if (!select) return;
      const current = select.value || 'all';
      const values = distinctAttributeValues(key);
      select.innerHTML = '<option value="all">All ' + (key === 'program' ? 'programs' : 'sections') + '</option>'
        + values.map(v => '<option value="' + escapeHtml(v.toLowerCase()) + '">' + escapeHtml(v) + '</option>').join('');
      select.value = values.some(v => v.toLowerCase() === current) ? current : 'all';
    });
  }

  function getFilteredUsers() {
    const keyword = String(usersSearchInput && usersSearchInput.value ? usersSearchInput.value : '').trim().toLowerCase();
    const roleFilter = String(usersRoleFilter && usersRoleFilter.value ? usersRoleFilter.value : 'all');
    const programFilter = String(usersProgramFilter && usersProgramFilter.value ? usersProgramFilter.value : 'all');
    const sectionFilter = String(usersSectionFilter && usersSectionFilter.value ? usersSectionFilter.value : 'all');
    const yearFilter = String(usersYearFilter && usersYearFilter.value ? usersYearFilter.value : 'all');
    return allUsersCache.filter(u => {
      const role = String(u.role || 'student').toLowerCase();
      const status = String(u.account_status || 'active').toLowerCase();
      if (roleFilter === 'educator' && !['teacher', 'professor'].includes(role)) return false;
      if (roleFilter !== 'all' && roleFilter !== 'educator' && role !== roleFilter) return false;
      if (usersStatusFilter?.value && usersStatusFilter.value !== 'all' && status !== usersStatusFilter.value) return false;
      if (programFilter !== 'all' && String(u.program || '').trim().toLowerCase() !== programFilter) return false;
      if (sectionFilter !== 'all' && String(u.section || '').trim().toLowerCase() !== sectionFilter) return false;
      if (yearFilter !== 'all' && String(u.year_level ?? '').trim() !== yearFilter) return false;
      if (!keyword) return true;
      const fullName = ((u.firstname || '') + ' ' + (u.lastname || '')).toLowerCase();
      return fullName.includes(keyword)
        || String(u.email || '').toLowerCase().includes(keyword)
        || String(u.student_id || '').toLowerCase().includes(keyword);
    });
  }

  const userDetailsModal = document.getElementById('userDetailsModal');
  const userDetailsContent = document.getElementById('userDetailsContent');
  const userDetailsCloseBtn = document.getElementById('userDetailsCloseBtn');
  let userDetailsLastFocus = null;

  function formatAccountDate(value) {
    if (!value) return 'Not provided';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  function getApprovalLabel(user) {
    const role = String(user.role || 'student').toLowerCase();
    if (user.rejected === true) return 'Rejected';
    if (role === 'teacher_pending') return 'Pending review';
    if (['teacher', 'professor'].includes(role)) return user.approved === false ? 'Not approved' : 'Approved';
    return 'Not required';
  }

  function detailRow(label, value) {
    const displayValue = value === null || value === undefined || String(value).trim() === ''
      ? 'Not provided'
      : String(value);
    return '<div class="user-detail-row"><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(displayValue) + '</dd></div>';
  }

  // Unified avatar: real profile photo when the user uploaded one, otherwise
  // the same neutral user-icon placeholder as the sidebar (never initials).
  function userAvatarHtml(u, extraClass) {
    const cls = 'queue-avatar' + (extraClass ? ' ' + extraClass : '');
    const photo = (u && (u.profilePhotoUrl || u.profilePhotoDataUrl)) || '';
    if (photo) return '<img class="' + cls + '" src="' + escapeHtml(photo) + '" alt="" loading="lazy">';
    return '<div class="' + cls + '" data-has-photo="false" aria-hidden="true"><i class="fas fa-user" aria-hidden="true"></i></div>';
  }

  function closeUserDetails() {
    if (!userDetailsModal) return;
    userDetailsModal.classList.add('hidden');
    userDetailsModal.onkeydown = null;
    if (userDetailsLastFocus && typeof userDetailsLastFocus.focus === 'function') {
      userDetailsLastFocus.focus();
    }
    userDetailsLastFocus = null;
  }

  function openUserDetails(userId) {
    if (!userDetailsModal || !userDetailsContent) return;
    const user = allUsersCache.find(item => String(item.id) === String(userId));
    if (!user) {
      showToast('This account is no longer available in the directory.', 'error');
      return;
    }

    userDetailsLastFocus = document.activeElement;
    const roleName = String(user.role || 'student').toLowerCase();
    const roleLabel = roleName.replace(/_/g, ' ');
    const displayName = ((user.firstname || '') + ' ' + (user.lastname || '')).trim() || 'Unnamed user';

    userDetailsContent.innerHTML = `
      <div class="user-details-summary">
        ${userAvatarHtml(user, 'user-details-avatar')}
        <div class="user-details-identity">
          <p class="queue-name">${escapeHtml(displayName)}</p>
          <p class="queue-email">${escapeHtml(user.email || 'No email address')}</p>
          <span class="status-chip role-${escapeHtml(roleName)}">${escapeHtml(roleLabel)}</span>
        </div>
      </div>
      <dl class="user-details-grid">
        ${detailRow('Account ID', user.id)}
        ${detailRow('Student ID', user.student_id)}
        ${detailRow('Program', user.program)}
        ${detailRow('Section', user.section)}
        ${detailRow('Year level', user.year_level)}
        ${detailRow('Account status', user.account_status === 'suspended' ? 'Suspended — ' + (user.suspension_reason || 'No reason provided') : 'Active')}
        ${detailRow('Teacher approval', getApprovalLabel(user))}
        ${detailRow('Joined', formatAccountDate(user.created_at))}
        ${detailRow('Last updated', formatAccountDate(user.updated_at))}
      </dl>
      <div class="user-details-actions">
        ${roleName === 'student' ? '<button class="btn btn-approve" type="button" data-edit-student="' + escapeHtml(String(user.id)) + '"><i class="fas fa-pen"></i> Edit student</button>' : ''}
        ${String(user.id) === String(session.user.id) ? '' : '<button class="btn ' + (user.account_status === 'suspended' ? 'btn-approve' : 'btn-reject') + '" type="button" data-toggle-status="' + escapeHtml(String(user.id)) + '" data-next-status="' + (user.account_status === 'suspended' ? 'active' : 'suspended') + '">'
          + '<i class="fas fa-' + (user.account_status === 'suspended' ? 'unlock' : 'ban') + '"></i> ' + (user.account_status === 'suspended' ? 'Reactivate' : 'Suspend') + '</button>'}
        ${roleName === 'student' ? '<button class="btn btn-ghost" type="button" data-toggle-admin="' + escapeHtml(String(user.id)) + '" data-make-admin="true"><i class="fas fa-user-shield"></i> Make admin</button>' : ''}
        ${roleName === 'admin' && String(user.id) !== String(session.user.id) ? '<button class="btn btn-ghost" type="button" data-toggle-admin="' + escapeHtml(String(user.id)) + '" data-make-admin="false"><i class="fas fa-user-minus"></i> Remove admin</button>' : ''}
      </div>
    `;

    userDetailsModal.classList.remove('hidden');
    setTimeout(() => userDetailsCloseBtn?.focus(), 30);
    userDetailsModal.onkeydown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeUserDetails();
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        userDetailsCloseBtn?.focus();
      }
    };
    userDetailsContent.querySelector('[data-edit-student]')?.addEventListener('click', () => {
      closeUserDetails();
      openStudentEditor(user);
    });
    userDetailsContent.querySelector('[data-toggle-status]')?.addEventListener('click', (event) => {
      const button = event.currentTarget;
      closeUserDetails();
      confirmAccountStatus(button.dataset.toggleStatus, button.dataset.nextStatus);
    });
    userDetailsContent.querySelector('[data-toggle-admin]')?.addEventListener('click', (event) => {
      const button = event.currentTarget;
      closeUserDetails();
      confirmAdminRole(button.dataset.toggleAdmin, button.dataset.makeAdmin === 'true');
    });
  }

  userDetailsCloseBtn?.addEventListener('click', closeUserDetails);
  userDetailsModal?.addEventListener('click', (event) => {
    if (event.target === userDetailsModal) closeUserDetails();
  });

  function renderUsers() {
    if (!usersListEl) return;
    const filtered = getFilteredUsers();

    if (!filtered.length) {
      usersListEl.innerHTML = '<div class="queue-item queue-empty">No users match your filters.</div>';
      usersPaginationBar?.classList.add('hidden');
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / USERS_PAGE_SIZE));
    if (usersCurrentPage > totalPages) usersCurrentPage = totalPages;
    const startIdx = (usersCurrentPage - 1) * USERS_PAGE_SIZE;
    const pageItems = filtered.slice(startIdx, startIdx + USERS_PAGE_SIZE);

    usersListEl.innerHTML = '';
    pageItems.forEach((u, idx) => {
      const roleName = String(u.role || 'student').toLowerCase();
      const displayName = ((u.firstname || '') + ' ' + (u.lastname || '')).trim() || 'Unnamed user';
      const el = document.createElement('div');
      el.className = 'queue-item user-item';
      el.style.animationDelay = (idx * 40) + 'ms';
      el.innerHTML = `
        <div class="queue-left">
          ${userAvatarHtml(u)}
          <div class="queue-info">
            <p class="queue-name">${escapeHtml(displayName)}</p>
            <p class="queue-email">${escapeHtml(u.email || '')}</p>
            <p class="queue-meta"><span class="status-chip role-${escapeHtml(roleName)}">${escapeHtml(roleName.replace('_', ' '))}</span>${String(u.account_status || 'active').toLowerCase() === 'suspended' ? '<span class="status-chip suspended">Suspended</span>' : ''}${u.student_id ? ' · ID ' + escapeHtml(String(u.student_id)) : ''}${u.created_at ? ' · Joined ' + formatDateRelative(u.created_at) : ''}</p>
          </div>
        </div>
        <div class="queue-actions">
          <button class="icon-btn user-view-btn" type="button" data-view-user="${escapeHtml(String(u.id || ''))}"
            aria-label="View account details" title="View account details">
            <i class="fas fa-eye" aria-hidden="true"></i>
          </button>
        </div>
      `;
      usersListEl.appendChild(el);
    });

    usersListEl.querySelectorAll('[data-view-user]').forEach(btn => {
      btn.addEventListener('click', () => openUserDetails(btn.dataset.viewUser));
    });

    if (totalPages <= 1) {
      usersPaginationBar?.classList.add('hidden');
    } else {
      usersPaginationBar?.classList.remove('hidden');
      if (usersPageInfoEl) usersPageInfoEl.textContent = 'Page ' + usersCurrentPage + ' of ' + totalPages + ' (' + filtered.length + ')';
      if (usersPrevPageBtn) usersPrevPageBtn.disabled = usersCurrentPage <= 1;
      if (usersNextPageBtn) usersNextPageBtn.disabled = usersCurrentPage >= totalPages;
    }
  }

  usersSearchInput?.addEventListener('input', () => {
    usersCurrentPage = 1;
    renderUsers();
  });
  usersRoleFilter?.addEventListener('change', () => {
    usersCurrentPage = 1;
    renderUsers();
  });
  usersStatusFilter?.addEventListener('change', () => {
    usersCurrentPage = 1;
    renderUsers();
  });
  usersProgramFilter?.addEventListener('change', () => {
    usersCurrentPage = 1;
    renderUsers();
  });
  usersSectionFilter?.addEventListener('change', () => {
    usersCurrentPage = 1;
    renderUsers();
  });
  usersYearFilter?.addEventListener('change', () => {
    usersCurrentPage = 1;
    renderUsers();
  });
  usersPrevPageBtn?.addEventListener('click', () => {
    if (usersCurrentPage > 1) {
      usersCurrentPage--;
      renderUsers();
    }
  });
  usersNextPageBtn?.addEventListener('click', () => {
    const totalPages = Math.max(1, Math.ceil(getFilteredUsers().length / USERS_PAGE_SIZE));
    if (usersCurrentPage < totalPages) {
      usersCurrentPage++;
      renderUsers();
    }
  });

  loadUsers();

  // === Protected account governance ===
  const studentEditModal = document.getElementById('studentEditModal');
  const studentEditForm = document.getElementById('studentEditForm');
  const studentEditCloseBtn = document.getElementById('studentEditCloseBtn');
  const studentEditCancelBtn = document.getElementById('studentEditCancelBtn');
  let studentEditLastFocus = null;

  function closeStudentEditor() {
    studentEditModal?.classList.add('hidden');
    if (studentEditLastFocus?.focus) studentEditLastFocus.focus();
    studentEditLastFocus = null;
  }

  function openStudentEditor(user) {
    if (!studentEditModal || !studentEditForm) return;
    studentEditLastFocus = document.activeElement;
    document.getElementById('studentEditId').value = user.id;
    document.getElementById('studentEditFirstname').value = user.firstname || '';
    document.getElementById('studentEditLastname').value = user.lastname || '';
    document.getElementById('studentEditStudentId').value = user.student_id || '';
    document.getElementById('studentEditProgram').value = user.program || '';
    document.getElementById('studentEditSection').value = user.section || '';
    document.getElementById('studentEditYear').value = user.year_level || '';
    document.getElementById('studentEditIdentity').textContent = (user.email || '') + ' · email and role are protected';
    studentEditModal.classList.remove('hidden');
    setTimeout(() => document.getElementById('studentEditFirstname')?.focus(), 30);
  }

  async function updateStudentProfile(event) {
    event.preventDefault();
    const saveBtn = document.getElementById('studentEditSaveBtn');
    saveBtn.disabled = true;
    try {
      const payload = {
        action: 'update-student', userId: document.getElementById('studentEditId').value,
        updates: {
          firstname: document.getElementById('studentEditFirstname').value,
          lastname: document.getElementById('studentEditLastname').value,
          student_id: document.getElementById('studentEditStudentId').value,
          program: document.getElementById('studentEditProgram').value,
          section: document.getElementById('studentEditSection').value,
          year_level: document.getElementById('studentEditYear').value
        }
      };
      await governanceRequest(payload);
      closeStudentEditor();
      showToast('Student profile updated and audited.', 'success');
      await Promise.all([loadUsers(), loadStudentCount(), loadAuditTrail()]);
    } catch (error) {
      showToast('Student update failed: ' + error.message, 'error');
    } finally { saveBtn.disabled = false; }
  }

  function confirmAccountStatus(userId, nextStatus) {
    const user = allUsersCache.find(item => String(item.id) === String(userId));
    const name = user ? (((user.firstname || '') + ' ' + (user.lastname || '')).trim() || user.email) : 'this account';
    showModal(nextStatus === 'suspended' ? 'Suspend account?' : 'Reactivate account?',
      (nextStatus === 'suspended' ? 'Block sign-in and app access for ' : 'Restore access for ') + name + '.',
      nextStatus === 'suspended' ? 'Suspend' : 'Reactivate', nextStatus === 'suspended' ? 'btn-reject' : 'btn-approve',
      async reason => {
        try {
          await governanceRequest({ action: 'set-account-status', userId, status: nextStatus, reason });
          showToast('Account ' + nextStatus + 'd.', 'success');
          await Promise.all([loadUsers(), loadAuditTrail()]);
        } catch (error) { showToast('Account status update failed: ' + error.message, 'error'); }
      }, { showReason: nextStatus === 'suspended' });
  }

  function confirmAdminRole(userId, makeAdmin) {
    const user = allUsersCache.find(item => String(item.id) === String(userId));
    const name = user ? (((user.firstname || '') + ' ' + (user.lastname || '')).trim() || user.email) : 'this account';
    showModal(makeAdmin ? 'Grant administrator role?' : 'Remove administrator role?',
      (makeAdmin ? 'Grant elevated governance access to ' : 'Remove elevated governance access from ') + name + '.',
      makeAdmin ? 'Grant role' : 'Remove role', makeAdmin ? 'btn-approve' : 'btn-reject',
      async reason => {
        try {
          await governanceRequest({ action: 'set-admin-role', userId, makeAdmin, reason });
          showToast('Administrator role updated.', 'success');
          await Promise.all([loadUsers(), loadAuditTrail()]);
        } catch (error) { showToast('Role update failed: ' + error.message, 'error'); }
      }, { showReason: true });
  }

  studentEditForm?.addEventListener('submit', updateStudentProfile);
  studentEditCloseBtn?.addEventListener('click', closeStudentEditor);
  studentEditCancelBtn?.addEventListener('click', closeStudentEditor);
  studentEditModal?.addEventListener('click', event => { if (event.target === studentEditModal) closeStudentEditor(); });

  // === Activity log (audit trail) ===
  const auditTrailList = document.getElementById('auditTrailList');

  async function loadAuditTrail() {
    if (!auditTrailList) return;
    try {
      const result = await governanceRequest(null, '?resource=audit&limit=100');
      auditTrailList.innerHTML = result.events?.length ? result.events.map(event => `<div class="audit-item"><div class="audit-icon"><i class="fas fa-shield-halved"></i></div><div class="audit-main"><strong>${escapeHtml(event.action.replace(/[._]/g, ' '))}</strong><span>${escapeHtml(event.target_label || event.target_id || 'System')}</span><small>${escapeHtml(event.actor_name || event.actor_email || 'Administrator')} · ${escapeHtml(formatDate(event.created_at))}${event.reason ? ' · ' + escapeHtml(event.reason) : ''}</small></div></div>`).join('') : '<div class="queue-item queue-empty">No administrative events recorded yet.</div>';
    } catch (error) { auditTrailList.innerHTML = '<div class="queue-item queue-empty">Failed to load activity log.</div>'; console.error(error); }
  }
  document.getElementById('refreshAuditBtn')?.addEventListener('click', loadAuditTrail);
  loadAuditTrail();

  // === Reports (generate + history + designed Excel/PDF export) ===
  // Reports are built server-side so they can snapshot every account, then
  // persisted in generated_reports (migration 037). This page only asks for a
  // run and renders the stored payload as a download, so a past run can be
  // re-downloaded without touching live data.
  const REPORTS_API = ((window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase) || '') + '/api/admin-reports';
  const reportTypeSelect = document.getElementById('reportTypeSelect');
  const reportRoleFilter = document.getElementById('reportRoleFilter');
  const reportStatusFilter = document.getElementById('reportStatusFilter');
  const reportSearchInput = document.getElementById('reportSearchInput');
  const generateReportBtn = document.getElementById('generateReportBtn');
  const refreshReportsBtn = document.getElementById('refreshReportsBtn');
  const reportBuilderStatus = document.getElementById('reportBuilderStatus');
  const reportHistoryList = document.getElementById('reportHistoryList');
  const reportTotalTag = document.getElementById('reportTotalTag');
  const repTabHistoryCount = document.getElementById('repTabHistoryCount');
  const repKpiTotal = document.getElementById('repKpiTotal');
  const repKpiLast = document.getElementById('repKpiLast');
  const repKpiRows = document.getElementById('repKpiRows');
  const repKpiStatus = document.getElementById('repKpiStatus');

  const REPORT_ROLE_NAMES = {
    student: 'Students',
    educator: 'Teachers',
    teacher_pending: 'Pending teachers',
    admin: 'Administrators',
    guest: 'Guests'
  };

  let reportHistoryCache = [];
  let reportsLoading = false;

  async function reportsRequest(query = '', body = null) {
    const response = await fetch(REPORTS_API + query, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + session.access_token
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Report request failed');
    return payload;
  }

  function setReportStatus(text, kind) {
    if (!reportBuilderStatus) return;
    reportBuilderStatus.textContent = text || '';
    reportBuilderStatus.classList.remove('is-busy', 'is-error', 'is-success');
    if (kind) reportBuilderStatus.classList.add('is-' + kind);
  }

  function setReportTab(name) {
    document.querySelectorAll('#mainTabReports .rep-tab-btn').forEach(btn => {
      const active = btn.dataset.repTab === name;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('#mainTabReports .rep-panel').forEach(panel => {
      panel.style.display = panel.id === 'repPanel' + name.charAt(0).toUpperCase() + name.slice(1) ? 'block' : 'none';
    });
  }

  function currentReportFilters() {
    const filters = {};
    const role = reportRoleFilter?.value;
    const status = reportStatusFilter?.value;
    const search = String(reportSearchInput?.value || '').trim();
    if (role && role !== 'all') filters.role = role;
    if (status && status !== 'all') filters.status = status;
    if (search) filters.search = search;
    return filters;
  }

  function describeReportFilters(filters = {}) {
    const parts = [];
    if (filters.role) parts.push('Role: ' + (REPORT_ROLE_NAMES[filters.role] || filters.role.replace(/_/g, ' ')));
    if (filters.status) parts.push('Status: ' + filters.status.charAt(0).toUpperCase() + filters.status.slice(1));
    if (filters.search) parts.push('Search: "' + filters.search + '"');
    return parts.join(' · ') || 'All accounts';
  }

  async function loadReportHistory() {
    if (!reportHistoryList || reportsLoading) return;
    reportsLoading = true;
    if (!reportHistoryCache.length) {
      reportHistoryList.innerHTML = '<div class="rep-list-empty">Loading report history...</div>';
    }
    try {
      const result = await reportsRequest('?resource=history&limit=50');
      reportHistoryCache = result.reports || [];
      renderReportHistory();
    } catch (error) {
      console.error('Report history failed:', error);
      reportHistoryList.innerHTML = '<div class="rep-list-empty">Failed to load report history: '
        + escapeHtml(error.message) + '</div>';
    } finally {
      reportsLoading = false;
    }
  }

  function setReportKpi(el, value) {
    if (!el) return;
    el.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
  }

  function renderReportKpis() {
    const latest = reportHistoryCache[0] || null;
    setReportKpi(repKpiTotal, reportHistoryCache.length);
    setReportKpi(repKpiLast, latest ? formatDateRelative(latest.created_at) : '—');
    setReportKpi(repKpiRows, latest ? Number(latest.row_count || 0) : '—');
    const status = latest ? String(latest.status || 'completed') : '';
    setReportKpi(repKpiStatus, status ? status.charAt(0).toUpperCase() + status.slice(1) : '—');
    if (repKpiStatus) repKpiStatus.style.color = status === 'failed' ? '#b91c1c' : '';
  }

  function renderReportHistory() {
    if (repTabHistoryCount) repTabHistoryCount.textContent = String(reportHistoryCache.length);
    if (reportTotalTag) {
      reportTotalTag.textContent = reportHistoryCache.length + (reportHistoryCache.length === 1 ? ' report' : ' reports');
    }
    renderReportKpis();
    if (!reportHistoryList) return;
    if (!reportHistoryCache.length) {
      reportHistoryList.innerHTML = '<div class="rep-list-empty">No reports generated yet. '
        + 'Open the Generate tab to create the first one.</div>';
      return;
    }

    reportHistoryList.innerHTML = reportHistoryCache.map(report => {
      const failed = String(report.status || '').toLowerCase() === 'failed';
      const rows = Number(report.row_count || 0);
      const id = escapeHtml(String(report.id));
      const summary = failed
        ? 'Failed' + (report.error_message ? ' · ' + report.error_message : '')
        : rows + ' row' + (rows === 1 ? '' : 's');
      const what = [
        summary,
        describeReportFilters(report.filters || {}),
        report.generated_by_name || report.generated_by_email || 'Administrator',
        formatDate(report.created_at)
      ].join(' · ');
      const actions = failed ? '' :
        '<span class="rep-item-actions">'
        + '<button class="rep-link" type="button" data-report-download="excel" data-report-id="' + id + '">'
        + '<i class="fas fa-file-excel" aria-hidden="true"></i> Excel</button>'
        + '<button class="rep-link" type="button" data-report-download="pdf" data-report-id="' + id + '">'
        + '<i class="fas fa-file-pdf" aria-hidden="true"></i> PDF</button>'
        + '</span>';
      return '<div class="rep-list-item' + (failed ? ' is-failed' : '') + '" id="reportRow-' + id + '">'
        + '<span class="rep-item-icon" aria-hidden="true"><i class="fas '
        + (failed ? 'fa-triangle-exclamation' : 'fa-file-lines') + '"></i></span>'
        + '<span class="rep-item-main">'
        + '<span class="who">' + escapeHtml(report.report_title || report.report_type || 'Report') + '</span>'
        + '<span class="what">' + escapeHtml(what) + '</span>'
        + '</span>' + actions + '</div>';
    }).join('');
  }

  async function generateUserAccountsReport() {
    if (!generateReportBtn) return;
    const reportType = reportTypeSelect?.value || 'user_accounts';
    generateReportBtn.disabled = true;
    setReportStatus('Generating report…', 'busy');
    try {
      const result = await reportsRequest('', {
        action: 'generate',
        reportType,
        filters: currentReportFilters()
      });
      const report = result.report || {};
      setReportStatus('Report ready — ' + (report.row_count ?? 0) + ' accounts. Download it from History.', 'success');
      showToast('Report generated with ' + (report.row_count ?? 0) + ' accounts.', 'success');
      await loadReportHistory();
      setReportTab('history');
      document.getElementById('reportRow-' + report.id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (error) {
      setReportStatus('Report failed: ' + error.message, 'error');
      showToast('Report generation failed: ' + error.message, 'error');
    } finally {
      generateReportBtn.disabled = false;
    }
  }

  // --- Download helpers: shared blob writer, then per-format renderers. ---
  function downloadBlob(filename, content, mimeType) {
    const blob = new Blob(['\ufeff' + content], { type: mimeType + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { /* already gone */ } }, 500);
  }

  function reportFileStamp(report) {
    const raw = report.created_at || (report.payload && report.payload.generatedAt) || new Date().toISOString();
    const date = new Date(raw);
    return (Number.isNaN(date.getTime()) ? new Date() : date).toISOString().slice(0, 10);
  }

  function reportColumnWidth(index) {
    return [220, 260, 110, 110][index] || 140;
  }

  // Excel export is a styled HTML table saved as .xls (the same approach as the
  // teacher Reports page): it keeps the brand header band, summary line and
  // zebra striping that a plain SheetJS sheet cannot style.
  function downloadReportExcel(report) {
    const payload = report.payload || {};
    const columns = payload.columns || [];
    const rows = payload.rows || [];
    const colCount = Math.max(columns.length, 1);
    const title = report.report_title || 'Report';
    const generated = payload.generatedAt ? formatDate(payload.generatedAt) : formatDate(report.created_at);
    const summary = payload.summary || { total: rows.length };
    const summaryText = Object.entries(summary.byStatus || {}).map(([k, v]) => k + ': ' + v).join(' · ');
    const brand = '#1d4ed8';
    const brandSoft = '#eff6ff';
    const ink = '#0f172a';
    const stripe = '#f1f5f9';
    const border = '#cbd5e1';

    const head = '<tr><td colspan="' + colCount + '" style="background:' + brand
      + ';color:#ffffff;font:700 16px Calibri, Arial, sans-serif;padding:12px 14px;">AssemblyLab — '
      + escapeHtml(title) + '</td></tr>'
      + '<tr><td colspan="' + colCount + '" style="background:' + brandSoft
      + ';color:#1e3a8a;font:600 11px Calibri, Arial, sans-serif;padding:8px 14px;">Generated '
      + escapeHtml(generated) + ' by ' + escapeHtml(payload.generatedBy || report.generated_by_name || 'Administrator')
      + ' · ' + escapeHtml(describeReportFilters(payload.filters || report.filters || {}))
      + ' · Total: ' + escapeHtml(String(summary.total ?? rows.length))
      + (summaryText ? ' · ' + escapeHtml(summaryText) : '') + '</td></tr>'
      + '<tr><td colspan="' + colCount + '" style="height:6px;"></td></tr>'
      + '<tr>' + columns.map(c => '<td style="background:' + brand
        + ';color:#ffffff;font:700 11px Calibri, Arial, sans-serif;padding:9px 12px;border:1px solid #1e40af;">'
        + escapeHtml(c.label) + '</td>').join('') + '</tr>';

    const body = rows.length
      ? rows.map((row, index) => {
        const bg = index % 2 ? stripe : '#ffffff';
        return '<tr>' + columns.map(c => '<td style="background:' + bg + ';color:' + ink
          + ';font:400 11px Calibri, Arial, sans-serif;padding:7px 12px;border:1px solid ' + border + ';">'
          + escapeHtml(String(row[c.key] ?? '')) + '</td>').join('') + '</tr>';
      }).join('')
      : '<tr><td colspan="' + colCount + '" style="color:#64748b;font:italic 11px Calibri, Arial, sans-serif;padding:14px;">'
        + 'No accounts matched these filters.</td></tr>';

    const table = '<table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;">'
      + '<colgroup>' + columns.map((c, i) => '<col width="' + reportColumnWidth(i) + '">').join('') + '</colgroup>'
      + head + body + '</table>';

    const html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8">'
      + '<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>'
      + escapeHtml(String(title).slice(0, 28) || 'Report')
      + '</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet>'
      + '</x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head><body>' + table + '</body></html>';

    downloadBlob('user-accounts-report-' + reportFileStamp(report) + '.xls', html, 'application/vnd.ms-excel');
  }

  // PDF export draws a designed cover band, summary chips and a striped table
  // with jsPDF + AutoTable, with a page footer on every page.
  function downloadReportPdf(report) {
    const JsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!JsPDF) {
      setReportStatus('PDF library is unavailable — check your connection and reload.', 'error');
      showToast('PDF library failed to load.', 'error');
      return;
    }

    const payload = report.payload || {};
    const columns = payload.columns || [];
    const rows = payload.rows || [];
    const title = report.report_title || 'Report';
    const generated = payload.generatedAt ? formatDate(payload.generatedAt) : formatDate(report.created_at);
    const summary = payload.summary || { total: rows.length };
    const brand = [29, 78, 216];
    const brandLight = [59, 130, 246];
    const ink = [15, 23, 42];
    const muted = [100, 116, 139];
    const doc = new JsPDF({ unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 40;
    const setFill = (color) => doc.setFillColor(color[0], color[1], color[2]);
    const setInk = (color) => doc.setTextColor(color[0], color[1], color[2]);

    // Cover band
    setFill(brand);
    doc.rect(0, 0, pageWidth, 90, 'F');
    setFill(brandLight);
    doc.rect(0, 86, pageWidth, 4, 'F');
    setInk([255, 255, 255]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text('AssemblyLab', margin, 38);
    doc.setFontSize(13);
    doc.text(title, margin, 60);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('Generated ' + generated + '  ·  ' + (payload.generatedBy || report.generated_by_name || 'Administrator'), margin, 77);

    // Summary chips (total, then status then role breakdowns)
    let y = 116;
    const chips = [['Total accounts', summary.total ?? rows.length]];
    Object.entries(summary.byStatus || {}).forEach(([k, v]) => chips.push([k, v]));
    Object.entries(summary.byRole || {}).forEach(([k, v]) => chips.push([k, v]));
    const chipHeight = 34;
    let x = margin;
    doc.setFontSize(9);
    chips.forEach(([label, value]) => {
      const width = Math.max(96, doc.getTextWidth(String(label)) + 40);
      if (x + width > pageWidth - margin) { x = margin; y += chipHeight + 8; }
      doc.setDrawColor(226, 232, 240);
      setFill([244, 247, 251]);
      doc.roundedRect(x, y, width, chipHeight, 6, 6, 'FD');
      setInk(muted);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.text(String(label).toUpperCase(), x + 10, y + 13);
      setInk(ink);
      doc.setFontSize(13);
      doc.text(String(value), x + 10, y + 28);
      x += width + 8;
    });
    y += chipHeight + 24;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    setInk(muted);
    doc.text('Filters: ' + describeReportFilters(payload.filters || report.filters || {}), margin, y);

    const rowCount = (summary.total ?? rows.length);
    doc.autoTable({
      startY: y + 12,
      head: [columns.map(c => c.label)],
      body: rows.length
        ? rows.map(row => columns.map(c => String(row[c.key] ?? '')))
        : [[columns.length ? 'No accounts matched these filters.' : 'No report columns available.', '', '', ''].slice(0, Math.max(columns.length, 1))],
      margin: { left: margin, right: margin, top: 60, bottom: 48 },
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 6, textColor: ink, lineColor: [226, 232, 240], lineWidth: 0.5, overflow: 'linebreak' },
      headStyles: { fillColor: brand, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
      alternateRowStyles: { fillColor: [244, 247, 251] },
      columnStyles: { 0: { cellWidth: 150 }, 1: { cellWidth: 170 }, 2: { cellWidth: 95 }, 3: { cellWidth: 80 } },
      didDrawPage: () => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        setInk(muted);
        const page = doc.internal.getCurrentPageInfo().pageNumber;
        doc.text('AssemblyLab · System user accounts report · ' + rowCount + ' rows · Page ' + page, margin, pageHeight - 24);
        doc.text('Confidential — administrative use only', pageWidth - margin, pageHeight - 24, { align: 'right' });
      }
    });

    doc.save('user-accounts-report-' + reportFileStamp(report) + '.pdf');
  }

  reportHistoryList?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-report-download]');
    if (!button) return;
    const id = button.dataset.reportId;
    const kind = button.dataset.reportDownload;
    button.disabled = true;
    setReportStatus('Preparing ' + kind.toUpperCase() + ' download…', 'busy');
    try {
      const result = await reportsRequest('?resource=report&id=' + encodeURIComponent(id));
      const report = result.report;
      if (kind === 'pdf') downloadReportPdf(report);
      else downloadReportExcel(report);
      setReportStatus('Downloaded ' + kind.toUpperCase() + '.', 'success');
    } catch (error) {
      setReportStatus('Download failed: ' + error.message, 'error');
      showToast('Download failed: ' + error.message, 'error');
    } finally {
      button.disabled = false;
    }
  });

  generateReportBtn?.addEventListener('click', generateUserAccountsReport);
  refreshReportsBtn?.addEventListener('click', () => loadReportHistory());
  document.querySelectorAll('#mainTabReports .rep-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => setReportTab(btn.dataset.repTab));
  });

  // Sign out with confirmation modal
  signOutBtn?.addEventListener('click', () => {
    showModal(
      'Sign Out?',
      'Are you sure you want to sign out of the Admin Portal?',
      'Sign Out',
      'btn-reject',
      async () => {
        try {
          if (!window.AssemblyLabAuth) throw new Error('Authentication is unavailable.');
          await window.AssemblyLabAuth.signOut({ redirectTo: '/' });
        } catch (err) {
          console.error('Sign out error:', err);
          showToast('Sign out failed. Your session is still active.', 'error');
        }
      }
    );
  });
});