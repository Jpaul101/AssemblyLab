/* Admin analytics — Overview tab charts, leaderboard, and pending reviews.
   Fetches from /api/admin-analytics (aggregation happens in PostgreSQL via
   scripts/migrations/017_admin_analytics.sql). Self-contained module: it
   performs its own admin check and renders only if authorized. */

document.addEventListener('DOMContentLoaded', async () => {
  let retries = 0;
  while (!window.supabase && retries < 50) {
    await new Promise(resolve => setTimeout(resolve, 100));
    retries++;
  }
  if (!window.supabase) return; // admin.js handles the login redirect

  const supabase = window.supabase;

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return; // admin.js handles the login redirect

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('role,account_status')
    .eq('id', session.user.id)
    .single();
  const role = String(profile?.role || '').trim().toLowerCase();
  if (role !== 'admin' || profile?.account_status === 'suspended') return; // admin.js redirects

  // Trim guard 2026-09-10: Overview no longer shows charts/funnels — skip analytics fetches when mounts are absent
  const hasAnalyticsMount = document.getElementById('activityCard') || document.getElementById('topQuizzesCard') || document.getElementById('approvalFunnelCard') || document.getElementById('topStudentsCard');
  if (!hasAnalyticsMount) {
    // Still allow online presence shim to degrade gracefully (no card to update)
    return;
  }
  if (typeof Chart === 'undefined') {
    setCardState('topQuizzesCard', 'error', 'Chart library failed to load. Check your connection and refresh the page.');
    return;
  }

  const ANALYTICS_API = ((window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase) || '') + '/api/admin-analytics';
  const MIN_ATTEMPTS_FOR_AVG = 5;
  const REFRESH_THROTTLE_MS = 60000;

  // === State ===
  let rangeDays = 30;
  let topQuizzesMetric = 'avg'; // 'avg' | 'attempts'
  const cache = {}; // resource -> { data } | { error }
  const charts = {};
  let refreshing = false;
  let refreshQueued = false;
  let lastRefreshAt = 0;
  let lastDark = isDark();

  // === Helpers ===
  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    const div = document.createElement('div');
    div.textContent = String(text);
    return div.innerHTML;
  }

  function isDark() {
    return document.documentElement.classList.contains('dark-mode');
  }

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

  function formatDayLabel(value) {
    const date = new Date(String(value).length === 10 ? value + 'T00:00:00' : value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
  }

  function cssVar(name) {
    return getComputedStyle(document.body).getPropertyValue(name).trim() || '#666';
  }

  function chartPalette() {
    const dark = isDark();
    return {
      text: cssVar('--muted'),
      grid: dark ? 'rgba(148, 163, 184, 0.15)' : 'rgba(15, 23, 42, 0.08)',
      accent: cssVar('--accent'),
      accentDeep: dark ? '#3b82f6' : '#1d4ed8',
      accentSoft: dark ? 'rgba(96, 165, 250, 0.18)' : 'rgba(37, 99, 235, 0.12)',
      accentFaint: dark ? 'rgba(96, 165, 250, 0.10)' : 'rgba(37, 99, 235, 0.07)',
      complement: dark ? '#34d399' : '#059669',
      series: [
        cssVar('--accent'),
        dark ? '#34d399' : '#059669',
        dark ? '#fbbf24' : '#f59e0b',
        dark ? '#f87171' : '#ef4444',
        dark ? '#94a3b8' : '#64748b',
        dark ? '#60a5fa' : '#2563eb'
      ]
    };
  }

  // === Card state machine: loading / ready / empty / error ===
  function setCardState(cardId, state, message) {
    const card = document.getElementById(cardId);
    if (!card) return;
    const stateEl = card.querySelector('.chart-state');
    const wrap = card.querySelector('.chart-wrap');
    const list = card.querySelector('.leaderboard-list, .pending-list');
    if (stateEl) {
      stateEl.dataset.state = state;
      stateEl.innerHTML = state === 'loading'
        ? '<span class="chart-spinner" aria-hidden="true"></span>Loading analytics…'
        : (message || '');
      stateEl.classList.toggle('hidden', state === 'ready');
    }
    if (wrap) wrap.classList.toggle('hidden', state !== 'ready');
    if (list) list.classList.toggle('hidden', state !== 'ready');
  }

  function setStatValue(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('loaded');
    const valueEl = el.querySelector('.skeleton-value');
    if (valueEl) valueEl.textContent = String(value);
  }

  // === Data fetching ===
  async function fetchResource(resource, params = {}) {
    const search = new URLSearchParams({ resource });
    Object.entries(params).forEach(([key, value]) => search.set(key, String(value)));
    const response = await fetch(ANALYTICS_API + '?' + search.toString(), {
      headers: { Authorization: 'Bearer ' + session.access_token }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload.error || 'Analytics request failed (HTTP ' + response.status + ')');
    }
    return payload.data;
  }

  async function refresh(force = false) {
    // No mounts => no work
    if (!document.getElementById('activityCard') && !document.getElementById('topQuizzesCard') && !document.getElementById('approvalFunnelCard') && !document.getElementById('topStudentsCard')) return;
    if (refreshing) {
      // A user-triggered refresh (range change / manual refresh) always wins:
      // queue it so the charts re-render with the latest selection once the
      // in-flight request settles, instead of silently dropping the request.
      refreshQueued = true;
      return;
    }
    if (!force && Date.now() - lastRefreshAt < REFRESH_THROTTLE_MS) return;
    refreshing = true;
    lastRefreshAt = Date.now();

        const allRequests = [
      ['top-quizzes', { days: rangeDays, limit: 50 }],
      // Fetch twice the range so the second half is the current period and the
      // first half the equal-length previous period for delta badges.
      ['attempts-over-time', { days: Math.min(rangeDays * 2, 365) }],
      ['approval-funnel', { days: rangeDays }],
      ['top-students', { days: rangeDays, limit: 10 }]
    ];
        const requests = allRequests.filter(([r]) => document.getElementById(cardIdFor(r)));

    requests.forEach(([resource]) => {
      setCardState(cardIdFor(resource), 'loading');
    });

    const results = await Promise.all(requests.map(async ([resource, params]) => {
      try {
        return { resource, data: await fetchResource(resource, params) };
      } catch (error) {
        console.error('Analytics request failed (' + resource + '):', error.message);
        return { resource, error: error.message };
      }
    }));

    results.forEach(result => {
      cache[result.resource] = result.error ? { error: result.error } : { data: result.data };
    });

    try {
      renderAll();
    } finally {
      refreshing = false;
      if (refreshQueued) {
        refreshQueued = false;
        refresh(true);
      }
    }
  }

  function cardIdFor(resource) {
    return {
      'top-quizzes': 'topQuizzesCard',
      'attempts-over-time': 'activityCard',
      'approval-funnel': 'approvalFunnelCard',
      'top-students': 'topStudentsCard'
    }[resource];
  }

  // === Chart helpers ===
  function drawChart(key, canvasId, buildConfig) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (charts[key]) {
      charts[key].destroy();
      delete charts[key];
    }
    charts[key] = new Chart(canvas, buildConfig(chartPalette()));
  }

  function emptyChartMessage(rows, fallback) {
    return rows.length ? null : fallback;
  }

  // Treat a missing average as -1 for ranking so a genuine 0% average still
  // sorts below quizzes with real scores but above quizzes with no data.
  function avgPercentFor(row) {
    const p = row.avg_percent;
    return p === null || p === undefined || p === '' ? -1 : Number(p);
  }

  // Keep horizontal-bar labels short so long quiz titles do not crush the
  // plot area; the tooltip always shows the full title and author.
  function chartLabel(value, max = 32) {
    const text = String(value || '').trim();
    return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
  }

  // Split a daily-bucket series in half: the second half is the current
  // period, the first half the previous period of equal length. The data for
  // attempts-over-time is fetched at 2x the selected range to enable this.
  function splitPeriods(rows) {
    const half = Math.floor(rows.length / 2);
    const current = rows.slice(half);
    const previous = rows.slice(0, half);
    const sum = list => list.reduce((s, r) => s + Number(r.attempts || 0), 0);
    const total = sum(current);
    const previousTotal = sum(previous);
    const deltaPct = previousTotal > 0 ? Math.round(((total - previousTotal) / previousTotal) * 100) : null;
    return { current, previous, total, previousTotal, deltaPct };
  }

  function setDeltaBadge(el, deltaPct, previousLabel) {
    if (!el) return;
    el.classList.remove('hidden', 'up', 'down', 'flat');
    if (deltaPct === null || deltaPct === 0) {
      el.classList.add('flat');
      el.textContent = (deltaPct === 0 ? '±0%' : '—') + ' vs ' + previousLabel;
      return;
    }
    const up = deltaPct > 0;
    el.classList.add(up ? 'up' : 'down');
    el.innerHTML = '<i class="fas fa-arrow-trend-' + (up ? 'up' : 'down') + '" aria-hidden="true"></i> '
      + Math.abs(deltaPct) + '% vs ' + previousLabel;
  }

  // === Renderers ===
  function rankedTopQuizzes() {
    const rows = (cache['top-quizzes']?.data || []).slice();
    if (topQuizzesMetric === 'avg') {
      return rows
        .filter(row => Number(row.attempt_count) >= MIN_ATTEMPTS_FOR_AVG)
        .sort((a, b) => avgPercentFor(b) - avgPercentFor(a))
        .slice(0, 10);
    }
    return rows
      .sort((a, b) => Number(b.attempt_count) - Number(a.attempt_count))
      .slice(0, 10);
  }

  function renderTopQuizzes() {
    const entry = cache['top-quizzes'];
    if (entry?.error) {
      setCardState('topQuizzesCard', 'error', 'Failed to load: ' + escapeHtml(entry.error));
      return;
    }
    const rows = rankedTopQuizzes();
    const emptyMessage = emptyChartMessage(rows,
      (cache['top-quizzes']?.data || []).length
        ? 'No quizzes have enough attempts (minimum ' + MIN_ATTEMPTS_FOR_AVG + ') to rank by average score yet.'
        : 'No quiz attempts in this period yet.');

    if (emptyMessage) {
      setCardState('topQuizzesCard', 'empty', emptyMessage);
      return;
    }

    drawChart('topQuizzes', 'topQuizzesChart', palette => ({
      type: 'bar',
      data: {
        labels: rows.map(row => chartLabel(row.title || 'Untitled quiz') + ' — ' + chartLabel(row.author_name || 'Unknown author', 20)),
        datasets: [{
          label: topQuizzesMetric === 'avg' ? 'Average score %' : 'Attempts',
          data: rows.map(row => topQuizzesMetric === 'avg'
            ? (row.avg_percent == null ? null : Number(row.avg_percent))
            : Number(row.attempt_count)),
          backgroundColor: rows.map((_, index) => index === 0 ? palette.accentDeep : palette.accentSoft),
          borderColor: rows.map(() => palette.accent),
          borderWidth: 1,
          borderRadius: 6,
          maxBarThickness: 34
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: items => items[0]?.label || '',
              label: item => {
                const row = rows[item.dataIndex];
                if (!row) return '';
                const lines = [
                  'Attempts: ' + (row.attempt_count ?? 0),
                  'Avg score: ' + (row.avg_percent == null ? '—' : row.avg_percent + '%')
                ];
                if (Number(row.pending_count) > 0) lines.push('Pending review: ' + row.pending_count);
                if (row.author_email) lines.push('Author: ' + row.author_email);
                return lines;
              }
            }
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            max: topQuizzesMetric === 'avg' ? 100 : undefined,
            ticks: { color: palette.text },
            grid: { color: palette.grid }
          },
          y: {
            ticks: { color: palette.text, autoSkip: false, font: { size: 11 } },
            grid: { display: false }
          }
        }
      }
    }));
    setCardState('topQuizzesCard', 'ready');
  }

  function renderActivity() {
    const entry = cache['attempts-over-time'];
    const totalTag = document.getElementById('activityTotalTag');
    const deltaBadge = document.getElementById('activityDeltaBadge');
    if (entry?.error) {
      setCardState('activityCard', 'error', 'Failed to load: ' + escapeHtml(entry.error));
      return;
    }
    const rows = entry?.data || [];
    const periods = splitPeriods(rows);
    const currentRows = periods.current;
    if (totalTag) totalTag.textContent = periods.total + ' attempts';
    setDeltaBadge(deltaBadge, periods.deltaPct, 'prev. ' + rangeDays + 'd');

    const emptyMessage = emptyChartMessage(currentRows.filter(row => Number(row.attempts) > 0), 'No activity in this period yet.');
    if (emptyMessage) {
      setCardState('activityCard', 'empty', emptyMessage);
      return;
    }

    drawChart('activity', 'activityChart', palette => ({
      type: 'line',
      data: {
        labels: currentRows.map(row => formatDayLabel(row.day)),
        datasets: [
          {
            label: 'Attempts',
            data: currentRows.map(row => Number(row.attempts || 0)),
            borderColor: palette.accent,
            backgroundColor: palette.accentSoft,
            fill: true,
            tension: 0.35,
            pointRadius: 2,
            pointHoverRadius: 5,
            borderWidth: 2
          },
          {
            label: 'Unique students',
            data: currentRows.map(row => Number(row.unique_students || 0)),
            borderColor: palette.complement,
            borderDash: [5, 4],
            fill: false,
            tension: 0.35,
            pointRadius: 2,
            pointHoverRadius: 5,
            borderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: palette.text, usePointStyle: true, boxWidth: 8 } }
        },
        scales: {
          x: { ticks: { color: palette.text, maxTicksLimit: 10 }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: palette.text, precision: 0 }, grid: { color: palette.grid } }
        }
      }
    }));
    setCardState('activityCard', 'ready');
  }

    function renderApprovalFunnel() {
    const entry = cache['approval-funnel'];
    if (entry?.error) {
      setCardState('approvalFunnelCard', 'error', 'Failed to load: ' + escapeHtml(entry.error));
      return;
    }
    const rows = entry?.data || [];
    if (!rows.length) {
      setCardState('approvalFunnelCard', 'empty', 'No teacher signups in this period yet.');
      return;
    }

    const funnelContainer = document.getElementById('funnelSteps');
    const conversionTag = document.getElementById('approvalConversionTag');
    const totalSignups = Number(rows[0]?.count || 0);

    // Overall conversion: approved / signups
    const approvedRow = rows.find(r => r.stage === 'Approved');
    const rejectedRow = rows.find(r => r.stage === 'Rejected');
    const approvedCount = Number(approvedRow?.count || 0);
    if (conversionTag && totalSignups > 0) {
      const rate = Math.round((approvedCount / totalSignups) * 100);
      conversionTag.textContent = rate + '% approval';
      conversionTag.className = 'tag';
    }

    // Build the visual funnel (CSS-based, each step narrows proportionally)
    funnelContainer.innerHTML = rows.map((row, index) => {
      const count = Number(row.count || 0);
      const pct = totalSignups > 0 ? (count / totalSignups) * 100 : 0;
      const widthPct = Math.max(8, pct); // min 8% so the narrowest stage is visible
      const color = index === 0 ? 'var(--accent)' : index === 3 ? 'var(--danger, #ef4444)' : 'var(--surface-alt, #f1f5f9)';
      return `
        <div class="funnel-step" style="--funnel-width: ${widthPct}%; --funnel-color: ${color}">
          <div class="funnel-label">${escapeHtml(row.stage)}</div>
          <div class="funnel-count">${count}</div>
          <div class="funnel-pct">${pct.toFixed(1)}%</div>
        </div>`;
    }).join('');
    setCardState('approvalFunnelCard', 'ready');
  }

  function renderTopStudents() {
    const entry = cache['top-students'];
    if (entry?.error) {
      setCardState('topStudentsCard', 'error', 'Failed to load: ' + escapeHtml(entry.error));
      return;
    }
    const rows = entry?.data || [];
    if (!rows.length) {
      setCardState('topStudentsCard', 'empty', 'No student attempts in this period yet.');
      return;
    }

    const list = document.getElementById('topStudentsList');
    if (list) {
      list.innerHTML = rows.map((row, index) => `
        <li class="leaderboard-row">
          <span class="leaderboard-rank rank-${Math.min(index + 1, 3)}">${index + 1}</span>
          <div class="leaderboard-main">
            <p class="leaderboard-name">${escapeHtml(row.display_name || 'Unknown student')}</p>
            <p class="leaderboard-sub">${escapeHtml([row.program, row.section].filter(Boolean).join(' · ') || row.email || '')}</p>
          </div>
          <div class="leaderboard-stats">
            <span class="leaderboard-stat"><strong>${escapeHtml(String(row.attempt_count ?? 0))}</strong> attempts</span>
            <span class="leaderboard-stat">${row.avg_percent == null ? '—' : escapeHtml(String(row.avg_percent)) + '%'} avg</span>
          </div>
        </li>`).join('');
    }
    setCardState('topStudentsCard', 'ready');
  }

  
  function renderAll() {
    renderTopQuizzes();
    renderActivity();
    renderApprovalFunnel();
    renderTopStudents();
  }

  function updateTopQuizzesSubtext() {
    const card = document.getElementById('topQuizzesCard');
    const sub = card?.querySelector('.chart-sub');
    if (!sub) return;
    sub.textContent = topQuizzesMetric === 'avg'
      ? 'Quiz title and author, ranked by average score (quizzes with fewer than ' + MIN_ATTEMPTS_FOR_AVG + ' attempts are excluded). Switch to Attempts to rank by popularity.'
      : 'Quiz title and author, ranked by total attempts in the selected period. Switch to Avg score for a quality ranking.';
  }

  // === Controls ===
  document.querySelectorAll('.range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const days = Number(btn.dataset.range);
      if (!Number.isFinite(days)) return;
      const changed = days !== rangeDays;
      rangeDays = days;
      document.querySelectorAll('.range-btn').forEach(other => other.classList.toggle('active', other === btn));
      if (changed) refresh(true);
    });
  });

  document.querySelectorAll('.metric-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const metric = btn.dataset.metric;
      if (metric !== 'avg' && metric !== 'attempts') return;
      topQuizzesMetric = metric;
      document.querySelectorAll('.metric-btn').forEach(other => other.classList.toggle('active', other === btn));
      updateTopQuizzesSubtext();
      if (cache['top-quizzes']) renderTopQuizzes(); // re-ranks from cache, no refetch
    });
  });

  document.getElementById('analyticsRefreshBtn')?.addEventListener('click', () => refresh(true));

  // Re-render charts with the right palette when the theme flips.
  const themeObserver = new MutationObserver(() => {
    const dark = isDark();
    if (dark === lastDark) return;
    lastDark = dark;
        renderTopQuizzes();
    renderActivity();
    renderApprovalFunnel();
  });
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // === Online users (Realtime presence) ===
  // The shared tracker in supabase-config.js joins the 'online-users'
  // presence channel on every authenticated page. Presence payloads carry
  // only opaque user ids (privacy: the channel is readable with the public
  // anon key), so names and roles are resolved here from user_profiles.
  let profileLookup = new Map(); // user_id -> { name, role }

  async function loadProfileLookup() {
    const { data, error } = await supabase
      .from('user_profiles')
      .select('id,firstname,lastname,role');
    if (error) {
      console.error('Online users lookup failed:', error.message);
      return false;
    }
    profileLookup = new Map((data || []).map(p => [String(p.id), {
      name: ((p.firstname || '') + ' ' + (p.lastname || '')).trim(),
      role: String(p.role || '').toLowerCase()
    }]));
    return true;
  }

  function renderOnlineUsers(state) {
    const valueEl = document.getElementById('onlineCount');
    const hintEl = document.getElementById('onlineHint');
    if (!valueEl) return;
    if (!state) { // realtime channel unavailable
      setStatValue('onlineCount', '—');
      if (hintEl) hintEl.innerHTML = '<i class="fas fa-plug-circle-xmark"></i> Realtime unavailable';
      return;
    }
    const ids = Object.keys(state);
    setStatValue('onlineCount', ids.length);
    const counts = { student: 0, teacher: 0, admin: 0, other: 0 };
    ids.forEach(id => {
      const role = profileLookup.get(String(id))?.role;
      if (role === 'student') counts.student++;
      else if (role === 'professor' || role === 'teacher') counts.teacher++;
      else if (role === 'admin') counts.admin++;
      else counts.other++; // pending teachers and unknown accounts
    });
    const parts = [];
    if (counts.student) parts.push(counts.student + (counts.student === 1 ? ' student' : ' students'));
    if (counts.teacher) parts.push(counts.teacher + (counts.teacher === 1 ? ' teacher' : ' teachers'));
    if (counts.admin) parts.push(counts.admin + (counts.admin === 1 ? ' admin' : ' admins'));
    if (counts.other) parts.push(counts.other + ' other');
    if (hintEl) hintEl.innerHTML = '<i class="fas fa-users"></i> ' + (parts.join(' · ') || 'Signed-in users');
  }
  // === Init ===
  // Announce chart card state changes (loading / empty / error) to screen readers.
  document.querySelectorAll('.chart-state').forEach(el => el.setAttribute('role', 'status'));
  window.AdminAnalytics = { refresh };
  refresh(true);

  // Presence updates arrive live and independently of the analytics refresh
  // cycle. lastPresenceState distinguishes "still connecting" (undefined)
  // from "realtime unavailable" (null), so the card keeps its skeleton
  // "Connecting…" state until the first sync or failure callback.
  let lastPresenceState;
  function onPresenceSync(state) {
    lastPresenceState = state;
    renderOnlineUsers(state);
  }

  const initialPresence = window.AssemblyLabPresence?.state();
  if (initialPresence) lastPresenceState = initialPresence;
  window.AssemblyLabPresence?.onChange(onPresenceSync);

  // Re-render once the profile lookup resolves so role names appear even if
  // the first sync fired before the lookup finished.
  loadProfileLookup().then(() => {
    if (lastPresenceState !== undefined) renderOnlineUsers(lastPresenceState);
  });
  if (lastPresenceState !== undefined) renderOnlineUsers(lastPresenceState);

  // Safety net: if no presence callback ever arrives, stop showing
  // "Connecting…" after a reasonable wait.
  window.setTimeout(() => {
    if (lastPresenceState === undefined) {
      lastPresenceState = null;
      renderOnlineUsers(null);
    }
  }, 10000);
});
