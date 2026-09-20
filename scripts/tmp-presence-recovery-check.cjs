/* Temporary harness: proves the presence-channel recovery logic in
   assets-src/supabase-config.js (twin-channel fix + CLOSED / stuck rebuild).
   Run: node scripts/tmp-presence-recovery-check.cjs */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const target = process.argv[2] || 'assets-src/supabase-config.js';
const SRC = fs.readFileSync(path.join(__dirname, '..', target), 'utf8');

let failures = 0;
function check(label, ok, detail) {
  if (!ok) failures++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (detail === undefined ? '' : '  [' + detail + ']'));
}
const flush = () => new Promise(resolve => setImmediate(resolve));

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
    setTimeout(fn, ms) { const t = { id: ++seq, fn, at: now + (ms || 0) }; timers.push(t); return t.id; },
    clearTimeout(id) { timers = timers.filter(t => t.id !== id); },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        const due = timers.filter(t => t.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;
        timers = timers.filter(t => t !== due);
        now = Math.max(now, due.at);
        due.fn();
      }
      now = target;
    }
  };
}

function makeClient(sessionUser) {
  const client = {
    removed: [],
    getSessionCalls: 0,
    sessionUser,
    realtime: { connected: true, isConnected() { return this.connected; } },
    from() { return client; },
    auth: {
      getSession() {
        client.getSessionCalls++;
        if (client.sessionUser === 'HANG') return new Promise(() => {}); // never settles
        return Promise.resolve(client.sessionUser
          ? { data: { session: { user: { id: client.sessionUser } } } }
          : { data: { session: null } });
      }
    },
    channels: [],
    channel(topic, params) {
      const ch = {
        topic, params, state: 'closed', tracked: [], snapshot: null, subscribeCb: null, syncCb: null,
        on(type, filter, cb) { ch.syncCb = cb; return ch; },
        subscribe(cb) { ch.subscribeCb = cb; ch.state = 'joining'; return ch; },
        track(payload) { ch.tracked.push(payload); return Promise.resolve('ok'); },
        presenceState() { return ch.snapshot; },
        unsubscribe() { ch.state = 'closed'; return Promise.resolve('ok'); },
        // stand in for realtime-js internals
        status(s) { if (ch.subscribeCb) ch.subscribeCb(s); },
        sync(snapshot) { ch.snapshot = snapshot; ch.state = 'joined'; if (ch.syncCb) ch.syncCb(); }
      };
      client.channels.push(ch);
      return ch;
    },
    removeChannel(ch) { client.removed.push(ch); ch.state = 'closed'; return Promise.resolve('ok'); }
  };
  return client;
}

