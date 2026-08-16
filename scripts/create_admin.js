#!/usr/bin/env node
// create_admin.js
// Usage: node create_admin.js <email> <password> [firstname] [lastname]
// Example: node create_admin.js admin@example.com SecurePass123! Admin User

const dotenv = require('dotenv');
dotenv.config();
dotenv.config({ path: require('path').join(__dirname, '..', '.env') });
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your .env file');
  process.exit(1);
}

const email = process.argv[2];
const password = process.argv[3];
const firstname = process.argv[4] || '';
const lastname = process.argv[5] || '';

if (!email || !password) {
  console.error('Usage: node create_admin.js <email> <password> [firstname] [lastname]');
  console.error('Example: node create_admin.js admin@example.com SecurePass123! Admin User');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

async function createAdmin() {
  try {
    // Create Supabase Auth user
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email: email.toLowerCase().trim(),
      password: password,
      email_confirm: true
    });

    if (authError) {
      if (authError.message?.includes('already exists')) {
        console.error('Error: A user with this email already exists.');
        console.log('If the user already exists, you can manually update their role in the Supabase dashboard:');
        console.log('1. Go to Authentication > Users');
        console.log('2. Find the user and get their user ID');
        console.log('3. Go to Table Editor > user_profiles');
        console.log('4. Update the role column to "admin"');
        process.exit(1);
      }
      throw authError;
    }

    const userId = authData?.user?.id || authData?.id;
    console.log('Created auth user with ID:', userId);

    // Create user profile with admin role
    const profile = {
      id: userId,
      email: email.toLowerCase().trim(),
      firstname: firstname,
      lastname: lastname,
      role: 'admin',
      approved: true,
      created_at: new Date().toISOString()
    };

    const { error: profileError } = await supabase
      .from('user_profiles')
      .insert(profile);

    if (profileError) {
      console.error('Failed to create profile, cleaning up auth user...');
      await supabase.auth.admin.deleteUser(userId);
      throw profileError;
    }

    console.log('Successfully created admin account!');
    console.log('Email:', email);
    console.log('Password:', password);
    console.log('Role: admin');
    console.log('');
    console.log('You can now login to the admin dashboard at: admin-dashboard.html');
  } catch (err) {
    console.error('Error creating admin:', err.message || err);
    process.exit(1);
  }
}

createAdmin();