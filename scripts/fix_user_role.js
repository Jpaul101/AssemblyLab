#!/usr/bin/env node
/*
  Fix user role and profile in the database.

  Usage:
    node fix_user_role.js teacher@example.edu --role professor --approved true --firstname John --lastname Smith

  This script:
  1. Finds the user by email
  2. Updates their role in the user_profiles table
  3. Sets their approved status
  4. Optionally updates firstname/lastname

  Requirements:
    - .env with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
*/

const path = require('path');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env');
  console.error('Current working directory:', process.cwd());
  console.error('Attempted .env path:', path.join(__dirname, '..', '.env'));
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const args = process.argv.slice(2);
if (args.length < 1) {
  console.error('Usage: node fix_user_role.js user@example.edu --role <professor|student|admin> [--approved <true|false>] [--firstname FirstName] [--lastname LastName]');
  process.exit(1);
}

const email = String(args[0]).toLowerCase().trim();
const roleArgIndex = args.findIndex(a => a === '--role');
const approvedArgIndex = args.findIndex(a => a === '--approved');
const firstnameArgIndex = args.findIndex(a => a === '--firstname');
const lastnameArgIndex = args.findIndex(a => a === '--lastname');

if (roleArgIndex === -1) {
  console.error('Error: --role argument is required');
  process.exit(1);
}

const newRole = (args[roleArgIndex + 1] || '').toLowerCase();
const approvedValue = approvedArgIndex !== -1 ? args[approvedArgIndex + 1] === 'true' : undefined;
const firstnameValue = firstnameArgIndex !== -1 ? args[firstnameArgIndex + 1] || '' : undefined;
const lastnameValue = lastnameArgIndex !== -1 ? args[lastnameArgIndex + 1] || '' : undefined;

if (!['student', 'professor', 'admin', 'teacher'].includes(newRole)) {
  console.error('Error: role must be one of: student, professor, admin, teacher');
  process.exit(1);
}

(async function main() {
  try {
    console.log('[fix_user_role] Looking up user for email:', email);

    // Find user via admin listUsers with pagination
    let allUsers = [];
    let page = 1;
    let perPage = 100;

    while (true) {
      const usersResp = await supabase.auth.admin.listUsers({ page, perPage });
      if (usersResp.error) throw usersResp.error;

      allUsers = allUsers.concat(usersResp.data.users || []);

      if ((usersResp.data.users || []).length < perPage) {
        break;
      }
      page++;
    }

    const userMatch = allUsers.find(u => (u.email || '').toLowerCase() === email);

    if (!userMatch) {
      console.error('[fix_user_role] Could not find auth user for email:', email);
      console.log('[fix_user_role] Available users:', allUsers.map(u => u.email).join(', '));
      return;
    }

    const userId = userMatch.id;
    console.log('[fix_user_role] Found user id:', userId);

    // Check current profile
    const { data: existingProfile, error: profileErr } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (profileErr && profileErr.code !== 'PGRST116') {
      console.error('[fix_user_role] Error checking profile:', profileErr.message || profileErr);
      return;
    }

    console.log('[fix_user_role] Current profile:', existingProfile);

    // Build update data
    const updateData = { role: newRole };
    if (approvedValue !== undefined) {
      updateData.approved = approvedValue;
    }
    if (firstnameValue !== undefined) {
      updateData.firstname = firstnameValue;
    }
    if (lastnameValue !== undefined) {
      updateData.lastname = lastnameValue;
    }

    const { data: updatedProfile, error: updateErr } = await supabase
      .from('user_profiles')
      .update(updateData)
      .eq('id', userId)
      .select()
      .single();

    if (updateErr) {
      console.error('[fix_user_role] Update failed:', updateErr.message || updateErr);
      return;
    }

    console.log('[fix_user_role] Profile updated successfully:');
    console.log(updatedProfile);

    // Clear localStorage cache for this user
    console.log('\n[fix_user_role] IMPORTANT: The user must LOG OUT and LOG BACK IN for changes to take effect.');
    console.log('[fix_user_role] Tip: Have the user clear their browser localStorage for "userRole" and dashboardProfileCache entries.');

  } catch (err) {
    console.error('[fix_user_role] Unexpected error:', err.message || err);
  }
})();