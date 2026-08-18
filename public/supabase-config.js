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

  function clearAuthCaches() {
    try {
      localStorage.removeItem('userRole');
      localStorage.removeItem('selectedLoginRole');

      for (var i = localStorage.length - 1; i >= 0; i--) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('dashboardProfileCache_') === 0 || key.indexOf('cachedSharedSidebar') === 0) {
          localStorage.removeItem(key);
        }
      }
    } catch (error) {
      console.warn('Unable to clear local authentication caches:', error);
    }

    try {
      sessionStorage.removeItem('cachedRole');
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
        // A network failure can prevent global token revocation. Still end
        // this browser's session so the user is not trapped in the app.
        console.warn('Global Supabase sign out failed; clearing the local session instead:', result.error);
        var localResult = await client.auth.signOut({ scope: 'local' });
        if (localResult.error) throw result.error;
      }

      var sessionCleared = await waitForSessionToClear(client);
      if (!sessionCleared) {
        var fallbackResult = await client.auth.signOut({ scope: 'local' });
        if (fallbackResult.error) throw fallbackResult.error;

        sessionCleared = await waitForSessionToClear(client);
        if (!sessionCleared) throw new Error('Supabase did not clear the local session.');
      }

      clearAuthCaches();
      completed = true;
    } finally {
      authState.signingOut = false;
      if (!completed || !settings.redirectTo) authState.suppressSignOutRedirect = false;
    }

    if (settings.redirectTo) {
      window.location.replace(settings.redirectTo);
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

  if (!createSupabaseClient()) {
    // Retry once the document is ready in case of slow CDN resolution.
    document.addEventListener('DOMContentLoaded', createSupabaseClient);
  }
})();
