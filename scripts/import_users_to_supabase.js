#!/usr/bin/env node
// import_users_to_supabase.js
// Usage: add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to a .env file,
// then run: node import_users_to_supabase.js path/to/users.csv
// CSV columns: email,firstname,lastname,program,section,year_level,birthday,student_id
// Birthday format: YYYY-MM-DD (ISO) or MM-DD-YYYY (US) - both are accepted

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

// Helper function to convert MM-DD-YYYY (US format) to YYYY-MM-DD (ISO format)
// Also validates that the date is a real date
function normalizeDate(dateStr) {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  
  // Try to parse as MM-DD-YYYY (US format with leading zeros like 08-15-2005)
  // or M-D-YYYY (US format without leading zeros like 8-15-2005)
  const usFormatMatch = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (usFormatMatch) {
    const [, month, day, year] = usFormatMatch;
    const isoDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    // Validate the date is real
    const date = new Date(isoDate);
    if (!isNaN(date.getTime()) && date.getFullYear() == year && date.getMonth() + 1 == parseInt(month) && date.getDate() == parseInt(day)) {
      return isoDate;
    }
    throw new Error(`Invalid date: ${dateStr}`);
  }
  
  // Already in YYYY-MM-DD format - validate it
  const isoFormatMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoFormatMatch) {
    const date = new Date(trimmed);
    if (!isNaN(date.getTime())) {
      return trimmed;
    }
    throw new Error(`Invalid date: ${dateStr}`);
  }
  
  // Return as-is if we can't parse it (let database handle validation)
  return trimmed;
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
    const birthday = normalizeDate(row.birthday); // Accepts YYYY-MM-DD or MM-DD-YYYY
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
        birthday,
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