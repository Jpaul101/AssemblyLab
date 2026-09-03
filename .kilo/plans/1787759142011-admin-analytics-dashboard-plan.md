# Replace Quiz Attempts KPI with Live Online Users Card

## Goal

Replace the **Quiz Attempts** KPI card on the admin dashboard Overview tab with an **Online Users** card: a live count of signed-in users currently on the app, with a role-breakdown hint and a pulsing "Live" indicator. Detection uses **Supabase Realtime Presence** (no migration, no API changes, no DB writes).

## Verified context

- KPI grid (`public/admin-dashboard.html:182-232`): 4 cards — Pending Requests, Approved Teachers, Total Students, **Quiz Attempts** (`#attemptsCount`, `#uniqueStudentsHint`, `#attemptsDeltaHint`).
- `public/js/admin-analytics.js` (595 lines): `refresh()` fetches `overview` **only** to feed the attempts KPI (line 163, 173-176); `renderOverview()` (278-311) renders only that card. `splitPeriods`/`setDeltaBadge` are still used by `renderActivity` (which has its **own** delta badge, `activityDeltaBadge`, line 402/411) — keep them.
- `public/supabase-config.js` is loaded on **every** page (all 25 HTML files) and owns session handling (`window.AssemblyLabAuth`, `getSession()`). Ideal single injection point for presence tracking.
- Supabase realtime already works in this app (admin.js `teachers-channel` with postgres_changes). Presence channels require no publication/RLS setup and work with the anon key.
- No existing presence/heartbeat code anywhere.

## Decisions (confirmed with user)

1. **Realtime Presence** (not heartbeat/last_seen).
2. Card shows **count + role breakdown** (e.g. "3 students · 1 teacher") with pulsing Live pill.
3. Attempts KPI info is **dropped entirely** — no delta badge migration (the Quiz Activity chart already shows the trend + its own delta badge).

## Design

- Shared channel `online-users`, presence key = `session.user.id` → multiple tabs of one user count once; presence auto-expires on disconnect/tab close.
- Tracked payload is minimal: `{ user_id, online_at }` — **no names/roles broadcast** (anyone with the public anon key can join the channel and read presences). The admin page resolves names/roles itself.
- Admin resolves roles via a one-time `user_profiles` select (`id, firstname, lastname, role`) with the same anon client admin.js already uses for the User Directory.
- The admin's own presence counts (their dashboard page also runs the tracker). Signed-out visitors (login/landing) are not tracked — tracker no-ops without a session.

## Tasks

### 1. `public/supabase-config.js` — add `window.AssemblyLabPresence`

Append after the `AssemblyLabAuth` definition (same IIFE, reusing `createSupabaseClient`/`getSession`):

```js
var presenceState = { channel: null, listeners: [], started: false };

function startPresence() {
  if (presenceState.started) return;
  presenceState.started = true;
  var client = createSupabaseClient();
  if (!client) return;
  getSession().then(function (session) {
    if (!session) return; // signed-out pages simply don't track
    var channel = client.channel('online-users', {
      config: { presence: { key: session.user.id } }
    });
    presenceState.channel = channel;
    channel.on('presence', { event: 'sync' }, function () {
      var state = channel.presenceState();
      presenceState.listeners.forEach(function (cb) {
        try { cb(state); } catch (e) { /* listener errors must not break sync */ }
      });
    });
    channel.subscribe(function (status) {
      if (status === 'SUBSCRIBED') {
        channel.track({ user_id: session.user.id, online_at: new Date().toISOString() });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        presenceState.listeners.forEach(function (cb) {
          try { cb(null); } catch (e) { /* ignore */ }
        });
      }
    });
  }).catch(function () { /* auth unavailable — skip silently */ });
}

window.AssemblyLabPresence = {
  start: startPresence,
  onChange: function (cb) { if (typeof cb === 'function') presenceState.listeners.push(cb); },
  state: function () { return presenceState.channel ? presenceState.channel.presenceState() : null; }
};
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startPresence);
} else {
  startPresence();
}
```

Do not modify any HTML pages — `supabase-config.js` is already included everywhere.

### 2. `public/admin-dashboard.html` — swap the KPI card

Replace the Quiz Attempts `<article class="kpi-card">` (lines 221-231) with:

```html
<article class="kpi-card">
  <div class="kpi-top">
    <p class="kpi-label">Online Users</p>
    <span class="pill pill--live"><span class="live-dot" aria-hidden="true"></span> Live</span>
  </div>
  <p class="kpi-value" id="onlineCount">
    <span class="skeleton skeleton-sm"></span>
    <span class="skeleton-value">0</span>
  </p>
  <p class="kpi-hint" id="onlineHint"><i class="fas fa-plug"></i> Connecting…</p>
</article>
```

