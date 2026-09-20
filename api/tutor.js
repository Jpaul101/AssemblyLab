// Serverless function: POST /api/tutor
// Emulator AI-tutor proxy — keeps the provider key server-side so it NEVER
// appears in DevTools (Network / Sources / localStorage).
// Body:   { sys?, system?, userMsg?, user?, maxTokens?, jsonMode? }
// Returns { success: true, reply } where reply is plain text (or JSON text
// when jsonMode is set). Requires a signed-in Supabase user (any role);
// rate-limited per IP + per user. Returns 501 when AI is not configured.
// Token defaults: plain chat 1500 (cap 4096) so complete .COM programs are
// never truncated mid-instruction; structured jsonMode replies default 1024
// (cap 1024) and stay within one response_format block.
// Ported to backend/server.js as POST /api/tutor.

const { handleOptions, sendJson, supabase } = require("./_supabase");
const { askAI, aiConfigured } = require("./_ai");

// MAX_SYS_CHARS must stay above the emulator's TUTOR_SYS prompt, which embeds
// the full instruction contract derived from the assembler tables (see
// TUTOR_EMU_CONTRACT in public/js/8086-emulator.js). That prompt is ~5000
// chars, so 4000 silently truncated the code-output rules; the conformance spec
// tutor-prompt-contract-spec.cjs fails if the prompt ever outgrows this cap.
const MAX_SYS_CHARS = 6000;
const MAX_USER_CHARS = 6000;
const TIMEOUT_MS = 30000; // 120b reasons longer than 20b; keep headroom under Vercel limits

// ── In-memory rate limits (per serverless instance; best-effort shield) ──
// 30 requests / 10 min per bucket is generous for a chat tutor while still
// capping runaway scripts sharing one server key.
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 30;
const buckets = new Map(); // key -> { count, reset }

function rateHit(key) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now >= b.reset) {
    b = { count: 0, reset: now + RATE_WINDOW_MS };
    buckets.set(key, b);
  }
  b.count += 1;
  if (buckets.size > 2000) {
    for (const [k, v] of buckets) {
      if (now >= v.reset) buckets.delete(k);
      if (buckets.size <= 1500) break;
    }
  }
  return b.count > RATE_MAX
    ? Math.ceil((b.reset - now) / 1000)
    : 0;
}

function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd) return fwd.split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

async function authedUserId(req) {
  try {
    if (!supabase) return null;
    const h = req.headers.authorization || "";
    if (!h.startsWith("Bearer ")) return null;
    const token = h.slice(7);
    if (!token) return null;
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data || !data.user) return null;
    return data.user.id;
  } catch (e) {
    return null;
  }
}

function asText(v, max) {
  return String(v == null ? "" : v).slice(0, max);
}

module.exports = async (req, res) => {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed" });

  // Require sign-in (any role: student / teacher / admin). The anon Supabase
  // key is public, but forcing a real session stops drive-by quota burn from
  // curl bots while keeping the tutor open to every classroom user.
  const userId = await authedUserId(req);
  if (!userId) {
    return sendJson(res, 401, { error: "Sign in to use the AI tutor.", code: "auth" });
  }

  if (!aiConfigured("tutor")) {
    return sendJson(res, 501, { error: "AI tutor not configured.", code: "not_configured" });
  }

  const retryAfter = rateHit("tutor:" + userId) || rateHit("ip:" + clientIp(req));
  if (retryAfter > 0) {
    res.setHeader("Retry-After", String(retryAfter));
    return sendJson(res, 429, {
      error: "The AI tutor is resting (too many requests) — try again shortly.",
      code: "rate_limited",
      retryAfter: retryAfter,
    });
  }

  const body = req.body || {};
  const sys = asText(body.sys != null ? body.sys : body.system, MAX_SYS_CHARS);
  const userMsg = asText(body.userMsg != null ? body.userMsg : body.user, MAX_USER_CHARS);
  const jsonMode = body.jsonMode === true;
  const maxTokens = jsonMode
    ? Math.max(64, Math.min(1024, Number(body.maxTokens) > 0 ? Math.floor(Number(body.maxTokens)) : 1024))
    : Math.max(
        64,
        Math.min(4096, Number(body.maxTokens) > 0 ? Math.floor(Number(body.maxTokens)) : 1500)
      );

  if (!userMsg.trim()) return sendJson(res, 400, { error: "Missing user message." });

  const system = jsonMode
    ? sys + "\nReturn RAW JSON ONLY, no markdown fences, no commentary, double quotes only."
    : sys;

  try {
    const reply = await askAI({
      ns: "tutor",
      system: system,
      user: userMsg,
      temperature: 0.4,
      maxOutputTokens: maxTokens,
      timeoutMs: TIMEOUT_MS,
      jsonMode: jsonMode,
    });
    return sendJson(res, 200, { success: true, reply: reply });
  } catch (err) {
    // Never leak provider details / key material to the browser.
    console.error("tutor error:", err && err.message ? err.message : err);
    if (err && err.code === "not_configured") {
      return sendJson(res, 501, { error: "AI tutor not configured.", code: "not_configured" });
    }
    const status = err && err.status ? err.status : 500;
    if (status === 429) {
      return sendJson(res, 429, {
        error: "The AI tutor is resting until midnight UTC (free-tier limit reached).",
        code: "rate_limited",
      });
    }
    return sendJson(res, 502, { error: "AI tutor unavailable right now. Built-in step explanations still work." });
  }
};
