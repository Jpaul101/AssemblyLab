// public/supabase-config.js
// Browser-side Supabase client configuration
// Uses the ANON (public) key for client-side auth

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.29.0/+esm';

const SUPABASE_URL = 'https://YOUR_SUPABASE_URL.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';

// Initialize Supabase client
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Export for use in other scripts
window.supabase = supabase;
