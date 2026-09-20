/* Temporary harness: proves public/js/admin-analytics.js can never leave the
   presence card on an unreplaced skeleton. supabase-js v2's auth.getSession()
   takes the exclusive auth-storage web lock with NO acquire timeout
   (navigatorLock only arms its abort timer when the timeout is > 0, and
   getSession() passes -1), so a tab holding that lock — a refresh stuck on a
   stalled request, a background tab hung on a throttled fetch — makes the await
   pend for the life of the page. The old module then never reached its presence
   wiring and never logged anything: the KPI kept its `.skeleton` and the roster
   kept "Connecting…" forever. Every startup step is now raced against a deadline
   and reported on the card and in the console.
   Run: node scripts/tmp-admin-presence-stall-check.cjs [optional/target.js]
   (default target: public/js/admin-analytics.js) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const target = process.argv.slice(2).filter(arg => arg.indexOf('--') !== 0)[0] || 'public/js/admin-analytics.js';
const PROOF_MODE = process.argv.slice(2).indexOf('--no-deadline') !== -1;
let SRC = fs.readFileSync(path.join(__dirname, '..', target), 'utf8');

// Proof mode (`--no-deadline`) neutralises the per-step deadline, which is what
// the pre-fix code effectively had: an auth lock keeps getSession() pending for
// the life of the page. The stall scenarios must then fail — that is what proves
// these checks really test the fix instead of passing vacuously.
if (PROOF_MODE) {
  const before = SRC;
  SRC = SRC.replace('}, STARTUP_TIMEOUT_MS);', '}, 2147483647);');
  if (SRC === before) throw new Error('proof mode: the deadline was not neutralised');
}

let failures = 0;
function check(label, ok, detail) {
  if (!ok) failures++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (detail === undefined ? '' : '  [' + detail + ']'));
}
async function flush(turns = 8) {
  for (let i = 0; i < turns; i++) await new Promise(resolve => setImmediate(resolve));
}

function makeStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: i => Array.from(map.keys())[i] || null,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: k => { map.delete(k); },
    clear: () => map.clear()
  };
}

function makeClock() {
  let now = 0, seq = 0, timers = [];
  return {
    setTimeout(fn, ms) { const t = { id: ++seq, fn, at: now + (ms || 0), every: null }; timers.push(t); return t.id; },
    clearTimeout(id) { timers = timers.filter(t => t.id !== id); },
    setInterval(fn, ms) { const t = { id: ++seq, fn, at: now + (ms || 0), every: ms || 1000 }; timers.push(t); return t.id; },
    clearInterval(id) { timers = timers.filter(t => t.id !== id); },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        const due = timers.filter(t => t.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;
        now = Math.max(now, due.at);
        if (due.every) due.at = due.at + due.every;
        else timers = timers.filter(t => t !== due);
        due.fn();
      }
      now = target;
    }
  };
}

function makeElement(id, opts = {}) {
  const classes = new Set(opts.classes || []);
  const children = opts.children || {};
  const el = {
    id,
    _html: opts.innerHTML || '',
    _text: opts.textContent || '',
    value: opts.value || '',
    dataset: {},
    _classes: classes,
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      contains: c => classes.has(c),
      toggle: (c, force) => {
        const on = force === undefined ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      }
    },
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {},
    querySelector: sel => children[sel] || null,
    querySelectorAll: () => []
  };
  // Like the DOM, the two content APIs replace each other: writing textContent
  // drops child markup and writing innerHTML drops the text.
  Object.defineProperty(el, 'innerHTML', {
    configurable: true,
    get: () => el._html,
    set: value => { el._html = value === null || value === undefined ? '' : String(value); el._text = ''; }
  });
  Object.defineProperty(el, 'textContent', {
    configurable: true,
    get: () => el._text,
    set: value => { el._text = value === null || value === undefined ? '' : String(value); el._html = ''; }
  });
  return el;
}

// Stands in for the throwaway <div> escapeHtml() builds: its innerHTML is the
// escaped textContent, so dynamic text survives escaping exactly like the browser.
function makeEscapeDiv() {
  const el = makeElement('div');
  let text = '';
  Object.defineProperty(el, 'textContent', {
    get: () => text,
    set: value => { text = value === null || value === undefined ? '' : String(value); }
  });
  Object.defineProperty(el, 'innerHTML', {
    get: () => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    set: () => {}
  });
  return el;
}

function makeDom() {
  const ids = {
    onlineCount: makeElement('onlineCount', {
      children: { '.skeleton-value': makeElement('span', { textContent: '0' }) }
    }),
    onlineHint: makeElement('onlineHint', { innerHTML: '<i class="fas fa-users"></i> Signed-in users' }),
    activeUsersList: makeElement('activeUsersList', {
      innerHTML: '<div class="queue-item queue-loading">Connecting…</div>'
    }),
    activeUsersTotal: makeElement('activeUsersTotal', { textContent: 'Connecting…' }),
    activeUsersLive: makeElement('activeUsersLive', {
      classes: ['pill', 'pill--live'],
      innerHTML: '<span class="live-dot" aria-hidden="true"></span>Live'
    }),
    activeUsersRoleFilter: makeElement('activeUsersRoleFilter', { value: 'all' })
  };
  const listeners = {};
  return {
    ids,
    listeners,
    body: makeElement('body'),
    documentElement: makeElement('html'),
    readyState: 'complete',
    visibilityState: 'visible',
    cookie: '',
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    createElement: () => makeEscapeDiv(),
    getElementById: id => ids[id] || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    fireDomReady() { (listeners.DOMContentLoaded || []).forEach(fn => fn()); }
  };
}

// ── Fakes ────────────────────────────────────────────────────────────────────
const PROFILE_ROWS = [{
  id: 'admin-1', firstname: 'Ada', lastname: 'Admin', role: 'admin',
  profilePhotoUrl: '', profilePhotoDataUrl: ''
}];
const ONLINE_PAYLOAD = { 'admin-1': [{ online_at: '2026-09-16T00:00:00.000Z' }] };

function makePageClient(options = {}) {
  const state = {
    getSessionCalls: 0,
    sessionStalls: options.sessionStalls || 0,
    profileCalls: 0,
    profileStalls: options.profileStalls || 0
  };
  const builder = {
    select: () => builder,
    eq: () => builder,
    single() {
      state.profileCalls++;
      if (options.profilePending) return new Promise(() => {}); // wedged connection
      if (state.profileStalls > 0) { state.profileStalls--; return new Promise(() => {}); }
      if (options.profileError) return Promise.resolve({ data: null, error: { message: options.profileError } });
      return Promise.resolve({ data: options.profile || { role: 'admin', account_status: 'active' }, error: null });
    },
    // loadProfileLookup() awaits the builder itself, without .single().
    then(resolve, reject) {
      return Promise.resolve({ data: options.rows || PROFILE_ROWS, error: null }).then(resolve, reject);
    }
  };
  return {
    state,
    auth: {
      getSession() {
        state.getSessionCalls++;
        if (options.sessionPending) return new Promise(() => {}); // the held auth lock
        if (options.sessionError) return Promise.reject(new Error(options.sessionError));
        if (state.sessionStalls > 0) { state.sessionStalls--; return new Promise(() => {}); }
        return Promise.resolve({
          data: { session: options.noSession ? null : { user: { id: 'admin-1' }, access_token: 'test-token' } }
        });
      }
    },
    from: () => builder
  };
}

function makeTracker() {
  const tracker = {
    listeners: [],
    started: 0,
    rejoined: 0,
    statusValue: 'connecting',
    stateValue: null,
    onChange(cb) { tracker.listeners.push(cb); },
    start() { tracker.started++; },
    rejoin() { tracker.rejoined++; },
    status() { return tracker.statusValue; },
    state() { return tracker.stateValue; },
    debug() { return { status: tracker.statusValue, hasChannel: false, participants: 0 }; },
    emit(state) { tracker.listeners.forEach(cb => cb(state)); }
  };
  return tracker;
}

function loadPage(options = {}) {
  const client = makePageClient(options);
  const dom = makeDom();
  const clock = makeClock();
  const warns = [];
  const tracker = options.noTracker ? null : makeTracker();
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.document = dom;
  sandbox.location = { hostname: 'localhost', port: '5500', replace() {}, assign() {} };
  sandbox.navigator = { onLine: true, userAgent: 'harness' };
  sandbox.console = {
    log() {}, info() {}, debug() {},
    warn: m => warns.push(String(m)),
    error: m => warns.push('ERROR ' + String(m))
  };
  sandbox.localStorage = makeStorage();
  sandbox.sessionStorage = makeStorage();
  sandbox.setTimeout = clock.setTimeout;
  sandbox.clearTimeout = clock.clearTimeout;
  sandbox.setInterval = clock.setInterval;
  sandbox.clearInterval = clock.clearInterval;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};
  sandbox.MutationObserver = function () { this.observe = () => {}; this.disconnect = () => {}; };
  sandbox.URLSearchParams = URLSearchParams;
  sandbox.Intl = Intl;
  sandbox.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ data: null }) });
  sandbox.getComputedStyle = () => ({ getPropertyValue: () => '' });
  if (!options.noClient) sandbox.window.supabase = client;
  if (tracker) sandbox.window.AssemblyLabPresence = tracker;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: target });
  return { dom, clock, warns, tracker, client, sandbox };
}

// The two placeholders the bug left on screen: the KPI value (CSS hides
// `.skeleton` under `.loaded`) and the roster's "Connecting…" line.
const kpiResolved = t => t.dom.ids.onlineCount._classes.has('loaded');
const kpiValue = t => t.dom.ids.onlineCount.querySelector('.skeleton-value').textContent;
const rosterHtml = t => t.dom.ids.activeUsersList.innerHTML;
const rosterTotal = t => t.dom.ids.activeUsersTotal.textContent;
// The badge is written through innerHTML on the live path and through
// textContent on the failure path, so read whichever was written last.
const badgeHtml = t => t.dom.ids.activeUsersLive.innerHTML || t.dom.ids.activeUsersLive.textContent;
const stalls = t => t.warns.filter(w => w.indexOf('has not answered') !== -1);
const stepFailures = t => t.warns.filter(w => w.indexOf(' failed (') !== -1);
const abandons = t => t.warns.filter(w => w.indexOf('online roster disabled') !== -1);
const unhandled = t => t.warns.filter(w => w.indexOf('ERROR') === 0);

// ─ Scenarios ────────────────────────────────────────────────────────────────
(async function main() {
  // 1. Healthy start: the deadlines must not change normal behaviour.
  {
    const t = loadPage();
    t.dom.fireDomReady();
    await flush();
    check('healthy: one session read, one admin-profile read',
      t.client.state.getSessionCalls === 1 && t.client.state.profileCalls === 1,
      'session=' + t.client.state.getSessionCalls + ' profile=' + t.client.state.profileCalls);
    check('healthy: the shared feed is started once', t.tracker.started === 1, 'started=' + t.tracker.started);
    check('healthy: no warnings at all', t.warns.length === 0, t.warns.join(' | '));
    check('healthy: the KPI keeps its skeleton until the first sync', !kpiResolved(t));

    t.tracker.statusValue = 'SUBSCRIBED';
    t.tracker.stateValue = ONLINE_PAYLOAD;
    t.tracker.emit(ONLINE_PAYLOAD);
    await flush();
    check('healthy: KPI shows the synced count', kpiValue(t) === '1', kpiValue(t));
    check('healthy: hint counts the role', t.dom.ids.onlineHint.innerHTML.indexOf('1 admin') !== -1,
      t.dom.ids.onlineHint.innerHTML);
    check('healthy: roster renders the participant',
      rosterHtml(t).indexOf('Ada Admin') !== -1 && rosterTotal(t) === '1 online',
      rosterTotal(t) + ' | ' + rosterHtml(t).slice(0, 60));
    check('healthy: badge stays Live', badgeHtml(t).indexOf('Live') !== -1, badgeHtml(t));
  }

  // 2. The screenshot: auth.getSession() never answers because another tab holds
  //    the auth lock. The old module never reached its presence wiring and never
  //    logged anything — the skeleton simply stayed.
  {
    const t = loadPage({ sessionPending: true });
    t.dom.fireDomReady();
    await flush();
    check('hung session: nothing is claimed before the deadline',
      t.warns.length === 0 && !kpiResolved(t), 'warns=' + t.warns.length);

    t.clock.advance(8000);
    await flush();
    check('hung session: the first stall is reported', stalls(t).length === 1, t.warns.join(' | '));
    check('hung session: it names the held auth lock', /auth lock/.test(stalls(t)[0] || ''), stalls(t)[0]);
    check('hung session: it points at AssemblyLabPresence.debug()',
      /AssemblyLabPresence\.debug\(\)/.test(stalls(t)[0] || ''));
    check('hung session: the KPI skeleton is replaced at once',
      kpiResolved(t) && kpiValue(t) === '…', kpiValue(t));
    check('hung session: the roster says what it is waiting for',
      /Still starting — the signed-in session read/.test(rosterHtml(t)), rosterHtml(t).slice(0, 80));

    t.clock.advance(8000);
    await flush();
    t.clock.advance(8000);
    await flush();
    check('hung session: retried before giving up', t.client.state.getSessionCalls === 3,
      'calls=' + t.client.state.getSessionCalls);
    check('hung session: every attempt is reported', stalls(t).length === 3, 'stalls=' + stalls(t).length);
    check('hung session: it ends instead of hanging forever', abandons(t).length === 1, abandons(t).join(' | '));
    check('hung session: the reason is actionable',
      /could not be read/.test(abandons(t)[0] || '') && /close other AssemblyLab tabs/.test(abandons(t)[0] || ''),
      abandons(t)[0]);
    check('hung session: the KPI shows no fake number', kpiValue(t) === '—', kpiValue(t));
    check('hung session: the roster explains the failure',
      /could not start/.test(rosterHtml(t)), rosterHtml(t).slice(0, 90));
    check('hung session: the badge stops claiming Live', badgeHtml(t) === 'Offline', badgeHtml(t));
    check('hung session: the roster stays behind the admin check', t.tracker.started === 0,
      'started=' + t.tracker.started);
    check('hung session: nothing escapes unhandled', unhandled(t).length === 0, unhandled(t).join(' | '));
  }

  // 3. The lock frees up: a late answer still brings the feed up and the stall
  //    text is replaced by real data — a stall is not a terminal state.
  {
    const t = loadPage({ sessionStalls: 2, profileStalls: 1 });
    t.dom.fireDomReady();
    await flush();
    t.clock.advance(8000);
    await flush();
    t.clock.advance(8000);
    await flush();
    check('late session: two stalls reported, then the read lands', stalls(t).length === 2,
      'stalls=' + stalls(t).length);
    check('late session: the session was retried, not abandoned', t.client.state.getSessionCalls === 3,
      'calls=' + t.client.state.getSessionCalls);
    check('late session: no terminal failure', abandons(t).length === 0, abandons(t).join(' | '));

    t.clock.advance(8000);
    await flush();
    check('late profile: its stall is reported too', stalls(t).length === 3, 'stalls=' + stalls(t).length);
    check('late profile: the admin check was retried', t.client.state.profileCalls === 2,
      'profile=' + t.client.state.profileCalls);
    check('late profile: the feed is wired once both reads land', t.tracker.started === 1,
      'started=' + t.tracker.started);

    t.tracker.statusValue = 'SUBSCRIBED';
    t.tracker.stateValue = ONLINE_PAYLOAD;
    t.tracker.emit(ONLINE_PAYLOAD);
    await flush();
    check('late profile: the stall text is replaced by the real count', kpiValue(t) === '1', kpiValue(t));
    check('late profile: the roster renders the participant',
      rosterHtml(t).indexOf('Ada Admin') !== -1, rosterHtml(t).slice(0, 90));
    check('late profile: the badge is Live again', badgeHtml(t).indexOf('Live') !== -1, badgeHtml(t));
    check('late profile: no terminal failure after recovery', abandons(t).length === 0, abandons(t).join(' | '));
  }

  // 4. The admin-profile lookup stalls (a wedged PostgREST connection).
  {
    const t = loadPage({ profilePending: true });
    t.dom.fireDomReady();
    await flush();
    check('hung profile: the session read went straight through', t.client.state.getSessionCalls === 1,
      'calls=' + t.client.state.getSessionCalls);
    t.clock.advance(8000);
    await flush();
    check('hung profile: the stall names the profile lookup',
      /the admin profile lookup has not answered/.test(stalls(t)[0] || ''), stalls(t)[0]);
    check('hung profile: the KPI skeleton is replaced at once',
      kpiResolved(t) && kpiValue(t) === '…', kpiValue(t));

    t.clock.advance(8000);
    await flush();
    t.clock.advance(8000);
    await flush();
    check('hung profile: retried before giving up', t.client.state.profileCalls === 3,
      'calls=' + t.client.state.profileCalls);
    check('hung profile: the terminal reason is the profile read',
      /admin profile lookup could not be read/.test(abandons(t)[0] || ''), abandons(t)[0]);
    check('hung profile: the card resolves instead of showing a skeleton',
      kpiValue(t) === '—' && badgeHtml(t) === 'Offline', kpiValue(t) + ' / ' + badgeHtml(t));
    check('hung profile: the feed is never wired without the admin check', t.tracker.started === 0,
      'started=' + t.tracker.started);
  }

  // 5. A rejecting session read (a newer client's LockAcquireTimeoutError, a
  //    storage failure) is reported per attempt instead of escaping as an
  //    unhandled rejection with no card state.
  {
    const t = loadPage({ sessionError: 'LockAcquireTimeoutError: timed out waiting for lock' });
    t.dom.fireDomReady();
    await flush();
    check('rejecting session: every attempt is tried', t.client.state.getSessionCalls === 3,
      'calls=' + t.client.state.getSessionCalls);
    check('rejecting session: the client error is quoted', stepFailures(t).length === 3
      && /LockAcquireTimeoutError/.test(stepFailures(t)[0] || ''), stepFailures(t)[0]);
    check('rejecting session: a failure is not reported as a stall', stalls(t).length === 0);
    check('rejecting session: the terminal message offers a reload',
      /reload the page to try again/.test(abandons(t)[0] || ''), abandons(t)[0]);
    check('rejecting session: no unhandled rejection escaped', unhandled(t).length === 0, unhandled(t).join(' | '));
    check('rejecting session: the card resolves, it is not left blank', kpiValue(t) === '—', kpiValue(t));
  }

  // 6. The bail-outs that used to leave the KPI placeholder behind forever.
  {
    const t = loadPage({ noSession: true });
    t.dom.fireDomReady();
    await flush();
    check('no session: it says so', /no signed-in session/.test(abandons(t)[0] || ''), abandons(t)[0]);
    check('no session: the KPI skeleton is replaced too', kpiResolved(t) && kpiValue(t) === '—', kpiValue(t));
    check('no session: the roster and badge resolve', badgeHtml(t) === 'Offline'
      && /unavailable/.test(rosterHtml(t)), rosterHtml(t).slice(0, 70));
    check('no session: the feed is never wired', t.tracker.started === 0, 'started=' + t.tracker.started);
  }

  // 7. A PostgREST error object (not a rejection) is quoted, instead of being
  //    misreported as "this account is not an active admin".
  {
    const t = loadPage({ profileError: 'permission denied for table user_profiles' });
    t.dom.fireDomReady();
    await flush();
    check('profile error: the database message is quoted',
      /permission denied for table user_profiles/.test(abandons(t)[0] || ''), abandons(t)[0]);
    check('profile error: the account role is not blamed', !/not an active admin/.test(abandons(t)[0] || ''));
    check('profile error: the card resolves', kpiValue(t) === '—' && badgeHtml(t) === 'Offline');
  }

  // 7b. The authorization gate itself is unchanged.
  {
    const t = loadPage({ profile: { role: 'student', account_status: 'active' } });
    t.dom.fireDomReady();
    await flush();
    check('non-admin: refused with the role reason', /not an active admin/.test(abandons(t)[0] || ''), abandons(t)[0]);
    check('non-admin: the feed is never wired', t.tracker.started === 0, 'started=' + t.tracker.started);
    check('non-admin: the card resolves', kpiValue(t) === '—');
  }
  {
    const t = loadPage({ profile: { role: 'admin', account_status: 'suspended' } });
    t.dom.fireDomReady();
    await flush();
    check('suspended admin: refused', /not an active admin/.test(abandons(t)[0] || ''), abandons(t)[0]);
  }

  // 8. No tracker at all (the config script never loaded) is still honest.
  {
    const t = loadPage({ noTracker: true });
    t.dom.fireDomReady();
    await flush();
    check('no tracker: the KPI resolves instead of showing a skeleton', kpiValue(t) === '—', kpiValue(t));
    check('no tracker: the roster says unavailable', /unavailable/.test(rosterHtml(t)), rosterHtml(t).slice(0, 70));
    check('no tracker: the badge is Offline', badgeHtml(t) === 'Offline', badgeHtml(t));
  }

  // 9. The tracker already gave up before this page attached: the one-shot
  //    failure report is missed, so the poll has to converge.
  {
    const t = loadPage();
    t.dom.fireDomReady();
    await flush();
    t.tracker.statusValue = 'unavailable';
    await flush();
    check('late attach: no false failure while the feed is connecting',
      abandons(t).length === 0 && !kpiResolved(t), kpiValue(t));
    t.clock.advance(15000);
    await flush();
    check('late attach: the 15s poll converges on the failure', kpiValue(t) === '—', kpiValue(t));
    check('late attach: the roster reports the failure', /unavailable/.test(rosterHtml(t)), rosterHtml(t).slice(0, 70));
    check('late attach: the badge goes Offline', badgeHtml(t) === 'Offline', badgeHtml(t));
  }

  // 10. Convergence while the page stays open: the poll picks up later syncs,
  //     and an empty snapshot after a sync asks the tracker to re-join.
  {
    const t = loadPage();
    t.dom.fireDomReady();
    await flush();
    t.tracker.statusValue = 'SUBSCRIBED';
    t.tracker.stateValue = ONLINE_PAYLOAD;
    t.tracker.emit(ONLINE_PAYLOAD);
    await flush();
    check('sync: renders the count', kpiValue(t) === '1', kpiValue(t));

    t.tracker.stateValue = {}; // channel is up but the snapshot is stale/empty
    t.clock.advance(12000);
    await flush();
    check('self-heal: an empty snapshot after a sync re-joins the channel', t.tracker.rejoined === 1,
      'rejoined=' + t.tracker.rejoined);
    check('self-heal: it says why', t.warns.some(w => w.indexOf('re-joining the shared channel') !== -1),
      t.warns.join(' | '));

    t.tracker.stateValue = { 'admin-1': [{}], 'guest-9': [{}] };
    t.clock.advance(15000);
    await flush();
    check('poll: a later sync converges without needing an event', kpiValue(t) === '2', kpiValue(t));
    check('poll: the roster counts both participants', rosterTotal(t) === '2 online',
      rosterTotal(t) + ' | ' + rosterHtml(t).slice(0, 50));
  }

  // 11. The client never appears: the bounded wait still ends in an answer.
  {
    const t = loadPage({ noClient: true });
    t.dom.fireDomReady();
    await flush();
    check('no client: it keeps waiting at first', t.warns.length === 0, t.warns.join(' | '));
    for (let i = 0; i < 60; i++) { t.clock.advance(100); await flush(2); }
    check('no client: it gives up within the bounded wait',
      /Supabase client never loaded/.test(abandons(t)[0] || ''), abandons(t)[0]);
    check('no client: the KPI skeleton is replaced', kpiResolved(t) && kpiValue(t) === '—', kpiValue(t));
  }

  console.log(failures === 0 ? '\nALL CHECKS PASSED' : '\n' + failures + ' CHECK(S) FAILED');
  process.exit(failures === 0 ? 0 : 1);
})();
