#!/usr/bin/env node
/*
  Test sign-in via Supabase Auth REST endpoint.
  Usage:
    node test_signin.js user@example.edu password123

  This script sends a POST to /auth/v1/token with grant_type=password and prints the response.
  It uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env (service key works for this test).
*/

const dotenv = require('dotenv');
const path = require('path');
const fetch = require('node-fetch');

dotenv.config();
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY) in .env');
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length < 2) {
  console.error('Usage: node test_signin.js user@example.edu password');
  process.exit(1);
}

const email = args[0];
const password = args[1];

(async () => {
  try {
    const url = SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/token';
    const payload = {
      grant_type: 'password',
      email,
      password
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'apikey': SUPABASE_KEY
      },
      body: JSON.stringify(payload)
    });

    const text = await res.text();
    console.log('Status:', res.status);
    try { console.log('Body:', JSON.parse(text)); } catch (e) { console.log('Body:', text); }
  } catch (err) {
    console.error('Error:', err.message || err);
  }
})();
