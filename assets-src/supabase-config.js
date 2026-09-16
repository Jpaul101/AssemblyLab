// public/supabase-config.js
// Single source of truth for the browser-side Supabase client and API base.
// Load order on every page:
//   1. <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.29.0/dist/umd/supabase.min.js"></script>
//   2. <script src="supabase-config.js"></script>
// This creates window.supabase synchronously so any later page script can use it.

(function () {
  var SUPABASE_URL = 'https://vrjzqlqhvaphzbbtwlsw.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZyanpxbHFodmFwaHpiYnR3bHN3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxMDk1NDksImV4cCI6MjA5NzY4NTU0OX0.B_XlitzoiOm1gQYGHVK2d0CC68UvjtN-RjvVLS1CAsI';

  // Base URL of the optional Express backend (backend/server.js).
  // Local dev on Live Server (e.g. 127.0.0.1:5500) routes API calls to the
  // Express backend on port 3000; production (Vercel) and Express-served
  // pages stay same-origin.
  var apiBase = '';
  if ((location.hostname === '127.0.0.1' || location.hostname === 'localhost') && location.port !== '3000') {
    apiBase = 'http://localhost:3000';
  }

  window.SUPABASE_CONFIG = {
    url: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY,
    apiBase: apiBase
  };

  function createSupabaseClient() {
    // The UMD build exposes the library itself as the global `supabase`
    // ({ createClient, ... }), so a real client is detected by .from().
    if (window.supabase && typeof window.supabase.from === 'function') return window.supabase;
    if (typeof supabase === 'undefined' || !supabase.createClient) {
      console.error('Supabase CDN script failed to load; check your internet connection.');
      return null;
    }
    window.supabase = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return window.supabase;
  }

  var authState = {
    signingOut: false,
    suppressSignOutRedirect: false,
    watching: false
  };

  function forceClearSupabaseStorage() {
    // Supabase stores the session under sb-<ref>-auth-token (and variations).
    // When the server returns 403 on /auth/v1/logout, supabase-js does NOT
    // clear this key, leaving the client thinking it is still signed in.
    // We wipe it manually so the user is never trapped.
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('sb-') === 0 && key.indexOf('-auth-token') !== -1) {
          localStorage.removeItem(key);
        }
      }
    } catch (e) { /* ignore */ }
    try {
      for (var j = sessionStorage.length - 1; j >= 0; j--) {
        var sKey = sessionStorage.key(j) || '';
        if (sKey.indexOf('sb-') === 0 && sKey.indexOf('-auth-token') !== -1) {
          sessionStorage.removeItem(sKey);
        }
      }
    } catch (e2) { /* ignore */ }
  }

  function clearAuthCaches() {
    try {
      localStorage.removeItem('userRole');
      localStorage.removeItem('selectedLoginRole');
      localStorage.removeItem('assemblyLabActiveWorkspace');

      for (var i = localStorage.length - 1; i >= 0; i--) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('dashboardProfileCache_') === 0 || key.indexOf('cachedSharedSidebar') === 0) {
          localStorage.removeItem(key);
        }
      }
      forceClearSupabaseStorage();
    } catch (error) {
      console.warn('Unable to clear local authentication caches:', error);
    }

    try {
      sessionStorage.removeItem('cachedRole');
      forceClearSupabaseStorage();
    } catch (error) {
      console.warn('Unable to clear session authentication caches:', error);
    }
  }

  async function getSession() {
    var client = createSupabaseClient();
    if (!client) throw new Error('Supabase authentication is unavailable.');

    var result = await client.auth.getSession();
    if (result.error) throw result.error;
    return result.data.session || null;
  }

  // Guest mode: anonymous sign-in plus the matching guest profile row.
  // Called from js/guest.js as AssemblyLabAuth.continueAsGuest({...}).
  async function continueAsGuest(options) {
    var settings = options || {};
    var client = createSupabaseClient();
    if (!client) throw new Error('Supabase authentication is unavailable.');

    var signInOptions = settings.captchaToken
      ? { options: { captchaToken: String(settings.captchaToken) } }
      : undefined;

    var result = await client.auth.signInAnonymously(signInOptions);
    if (result.error) throw result.error;
    if (!result.data || !result.data.user) throw new Error('Anonymous sign-in failed.');

    // Without the profile row the session exists but no page can resolve the
    // account, so a failure here is fatal for guest mode.
    try {
      var profileResult = await client.rpc('create_guest_profile');
      if (profileResult.error) throw profileResult.error;
    } catch (error) {
      try { await client.auth.signOut({ scope: 'local' }); } catch (e) { /* ignore */ }
      forceClearSupabaseStorage();
      var detail = (error && error.message) || 'guest profile could not be created.';
      throw new Error('Guest mode is unavailable right now (' + detail + ')');
    }

    try {
      localStorage.setItem('userRole', 'guest');
      localStorage.setItem('assemblyLabActiveWorkspace', 'student');
      try { sessionStorage.setItem('al_guest_welcome_pending', '1'); } catch (e) { /* ignore */ }
    } catch (error) {
      console.warn('Unable to cache the guest role locally:', error);
    }

    if (settings.redirectTo) window.location.replace(settings.redirectTo);
    return result.data.user;
  }

  function delay(milliseconds) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, milliseconds);
    });
  }

  async function waitForSessionToClear(client) {
    // Supabase may briefly return the previous in-memory session while its
    // SIGNED_OUT notification and storage update are settling.
    for (var attempt = 0; attempt < 4; attempt++) {
      var result = await client.auth.getSession();
      if (result.error) throw result.error;
      if (!result.data.session) return true;
      await delay(75 * (attempt + 1));
    }
    return false;
  }

  async function signOut(options) {
    var settings = options || {};
    var client = createSupabaseClient();
    if (!client) throw new Error('Supabase authentication is unavailable.');

    var completed = false;
    authState.signingOut = true;
    authState.suppressSignOutRedirect = Boolean(settings.redirectTo);
    try {
      var result = await client.auth.signOut();
      if (result.error) {
        // 403 on both ?scope=global and ?scope=local is common when the JWT
        // is already invalid/expired. Do not trap the user — force local clear.
        console.warn('Global Supabase sign out failed; clearing the local session instead:', result.error);
        try {
          var localResult = await client.auth.signOut({ scope: 'local' });
          if (localResult.error) {
            console.warn('Local sign out also returned error, forcing storage wipe:', localResult.error);
          }
        } catch (e) {
          console.warn('Local sign out threw, forcing storage wipe:', e);
        }
        // Even if local also 403, the JS client may not have cleared sb-* keys.
        forceClearSupabaseStorage();
      }

      var sessionCleared = false;
      try {
        sessionCleared = await waitForSessionToClear(client);
      } catch (e) {
        console.warn('waitForSessionToClear threw, forcing storage wipe:', e);
      }
      if (!sessionCleared) {
        console.warn('Session still present after signOut; forcing local wipe and retry.');
        try { await client.auth.signOut({ scope: 'local' }); } catch (e2) {}
        forceClearSupabaseStorage();
        try {
          sessionCleared = await waitForSessionToClear(client);
        } catch (e3) {}
        if (!sessionCleared) {
          console.warn('Supabase session still reported, but storage was force-cleared — proceeding to redirect.');
          forceClearSupabaseStorage();
        }
      }

      clearAuthCaches();
      forceClearSupabaseStorage();
      completed = true;
    } finally {
      authState.signingOut = false;
      if (!completed || !settings.redirectTo) authState.suppressSignOutRedirect = false;
    }

    if (settings.redirectTo) {
      var target = settings.redirectTo;
      // "/" is correct on Vercel (outputDirectory=public) but 404 on Live Server
      // (serves from repo root, landing is at /public/index.html). Normalize so
      // logout always lands on the marketing page regardless of environment.
      if (target === '/' || target === '/index.html') {
        var path = window.location.pathname || '';
        var isLocal = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
        if (isLocal) {
          target = path.indexOf('/public/') !== -1 ? 'index.html' : 'public/index.html';
        } else {
          // Production: "/" already serves public/index.html via Vercel, but
          // "index.html" is explicit and works from any /public/* page.
          target = path.indexOf('/public/') !== -1 ? 'index.html' : '/';
        }
      }
      window.location.replace(target);
    }
  }

  function watchForSignOut(redirectTo) {
    var client = createSupabaseClient();
    if (!client || authState.watching) return;

    authState.watching = true;
    client.auth.onAuthStateChange(function (event) {
      if (event !== 'SIGNED_OUT') return;
      clearAuthCaches();
      if (authState.signingOut || authState.suppressSignOutRedirect) return;
      window.location.replace(redirectTo || 'login.html');
    });
  }

  window.AssemblyLabAuth = {
    clearAuthCaches: clearAuthCaches,
    continueAsGuest: continueAsGuest,
    getSession: getSession,
    signOut: signOut,
    watchForSignOut: watchForSignOut
  };

  // ─── Online-user presence ──────────────────────────────────────────
  // Every authenticated page joins a shared presence channel so the admin
  // dashboard can show who is currently online. The presence key is the
  // user id (multiple tabs of one user count once), and the tracked
  // payload is intentionally minimal (user_id + online_at only) because
  // anyone with the public anon key can join this channel and read the
  // presence state. Names/roles are resolved by the admin page instead.
  var presence = { channel: null, listeners: [], starting: false, attempts: 0, status: 'connecting', detail: null };
  var PRESENCE_MAX_ATTEMPTS = 10;
  // A channel that reports CHANNEL_ERROR/TIMED_OUT is re-joined by realtime-js
  // on its own, so it is only treated as stuck once it is still not back after
  // this long. A CLOSED channel is never re-joined and is rebuilt immediately.
  var PRESENCE_STUCK_MS = 15000;
  // auth.getSession() can block for good while another tab holds the Supabase
  // auth lock. Without a watchdog the tracker would sit on 'connecting' for the
  // life of the page — no channel, no error, nothing to react to.
  var PRESENCE_SESSION_TIMEOUT_MS = 8000;
  // A socket that is down is waited on rather than churned, but realtime-js
  // gives up reconnecting once its own budget runs out, so the wait is bounded:
  // past this the channel is rebuilt anyway (subscribe() reconnects the socket).
  var PRESENCE_SOCKET_WAIT_MS = 30000;
  // After the retry budget is spent the feed is reported unavailable. A slow
  // probe keeps looking for a way back (network returns, auth lock frees up) so
  // recovery never requires a page reload.
  var PRESENCE_REVIVAL_MS = 60000;
  var presenceRevivalTimer = null;

  function notifyPresenceListeners(state) {
    presence.listeners.forEach(function (cb) {
      try { cb(state); } catch (error) { /* listener errors must not break sync */ }
    });
  }

  function cancelPresenceRevival() {
    if (presenceRevivalTimer !== null) {
      window.clearTimeout(presenceRevivalTimer);
      presenceRevivalTimer = null;
    }
  }

  // The feed is unavailable, but that is not necessarily forever: a freed auth
  // lock, a returning network or a restarted socket should all bring presence
  // back without the user reloading the page.
  function schedulePresenceRevival() {
    if (presenceRevivalTimer !== null || presence.channel) return;
    presenceRevivalTimer = window.setTimeout(function () {
      presenceRevivalTimer = null;
      if (presence.channel) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        schedulePresenceRevival(); // still offline — keep waiting, quietly
        return;
      }
      presence.attempts = PRESENCE_MAX_ATTEMPTS - 1; // one slow probe, not a retry storm
      startPresence();
    }, PRESENCE_REVIVAL_MS);
  }

  function schedulePresenceRetry() {
    if (presence.channel) return;
    if (presence.attempts >= PRESENCE_MAX_ATTEMPTS) {
      // Out of retries: report it once so pages stop waiting on a join that is
      // not going to happen (offline, blocked websockets, no session at all).
      if (presence.status !== 'unavailable') {
        presence.status = 'unavailable';
        notifyPresenceListeners(null);
      }
      schedulePresenceRevival();
      return;
    }
    presence.attempts += 1;
    window.setTimeout(startPresence, 1000);
  }

  // A CLOSED channel is gone for good: realtime-js clears its re-join timer and
  // drops it from the socket's channel list, and nothing brings it back (the
  // socket's open handler only flushes its send buffer). CHANNEL_ERROR and
  // TIMED_OUT are different — the library re-joins those itself. Dropping the
  // dead handle here is what lets a page rebuild its channel and recover
  // instead of staying invisible for the rest of its life.
  function releasePresenceChannel(channel, status) {
    if (presence.channel !== channel) return; // a newer channel owns presence now
    presence.channel = null;
    presence.starting = false;
    presence.status = status || 'unavailable';
    presence.detail = 'channel ' + (status || 'unavailable');
    notifyPresenceListeners(null);
    var client = createSupabaseClient();
    if (client && typeof client.removeChannel === 'function') {
      try { client.removeChannel(channel); } catch (error) { /* best effort */ }
    }
    schedulePresenceRetry();
  }

  function joinPresenceChannel(client, userId) {
    var channel = client.channel('online-users', {
      config: { presence: { key: userId } }
    });
    presence.channel = channel;
    presence.status = 'connecting';
    presence.detail = null;

    var stuckTimer = null;
    function clearStuckTimer() {
      if (stuckTimer !== null) {
        window.clearTimeout(stuckTimer);
        stuckTimer = null;
      }
    }
    // Supervise a failed channel: if it has not re-joined on its own by now,
    // rebuild it. While the socket itself is down the failure is a transport
    // problem and realtime-js re-joins every channel on reconnect, so wait for
    // the socket instead of churning through channels — but only for a bounded
    // while, because realtime-js stops reconnecting once its own budget runs
    // out. Past that, a fresh channel is the only way back: subscribe() calls
    // socket.connect() itself, which restarts the transport.
    function watchForStuckChannel(status, waitedMs) {
      clearStuckTimer();
      stuckTimer = window.setTimeout(function () {
        stuckTimer = null;
        var realtime = client.realtime;
        var connected = !realtime || typeof realtime.isConnected !== 'function' || realtime.isConnected();
        var waited = waitedMs || 0;
        if (!connected && waited < PRESENCE_SOCKET_WAIT_MS) {
          watchForStuckChannel(status, waited + PRESENCE_STUCK_MS);
          return;
        }
        releasePresenceChannel(channel, status);
      }, PRESENCE_STUCK_MS);
    }

    channel.on('presence', { event: 'sync' }, function () {
      if (presence.channel !== channel) return; // stale channel
      presence.status = 'SUBSCRIBED';
      notifyPresenceListeners(channel.presenceState());
    });

    channel.subscribe(function (status) {
      if (presence.channel !== channel) return; // stale channel
      if (status === 'SUBSCRIBED') {
        clearStuckTimer();
        presence.status = 'SUBSCRIBED';
        presence.detail = null;
        presence.attempts = 0; // healthy join — restore the full retry budget
        // Track every time we (re)join so a reconnect re-announces this tab.
        channel.track({ user_id: userId, online_at: new Date().toISOString() })
          .catch(function (error) {
            console.warn('Presence track failed:', (error && error.message) || error);
          });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        presence.status = status;
        presence.detail = 'channel ' + status;
        notifyPresenceListeners(null);
        watchForStuckChannel(status);
      } else if (status === 'CLOSED') {
        releasePresenceChannel(channel, status);
      }
    });
  }

  function startPresence() {
    if (presence.channel || presence.starting) return;

    var client = createSupabaseClient();
    if (!client) {
      // The CDN client may still be initializing; retry briefly before
      // giving up so presence tracking survives a slow script load.
      schedulePresenceRetry();
      return;
    }

    presence.starting = true;
    var settled = false;
    var watchdog = window.setTimeout(function () {
      watchdog = null;
      if (settled) return;
      // A hung session lookup is invisible otherwise: no channel is created, so
      // no subscribe callback ever fires and the status would stay 'connecting'
      // forever. Treat it as a failed attempt and try again.
      settled = true;
      presence.starting = false;
      presence.detail = 'session lookup stalled';
      console.warn('Presence session lookup stalled; retrying.');
      schedulePresenceRetry();
    }, PRESENCE_SESSION_TIMEOUT_MS);

    function clearWatchdog() {
      if (watchdog !== null) {
        window.clearTimeout(watchdog);
        watchdog = null;
      }
    }

    getSession().then(function (session) {
      clearWatchdog();
      if (settled) return; // the watchdog already retried this attempt
      settled = true;
      presence.starting = false;
      if (presence.channel) return;
      if (!session || !session.user) {
        // The session may not be restored yet on the very first paint. Retry
        // instead of giving up, otherwise this tab never appears online.
        schedulePresenceRetry();
        return;
      }
      cancelPresenceRevival();
      joinPresenceChannel(client, session.user.id);
    }).catch(function (error) {
      clearWatchdog();
      if (settled) return;
      settled = true;
      presence.starting = false;
      presence.detail = (error && error.message) || 'join failed';
      console.warn('Presence join failed:', presence.detail);
      schedulePresenceRetry();
    });
  }

  window.AssemblyLabPresence = {
    start: function () {
      presence.attempts = 0;
      cancelPresenceRevival();
      startPresence();
    },
    // Tear the channel down and join again. Used when a channel is technically
    // subscribed but reports no participants (a stale socket that never got a
    // sync) so the tab re-announces itself instead of staying invisible.
    rejoin: function () {
      var client = createSupabaseClient();
      var previous = presence.channel;
      presence.channel = null;
      presence.starting = false;
      presence.attempts = 0;
      presence.status = 'connecting';
      presence.detail = null;
      cancelPresenceRevival();
      if (previous) {
        try {
          if (client && typeof client.removeChannel === 'function') client.removeChannel(previous);
          else if (typeof previous.unsubscribe === 'function') previous.unsubscribe();
        } catch (error) { /* best effort */ }
      }
      startPresence();
    },
    onChange: function (callback) {
      if (typeof callback === 'function') presence.listeners.push(callback);
    },
    state: function () {
      return presence.channel ? presence.channel.presenceState() : null;
    },
    // Last status of the shared channel: 'connecting' until the first subscribe
    // callback, then SUBSCRIBED / CLOSED / CHANNEL_ERROR / TIMED_OUT, and
    // 'unavailable' once the retries are exhausted. Pages use it to explain an
    // unavailable feed instead of guessing.
    status: function () {
      return presence.status;
    },
    // One-line diagnosis for a feed that will not sync: run
    // `AssemblyLabPresence.debug()` in the console. Reads the existing client
    // only, so it never creates one as a side effect.
    debug: function () {
      var client = window.supabase;
      var socketConnected = null;
      try {
        var realtime = client && client.realtime;
        if (realtime && typeof realtime.isConnected === 'function') socketConnected = realtime.isConnected();
      } catch (error) { /* best effort */ }
      var state = (presence.channel && presence.channel.presenceState()) || {};
      return {
        status: presence.status,
        detail: presence.detail,
        hasChannel: !!presence.channel,
        attempts: presence.attempts,
        socketConnected: socketConnected,
        participants: Object.keys(state).length
      };
    }
  };

  // A returning connection is a strong hint that the join can succeed again, so
  // probe immediately instead of waiting out the slow revival timer. A live
  // channel is left alone: realtime-js re-joins it on its own.
  function revivePresence() {
    if (presence.channel) return;
    cancelPresenceRevival();
    presence.attempts = 0;
    startPresence();
  }
  if (window.addEventListener) window.addEventListener('online', revivePresence);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startPresence);
  } else {
    startPresence();
  }

  if (!createSupabaseClient()) {
    // Retry once the document is ready in case of slow CDN resolution.
    document.addEventListener('DOMContentLoaded', createSupabaseClient);
  }
})();
