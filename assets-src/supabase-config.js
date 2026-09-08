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
  var presence = { channel: null, listeners: [], started: false };

  function notifyPresenceListeners(state) {
    presence.listeners.forEach(function (cb) {
      try { cb(state); } catch (error) { /* listener errors must not break sync */ }
    });
  }

  function startPresence(attempt) {
    if (presence.started) return;

    var client = createSupabaseClient();
    if (!client) {
      // The CDN client may still be initializing; retry briefly before
      // giving up so presence tracking survives a slow script load.
      if ((attempt || 0) < 5) {
        window.setTimeout(function () { startPresence((attempt || 0) + 1); }, 500);
      }
      return;
    }
    presence.started = true;

    getSession().then(function (session) {
      if (!session) return; // signed-out pages simply don't track

      var channel = client.channel('online-users', {
        config: { presence: { key: session.user.id } }
      });
      presence.channel = channel;

      channel.on('presence', { event: 'sync' }, function () {
        notifyPresenceListeners(channel.presenceState());
      });

      channel.subscribe(function (status) {
        if (status === 'SUBSCRIBED') {
          channel.track({ user_id: session.user.id, online_at: new Date().toISOString() });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          notifyPresenceListeners(null);
        }
      });
    }).catch(function () {
      // Auth unavailable — presence tracking is skipped silently.
    });
  }

  window.AssemblyLabPresence = {
    start: function () { startPresence(0); },
    onChange: function (callback) {
      if (typeof callback === 'function') presence.listeners.push(callback);
    },
    state: function () {
      return presence.channel ? presence.channel.presenceState() : null;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { startPresence(0); });
  } else {
    startPresence(0);
  }

  if (!createSupabaseClient()) {
    // Retry once the document is ready in case of slow CDN resolution.
    document.addEventListener('DOMContentLoaded', createSupabaseClient);
  }
})();
