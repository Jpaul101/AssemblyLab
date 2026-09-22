// Shared helper module for Vercel serverless functions
// Provides: Supabase client, CORS handling, and admin auth

const { createClient } = require("@supabase/supabase-js");

// ─── Supabase client ─────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

let supabase = null;
if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
}

// ─── CORS ────────────────────────────────────────────────────────
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || true;

// Debug: log what we're reading
console.log('[CORS] FRONTEND_ORIGIN:', FRONTEND_ORIGIN, '| NODE_ENV:', process.env.NODE_ENV);

function getCorsHeaders() {
  // Re-read env each request in case of changes (Vercel doesn't hot-reload, but safe)
  const origin = process.env.FRONTEND_ORIGIN || true;
  console.log('[CORS] getCorsHeaders origin:', origin);
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Credentials": "true",
  };
}

function setCorsHeaders(res) {
  Object.entries(getCorsHeaders()).forEach(([k, v]) => res.setHeader(k, v));
}

// ─── Security Headers ──────────────────────────────────────────────
const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

function setSecurityHeaders(res) {
  Object.entries(securityHeaders).forEach(([k, v]) => res.setHeader(k, v));
}

function handleOptions(req, res) {
  if (req.method === "OPTIONS") {
    setCorsHeaders(res);
    setSecurityHeaders(res);
    res.statusCode = 200;
    res.end();
    return true; // indicates preflight was handled
  }
  return false;
}

// ─── JSON response helper ────────────────────────────────────────
function sendJson(res, statusCode, data) {
  setCorsHeaders(res);
  setSecurityHeaders(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data));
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
      .select("*")
      .eq("id", user.id)
      .single();
    if (profileError || !profile) {
      return { ok: false, error: "No profile found for this account", status: 403 };
    }
    if (profile.role !== "admin") {
      return { ok: false, error: "Admin access required", status: 403 };
    }
    if (profile.account_status === "suspended") {
      return { ok: false, error: "This administrator account is suspended", status: 403 };
    }
    return { ok: true, user, profile, supabase };
  } catch (err) {
    console.error("requireAdmin error:", err);
    return { ok: false, error: "Authorization check failed", status: 500 };
  }
}

module.exports = { supabase, setCorsHeaders, handleOptions, sendJson, requireAdmin };