(Keep the 4-card grid shape; no other cards change.)

### 3. `public/js/admin-analytics.js` — remove attempts KPI, add presence rendering

**Remove:**
- `['overview', { days: rangeDays }]` from the `requests` array (line 163) and the `if (resource === 'overview')` loading special-case (173-176) — `setStatLoading` is still needed for the online card, keep the helper.
- `renderOverview()` entirely (278-311) and its call in `renderAll()` (538).
- Dead references after removal: `attemptsRangeTag`, `attemptsCount`, `uniqueStudentsHint`, `attemptsDeltaHint` (verify with grep). Keep `splitPeriods`, `setDeltaBadge`, `formatDeltaShort` (used by `renderActivity`), and keep the doubled `attempts-over-time` fetch (activity chart slices it via `periods.current`).

**Add (inside the existing DOMContentLoaded closure, near init):**

```js
// === Online users (Realtime presence) ===
let profileLookup = new Map(); // user_id -> { name, role }

async function loadProfileLookup() {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('id,firstname,lastname,role');
  if (error) return false;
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
  if (!state) { // realtime unavailable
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
    else if (role === 'teacher_pending') counts.other++; // pending teachers
    else if (role === 'admin') counts.admin++;
    else counts.other++;
  });
  const parts = [];
  if (counts.student) parts.push(counts.student + (counts.student === 1 ? ' student' : ' students'));
  if (counts.teacher) parts.push(counts.teacher + (counts.teacher === 1 ? ' teacher' : ' teachers'));
  if (counts.admin) parts.push(counts.admin + (counts.admin === 1 ? ' admin' : ' admins'));
  if (counts.other) parts.push(counts.other + ' other');
  if (hintEl) hintEl.innerHTML = '<i class="fas fa-users"></i> ' + (parts.join(' · ') || 'Nobody else online');
}
```

Wire-up at init (after `refresh(true)`):

```js
loadProfileLookup().then(() => renderOnlineUsers(window.AssemblyLabPresence?.state()));
window.AssemblyLabPresence?.onChange(renderOnlineUsers);
// Initial paint if presence already synced before listeners attached:
renderOnlineUsers(window.AssemblyLabPresence?.state());
```

(The online card is **not** part of the `refresh()` cycle — it updates live from presence syncs. `window.supabase` and the admin check already exist in this closure.)

### 4. `public/css/admin-dashboard.css` — live pill + dot

```css
.pill--live {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #dcfce7;
  color: #166534;
}
.live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #16a34a;
  animation: livePulse 1.6s ease-in-out infinite;
}
@keyframes livePulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.5); }
  50% { box-shadow: 0 0 0 5px rgba(22, 163, 74, 0); }
}
body.dashboard.dark-mode .pill--live { background: rgba(34, 197, 94, 0.16); color: #4ade80; }
```

## Edge cases

- **Multiple tabs, one user**: presence key = user id → single entry, multiple metas; counting `Object.keys(state)` handles it.
- **Realtime outage**: `CHANNEL_ERROR`/`TIMED_OUT` callback passes `null` → card shows "— / Realtime unavailable" (mirrors admin.js's graceful teachers-channel degradation).
- **Unknown presence ids** (deleted accounts, lookup fetch failure): counted under "other" / total still correct; hint falls back gracefully.
- **Signed-out pages** (login, landing, forgot/reset password): `getSession()` returns null → tracker no-ops, no console noise.
- **Lookup staleness**: profile map is fetched once per admin page load; role changes mid-session are rare and self-correct on reload.
- **Admin counts themselves**: expected — their own page tracks presence too.

## Out of scope

- `admin_analytics_overview` RPC and the `/api/admin-analytics?resource=overview` endpoint stay in the backend/migration (harmless, kept for future use) — only the frontend fetch is removed.
- No names/roles are broadcast in the presence payload (privacy: anon key holders can read the channel).
- No changes to any HTML page other than admin-dashboard.html.

## Validation

1. `node --check public/supabase-config.js` and `node --check public/js/admin-analytics.js`.
2. Grep `admin-analytics.js` for `attemptsCount|uniqueStudentsHint|attemptsDeltaHint|renderOverview|'overview'` → expect zero hits (except none).
3. Browser (local dev, `npm run dev` + Live Server):
   - Sign in as admin → Overview shows Online Users ≥ 1 (yourself) with "1 admin", Live dot pulsing.
   - Open student dashboard in an incognito window as a student → count increments live without refresh; close the tab → count decrements within seconds.
   - Multiple tabs of the same student → still counted once.
   - login/landing pages: no console errors from the presence tracker.
   - Dark mode: live pill/dot legible.
4. Regression: teacher queue, charts, approval funnel, and range selector still render (overview fetch removal doesn't break other cards).
