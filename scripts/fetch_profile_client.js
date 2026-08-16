#!/usr/bin/env node
const dotenv = require('dotenv');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://vrjzqlqhvaphzbbtwlsw.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZyanpxbHFodmFwaHpiYnR3bHN3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxMDk1NDksImV4cCI6MjA5NzY4NTU0OX0.B_XlitzoiOm1gQYGHVK2d0CC68UvjtN-RjvVLS1CAsI';

const args = process.argv.slice(2);
if (args.length < 1) {
  console.error('Usage: node fetch_profile_client.js <user_id>');
  process.exit(1);
}

const userId = args[0];

(async () => {
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { data, error } = await supabase.from('user_profiles').select('*').eq('id', userId).single();
  if (error) {
    console.error('Select error:', error);
  } else {
    console.log('Profile:', data);
  }
})();
