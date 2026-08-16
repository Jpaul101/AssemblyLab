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
  window.SUPABASE_CONFIG = {
    url: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY,
    apiBase: ''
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

  if (!createSupabaseClient()) {
    // Retry once the document is ready in case of slow CDN resolution.
    document.addEventListener('DOMContentLoaded', createSupabaseClient);
  }
})();
