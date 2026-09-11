// Serverless function: POST /api/request-reset
// Public endpoint: email a password-reset link via the app's Gmail sender
// (Supabase's own SMTP is unreliable on this project, so Supabase Auth email
// delivery is bypassed entirely). Always privacy-safe: unknown addresses get
// the same success response as real ones (no account enumeration).

const { handleOptions, sendJson, supabase } = require("./_supabase");
const { sendPasswordReset } = require("./_email");
const { handlePasswordResetRequest } = require("./_password-reset");

module.exports = async (req, res) => {
  // Handle CORS preflight
  if (handleOptions(req, res)) return;

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  const result = await handlePasswordResetRequest({
    body: req.body,
    headers: req.headers || {},
    ip: null,
    supabase,
    sendMail: sendPasswordReset
  });
  return sendJson(res, result.status, result.json);
};
