// Shared password-reset request logic for Express (backend/server.js) and
// Vercel (api/request-reset.js). Keeps validation, rate limiting, and
// anti-enumeration behavior identical on both runtimes.
//
// Flow: validate email -> rate-limit check -> Supabase Admin generateLink
// (type: recovery) -> send branded email via Gmail SMTP. Supabase's own SMTP
// is never used, which is the entire point: direct Supabase recovery emails
// fail on this project (SMTP 500s), while the app's Gmail sender works.
//
// Security properties (do not weaken without review):
// - Generic success for unknown emails (no account enumeration).
// - redirectTo must resolve to reset-password.html on the request's own
//   origin (no open redirects for phishing).
// - Per-email + per-IP rate limits (in-memory; best-effort on serverless).
// - Cloudflare Turnstile gate before any other work (fail closed; the verified
//   action must match TURNSTILE_ACTION below).

const { tokenFromBody, verifyTurnstileResponse } = require("./_turnstile");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

// Must match data-action on the forgot-password widget; siteverify echoes the
// action back and any mismatch fails verification.
const TURNSTILE_ACTION = "password_reset";

// Minimum 60s between sends to one address (mirrors Supabase's own limit),
// max 5 sends per address per hour, max 20 sends per IP per hour.
const MIN_INTERVAL_MS = 60 * 1000;
const EMAIL_WINDOW_MS = 60 * 60 * 1000;
const EMAIL_MAX_PER_WINDOW = 5;
const IP_WINDOW_MS = 60 * 60 * 1000;
const IP_MAX_PER_WINDOW = 20;

const GENERIC_SUCCESS_MESSAGE =
  "If an account exists for this email, a secure reset link has been sent. Check your inbox and spam folder.";

// Module-level store shared per process. On serverless this is best-effort
// (cold starts reset it); Supabase link expiry still bounds abuse.
const attemptStore = new Map();

function getBucket(store, key, now, windowMs) {
  let stamps = store.get(key);
  if (!stamps) {
    stamps = [];
    store.set(key, stamps);
  }
  while (stamps.length && now - stamps[0] > windowMs) stamps.shift();
  return stamps;
}

