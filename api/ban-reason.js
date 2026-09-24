// Serverless function: POST /api/ban-reason
// Public endpoint: after Supabase Auth rejects a banned user with the generic
// "User is banned", the login page calls this with the attempted email to fetch
// the stored suspension_reason so the user can read WHY they were banned.
// Thin Vercel wrapper around the shared api/_ban-reason.js core (same pattern
// as api/request-reset.js); CORS headers stay in _supabase.sendJson.

const { handleOptions, sendJson, supabase } = require("./_supabase");
const { handleBanReasonRequest } = require("./_ban-reason");

module.exports = async (req, res) => {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed" });
  if (!supabase) return sendJson(res, 500, { error: "Service unavailable" });

  const result = await handleBanReasonRequest({
    body: req.body,
    ip: req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown",
    supabase
  });
  return sendJson(res, result.status, result.json);
};
