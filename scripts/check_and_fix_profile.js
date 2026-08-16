#!/usr/bin/env node
/*
  Check and optionally fix missing user_profiles entries for imported users.

  Usage:
    node check_and_fix_profile.js student1@example.edu       # dry-run
    node check_and_fix_profile.js student1@example.edu --commit

  Requirements:
    - .env with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
    - scripts/import_results.csv present (created by import script)
*/

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const args = process.argv.slice(2);
if (!args[0]) {
  console.error('Usage: node check_and_fix_profile.js user@example.edu [--commit]');
  process.exit(1);
}

const email = String(args[0]).toLowerCase().trim();
const commit = args.includes('--commit');

function readImportResults() {
  const csvPath = path.join(__dirname, 'import_results.csv');
  if (!fs.existsSync(csvPath)) return [];
  const raw = fs.readFileSync(csvPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const header = lines.shift().split(',').map(h => h.replace(/^"|"$/g, ''));
  return lines.map(line => {
    // naive CSV parse for our simple file
    const parts = line.match(/("[^"]*"|[^,]+)/g).map(s => s.replace(/^"|"$/g, ''));
    const obj = {};
    header.forEach((h, i) => obj[h] = parts[i] || '');
    return obj;
  });
}

(async function main(){
  try {
    console.log('[check_and_fix_profile] Looking up user for email:', email);

    // Try to find user id in import_results.csv
    const results = readImportResults();
    const found = results.find(r => (r.email || '').toLowerCase() === email);
    let userId = found ? found.user_id : null;

    if (!userId) {
      console.log('[check_and_fix_profile] No entry found in import_results.csv for this email. Trying auth list...');
      // attempt to find user via admin listUsers (may require pagination)
      const usersResp = await supabase.auth.admin.listUsers();
      if (usersResp.error) throw usersResp.error;
      const userMatch = (usersResp.data || []).find(u => (u.email || '').toLowerCase() === email);
      if (userMatch) userId = userMatch.id;
    }

    if (!userId) {
      console.error('[check_and_fix_profile] Could not find auth user id for this email. Stop.');
      return;
    }

    console.log('[check_and_fix_profile] Found user id:', userId);

    // Check user_profiles row
    const { data: profile, error: profileErr } = await supabase.from('user_profiles').select('*').eq('id', userId).single();
    if (profileErr && profileErr.code !== 'PGRST116') {
      // PGRST116 = 404 no rows? different codes vary; we'll just log
      // If it's a not found, data will be null and no error in some clients
    }

    if (profile) {
      console.log('[check_and_fix_profile] user_profiles row exists:');
      console.log(profile);
      return;
    }

    console.log('[check_and_fix_profile] user_profiles row NOT FOUND for id:', userId);

    // Get basic user info from auth
    const { data: authUser, error: authErr } = await supabase.auth.admin.getUserById(userId);
    if (authErr) {
      console.error('[check_and_fix_profile] Could not fetch auth user:', authErr.message || authErr);
      return;
    }

    const newProfile = {
      id: userId,
      email: authUser.email || email,
      firstname: '',
      lastname: '',
      role: 'student',
      approved: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    console.log('[check_and_fix_profile] Prepared profile to insert (dry-run):');
    console.log(newProfile);

    if (commit) {
      console.log('[check_and_fix_profile] Inserting profile into user_profiles...');
      const { error: insertErr } = await supabase.from('user_profiles').insert([newProfile]);
      if (insertErr) {
        console.error('[check_and_fix_profile] Insert failed:', insertErr.message || insertErr);
        return;
      }
      console.log('[check_and_fix_profile] Insert successful.');
    } else {
      console.log('[check_and_fix_profile] Run with --commit to insert the profile.');
    }

    return;
  } catch (err) {
    console.error('[check_and_fix_profile] Unexpected error:', err.message || err);
    return;
  }
})();
