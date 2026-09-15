// Shared Cloudflare Turnstile validation (siteverify) for every runtime.
// Vercel (api/request-reset.js) and Express (backend/server.js) both call it
// through the shared handlers, so the verification rules never diverge.
//
// Canonical call: POST https://challenges.cloudflare.com/turnstile/v0/siteverify
// A token is single-use and short-lived, so it is redeemed here exactly once
// per request and never stored or logged.
//
// Fail closed by design: a missing/oversized token, a missing
// TURNSTILE_SECRET, or an empty TURNSTILE_HOSTNAMES allowlist rejects the
// request before the caller does any other work. Set BOTH variables or every
// protected endpoint answers 403.
//
// TURNSTILE_HOSTNAMES is the comma-separated allowlist of frontend hostnames
// siteverify must return (the widget's own domains), e.g.
//   production: assembly-lab.vercel.app
//   local dev : localhost,127.0.0.1
// A production deployment must never list localhost or 127.0.0.1.

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const RESPONSE_FIELD = "cf-turnstile-response";
const MAX_TOKEN_LENGTH = 2048;
const SITEVERIFY_TIMEOUT_MS = 10 * 1000;

// Parse the allowlist once per call so a rotated env var takes effect without
// a cold start.
function expectedHostnames() {
  return new Set(
    String(process.env.TURNSTILE_HOSTNAMES || "")
      .split(",")
      .map((hostname) => hostname.trim())
      .filter(Boolean)
  );
}

// The widget's token arrives in the request body under `cf-turnstile-response`
// (JSON or form-encoded) or under an explicit field name.
function tokenFromBody(body, field) {
  if (!body || typeof body !== "object") return "";
  const value = body[field || RESPONSE_FIELD];
  return typeof value === "string" ? value : "";
}

// Returns { ok: true } or { ok: false, reason }. The reason is for server-side
// logs only — callers must return the same generic error to every client so a
// bot cannot probe which check failed.
async function verifyTurnstileResponse({ token, ip, action, hostnames }) {
  const allowedHostnames = hostnames instanceof Set ? hostnames : expectedHostnames();

  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > MAX_TOKEN_LENGTH ||
    allowedHostnames.size === 0
  ) {
    return { ok: false, reason: "missing_token_or_allowlist" };
  }

  const form = new URLSearchParams();
  form.set("secret", process.env.TURNSTILE_SECRET || "");
  form.set("response", token);
  if (ip) form.set("remoteip", String(ip));

  let result;
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
      body: form
    });
    if (!response.ok) throw new Error(`siteverify responded ${response.status}`);
    result = await response.json();
  } catch (error) {
    console.error("Turnstile siteverify call failed:", error && error.message ? error.message : error);
    return { ok: false, reason: "siteverify_unreachable" };
  }

  if (!result || result.success !== true) return { ok: false, reason: "verification_failed" };
  if (result.action !== action) return { ok: false, reason: "action_mismatch" };
  if (!allowedHostnames.has(result.hostname)) return { ok: false, reason: "hostname_mismatch" };
  return { ok: true };
}

module.exports = {
  RESPONSE_FIELD,
  SITEVERIFY_URL,
  expectedHostnames,
  tokenFromBody,
  verifyTurnstileResponse
};