function checkResetRateLimit(store, email, ip, now) {
  const cleanIp = String(ip || "unknown").slice(0, 64);
  const emailKey = `email:${email}`;
  const ipKey = `ip:${cleanIp}`;

  const emailStamps = getBucket(store, emailKey, now, EMAIL_WINDOW_MS);
  const ipStamps = getBucket(store, ipKey, now, IP_WINDOW_MS);

  if (emailStamps.length && now - emailStamps[emailStamps.length - 1] < MIN_INTERVAL_MS) {
    const retryAfterSec = Math.ceil((MIN_INTERVAL_MS - (now - emailStamps[emailStamps.length - 1])) / 1000);
    return { allowed: false, retryAfterSec };
  }
  if (emailStamps.length >= EMAIL_MAX_PER_WINDOW || ipStamps.length >= IP_MAX_PER_WINDOW) {
    return { allowed: false, retryAfterSec: 300 };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordResetAttempt(store, email, ip, now) {
  getBucket(store, `email:${email}`, now, EMAIL_WINDOW_MS).push(now);
  getBucket(store, `ip:${String(ip || "unknown").slice(0, 64)}`, now, IP_WINDOW_MS).push(now);
}

function originOf(urlString) {
  try {
    return new URL(urlString).origin;
  } catch (e) {
    return null;
  }
}

// redirectTo must be an http(s) URL ending in reset-password.html AND match
// the page's own origin (from Origin/Referer headers) to block open
// redirects. Without any origin headers (non-browser callers), only
// localhost/127.0.0.1 http or any https reset-password.html URL is allowed.
function isAllowedRedirect(redirectTo, headers) {
  let target;
  try {
    target = new URL(String(redirectTo || ""));
  } catch (e) {
    return false;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return false;
  if (!target.pathname.endsWith("reset-password.html")) return false;

  const origin = headers && (headers.origin || headers.Origin);
  const referer = headers && (headers.referer || headers.Referer);
  const callerOrigin = originOf(origin || "") || originOf(referer || "");
  if (callerOrigin) return target.origin === callerOrigin;

  const host = target.hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || target.protocol === "https:";
}

function normalizeBody(body) {
  if (!body) return {};
  if (typeof body === "string") {
    try {
      return JSON.parse(body);
    } catch (e) {
      return {};
    }
  }
  return body;
}

function clientIp(headers, fallback) {
  const forwarded = headers && (headers["x-forwarded-for"] || headers["X-Forwarded-For"]);
  if (forwarded) return String(forwarded).split(",")[0].trim().slice(0, 64);
  const realIp = headers && (headers["x-real-ip"] || headers["X-Real-Ip"]);
  if (realIp) return String(realIp).trim().slice(0, 64);
  return String(fallback || "unknown").slice(0, 64);
}

function isUnknownUserError(error) {
  const message = String((error && error.message) || error || "");
  return /user\s*not\s*found|no\s*user|could\s*not\s*find|not\s*exist/i.test(message);
}

// Core handler. Dependencies injected so Express and Vercel share behavior:
// - supabase: service-role client (for auth.admin.generateLink)
// - sendMail: async ({ to, resetLink }) -> { success, error? }
// Returns { status, json } — the wrapper only has to send it.
async function handlePasswordResetRequest({ body, headers, ip, supabase, sendMail, now }) {
  const timestamp = typeof now === "number" ? now : Date.now();
  const payload = normalizeBody(body);

  // Bot gate first: no other work happens until siteverify confirms the
  // widget's single-use token carries the expected action and hostname. Fail
  // closed — a missing token, or a missing TURNSTILE_SECRET /
  // TURNSTILE_HOSTNAMES, rejects the request. The reason stays in the server
  // log; every client gets the same generic 403.
  const turnstile = await verifyTurnstileResponse({
    token: tokenFromBody(payload),
    ip: clientIp(headers || {}, ip),
    action: TURNSTILE_ACTION
  });
  if (!turnstile.ok) {
    console.warn("Password reset blocked by Turnstile:", turnstile.reason);
    return {
      status: 403,
      json: { error: "Verification failed. Please complete the verification challenge and try again." }
    };
  }

  const email = String(payload.email || "").trim().toLowerCase();

  if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    return { status: 400, json: { error: "Enter a valid email address." } };
  }

  const redirectTo = payload.redirectTo ? String(payload.redirectTo) : null;
  if (redirectTo && !isAllowedRedirect(redirectTo, headers || {})) {
    return { status: 400, json: { error: "Enter a valid email address." } };
  }

  if (!supabase) {
    return { status: 500, json: { error: "Password reset is unavailable right now. Please try again in a moment." } };
  }

  const requestIp = clientIp(headers || {}, ip);
  const limit = checkResetRateLimit(attemptStore, email, requestIp, timestamp);
  if (!limit.allowed) {
    return { status: 429, json: { error: "Too many reset attempts. Please wait a few minutes and try again.", retryAfterSec: limit.retryAfterSec } };
  }
  recordResetAttempt(attemptStore, email, requestIp, timestamp);

  let actionLink;
  try {
    const options = redirectTo ? { redirectTo } : undefined;
    const { data, error } = await supabase.auth.admin.generateLink(
      options ? { type: "recovery", email, options } : { type: "recovery", email }
    );
    if (error) throw error;
    actionLink =
      (data && data.properties && data.properties.action_link) || (data && data.action_link) || null;
    if (!actionLink) throw new Error("Recovery link was not created.");
  } catch (error) {
    // Unknown address: same generic success, no email — prevents enumeration.
    if (isUnknownUserError(error)) {
      return { status: 200, json: { success: true, message: GENERIC_SUCCESS_MESSAGE } };
    }
    console.error("Password reset link creation failed:", error && error.message ? error.message : error);
    return { status: 500, json: { error: "We could not send the reset email right now. Please try again in a moment." } };
  }

  try {
    const mailResult = await sendMail({ to: email, resetLink: actionLink });
    if (!mailResult || !mailResult.success) throw new Error((mailResult && mailResult.error) || "Email send failed.");
  } catch (error) {
    console.error("Password reset email send failed:", error && error.message ? error.message : error);
    return { status: 500, json: { error: "We could not send the reset email right now. Please try again in a moment." } };
  }

  return { status: 200, json: { success: true, message: GENERIC_SUCCESS_MESSAGE } };
}

module.exports = {
  GENERIC_SUCCESS_MESSAGE,
  TURNSTILE_ACTION,
  attemptStore,
  checkResetRateLimit,
  recordResetAttempt,
  isAllowedRedirect,
  isUnknownUserError,
  normalizeBody,
  clientIp,
  handlePasswordResetRequest
};
