// Shared ban-reason lookup for Express (backend/server.js) and Vercel
// (api/ban-reason.js). Keeps validation, rate limiting, and anti-enumeration
// behavior identical on both runtimes — same pattern as _password-reset.js.
//
// The core returns { status, json } and never touches response headers, so
// each runtime owns CORS: Express via its cors() middleware, Vercel via
// _supabase.sendJson. (A shared sendJson here would overwrite Express's valid
// reflected origin with the literal string "true" when FRONTEND_ORIGIN is
// unset, which browsers reject.)
//
// Security properties (do not weaken without review):
// - Service-role lookup only; anon clients never read user_profiles directly.
// - Returns { suspended: true, reason } only for suspended accounts.
// - Unknown / active emails get { suspended: false } with no reason
//   (no account enumeration beyond what Supabase's "User is banned" already leaks).
// - Light per-IP rate limit to bound enumeration sweeps (best-effort on
//   serverless; cold starts reset it).

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 30;

// Module-level store shared per process. On serverless this is best-effort
// (cold starts reset it); the suspended-only response still bounds abuse.
const attemptStore = new Map();

function checkRateLimit(store, ip, now) {
  const key = `ip:${String(ip || "unknown").slice(0, 64)}`;
  let stamps = store.get(key);
  if (!stamps) { stamps = []; store.set(key, stamps); }
  while (stamps.length && now - stamps[0] > WINDOW_MS) stamps.shift();
  if (stamps.length >= MAX_PER_WINDOW) return false;
  stamps.push(now);
  return true;
}

async function handleBanReasonRequest({ body, ip, supabase }) {
  const email = String((body && body.email) || "").trim().toLowerCase().slice(0, MAX_EMAIL_LENGTH);
  if (!email || !EMAIL_PATTERN.test(email)) return { status: 200, json: { suspended: false } };

  if (!checkRateLimit(attemptStore, ip, Date.now())) {
    return { status: 429, json: { error: "Too many attempts. Try again in a moment." } };
  }

  try {
    const { data, error } = await supabase
      .from("user_profiles")
      .select("id,account_status,suspension_reason")
      .ilike("email", email)
      .limit(1)
      .maybeSingle();
    if (error || !data) return { status: 200, json: { suspended: false } };
    if (String(data.account_status || "").toLowerCase() !== "suspended") {
      return { status: 200, json: { suspended: false } };
    }
    let reason = String(data.suspension_reason || "").trim();
    if (!reason && data.id) {
      // Profile reason can be empty when the Auth ban was applied outside the
      // guarded flow (e.g. Supabase dashboard). The audit event recorded by
      // set_account_status_guarded carries the same reason — use it.
      try {
        const { data: audit } = await supabase
          .from("admin_audit_events")
          .select("reason")
          .eq("target_id", String(data.id))
          .eq("action", "account.suspended")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        reason = String((audit && audit.reason) || "").trim();
      } catch (auditErr) { /* profile reason stands (empty) */ }
    }
    return { status: 200, json: { suspended: true, reason: reason || null } };
  } catch (err) {
    return { status: 200, json: { suspended: false } };
  }
}

module.exports = { handleBanReasonRequest };
