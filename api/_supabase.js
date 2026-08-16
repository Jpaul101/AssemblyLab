// Shared helper module for Vercel serverless functions
// Provides: Supabase client, CORS handling, admin auth, date normalization

const { createClient } = require("@supabase/supabase-js");

// ─── Supabase client ─────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

let supabase = null;
if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
}

// ─── CORS ────────────────────────────────────────────────────────
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function setCorsHeaders(res) {
  Object.entries(corsHeaders).forEach(([k, v]) => res.setHeader(k, v));
}

function handleOptions(req, res) {
  if (req.method === "OPTIONS") {
    setCorsHeaders(res);
    res.statusCode = 200;
    res.end();
    return true; // indicates preflight was handled
  }
  return false;
}

// ─── JSON response helper ────────────────────────────────────────
function sendJson(res, statusCode, data) {
  setCorsHeaders(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data));
}

// ─── Date normalizer (ported from backend/server.js) ─────────────
function normalizeDate(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // YYYY-DD-MM or YYYY-MM-DD
  const isoWithYearFirst = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoWithYearFirst) {
    const [, year, a, b] = isoWithYearFirst.map((x) => x.trim());
    const first = parseInt(a, 10);
    const second = parseInt(b, 10);
    let month, day;
    if (first > 12 && second <= 12) { day = first; month = second; }
    else { month = first; day = second; }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  // MM-DD-YYYY or DD-MM-YYYY
  const hyphenMatch = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (hyphenMatch) {
    const [, a, b, year] = hyphenMatch.map((x) => x.trim());
    const month = parseInt(a, 10);
    const day = parseInt(b, 10);
    if (!isNaN(new Date(`${year}-${month}-${day}`).getTime()) && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // DD/MM/YYYY, MM/DD/YYYY, or YYYY/MM/DD
  const slashParts = trimmed.split("/");
  if (slashParts.length === 3) {
    const [a, b, c] = slashParts.map((x) => x.trim());
    const first = parseInt(a, 10), second = parseInt(b, 10), third = parseInt(c, 10);
    let month, day, year;
    if (third > 31) { year = third; month = first; day = second; }
    else if (first > 12) { day = first; month = second; year = third; }
    else if (third >= 1900) { month = first; day = second; year = third; }
    else { day = first; month = second; year = third; }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  return null;
}

// ─── Admin auth guard ───────────────────────────────────────────
async function requireAdmin(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, error: "Missing or invalid authorization header", status: 401 };
  }
  if (!supabase) {
    return { ok: false, error: "Supabase service not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel env.", status: 500 };
  }

  const token = authHeader.split(" ")[1];
  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return { ok: false, error: "Invalid or expired token", status: 401 };
    }
    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profileError || !profile) {
      return { ok: false, error: "No profile found for this account", status: 403 };
    }
    if (profile.role !== "admin") {
      return { ok: false, error: "Admin access required", status: 403 };
    }
    return { ok: true, user, supabase };
  } catch (err) {
    console.error("requireAdmin error:", err);
    return { ok: false, error: "Authorization check failed", status: 500 };
  }
}

module.exports = { supabase, setCorsHeaders, handleOptions, sendJson, normalizeDate, requireAdmin };
