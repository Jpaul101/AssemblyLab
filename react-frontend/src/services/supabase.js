import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://vrjzqlqhvaphzbbtwlsw.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZyanpxbHFodmFwaHpiYnR3bHN3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxMDk1NDksImV4cCI6MjA5NzY4NTU0OX0.B_XlitzoiOm1gQYGHVK2d0CC68UvjtN-RjvVLS1CAsI';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export default supabase;