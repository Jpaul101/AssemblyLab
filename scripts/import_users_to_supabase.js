#!/usr/bin/env node
// import_users_to_supabase.js
// Usage: add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to a .env file,
// then run: node import_users_to_supabase.js path/to/users.csv
// CSV columns: email,firstname,lastname,program,section,year_level,student_id

const dotenv = require('dotenv');
const path = require('path');

// Load environment from current dir, then from repo root if present
dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '.env') });
const fs = require('fs');
const { parse } = require('csv-parse/sync');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your environment (.env)');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const csvPath = process.argv[2];
if (!csvPath) {
  console.error('Usage: node import_users_to_supabase.js path/to/users.csv');
  process.exit(1);
}

const raw = fs.readFileSync(csvPath, 'utf8');
const records = parse(raw, { columns: true, skip_empty_lines: true, trim: true });

(async () => {
  const results = [];

  for (const row of records) {
    const email = (row.email || '').toLowerCase().trim();
    if (!email) {
      console.warn('Skipping row without email:', row);
      continue;
    }
    const firstname = row.firstname || row.first_name || '';
    const lastname = row.lastname || row.last_name || '';
    const program = row.program || null;
    const section = row.section || null;
    const year_level = row.year_level ? parseInt(row.year_level, 10) : null;
    const student_id = row.student_id || row.studentid || null;

    const tempPassword = crypto.randomBytes(8).toString('hex');

    try {
      // create Supabase Auth user (admin)
      const { data: createData, error: createErr } = await supabase.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true
      });
      if (createErr) throw createErr;

      // Supabase returns different shapes; try to find user id
      const userId = (createData && (createData.user?.id || createData.id)) || null;

      // insert profile
      const profile = {
        id: userId,
        email,
        firstname,
        lastname,
        program,
        section,
        year_level,
        student_id,
        role: 'student',
        approved: true
      };

      const { error: insertErr } = await supabase.from('user_profiles').insert([profile]);
      if (insertErr) throw insertErr;

      console.log('Created', email, 'id=', userId, 'tempPass=', tempPassword);
      results.push({ email, userId, tempPassword, status: 'ok' });
    } catch (err) {
      console.error('Error creating', email, err.message || err);
      results.push({ email, error: err.message || String(err) });
    }
  }

  // write results
  const outPath = path.join(process.cwd(), 'import_results.csv');
  const header = 'email,user_id,temp_password,status,error\n';
  const lines = results.map(r => [r.email || '', r.userId || '', r.tempPassword || '', r.status || '', r.error || ''].map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
  fs.writeFileSync(outPath, header + lines, 'utf8');
  console.log('Done. Results written to', outPath);
})();