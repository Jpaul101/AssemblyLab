/* Admin analytics — Overview tab charts, leaderboard, and pending reviews.
   Fetches from /api/admin-analytics (aggregation happens in PostgreSQL via
   scripts/migrations/017_admin_analytics.sql). Self-contained module: it
   performs its own admin check and renders only if authorized. */

// Revision beacon. Every failure and stall path in this module logs, so a
// "Connecting..." card with nothing in the console means this line never ran
// — i.e. the browser served a cached copy of this file or a stale page.
console.info('[admin-analytics] rev 20260916e loaded');

document.addEventListener('DOMContentLoaded', async () => {
  // The presence card ships with a "Connecting…" skeleton and the KPI with a
  // placeholder value. If this module bails out or stalls (no client, no
  // session, a session read that never answers) nothing would ever replace
  // them, and a stuck skeleton is indistinguishable from a broken channel — so
  // say what happened, in the card and in the console. The helpers below only
  // touch the DOM directly, so they are safe before the panel's element handles
  // are initialized (those `const`s are still in the temporal dead zone here).
  //
  // supabase-js v2's auth.getSession() takes the exclusive web lock
  // `lock:sb-<ref>-auth-token` with no acquire timeout at all: navigatorLock only
  // arms its abort timer when the timeout is > 0, and getSession() passes -1 (it
  // awaits initialize() first, which uses -1 as well). A tab left holding that
  // lock — a token refresh stuck on a stalled request, a background tab hung on
  // a throttled fetch — therefore keeps the promise pending for the life of the
  // page. Nothing throws and nothing logs, so without a deadline this module
  // would never reach the presence wiring below and the skeleton would simply
  // stay: exactly the "Connecting…" that never ends.
  const STARTUP_TIMEOUT_MS = 8000; // mirrors PRESENCE_SESSION_TIMEOUT_MS in supabase-config.js
  const STARTUP_MAX_ATTEMPTS = 3;

  const presenceStatusNow = () => {
    return (window.AssemblyLabPresence && typeof window.AssemblyLabPresence.status === 'function')
      ? window.AssemblyLabPresence.status()
      : 'unknown';
  };

  const errorText = (error) => {
    if (error && error.message) return String(error.message);
    return String(error === undefined || error === null ? 'unknown error' : error);
  };

  // A stall (the deadline fired) and a failure (the step rejected) need
  // different advice: only a stall points at the auth lock, and only a stall is
  // worth waiting out with retries.
  const isStall = (error) => !!(error && error.startupDeadline);

  const startupRecoveryHint = (error) => isStall(error)
    ? ' — a Supabase auth lock held by another tab is the usual cause; close other AssemblyLab tabs and reload'
    : ' — reload the page to try again';

  // The KPI value is a `.skeleton` until the feed reports, and the feed lives in
  // this module. setStatValue() does exactly these two DOM writes, but it is only
  // reachable after the admin check below, so the same writes happen here instead
  // (CSS hides `.skeleton` under `.loaded`).
  const settleOnlineKpi = (value, hintText) => {
    const el = document.getElementById('onlineCount');
    if (el) {
      el.classList.add('loaded');
      const valueEl = el.querySelector('.skeleton-value');
      if (valueEl) valueEl.textContent = String(value);
    }
    const hintEl = document.getElementById('onlineHint');
    if (hintEl) hintEl.innerHTML = '<i class="fas fa-plug-circle-xmark"></i> ' + hintText;
  };

  const abandonPresence = (reason, listText) => {
    console.warn('Admin analytics: online roster disabled — ' + reason
      + ' (presence status: ' + presenceStatusNow() + ')');
    const list = document.getElementById('activeUsersList');
    if (list) list.innerHTML = '<div class="queue-item queue-empty">'
      + (listText || 'Live updates are unavailable right now.') + '</div>';
    const total = document.getElementById('activeUsersTotal');
    if (total) total.textContent = '—';
    const live = document.getElementById('activeUsersLive');
    if (live) {
      live.classList.add('is-offline');
      live.textContent = 'Offline';
    }
    settleOnlineKpi('—', 'Realtime unavailable');
  };

  // A startup step that has not answered yet is not a broken feed, so this only
  // says what is true — but it never leaves the skeleton unreplaced, because that
  // is the state that reads as "broken" in the UI. The normal render path
  // overwrites it as soon as the step lands, so this is not a terminal state.
  const reportStartupStall = (label, attempt, error) => {
    const stalled = isStall(error);
    console.warn('Admin analytics: ' + label + (stalled
      ? ' has not answered after ' + Math.round(STARTUP_TIMEOUT_MS / 1000) + 's'
      : ' failed (' + errorText(error) + ')')
      + ' (attempt ' + attempt + ' of ' + STARTUP_MAX_ATTEMPTS + ', presence status: ' + presenceStatusNow() + ').'
      + (stalled ? ' A Supabase auth lock held by another tab is the usual cause; close any other AssemblyLab tabs.' : '')
      + ' AssemblyLabPresence.debug() reports the feed state.');
    const list = document.getElementById('activeUsersList');
    if (list) list.innerHTML = '<div class="queue-item queue-loading">Still starting — ' + label + '</div>';
    const total = document.getElementById('activeUsersTotal');
    if (total) total.textContent = 'Connecting…';
    settleOnlineKpi('…', 'Still starting — ' + label);
  };

  // Races one startup step against a deadline. supabase-js's own lock
  // acquisition has no timeout, so this is the only thing standing between a
  // held auth lock and an await that never settles. run() is invoked in a
  // microtask, so a broken client surfaces as a rejection the caller reports
  // instead of an unhandled module failure.
  const withStartupDeadline = (run, label) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error(label + ' did not answer within ' + Math.round(STARTUP_TIMEOUT_MS / 1000) + 's');
      error.startupDeadline = true; // tells a stall (wait it out) from a failure (report it)
      reject(error);
    }, STARTUP_TIMEOUT_MS);
    Promise.resolve().then(run).then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });

  // Retries a read-only startup step while it stalls, reporting every stall so a
  // slow start is never mistaken for a broken feed. The last error is returned
  // when every attempt timed out or failed.
  async function runStartupStep(label, run) {
    let lastError = null;
    for (let attempt = 1; attempt <= STARTUP_MAX_ATTEMPTS; attempt++) {
      try {
        return { value: await withStartupDeadline(run, label), error: null };
      } catch (error) {
        lastError = error;
        reportStartupStall(label, attempt, error);
      }
    }
    return { value: null, error: lastError };
  }

  let retries = 0;
  while (!window.supabase && retries < 50) {
    await new Promise(resolve => setTimeout(resolve, 100));
    retries++;
  }
  if (!window.supabase) {
    abandonPresence('the Supabase client never loaded'); // admin.js handles the login redirect
    return;
  }

  const supabase = window.supabase;

  const sessionStep = await runStartupStep('the signed-in session read', () => supabase.auth.getSession());
  if (sessionStep.error) {
    abandonPresence('the signed-in session could not be read (' + errorText(sessionStep.error) + ')'
      + startupRecoveryHint(sessionStep.error),
      'Live updates could not start: the session read never answered.');
    return;
  }
  const session = (sessionStep.value && sessionStep.value.data && sessionStep.value.data.session) || null;
  if (!session) {
    abandonPresence('no signed-in session'); // admin.js handles the login redirect
    return;
  }

  const profileStep = await runStartupStep('the admin profile lookup', () => supabase
    .from('user_profiles')
    .select('role,account_status')
    .eq('id', session.user.id)
    .single());
  if (profileStep.error) {
    abandonPresence('the admin profile lookup could not be read (' + errorText(profileStep.error) + ')'
      + startupRecoveryHint(profileStep.error),
      'Live updates could not start: the admin profile lookup never answered.');
    return;
  }
  if (profileStep.value && profileStep.value.error) {
    // PostgREST answers with an error object rather than rejecting, so report
    // what the database actually said instead of blaming the account's role.
    abandonPresence('the admin profile lookup failed (' + errorText(profileStep.value.error) + ')');
    return;
  }
  const profile = (profileStep.value && profileStep.value.data) || null;
  const role = String(profile?.role || '').trim().toLowerCase();
  if (role !== 'admin' || profile?.account_status === 'suspended') {
    abandonPresence('this account is not an active admin'); // admin.js redirects
    return;
  }

  // Mount-driven: the Overview charts (and the Snapshot panel that held the
  // last one) are gone, so the only work left here is the online-presence
  // roster. Every chart helper below is already guarded on its own card
  // existing — setCardState, drawChart and refresh all return when their mount
  // is absent — so they stay dormant instead of this guard bailing out early
  // and taking presence down with the charts.
  if (typeof Chart === 'undefined') {
    // No chart card is left to report the failure on, so this is a no-op today;
    // it stays so a re-added chart card still surfaces the problem.
    setCardState('topQuizzesCard', 'error', 'Chart library failed to load. Check your connection and refresh the page.');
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

    // Build the visual funnel (CSS-based, each step narrows proportionally).
    // The funnel card was trimmed from the Overview, so the mount can be gone.
    if (!funnelContainer) return;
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
  let presenceHasSynced = false; // has the channel delivered its first sync?
  let presenceStatus = 'connecting'; // last status reported by the shared tracker

  async function loadProfileLookup() {
    const { data, error } = await supabase
      .from('user_profiles')
      .select('id,firstname,lastname,role,profilePhotoUrl,profilePhotoDataUrl');
    if (error) {
      console.error('Online users lookup failed:', error.message);
      return false;
    }
    profileLookup = new Map((data || []).map(p => [String(p.id), {
      name: ((p.firstname || '') + ' ' + (p.lastname || '')).trim(),
      role: String(p.role || '').toLowerCase(),
      photo: String(p.profilePhotoUrl || p.profilePhotoDataUrl || '')
    }]));
    return true;
  }

  function renderOnlineUsers(state) {
    const valueEl = document.getElementById('onlineCount');
    const hintEl = document.getElementById('onlineHint');
    if (!valueEl) return;
    if (!state) { // realtime channel unavailable
      setStatValue('onlineCount', '—');
      if (hintEl) {
        const detail = (presenceStatus && presenceStatus !== 'connecting'
          && presenceStatus !== 'SUBSCRIBED' && presenceStatus !== 'unavailable')
          ? ' (' + escapeHtml(presenceStatus) + ')' : '';
        hintEl.innerHTML = '<i class="fas fa-plug-circle-xmark"></i> Realtime unavailable' + detail;
      }
      return;
    }
    const ids = Object.keys(state);
    setStatValue('onlineCount', ids.length);
    const counts = { student: 0, teacher: 0, admin: 0, guest: 0, other: 0 };
    ids.forEach(id => {
      const role = profileLookup.get(String(id))?.role;
      if (role === 'student') counts.student++;
      else if (role === 'professor' || role === 'teacher') counts.teacher++;
      else if (role === 'admin') counts.admin++;
      else if (role === 'guest') counts.guest++;
      else counts.other++; // pending teachers and unknown accounts
    });
    const parts = [];
    if (counts.student) parts.push(counts.student + (counts.student === 1 ? ' student' : ' students'));
    if (counts.teacher) parts.push(counts.teacher + (counts.teacher === 1 ? ' teacher' : ' teachers'));
    if (counts.admin) parts.push(counts.admin + (counts.admin === 1 ? ' admin' : ' admins'));
    if (counts.guest) parts.push(counts.guest + (counts.guest === 1 ? ' guest' : ' guests'));
    if (counts.other) parts.push(counts.other + ' other');
    if (hintEl) {
      hintEl.innerHTML = '<i class="fas fa-users"></i> '
        + (parts.join(' · ') || (ids.length ? 'Signed-in users' : 'Synced — no tabs reporting'));
    }
  }

  // === Active Users panel ===
  // Same live presence feed as the online KPI, rendered as a filterable roster.
  // Role filters: all (default), teacher, student, guest.
  const activeUsersList = document.getElementById('activeUsersList');
  const activeUsersRoleFilter = document.getElementById('activeUsersRoleFilter');
  const activeUsersTotal = document.getElementById('activeUsersTotal');
  const activeUsersLive = document.getElementById('activeUsersLive');
  let activeUsersLiveOnline = null;

  function setActiveUsersLive(online) {
    if (!activeUsersLive || activeUsersLiveOnline === online) return;
    activeUsersLiveOnline = online;
    activeUsersLive.classList.toggle('is-offline', !online);
    activeUsersLive.innerHTML = online
      ? '<span class="live-dot" aria-hidden="true"></span>Live'
      : 'Offline';
  }

  function activeUserBucket(role) {
    const normalized = String(role || '').toLowerCase();
    if (normalized === 'professor' || normalized === 'teacher') return 'teacher';
    if (normalized === 'guest') return 'guest';
    if (normalized === 'student') return 'student';
    return 'other';
  }

  function activeUsersAvatarHtml(entry) {
    if (entry.photo) return '<img class="queue-avatar" src="' + escapeHtml(entry.photo) + '" alt="" loading="lazy">';
    return '<div class="queue-avatar" data-has-photo="false" aria-hidden="true"><i class="fas fa-user" aria-hidden="true"></i></div>';
  }

  function renderActiveUsers(state) {
    if (!activeUsersList) return;

    if (!state) {
      setActiveUsersLive(false);
      activeUsersList.innerHTML = '<div class="queue-item queue-empty">Live updates are unavailable right now.</div>';
      if (activeUsersTotal) activeUsersTotal.textContent = '—';
      return;
    }
    setActiveUsersLive(true);

    const entries = Object.keys(state).map(id => {
      const profile = profileLookup.get(String(id)) || {};
      const presences = state[id] || [];
      const onlineAt = presences.map(p => p && p.online_at).filter(Boolean).sort().slice(-1)[0] || '';
      return {
        id: String(id),
        name: profile.name || 'Unknown user',
        bucket: activeUserBucket(profile.role),
        roleLabel: String(profile.role || 'unknown').toLowerCase(),
        photo: profile.photo || '',
        onlineAt: onlineAt
      };
    }).sort((a, b) => String(b.onlineAt).localeCompare(String(a.onlineAt)));

    const filter = activeUsersRoleFilter ? activeUsersRoleFilter.value : 'all';
    const filtered = filter === 'all' ? entries : entries.filter(e => e.bucket === filter);
    if (activeUsersTotal) activeUsersTotal.textContent = filtered.length + ' online';

    if (!filtered.length) {
      activeUsersList.innerHTML = '<div class="queue-item queue-empty">'
        + (filter === 'all' ? 'No one is signed in right now.' : 'No active users match this filter.')
        + '</div>';
      return;
    }

    activeUsersList.innerHTML = filtered.map(e => `
      <div class="queue-item user-item">
        <div class="queue-left">
          ${activeUsersAvatarHtml(e)}
          <div class="queue-info">
            <p class="queue-name">${escapeHtml(e.name)}</p>
            <p class="queue-meta">
              <span class="status-chip role-${escapeHtml(e.roleLabel)}">${escapeHtml(e.roleLabel.replace(/_/g, ' '))}</span>
              <span class="active-user-online"><span class="live-dot" aria-hidden="true"></span>Online ${escapeHtml(formatDateRelative(e.onlineAt))}</span>
            </p>
          </div>
        </div>
      </div>
    `).join('');
  }

  // === Init ===
  // Announce chart card state changes (loading / empty / error) to screen readers.
  document.querySelectorAll('.chart-state').forEach(el => el.setAttribute('role', 'status'));
  window.AdminAnalytics = { refresh };
  refresh(true);

  // Presence updates arrive live and independently of the analytics refresh
  // cycle. lastPresenceState distinguishes "still connecting" (undefined)
  // from "realtime unavailable" (null), so the card keeps its skeleton
  // "Connecting…" state until the first sync or failure callback — an empty
  // snapshot is never rendered as a count before the first sync, so the card
  // cannot show a false zero while the join is still in flight.
  let lastPresenceState;
  function applyPresence(state) {
    if (!presenceHasSynced) {
      if (!state) return; // still connecting — keep the skeleton
      if (!Object.keys(state).length) return; // joined but not synced yet
    }
    lastPresenceState = state;
    renderOnlineUsers(state);
    renderActiveUsers(state);
  }

  function forcePresenceRender(state) {
    lastPresenceState = state;
    renderOnlineUsers(state);
    renderActiveUsers(state);
  }

  // Presence is owned end-to-end by the shared tracker in supabase-config.js:
  // it joins the single 'online-users' channel for the page, keeps it alive and
  // rebuilds it after a failure. This page only consumes that channel through
  // its public API. Joining the topic here as well was the bug — realtime-js
  // unsubscribes any existing channel on the same topic when a new one joins
  // (RealtimeClient._leaveOpenTopic), so the tracker and this page kept killing
  // each other's subscription and the roster reported a dead channel.
  const presenceTracker = window.AssemblyLabPresence || null;

  function readPresenceState() {
    return presenceTracker && typeof presenceTracker.state === 'function'
      ? presenceTracker.state()
      : null;
  }

  if (!presenceTracker) {
    // The config script never loaded, so no presence feed can arrive. Say so
    // instead of leaving the card on "Connecting…" forever.
    forcePresenceRender(null);
  } else {
    presenceTracker.onChange((state) => {
      if (!state) {
        // Only a real failure (CLOSED / CHANNEL_ERROR / TIMED_OUT / retries
        // exhausted) reports null — that is exactly what "unavailable" means.
        presenceStatus = typeof presenceTracker.status === 'function' ? presenceTracker.status() : 'unavailable';
        forcePresenceRender(null);
        return;
      }
      presenceHasSynced = true;
      presenceStatus = typeof presenceTracker.status === 'function' ? presenceTracker.status() : 'SUBSCRIBED';
      applyPresence(state);
    });
    presenceTracker.start();
    // The tracker reports failures through onChange, but a join whose websocket
    // never answers (or whose auth lock is held elsewhere) can leave the card
    // on "Connecting..." with nothing in the console. Name that state once so
    // the silence itself is visible; the tracker's own failure path still owns
    // flipping the card to "unavailable".
    window.setTimeout(() => {
      if (presenceHasSynced) return;
      console.warn('Admin analytics: the live roster join has not synced after '
        + Math.round(STARTUP_TIMEOUT_MS / 1000) + 's (presence status: ' + presenceStatusNow()
        + '). A Supabase auth lock held by another tab or a blocked realtime websocket are the usual causes; close other AssemblyLab tabs and hard-reload.');
    }, STARTUP_TIMEOUT_MS);
    // The tracker may have synced before this listener was attached, so seed
    // from its current state rather than waiting for the next event.
    const initialPresence = readPresenceState();
    if (initialPresence && Object.keys(initialPresence).length) applyPresence(initialPresence);
  }

  // A failure report is sent exactly once, so a page that attaches late (or a
  // listener that misses the transition) would otherwise keep a "Connecting…"
  // skeleton that is no longer true. Reconcile against the tracker's status.
  function reconcilePresenceStatus() {
    if (!presenceTracker || typeof presenceTracker.status !== 'function') return;
    if (presenceTracker.status() !== 'unavailable') return;
    if (lastPresenceState === null) return; // already reported
    presenceStatus = 'unavailable';
    forcePresenceRender(null);
  }
  reconcilePresenceStatus();

  // Re-render once the profile lookup resolves so role names appear even if
  // the first sync fired before the lookup finished.
  loadProfileLookup().then(() => {
    if (lastPresenceState !== undefined) {
      renderOnlineUsers(lastPresenceState);
      renderActiveUsers(lastPresenceState);
    }
  });
  if (lastPresenceState !== undefined) {
    renderOnlineUsers(lastPresenceState);
    renderActiveUsers(lastPresenceState);
  }

  // Presence is event-driven, and a sync can slip past during startup or after
  // a reconnect. Poll the tracker's state so the KPI and the roster always
  // converge on the truth instead of sitting on a stale value. A null state
  // means the tracker currently holds no channel and is rebuilding one; that
  // transition is already announced through onChange, so the poll stays quiet.
  window.setInterval(() => {
    reconcilePresenceStatus();
    const state = readPresenceState();
    if (!state || !Object.keys(state).length) return;
    applyPresence(state);
  }, 15000);

  // Background tabs throttle timers, so refresh as soon as the admin looks at
  // the page again.
  function refreshPresenceNow() {
    if (document.visibilityState === 'hidden') return;
    const state = readPresenceState();
    if (!state || !Object.keys(state).length) return;
    applyPresence(state);
  }
  document.addEventListener('visibilitychange', refreshPresenceNow);
  window.addEventListener('focus', refreshPresenceNow);

  // Self-heal, one rejoin per page load (the tracker's own retry budget owns
  // anything beyond that). Two stale states qualify: a join that never
  // delivered a first sync, and a sync that reported no participants — both
  // mean this tab is not visible on the shared channel. Ask the tracker to
  // drop the channel and join again instead of tracking a second channel
  // from here.
  let presenceRejoinIssued = false;
  window.setTimeout(() => {
    if (presenceRejoinIssued) return;
    const state = readPresenceState();
    const isEmpty = state !== null && typeof state === 'object' && Object.keys(state).length === 0;
    if (!presenceHasSynced || isEmpty) {
      presenceRejoinIssued = true;
      console.warn('Presence '
        + (presenceHasSynced ? 'reported no participants' : 'never delivered a first sync')
        + '; re-joining the shared channel once.');
      presenceTracker?.rejoin?.();
    }
  }, 12000);

  activeUsersRoleFilter?.addEventListener('change', () => {
    if (lastPresenceState !== undefined) renderActiveUsers(lastPresenceState);
  });
});
