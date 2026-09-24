/* AssemblyLab notifications.js — student + teacher notification inbox.
 *
 * Provides:
 *  1. Bell icon + dropdown panel (injected into a mount point).
 *  2. Fetch unread count + list, mark as read.
 *  3. Deadline / overdue checker (called on student page load).
 *  4. Helper to batch-insert notifications from teacher-side code.
 *  5. Teacher inbox: join notifier (called on student self-join) +
 *     deadline-risk digest (computed on teacher page load).
 *
 * Depends on: supabase client on window.supabase.
 */
(function (global) {
  'use strict';

  var state = { userId: null, notifications: [], unread: 0, open: false, mounts: new Set(), loading: false };
  var bells = new Map();
  var badges = new Map();
  var panelEl = null;
  var listEl = null;
  var headCountEl = null;

  function sb() {
    if (!global.supabase || typeof global.supabase.from !== 'function') return null;
    return global.supabase;
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ── Icon + color map ────────────────────────────────────────────────
  var ICONS = {
    new_lesson: 'fa-book-open',
    new_quiz: 'fa-list-check',
    new_program: 'fa-code',
    quiz_deadline: 'fa-clock',
    quiz_overdue: 'fa-triangle-exclamation',
    student_removed: 'fa-user-xmark',
    class_archived: 'fa-box-archive',
    student_joined: 'fa-user-plus',
    quiz_deadline_risk: 'fa-hourglass-half'
  };

  var ICON_COLORS = {
    new_lesson: '#3b82f6',
    new_quiz: '#8b5cf6',
    new_program: '#06b6d4',
    quiz_deadline: '#f59e0b',
    quiz_overdue: '#ef4444',
    student_removed: '#ef4444',
    class_archived: '#64748b',
    student_joined: '#10b981',
    quiz_deadline_risk: '#f59e0b'
  };

  // ── Fetch ─────────────────────────────────────────────────────────────
  async function fetchNotifications(uid) {
    var s = sb();
    if (!s) return [];
    var res = await s.from('notifications')
      .select('*')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(50);
    if (res.error) return [];
    return res.data || [];
  }

  async function fetchUnreadCount(uid) {
    var s = sb();
    if (!s) return 0;
    var res = await s.from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', uid)
      .is('read_at', null);
    if (res.error) return 0;
    return res.count || 0;
  }

  // ── Mark read ─────────────────────────────────────────────────────────
  async function markRead(id) {
    var s = sb();
    if (!s) return;
    await s.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id);
  }

  async function markAllRead(uid) {
    var s = sb();
    if (!s) return;
    await s.from('notifications').update({ read_at: new Date().toISOString() })
      .eq('user_id', uid).is('read_at', null);
  }

  // ── Render bell ───────────────────────────────────────────────────────
  function buildBell(mountId) {
    var mount = document.getElementById(mountId);
    if (!mount || state.mounts.has(mountId)) return;

    var bell = document.createElement('div');
    bell.className = 'notif-bell-wrap';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'notif-bell-btn';
    btn.setAttribute('aria-label', 'Notifications');
    btn.setAttribute('aria-expanded', 'false');

    var icon = document.createElement('i');
    icon.className = 'fa-solid fa-bell';
    icon.setAttribute('aria-hidden', 'true');
    btn.appendChild(icon);

    var badge = document.createElement('span');
    badge.className = 'notif-badge';
    badge.textContent = '0';
    badge.hidden = true;
    btn.appendChild(badge);

    btn.addEventListener('click', function () { togglePanel(bell); });
    bell.appendChild(btn);

    // Create panel on first mount
    if (!panelEl) {
      panelEl = document.createElement('div');
      panelEl.className = 'notif-panel';
      panelEl.setAttribute('role', 'region');
      panelEl.setAttribute('aria-label', 'Notifications');
      panelEl.hidden = true;

      // Header
      var head = document.createElement('div');
      head.className = 'notif-panel-head';

      var headLeft = document.createElement('div');
      headLeft.className = 'notif-panel-head-left';
      var headTitle = document.createElement('h3');
      headTitle.textContent = 'Notifications';
      headLeft.appendChild(headTitle);
      headCountEl = document.createElement('span');
      headCountEl.className = 'notif-panel-count';
      headCountEl.textContent = '';
      headLeft.appendChild(headCountEl);
      head.appendChild(headLeft);

      var markAllBtn = document.createElement('button');
      markAllBtn.type = 'button';
      markAllBtn.className = 'notif-mark-all';
      markAllBtn.textContent = 'Mark all read';
      markAllBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        markAllRead(state.userId).then(function () { refresh(); });
      });
      head.appendChild(markAllBtn);
      panelEl.appendChild(head);

      // List
      listEl = document.createElement('div');
      listEl.className = 'notif-list';
      panelEl.appendChild(listEl);

      document.body.appendChild(panelEl);

      // Close on outside click
      document.addEventListener('click', function (e) {
        if (state.open && !panelEl.contains(e.target)) {
          var clickedBell = false;
          bells.forEach(function (b) { if (b.contains(e.target)) clickedBell = true; });
          if (!clickedBell) closePanel();
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && state.open) closePanel();
      });
    }

    bells.set(mountId, bell);
    badges.set(mountId, badge);
    state.mounts.add(mountId);
    mount.appendChild(bell);
  }

  function togglePanel(clickedBell) {
    state.open = !state.open;
    if (panelEl) {
      panelEl.hidden = !state.open;
      if (state.open) panelEl.classList.add('notif-panel--open');
      else panelEl.classList.remove('notif-panel--open');
    }
    bells.forEach(function (bell) {
      var btn = bell.querySelector('.notif-bell-btn');
      if (btn) btn.setAttribute('aria-expanded', state.open ? 'true' : 'false');
    });
    if (state.open) {
      if (clickedBell) {
        var rect = clickedBell.getBoundingClientRect();
        var isMobileTopbar = clickedBell.closest('.mobile-topbar') !== null;
        var vw = window.innerWidth;
        var isSmallScreen = vw <= 480;
        panelEl.style.position = 'fixed';
        if (isMobileTopbar) {
          if (isSmallScreen) {
            // Full-width near top on small screens
            panelEl.style.top = (rect.bottom + 8) + 'px';
            panelEl.style.left = '16px';
            panelEl.style.right = '16px';
            panelEl.style.bottom = 'auto';
          } else {
            // Right-aligned below bell on larger screens
            panelEl.style.top = (rect.bottom + 8) + 'px';
            panelEl.style.right = '16px';
            panelEl.style.left = 'auto';
            panelEl.style.bottom = 'auto';
          }
        } else {
          // Desktop sidebar: bottom-right, but ensure it doesn't overflow top
          var panelHeight = 480;
          var spaceBelow = window.innerHeight - rect.top;
          if (spaceBelow < panelHeight + 32) {
            // Not enough space below, open upward from bell
            panelEl.style.top = 'auto';
            panelEl.style.bottom = (window.innerHeight - rect.top + 8) + 'px';
          } else {
            panelEl.style.top = 'auto';
            panelEl.style.bottom = '16px';
          }
          panelEl.style.right = '16px';
          panelEl.style.left = 'auto';
        }
      }
      renderList();
    }
  }

  function closePanel() {
    state.open = false;
    if (panelEl) {
      panelEl.hidden = true;
      panelEl.classList.remove('notif-panel--open');
    }
    bells.forEach(function (bell) {
      var btn = bell.querySelector('.notif-bell-btn');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    });
  }

  // ── Render loading skeleton ──────────────────────────────────────────
  function renderLoading() {
    if (!listEl) return;
    listEl.textContent = '';
    for (var i = 0; i < 3; i++) {
      var skel = document.createElement('div');
      skel.className = 'notif-skeleton';
      skel.innerHTML =
        '<div class="notif-skeleton-icon"></div>' +
        '<div class="notif-skeleton-body">' +
          '<div class="notif-skeleton-line notif-skeleton-line--title"></div>' +
          '<div class="notif-skeleton-line notif-skeleton-line--msg"></div>' +
        '</div>';
      listEl.appendChild(skel);
    }
  }

  // ── Render empty state ───────────────────────────────────────────────
  function renderEmpty() {
    if (!listEl) return;
    listEl.textContent = '';
    var empty = document.createElement('div');
    empty.className = 'notif-empty';
    empty.innerHTML =
      '<div class="notif-empty-icon">' +
        '<i class="fa-solid fa-check-double" aria-hidden="true"></i>' +
      '</div>' +
      '<p class="notif-empty-title">You\'re all caught up!</p>' +
      '<p class="notif-empty-sub">New activity from your classes will show up here.</p>';
    listEl.appendChild(empty);
  }

  // ── Role-aware assignment links ───────────────────────────────────────
  // Assignment notifications store student-side links (correct for students).
  // When the viewer is working in the professor workspace (e.g. a teacher
  // who also holds a class membership), route to the teacher-side class
  // detail instead, where the new posted material is visible.
  var ASSIGN_NOTIF_TYPES = ['new_lesson', 'new_quiz', 'new_program'];
  function teacherClassHref(n) {
    try {
      if (!n || !n.class_id) return null;
      if (ASSIGN_NOTIF_TYPES.indexOf(n.type) === -1) return null;
      if (typeof localStorage === 'undefined') return null;
      if (String(localStorage.getItem('assemblyLabActiveWorkspace') || '').toLowerCase() !== 'professor') return null;
      return 'class-detail.html?classId=' + encodeURIComponent(n.class_id);
    } catch (e) { return null; }
  }

  // ── Render notification list ─────────────────────────────────────────
  function renderList() {
    if (!listEl) return;
    listEl.textContent = '';

    // Update header count
    if (headCountEl) {
      headCountEl.textContent = state.unread > 0 ? '(' + state.unread + ' unread)' : '';
    }

    if (state.loading) {
      renderLoading();
      return;
    }

    if (!state.notifications.length) {
      renderEmpty();
      return;
    }

    state.notifications.forEach(function (n, idx) {
      var isDeadline = n.type === 'quiz_deadline';
      var isOverdue = n.type === 'quiz_overdue';
      var item = document.createElement('a');
      item.className = 'notif-item';
      if (!n.read_at) item.classList.add('is-unread');
      if (isDeadline) item.classList.add('is-deadline');
      if (isOverdue) item.classList.add('is-overdue');
      if (n.link) item.href = teacherClassHref(n) || n.link;
      else { item.href = '#'; item.addEventListener('click', function (e) { e.preventDefault(); }); }

      // Icon
      var iconColor = ICON_COLORS[n.type] || '#3b82f6';
      var iconWrap = document.createElement('div');
      iconWrap.className = 'notif-icon';
      iconWrap.style.background = iconColor + '14';
      iconWrap.style.color = iconColor;
      var icon = document.createElement('i');
      icon.className = 'fa-solid ' + (ICONS[n.type] || 'fa-bell');
      icon.setAttribute('aria-hidden', 'true');
      iconWrap.appendChild(icon);
      item.appendChild(iconWrap);

      // Body
      var body = document.createElement('div');
      body.className = 'notif-body';
      var title = document.createElement('div');
      title.className = 'notif-title';
      title.textContent = n.title || 'Notification';
      body.appendChild(title);
      if (n.message) {
        var msg = document.createElement('div');
        msg.className = 'notif-msg';
        msg.textContent = n.message;
        body.appendChild(msg);
      }
      item.appendChild(body);

      // Meta (time + unread dot)
      var meta = document.createElement('div');
      meta.className = 'notif-meta';
      var time = document.createElement('span');
      time.className = 'notif-time';
      time.textContent = timeAgo(n.created_at);
      meta.appendChild(time);
      if (!n.read_at) {
        var dot = document.createElement('span');
        dot.className = 'notif-unread-dot';
        meta.appendChild(dot);
      }
      item.appendChild(meta);

      // Click marks read. With a link, navigation is held until the write
      // lands — otherwise the page unloads first and aborts the update, so
      // the row stays unread. An 800ms cap keeps slow networks from ever
      // trapping the user.
      item.addEventListener('click', function (e) {
        if (!n.link) {
          e.preventDefault();
          if (!n.read_at) {
            markRead(n.id).then(function () {
              n.read_at = new Date().toISOString();
              refresh();
            });
          }
          return;
        }
        if (n.read_at) return; // already read: native navigation
        if (e.metaKey || e.ctrlKey || e.shiftKey || (typeof e.button === 'number' && e.button !== 0)) {
          markRead(n.id).catch(function () {}); // best effort; new-tab navigation proceeds natively
          return;
        }
        e.preventDefault();
        var href = item.href;
        var done = false;
        var go = function () {
          if (done) return;
          done = true;
          n.read_at = n.read_at || new Date().toISOString();
          window.location.href = href;
        };
        setTimeout(go, 800);
        markRead(n.id).then(go, go);
      });

      // Entrance animation delay
      item.style.animationDelay = (idx * 30) + 'ms';

      listEl.appendChild(item);
    });
  }

  function timeAgo(ts) {
    if (!ts) return '';
    var diff = Date.now() - new Date(ts).getTime();
    var sec = Math.floor(diff / 1000);
    if (sec < 60) return 'just now';
    var min = Math.floor(sec / 60);
    if (min < 60) return min + 'm';
    var hr = Math.floor(min / 60);
    if (hr < 24) return hr + 'h';
    var d = Math.floor(hr / 24);
    if (d < 7) return d + 'd';
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  // ── Refresh ───────────────────────────────────────────────────────────
  async function refresh() {
    if (!state.userId) return;
    state.loading = true;
    if (state.open) renderList();
    state.notifications = await fetchNotifications(state.userId);
    state.unread = await fetchUnreadCount(state.userId);
    state.loading = false;
    updateBadge();
    if (state.open) renderList();
  }

  function updateBadge() {
    badges.forEach(function (badge) {
      var n = state.unread;
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = n === 0;
    });
  }

  // ── Deadline checker ──────────────────────────────────────────────────
  // Student-only logic: manufactures "Quiz missed / due" rows. Double-guards
  // the teacher workspace here (in addition to init's skipDeadlines flag) so
  // a teacher-context load can never create student-type rows.
  async function checkDeadlines(uid) {
    var s = sb();
    if (!s) return;
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('assemblyLabActiveWorkspace') === 'professor') return;
    } catch (e) {}

    var memRes = await s.from('class_students').select('class_id').eq('student_id', uid);
    if (memRes.error || !memRes.data || !memRes.data.length) return;
    var classIds = memRes.data.map(function (m) { return m.class_id; });

    var qaRes = await s.from('quiz_assignments').select('quiz_id, class_id').in('class_id', classIds);
    if (qaRes.error || !qaRes.data || !qaRes.data.length) return;

    var now = Date.now();
    var soon24h = now + 24 * 60 * 60 * 1000;
    var quizEntries = qaRes.data;

    var quizIds = quizEntries.map(function (q) { return q.quiz_id; });
    var qRes = await s.from('quizzes').select('id, title, dueAt, status').in('id', quizIds).eq('status', 'published');
    if (qRes.error || !qRes.data) return;

    var existRes = await s.from('notifications').select('id, type, title')
      .eq('user_id', uid).in('type', ['quiz_deadline', 'quiz_overdue']);
    var existing = existRes.data || [];

    var attRes = await s.from('quiz_attempts').select('quiz_id').eq('user_id', uid);
    var attempted = new Set((attRes.data || []).map(function (a) { return a.quiz_id; }));

    var inserts = [];
    qRes.data.forEach(function (q) {
      if (!q.dueAt) return;
      var dueMs = new Date(q.dueAt).getTime();
      if (isNaN(dueMs)) return;
      var alreadyNotified = existing.some(function (n) {
        return n.title && n.title.indexOf(q.title || '') !== -1;
      });
      var notAttempted = !attempted.has(q.id);

      if (notAttempted && dueMs < now) {
        if (!alreadyNotified || !existing.some(function (n) { return n.type === 'quiz_overdue' && n.title === 'Quiz missed: ' + (q.title || ''); })) {
          inserts.push({
            user_id: uid, type: 'quiz_overdue',
            title: 'Quiz missed: ' + (q.title || 'Untitled'),
            message: 'The deadline has passed.',
            link: 'studentQuiz.html',
            class_id: quizEntries.find(function (e) { return e.quiz_id === q.id; })?.class_id || null
          });
        }
      } else if (notAttempted && dueMs <= soon24h && dueMs > now) {
        var hrs = Math.round((dueMs - now) / (1000 * 60 * 60));
        var label = hrs <= 1 ? 'within the hour' : 'in ' + hrs + ' hours';
        if (!alreadyNotified || !existing.some(function (n) { return n.type === 'quiz_deadline' && n.title === 'Quiz due ' + label + ': ' + (q.title || ''); })) {
          inserts.push({
            user_id: uid, type: 'quiz_deadline',
            title: 'Quiz due ' + label + ': ' + (q.title || 'Untitled'),
            message: 'Don\'t forget to submit before the deadline.',
            link: 'studentQuiz.html',
            class_id: quizEntries.find(function (e) { return e.quiz_id === q.id; })?.class_id || null
          });
        }
      }
    });

    if (inserts.length) {
      await s.from('notifications').insert(inserts);
    }
  }

  // ── Batch insert helper (teacher-side) ────────────────────────────────
  // opts.excludeUserId lets the caller keep the class's own teacher out of a
  // student-worded notice; that path sends the teacher a separate confirmation.
  async function notifyStudents(classId, type, title, message, link, opts) {
    var s = sb();
    if (!s || !classId) return;
    var excludeId = (opts && opts.excludeUserId) ? String(opts.excludeUserId) : null;
    var res = await s.from('class_students').select('student_id').eq('class_id', classId);
    if (res.error || !res.data || !res.data.length) return;
    var rows = res.data
      .filter(function (m) { return !excludeId || String(m.student_id) !== excludeId; })
      .map(function (m) {
        return { user_id: m.student_id, type: type, title: title, message: message || '', link: link || '', class_id: classId };
      });
    if (rows.length) {
      await s.from('notifications').insert(rows);
    }
  }

  // ── Join notifier (student-side, teacher inbox) ───────────────────────
  // One row per self-join: "Maria joined BSCS-SD4A". Never throws — joining
  // must not break when notifications are unavailable. Teacher-added emails
  // skip this (the teacher already knows); only the join-by-code wrap calls it.
  async function notifyProfessorOfJoin(classId, studentUid) {
    try {
      var s = sb();
      if (!s || !classId || !studentUid) return;
      var cRes = await s.from('classes').select('id, title, professor_id').eq('id', classId).maybeSingle();
      if (cRes.error || !cRes.data || !cRes.data.professor_id) return;
      if (cRes.data.professor_id === studentUid) return; // teacher's own join: nothing to say
      var pRes = await s.from('user_profiles').select('firstname,lastname').eq('id', studentUid).maybeSingle();
      var who = 'A student';
      if (!pRes.error && pRes.data) {
        who = [pRes.data.firstname, pRes.data.lastname].filter(Boolean).join(' ').trim() || who;
      }
      await s.from('notifications').insert({
        user_id: cRes.data.professor_id, type: 'student_joined',
        title: who + ' joined ' + (cRes.data.title || 'your class'),
        message: 'New student in your class roster.',
        link: 'professor-sections.html', class_id: classId
      });
    } catch (e) { /* never break joining */ }
  }

  // ── Deadline-risk digest (teacher-side, runs on teacher page load) ──────
  // One unread row per quiz due within 24h or overdue with unsubmitted
  // students; updated in place as counts change, auto-marked read when the
  // whole class has submitted. Never throws. The 24h window matches the
  // student reminder so both sides of the deadline agree.
  async function checkTeacherDigests(uid) {
    try {
      var s = sb();
      if (!s || !uid) return;
      var cRes = await s.from('classes').select('id, title').eq('professor_id', uid).eq('is_archived', false).limit(50);
      if (cRes.error || !cRes.data || !cRes.data.length) return;
      var classes = cRes.data;
      var classIds = classes.map(function (c) { return c.id; });
      var titleByClass = {};
      classes.forEach(function (c) { titleByClass[c.id] = c.title; });

      var qaRes = await s.from('quiz_assignments').select('quiz_id, class_id').in('class_id', classIds).limit(200);
      if (qaRes.error || !qaRes.data || !qaRes.data.length) return;
      var quizIds = qaRes.data.map(function (q) { return q.quiz_id; })
        .filter(function (v, i, a) { return v && a.indexOf(v) === i; });
      if (!quizIds.length) return;
      var qRes = await s.from('quizzes').select('id, title, dueAt, status').in('id', quizIds).eq('status', 'published');
      if (qRes.error || !qRes.data) return;

      var now = Date.now();
      var window24h = now + 24 * 60 * 60 * 1000;
      var due = qRes.data.filter(function (q) {
        if (!q.dueAt) return false;
        var t = new Date(q.dueAt).getTime();
        return !isNaN(t) && t <= window24h;
      });
      if (!due.length) return;

      var mRes = await s.from('class_students').select('class_id, student_id').in('class_id', classIds).limit(2000);
      var membersByClass = {};
      (mRes.data || []).forEach(function (m) {
        if (m.student_id === uid) return; // the teacher's own membership doesn't count
        (membersByClass[m.class_id] = membersByClass[m.class_id] || []).push(m.student_id);
      });

      var a1 = await s.from('quiz_attempts').select('user_id, quiz_id').in('quiz_id', quizIds).limit(2000);
      var a2 = await s.from('quiz_attempts').select('userId, quizId').in('quizId', quizIds).limit(2000);
      var submitted = new Set();
      (a1.data || []).forEach(function (a) { submitted.add(a.user_id + '|' + a.quiz_id); });
      (a2.data || []).forEach(function (a) { submitted.add(a.userId + '|' + a.quizId); });

      var classByQuiz = {};
      qaRes.data.forEach(function (r) {
        (classByQuiz[r.quiz_id] = classByQuiz[r.quiz_id] || []);
        if (classByQuiz[r.quiz_id].indexOf(r.class_id) === -1) classByQuiz[r.quiz_id].push(r.class_id);
      });

      for (var i = 0; i < due.length; i++) {
        var q = due[i];
        var link = 'teacherQuiz.html?quiz=' + encodeURIComponent(q.id);
        var dueMs = new Date(q.dueAt).getTime();
        var when = dueMs < now ? 'overdue' : 'due ' + relDue(dueMs - now);
        var missing = 0;
        (classByQuiz[q.id] || []).forEach(function (cid) {
          (membersByClass[cid] || []).forEach(function (sid) {
            if (!submitted.has(sid + '|' + q.id)) missing++;
          });
        });
        // Latest row (read or not) decides whether a nudge is warranted:
        // re-notify only when the missing count changed or the quiz newly
        // went overdue. Otherwise a click (which marks read) would resurrect
        // the same alert on every landing.
        var histRes = await s.from('notifications').select('id, message, read_at')
          .eq('user_id', uid).eq('type', 'quiz_deadline_risk').eq('link', link)
          .order('created_at', { ascending: false }).limit(10);
        var hist = (!histRes.error && histRes.data) ? histRes.data : [];
        var latest = hist[0] || null;
        var prev = parseDigestCount(latest && latest.message);
        var overdueNow = dueMs < now;
        if (missing <= 0) {
          for (var k = 0; k < hist.length; k++) {
            if (!hist[k].read_at) {
              await s.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', hist[k].id);
            }
          }
          continue;
        }
        if (prev && prev.count === missing && prev.overdue === overdueNow) continue; // already nudged
        // Tolerant upsert: reuse the unread row when present, else insert.
        // Extra unread copies (from earlier races) are deleted; the 040
        // unique index backstops this server-side.
        var existing = null;
        for (var j = 0; j < hist.length; j++) {
          if (!hist[j].read_at) { existing = hist[j]; break; }
        }
        if (hist.length > 1) {
          var extras = hist.filter(function (r) { return !r.read_at && (!existing || r.id !== existing.id); });
          if (extras.length) {
            await s.from('notifications').delete()
              .in('id', extras.map(function (r) { return r.id; }));
          }
        }
        var msg = missing + (missing === 1 ? ' student hasn\'t submitted' : ' students haven\'t submitted') + ' · ' + when;
        if (existing) {
          if (existing.message !== msg) {
            await s.from('notifications').update({
              title: (q.title || 'Quiz') + ': submissions missing',
              message: msg, created_at: new Date().toISOString()
            }).eq('id', existing.id);
          }
        } else {
          await s.from('notifications').insert({
            user_id: uid, type: 'quiz_deadline_risk',
            title: (q.title || 'Quiz') + ': submissions missing',
            message: msg, link: link,
            class_id: (classByQuiz[q.id] || [])[0] || null
          });
        }
      }
    } catch (e) { /* digests must not break page load */ }
  }

  // "3 students haven't submitted · overdue" -> { count: 3, overdue: true }
  function parseDigestCount(msg) {
    var m = /^(\d+) student/.exec(String(msg || ''));
    if (!m) return null;
    return { count: parseInt(m[1], 10), overdue: /overdue/.test(String(msg || '')) };
  }

  function relDue(ms) {
    var hrs = Math.round(ms / (1000 * 60 * 60));
    if (hrs < 1) return 'within the hour';
    if (hrs < 48) return 'in ' + hrs + 'h';
    return 'in ' + Math.round(hrs / 24) + 'd';
  }

  // ── Init ──────────────────────────────────────────────────────────────
  // opts.skipDeadlines: set for teachers — the student deadline checker
  // manufactures "Quiz missed" rows and must never run for the teacher
  // inbox. Teachers get the deadline-risk digest instead.
  //
  // The bell mounts twice per page (sidebar + mobile topbar) via two
  // unawaited init calls: the checker phase is serialized module-wide so
  // exactly one run happens per page load. Without this, concurrent runs
  // race the collapse lookups and manufacture duplicate rows.
  var checkersRun = null;
  function ensureCheckers(uid, skipDeadlines) {
    if (!checkersRun) {
      checkersRun = (async function () {
        if (skipDeadlines) await checkTeacherDigests(uid);
        else await checkDeadlines(uid);
      })().catch(function () {});
    }
    return checkersRun;
  }
  async function init(uid, mountId, opts) {
    var id = mountId || 'notifMount';
    if (state.mounts.has(id)) return;
    state.userId = uid;
    buildBell(id);
    await ensureCheckers(uid, !!(opts && opts.skipDeadlines));
    await refresh();
  }

  global.AssemblyLabNotifications = {
    init: init,
    refresh: refresh,
    notifyStudents: notifyStudents,
    notifyProfessorOfJoin: notifyProfessorOfJoin,
    checkTeacherDigests: checkTeacherDigests,
    markAllRead: markAllRead,
    fetchUnreadCount: fetchUnreadCount
  };
})(typeof window !== 'undefined' ? window : globalThis);