function loadTracker(sessionUser) {
  const client = makeClient(sessionUser);
  const clock = makeClock();
  const events = [];
  const warns = [];
  const listeners = {};
  const noop = () => {};
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.location = { hostname: 'localhost', port: '3000', replace: noop, assign: noop };
  sandbox.document = { readyState: 'complete', visibilityState: 'visible', cookie: '', addEventListener: noop, removeEventListener: noop };
  sandbox.navigator = { onLine: true, userAgent: 'harness' };
  sandbox.console = { log: noop, info: noop, warn: msg => warns.push(String(msg)), error: noop };
  sandbox.localStorage = makeStorage();
  sandbox.sessionStorage = makeStorage();
  sandbox.setTimeout = clock.setTimeout;
  sandbox.clearTimeout = clock.clearTimeout;
  sandbox.setInterval = () => 0;
  sandbox.clearInterval = noop;
  sandbox.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
  sandbox.removeEventListener = noop;
  sandbox.window.supabase = client;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'supabase-config.js' });
  const presence = sandbox.window.AssemblyLabPresence;
  presence.onChange(state => events.push({ state, status: presence.status() }));
  const fire = type => (listeners[type] || []).forEach(fn => fn());
  return { presence, client, clock, events, warns, listeners, fire, sandbox };
}
(async function main() {
  // 1. CLOSED — exactly what _leaveOpenTopic() did to the tracker's channel.
  {
    const t = loadTracker('admin-1');
    await flush();
    check('load: joins one presence channel', t.client.channels.length === 1, 'channels=' + t.client.channels.length);
    const ch1 = t.client.channels[0];
    ch1.status('SUBSCRIBED');
    await flush();
    check('subscribed: announces this tab', ch1.tracked.length === 1 && ch1.tracked[0].user_id === 'admin-1');
    check('subscribed: exposes SUBSCRIBED', t.presence.status() === 'SUBSCRIBED', t.presence.status());
    ch1.sync({ 'admin-1': [{ user_id: 'admin-1' }] });
    check('sync: delivers state', t.events.some(e => e.state && e.state['admin-1']));

    ch1.status('CLOSED');
    const closedEvent = t.events[t.events.length - 1];
    check('closed: reports unavailable', closedEvent.state === null && closedEvent.status === 'CLOSED', closedEvent.status);
    check('closed: drops the dead handle', t.presence.state() === null);
    check('closed: removes the channel from the client', t.client.removed.length === 1);
    await flush();
    t.clock.advance(1000);
    await flush();
    check('closed: rebuilds a channel', t.client.channels.length === 2, 'channels=' + t.client.channels.length);
    const ch2 = t.client.channels[1];
    ch2.status('SUBSCRIBED');
    await flush();
    ch2.sync({ 'admin-1': [{}], 'guest-9': [{}] });
    check('closed: recovered without a reload', t.presence.state() !== null && Object.keys(t.presence.state()).length === 2);
    check('closed: roster event after recovery', t.events[t.events.length - 1].state !== null);
  }

  // 2. CHANNEL_ERROR with a healthy socket that never rejoins -> rebuild.
  {
    const t = loadTracker('admin-1');
    await flush();
    const ch1 = t.client.channels[0];
    ch1.status('SUBSCRIBED');
    await flush();
    ch1.status('CHANNEL_ERROR');
    check('channel_error: reports unavailable', t.events[t.events.length - 1].state === null);
    t.clock.advance(14000);
    await flush();
    check('channel_error: no rebuild during the grace period', t.client.channels.length === 1, 'channels=' + t.client.channels.length);
    t.clock.advance(2000);
    await flush();
    check('channel_error: rebuilds once the socket is up and it stays stuck', t.client.channels.length === 2, 'channels=' + t.client.channels.length);
  }

  // 3. Socket down -> wait for realtime-js to reconnect, but not forever.
  {
    const t = loadTracker('admin-1');
    await flush();
    const ch1 = t.client.channels[0];
    ch1.status('SUBSCRIBED');
    await flush();
    t.client.realtime.connected = false;
    ch1.status('CHANNEL_ERROR');
    check('socket down: reports unavailable', t.events[t.events.length - 1].state === null);
    t.clock.advance(40000);
    await flush();
    check('socket down: no churn while realtime-js may still reconnect', t.client.channels.length === 1, 'channels=' + t.client.channels.length);
    t.client.realtime.connected = true;
    ch1.status('SUBSCRIBED');
    await flush();
    check('socket back: re-announces this tab', ch1.tracked.length === 2, 'tracks=' + ch1.tracked.length);
    t.clock.advance(40000);
    await flush();
    check('socket back: clears the stuck watch', t.client.channels.length === 1, 'channels=' + t.client.channels.length);
  }

  // 3b. Socket never comes back -> rebuild past the wait cap, so a socket that
  //     realtime-js gave up on cannot leave this tab offline forever.
  {
    const t = loadTracker('admin-1');
    await flush();
    const ch1 = t.client.channels[0];
    ch1.status('SUBSCRIBED');
    await flush();
    t.client.realtime.connected = false;
    ch1.status('CHANNEL_ERROR');
    t.clock.advance(31000);
    await flush();
    check('socket gone: still waiting at 31s', t.client.channels.length === 1, 'channels=' + t.client.channels.length);
    t.clock.advance(15000);
    await flush();
    check('socket gone: rebuilds past the wait cap', t.client.channels.length === 2, 'channels=' + t.client.channels.length);
  }

  // 4. No session at all -> give up with one honest "unavailable" report.
  {
    const t = loadTracker(null);
    await flush();
    for (let i = 0; i < 12; i++) { t.clock.advance(1000); await flush(); }
    const nulls = t.events.filter(e => e.state === null);
    check('no session: gives up after the retry budget', nulls.length === 1, 'nulls=' + nulls.length);
    check('no session: exposes unavailable', t.presence.status() === 'unavailable', t.presence.status());
    t.clock.advance(600000);
    await flush();
    check('no session: never nags again (one report only)',
      t.client.channels.length === 0 && t.events.filter(e => e.state === null).length === 1);
  }

  // 5. A session lookup that never settles must not freeze the tracker on
  //    'connecting' with no channel and nothing in the console.
  {
    const t = loadTracker('HANG');
    await flush();
    check('stalled session: no channel yet', t.client.channels.length === 0, 'channels=' + t.client.channels.length);
    t.clock.advance(7000);
    await flush();
    check('stalled session: still connecting before the watchdog', t.presence.status() === 'connecting', t.presence.status());
    t.clock.advance(2000);
    await flush();
    check('stalled session: watchdog warns', t.warns.some(w => /stalled/i.test(w)), t.warns.join(' | '));
    check('stalled session: exposes the reason', t.presence.debug().detail === 'session lookup stalled', t.presence.debug().detail);
    t.clock.advance(1500);
    await flush();
    check('stalled session: probes again', t.client.getSessionCalls >= 2, 'calls=' + t.client.getSessionCalls);
    for (let i = 0; i < 200; i++) { t.clock.advance(1000); await flush(); }
    check('stalled session: ends unavailable, not connecting', t.presence.status() === 'unavailable', t.presence.status());
    check('stalled session: reports the failure once', t.events.filter(e => e.state === null).length === 1,
      'nulls=' + t.events.filter(e => e.state === null).length);
  }

  // 6. Recovery without a reload: a returning connection probes at once.
  {
    const t = loadTracker(null);
    await flush();
    for (let i = 0; i < 12; i++) { t.clock.advance(1000); await flush(); }
    check('online event: unavailable first', t.presence.status() === 'unavailable', t.presence.status());
    t.client.sessionUser = 'admin-1'; // the session comes back / the tab signs in
    t.fire('online');
    await flush();
    check('online event: probes immediately', t.client.channels.length === 1, 'channels=' + t.client.channels.length);
    const ch = t.client.channels[0];
    ch.status('SUBSCRIBED');
    await flush();
    check('online event: recovers the feed', t.presence.status() === 'SUBSCRIBED', t.presence.status());
    check('online event: announces this tab', ch.tracked.length === 1, 'tracks=' + ch.tracked.length);
    ch.sync({ 'admin-1': [{}] });
    check('online event: reports state again', !!(t.events[t.events.length - 1].state || {})['admin-1']);
  }

  // 6b. No network event to lean on -> the slow probe still finds a way back.
  {
    const t = loadTracker(null);
    await flush();
    for (let i = 0; i < 12; i++) { t.clock.advance(1000); await flush(); }
    const callsBefore = t.client.getSessionCalls;
    t.client.sessionUser = 'admin-1';
    t.clock.advance(61000);
    await flush();
    check('revival: probes by itself after a minute', t.client.getSessionCalls > callsBefore, 'calls=' + t.client.getSessionCalls);
    check('revival: joins once a session exists', t.client.channels.length === 1, 'channels=' + t.client.channels.length);
  }

  // 6c. Offline revival stays quiet instead of hammering the network.
  {
    const t = loadTracker(null);
    await flush();
    for (let i = 0; i < 12; i++) { t.clock.advance(1000); await flush(); }
    const callsBefore = t.client.getSessionCalls;
    t.sandbox.navigator.onLine = false;
    t.clock.advance(61000);
    await flush();
    check('revival while offline: no probe', t.client.getSessionCalls === callsBefore, 'calls=' + t.client.getSessionCalls);
    t.sandbox.navigator.onLine = true;
    t.clock.advance(61000);
    await flush();
    check('revival after coming back online: probes', t.client.getSessionCalls > callsBefore, 'calls=' + t.client.getSessionCalls);
  }

  // 7. debug() is the one-line diagnosis for a stuck feed.
  {
    const t = loadTracker('admin-1');
    await flush();
    const ch = t.client.channels[0];
    ch.status('SUBSCRIBED');
    await flush();
    ch.sync({ 'admin-1': [{}] });
    const d = t.presence.debug();
    check('debug: reports status, channel, socket and participants',
      d.status === 'SUBSCRIBED' && d.hasChannel === true && d.socketConnected === true && d.participants === 1,
      JSON.stringify(d));
  }

  console.log(failures === 0 ? '\nALL CHECKS PASSED' : '\n' + failures + ' CHECK(S) FAILED');
  process.exit(failures === 0 ? 0 : 1);
})();