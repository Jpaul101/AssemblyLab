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

  if (window.AssemblyLabAuth) {
    window.AssemblyLabAuth.watchForSignOut('login.html');
  }

  // Check auth state
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();

  if (sessionError || !session) {
    window.location.href = 'login.html';
    return;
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
    setTimeout(() => { window.location.href = 'landingPage.html'; }, 1500);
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
  }
  setAdminProfile(profile);

  // === State ===
  let pendingUsersCache = [];
  let allTeachersCache = [];
  let selectedUids = new Set();
  let currentPage = 1;
  const PAGE_SIZE = 10;

  // === Toast System ===
  function showToast(message, type, duration = 4000) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const icons = { success: '✓', error: '✗', info: 'ℹ' };
    const toast = document.createElement('div');
    toast.className = 'toast toast-' + (type || 'info');
    toast.innerHTML = '<span class="toast-icon">' + (icons[type] || icons.info) + '</span>' + escapeHtml(message);
    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-exit');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  // === Modal System ===
  function showModal(title, body, confirmText, confirmClass, onConfirm) {
    if (!confirmModal) return;
    modalTitle.textContent = title;
    modalBody.textContent = body;
    modalConfirmBtn.textContent = confirmText || 'Confirm';
    modalConfirmBtn.className = 'btn ' + (confirmClass || 'btn-approve');
    confirmModal.classList.remove('hidden');

    function cleanup() {
      confirmModal.classList.add('hidden');
      modalConfirmBtn.onclick = null;
      modalCancelBtn.onclick = null;
    }

    modalCancelBtn.onclick = cleanup;
    modalConfirmBtn.onclick = () => {
      cleanup();
      onConfirm();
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
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return sortMode === 'oldest' ? aTime - bTime : bTime - aTime;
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
      async () => {
        showToast(actionLabel + 'ing ' + count + ' teacher' + (count > 1 ? 's' : '') + '...', 'info');
        let successCount = 0;
        let failCount = 0;

        for (const uid of selectedUids) {
          const decidedAt = new Date().toISOString();
          const updateData = action === 'approve'
            ? { role: 'professor', approved: true, approved_at: decidedAt, rejected: false, rejected_at: null }
            : { role: 'student', rejected: true, rejected_at: decidedAt, approved: false, approved_at: null };

          const { error } = await supabase
            .from('user_profiles')
            .update(updateData)
            .eq('id', uid);

          if (error) {
            failCount++;
          } else {
            successCount++;
          }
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
      }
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
          <p class="recent-sub">${escapeHtml(item.email)} · ${formatDate(item.actionDate)}</p>
        </div>
        <span class="decision-chip ${item.decision}">${item.decision}</span>
      `;
      recentActionsEl.appendChild(el);
    });
  }

  // === Render pending teachers (paginated) ===
  function renderPending(allPending) {
    setPendingCount(allPending.length);

    if (!allPending.length) {
      pendingListEl.innerHTML = '<div class="queue-item queue-empty">No pending teacher requests right now.</div>';
      if (paginationBar) paginationBar.classList.add('hidden');
      return;
    }

    const { pageItems, totalPages, total, start, end } = getPaginatedItems(allPending);

    pendingListEl.innerHTML = '';
    pageItems.forEach((u, idx) => {
      const uid = u.id || u.uid;
      const el = document.createElement('div');
      el.className = 'queue-item';
      el.style.animationDelay = (idx * 50) + 'ms';
      el.dataset.uid = uid;
      el.innerHTML = `
        <div class="queue-left">
          <input type="checkbox" class="queue-checkbox" data-uid="${uid}" ${selectedUids.has(uid) ? 'checked' : ''}>
          <div class="queue-info">
            <p class="queue-name">${escapeHtml(u.firstname || '')} ${escapeHtml(u.lastname || '')}</p>
            <p class="queue-email">${escapeHtml(u.email || '')}</p>
            <p class="queue-meta"><span class="status-chip pending">Pending</span> Submitted ${formatDate(u.role_requested_at || u.created_at)}</p>
          </div>
        </div>
        <div class="queue-actions">
          <button class="btn btn-approve btn-sm" data-uid="${uid}">Approve</button>
          <button class="btn btn-reject btn-sm" data-uid="${uid}">Reject</button>
        </div>
      `;
      pendingListEl.appendChild(el);

      // Wire checkbox
      const cb = el.querySelector('.queue-checkbox');
      cb.onchange = () => toggleSelectOne(uid);
    });

    // Wire action buttons
    pendingListEl.querySelectorAll('.btn-approve').forEach(b => {
      b.onclick = () => {
        const uid = b.dataset.uid;
        const user = allPending.find(u => (u.id || u.uid) === uid);
        const name = (user ? (user.firstname || '') + ' ' + (user.lastname || '') : 'this teacher').trim() || 'this teacher';
        showModal('Approve Teacher?', 'Approve ' + name + ' as a teacher? They will gain immediate access.', 'Approve', 'btn-approve', () => {
          approveTeacher(uid);
        });
      };
    });
    pendingListEl.querySelectorAll('.btn-reject').forEach(b => {
      b.onclick = () => {
        const uid = b.dataset.uid;
        const user = allPending.find(u => (u.id || u.uid) === uid);
        const name = (user ? (user.firstname || '') + ' ' + (user.lastname || '') : 'this teacher').trim() || 'this teacher';
        showModal('Reject Teacher?', 'Reject ' + name + '\'s request to become a teacher?', 'Reject', 'btn-reject', () => {
          rejectTeacher(uid);
        });
      };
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

  // === Approve single teacher ===
  async function approveTeacher(uid) {
    const { error } = await supabase
      .from('user_profiles')
      .update({
        role: 'professor',
        approved: true,
        approved_at: new Date().toISOString(),
        rejected: false,
        rejected_at: null
      })
      .eq('id', uid);

    if (error) {
      showToast('Failed to approve: ' + error.message, 'error');
    } else {
      showToast('Teacher approved successfully.', 'success');
      await loadTeachers();
      await loadStudentCount();
    }
  }

  // === Reject single teacher ===
  async function rejectTeacher(uid) {
    const { error } = await supabase
      .from('user_profiles')
      .update({
        role: 'student',
        rejected: true,
        rejected_at: new Date().toISOString(),
        approved: false,
        approved_at: null
      })
      .eq('id', uid);

    if (error) {
      showToast('Failed to reject: ' + error.message, 'error');
    } else {
      showToast('Teacher rejected.', 'success');
      await loadTeachers();
      await loadStudentCount();
    }
  }

  // === Refresh queue view ===
  function refreshQueueView() {
    const filtered = getFilteredPendingUsers(pendingUsersCache);
    renderPending(filtered);
    updateBulkBar();
  }

  // === Student Import Functions ===

  // Parse Excel/CSV file
  async function parseFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = (e) => {
        try {
          const data = e.target.result;
          let rows = [];

          if (file.name.endsWith('.csv')) {
            const text = data;
            const lines = text.split(/\r?\n/);
            const headers = lines[0].split(',').map(h => h.trim().toLowerCase());

            for (let i = 1; i < lines.length; i++) {
              if (!lines[i].trim()) continue;
              const values = lines[i].split(',').map(v => v.trim());
              const row = {};
              headers.forEach((h, idx) => {
                row[h] = values[idx] || '';
              });
              rows.push(row);
            }
          } else {
            if (typeof XLSX === 'undefined') {
              reject(new Error('Excel support not available. Please use CSV format or contact administrator.'));
              return;
            }

            const arrayBuffer = data;
            const binaryString = arrayBufferToBinaryString(arrayBuffer);
            const workbook = XLSX.read(binaryString, { type: 'binary' });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const jsonData = XLSX.utils.sheet_to_json(sheet);
            rows.push(...jsonData);
          }

          resolve(rows);
        } catch (err) {
          reject(err);
        }
      };

      reader.onerror = () => reject(new Error('Failed to read file'));

      if (file.name.endsWith('.csv')) {
        reader.readAsText(file);
      } else {
        reader.readAsArrayBuffer(file);
      }
    });
  }

  function arrayBufferToBinaryString(buffer) {
    const byteArray = new Uint8Array(buffer);
    let binaryString = '';
    for (let i = 0; i < byteArray.byteLength; i++) {
      binaryString += String.fromCharCode(byteArray[i]);
    }
    return binaryString;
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

      // Show preview
      if (previewCount) previewCount.textContent = parsedStudents.length;
      renderPreviewTable(parsedStudents.slice(0, 8));
      if (importPreview) importPreview.classList.remove('hidden');
      showToast('Parsed ' + parsedStudents.length + ' records. Review and confirm to import.', 'info');
    } catch (err) {
      showToast('Failed to parse file: ' + err.message, 'error');
      resetFileInput();
    }
  }

  function renderPreviewTable(rows) {
    if (!previewTable) return;
    if (!rows.length) return;

    const headers = Object.keys(rows[0]);
    const thead = previewTable.querySelector('thead');
    const tbody = previewTable.querySelector('tbody');

    thead.innerHTML = '<tr>' + headers.map(h => '<th>' + escapeHtml(h) + '</th>').join('') + '</tr>';
    tbody.innerHTML = rows.map(row =>
      '<tr>' + headers.map(h => '<td>' + escapeHtml(String(row[h] || '')) + '</td>').join('') + '</tr>'
    ).join('');
  }

  function resetFileInput() {
    if (fileInput) {
      fileInput.value = '';
      fileInput.files = new DataTransfer().files;
    }
    if (fileSelectedInfo) fileSelectedInfo.classList.add('hidden');
    if (dropZone) dropZone.classList.remove('hidden');
    if (importPreview) importPreview.classList.add('hidden');
    if (importBtn) importBtn.disabled = false;
    if (fileNameEl) fileNameEl.textContent = 'No file selected';
    parsedStudents = [];
  }

  if (clearFileBtn) {
    clearFileBtn.addEventListener('click', resetFileInput);
  }

  if (cancelImportBtn) {
    cancelImportBtn.addEventListener('click', resetFileInput);
  }

  // === Confirm Import ===
  if (confirmImportBtn) {
    confirmImportBtn.addEventListener('click', async () => {
      if (!parsedStudents.length) return;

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

        for (let i = 0; i < parsedStudents.length; i++) {
          const student = parsedStudents[i];
          const progress = Math.round((i / parsedStudents.length) * 100);
          progressFill.style.width = progress + '%';
          progressText.textContent = 'Processing ' + (i + 1) + ' of ' + parsedStudents.length + '...';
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
            errors.push((student.email || 'Unknown') + ': ' + (err.message || err));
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

  // Import single student
  async function importStudent(supabase, student, sendEmail) {
    const email = (student.email || '').toLowerCase().trim();
    if (!email) throw new Error('Missing email');

    const tempPassword = Math.random().toString(36).substring(2, 10);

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
        birthday: student.birthday || '',
        student_id: student.student_id || student.studentid || '',
        tempPassword: tempPassword,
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

    if (!error && count !== null) {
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
    .subscribe();

  // === Load teachers ===
  async function loadTeachers() {
    // Include rejected requests after their role is returned to student.
    const { data: teachers, error } = await supabase
      .from('user_profiles')
      .select('*')
      .or('role.in.(professor,teacher,teacher_pending),rejected.eq.true');

    if (error) {
      console.error('Error loading teachers:', error);
      return;
    }

    allTeachersCache = teachers || [];

    const summary = {
      total: allTeachersCache.length,
      approved: allTeachersCache.filter(t => t.approved).length,
      rejected: allTeachersCache.filter(t => t.rejected).length
    };
    setSummaryCounts(summary);

    // Pending = teacher_pending role AND not approved/rejected
    pendingUsersCache = allTeachersCache.filter(t => t.role === 'teacher_pending' && !t.approved && !t.rejected);
    // Reset page when data changes
    currentPage = 1;
    refreshQueueView();
    renderRecentActions(allTeachersCache);
    updateLastSynced();
    hideAllSkeletons();
  }

  // === Init ===
  await loadTeachers();
  await loadStudentCount();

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
    const totalPages = Math.max(1, Math.ceil(getFilteredPendingUsers(pendingUsersCache).length / PAGE_SIZE));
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
          await window.AssemblyLabAuth.signOut({ redirectTo: 'landingPage.html' });
        } catch (err) {
          console.error('Sign out error:', err);
          showToast('Sign out failed. Your session is still active.', 'error');
        }
      }
    );
  });
});