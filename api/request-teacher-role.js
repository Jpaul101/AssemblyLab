// Serverless function: POST /api/request-teacher-role
// Student endpoint to request teacher role approval
// Ported from backend/server.js POST /api/request-teacher-role endpoint

const { handleOptions, sendJson, supabase } = require("./_supabase");
const {
  roleRequestStore,
  checkRoleRequestRateLimit,
  recordRoleRequestAttempt,
} = require("./_role-request-limit");

module.exports = async (req, res) => {
  // Handle CORS preflight
  if (handleOptions(req, res)) return;

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  if (!supabase) {
    return sendJson(res, 500, { error: "Supabase service not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel env." });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return sendJson(res, 401, { error: "Missing or invalid authorization header" });
  }

  const token = authHeader.split(" ")[1];

  try {
    // 1. Verify the JWT token securely using supabase auth
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return sendJson(res, 401, { error: "Invalid or expired token" });
    }

    // 2. Fetch the user's current profile from the database
    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("*")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return sendJson(res, 404, { error: "User profile not found" });
    }

    // 3. Enforce validation check on user role
    const role = profile.role || "student";

    if (role === "guest") {
      return sendJson(res, 403, { error: "Guest accounts cannot request teacher access. Sign in with a real account first." });
    }

    if (role === "admin") {
      return sendJson(res, 400, { error: "Admins cannot request to be teachers" });
    }

    if (role === "professor" || role === "teacher") {
      if (profile.approved) {
        return sendJson(res, 400, { error: "You are already an approved teacher" });
      }
      if (!profile.rejected) {
        return sendJson(res, 400, { error: "You already have a pending teacher request" });
      }
    }

    // If they already have a teacher_pending or rejected request, allow reset
    if (role === "teacher_pending" && !profile.rejected) {
      return sendJson(res, 400, { error: "You already have a pending teacher request" });
    }

    // 4. Rate-limiting / Flood prevention: 3 requests per 5-minute window
    //    per user (in-memory; best-effort on serverless). Only eligible
    //    attempts reach here — 400s above never consume quota — so a fresh
    //    account's first try always passes.
    const limit = checkRoleRequestRateLimit(roleRequestStore, user.id, Date.now());
    if (!limit.allowed) {
      return sendJson(res, 429, { error: `Too many requests. Please wait ${limit.retryAfterSec} seconds before trying again.`, retryAfterSec: limit.retryAfterSec });
    }
    recordRoleRequestAttempt(roleRequestStore, user.id, Date.now());

    // 5. Securely update the user profile in database
    const { error: updateError } = await supabase
      .from("user_profiles")
      .update({
        role: "teacher_pending",
        approved: false,
        rejected: false,
        updated_at: new Date().toISOString()
      })
      .eq("id", user.id);

    if (updateError) {
      throw updateError;
    }

    return sendJson(res, 200, { success: true, message: "Teacher role request submitted successfully" });
  } catch (err) {
    console.error("Teacher request error:", err);
    return sendJson(res, 500, { error: err.message || "Internal server error" });
  }
};
