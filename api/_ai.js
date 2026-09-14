// Shared helper module for AI (LLM) text generation.
// Provider-agnostic — configured via .env:
//
//   Lesson + Quiz drafting (POST /api/ai-lesson) uses the "lesson" namespace:
//     LESSON_PROVIDER / LESSON_API_KEY / LESSON_MODEL
//     (falls back to AI_PROVIDER / AI_API_KEY / AI_MODEL for backwards compat)
//   Emulator AI tutor (POST /api/tutor) uses the "tutor" namespace:
//     TUTOR_PROVIDER / TUTOR_API_KEY / TUTOR_MODEL
//     (falls back to AI_PROVIDER / AI_API_KEY / AI_MODEL when TUTOR_* is unset)
//
//   PROVIDER values: gemini | openai | groq | openrouter | cloudflare (default: gemini)
//   MODEL: optional override (provider default used otherwise)
//   CLOUDFLARE_ACCOUNT_ID (+ optional TUTOR_/LESSON_ prefixed override)
//     required when that namespace uses cloudflare (Workers AI)
// Uses plain fetch (Node 18+), no SDKs. Consumed by /api/ai-lesson and /api/tutor.

const PROVIDERS = {
  gemini:     { defaultModel: "gemini-2.0-flash",        baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
  openai:     { defaultModel: "gpt-4o-mini",             baseUrl: "https://api.openai.com/v1" },
  groq:       { defaultModel: "openai/gpt-oss-20b",        baseUrl: "https://api.groq.com/openai/v1" },
  openrouter: { defaultModel: "openrouter/auto",         baseUrl: "https://openrouter.ai/api/v1" },
  // Cloudflare Workers AI is OpenAI-compatible but its URL embeds the
  // account id, so baseUrl is built per-request from CLOUDFLARE_ACCOUNT_ID.
  cloudflare: { defaultModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
};

// Normalise a namespace: "lesson" (ai-lesson) or "tutor" (api/tutor).
// Anything else falls back to the shared AI_* vars (backwards compat).
function normNs(ns) {
  const n = String(ns || "").toLowerCase().trim();
  if (n === "tutor" || n === "lesson") return n;
  return "";
}

function envFor(prefix, name) {
  // prefix "" reads AI_*; "lesson"/"tutor" read LESSON_*/TUTOR_* with AI_* fallback.
  const specific = prefix ? String(process.env[prefix.toUpperCase() + "_" + name] || "").trim() : "";
  if (specific) return specific;
  return String(process.env["AI_" + name] || "").trim();
}

function resolveProvider(ns) {
  const raw = envFor(normNs(ns), "PROVIDER") || "gemini";
  const p = raw.toLowerCase().trim();
  return PROVIDERS[p] ? p : null;
}

function resolveModel(ns) {
  const n = normNs(ns);
  const p = resolveProvider(n);
  if (!p) return "";
  const specific = n ? String(process.env[n.toUpperCase() + "_MODEL"] || "").trim() : "";
  if (specific) return specific;
  const nsProvider = n ? String(process.env[n.toUpperCase() + "_PROVIDER"] || "").trim() : "";
  if (!nsProvider) {
    const shared = String(process.env.AI_MODEL || "").trim();
    if (shared) return shared;
  }
  return PROVIDERS[p].defaultModel;
}

function resolveAccountId(ns) {
  const n = normNs(ns);
  if (n) {
    const specific = String(process.env[n.toUpperCase() + "_CLOUDFLARE_ACCOUNT_ID"] || "").trim();
    if (specific) return specific;
  }
  return String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
}

function aiConfigured(ns) {
  const n = normNs(ns);
  const p = resolveProvider(n);
  if (!p) return false;
  if (!envFor(n, "API_KEY")) return false;
  if (p === "cloudflare" && !resolveAccountId(n)) return false;
  return true;
}

// OpenAI-compatible endpoint for cloudflare (account-scoped), or the static
// baseUrl for openai | groq | openrouter.
function chatCompletionsUrl(provider, ns) {
  if (provider === "cloudflare") {
    const accountId = encodeURIComponent(resolveAccountId(ns));
    return "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/ai/v1/chat/completions";
  }
  return PROVIDERS[provider].baseUrl + "/chat/completions";
}

async function getFetch() {
  if (typeof fetch === "function") return fetch;
  try { return require("node-fetch"); } catch (e) { /* fall through */ }
  throw new Error("global fetch unavailable — AI features require Node 18+");
}

async function fetchJson(url, options, timeoutMs) {
  const doFetch = await getFetch();
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 55000) : null;
  try {
    const res = await doFetch(url, Object.assign({}, options, ctrl ? { signal: ctrl.signal } : {}));
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON body */ }
    if (!res.ok) {
      let detail = "";
      if (json && json.error) detail = json.error.message || JSON.stringify(json.error);
      else if (text) detail = text;
      const err = new Error("AI_HTTP_" + res.status + (detail ? (": " + String(detail).slice(0, 300)) : ""));
      err.status = res.status;
      throw err;
    }
    return json;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// askAI({ system, user, temperature?, maxOutputTokens?, timeoutMs?, ns? }) -> string
// ns: "lesson" (ai-lesson) | "tutor" (api/tutor). Omitted = shared AI_* (backwards compat).
async function askAI(opts) {
  const o = opts || {};
  const n = normNs(o.ns);
  if (!aiConfigured(n)) {
    const e = new Error("AI_NOT_CONFIGURED");
    e.code = "not_configured";
    throw e;
  }
  const provider = resolveProvider(n);
  const key = envFor(n, "API_KEY");
  const model = resolveModel(n);
  const cfg = PROVIDERS[provider];
  const system = String(o.system || "");
  const user = String(o.user || "");
  const temperature = typeof o.temperature === "number" ? o.temperature : 0.4;
  const maxTokens = o.maxOutputTokens || 4096;

  if (provider === "gemini") {
    const url = cfg.baseUrl + "/models/" + encodeURIComponent(model) + ":generateContent";
    const json = await fetchJson(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: temperature, maxOutputTokens: maxTokens, responseMimeType: "application/json" },
      }),
    }, o.timeoutMs);
    const candidates = json && Array.isArray(json.candidates) ? json.candidates : [];
    const parts = ((candidates[0] || {}).content || {}).parts || [];
    return parts.map((p) => p.text || "").join("").trim();
  }

  // OpenAI-compatible: openai | groq | openrouter | cloudflare (Workers AI)
  const url = chatCompletionsUrl(provider, n);
  const headers = { "Content-Type": "application/json", Authorization: "Bearer " + key };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "https://assemblylab.local";
    headers["X-Title"] = "AssemblyLab";
  }
  // jsonMode asks for provider-native JSON output (OpenAI-style
  // response_format json_object) so structured replies are never truncated
  // or wrapped in markdown fences. Prompts must contain the word "JSON" for
  // some providers (Groq enforces this) — every async system prompt already
  // does. ai-lesson calls without jsonMode keep today's unchanged behavior.
  const payload = {
    model: model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: temperature,
    max_tokens: maxTokens,
  };
  if (o.jsonMode) payload.response_format = { type: "json_object" };
  const json = await fetchJson(url, {
    method: "POST",
    headers: headers,
    body: JSON.stringify(payload),
  }, o.timeoutMs);
  const choices = json && Array.isArray(json.choices) ? json.choices : [];
  const message = (choices[0] || {}).message || {};
  // gpt-oss reasoning models put JSON in reasoning + recall answer into content
  let content = String(message.content || "").trim();
  if (!content && message.reasoning) {
    const m = String(message.reasoning).match(/(\[[\s\S]*?\]|\{[\s\S]*?\})/);
    if (m) content = m[1].trim();
  }
  return content;
}

// Robustly pull the first JSON value out of a model reply
// (handles ```json fences, prose around the payload, trailing notes).
function extractJson(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const attempts = [raw];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) attempts.unshift(fenced[1].trim());
  const firstObj = raw.indexOf("{");
  const firstArr = raw.indexOf("[");
  const start = firstArr !== -1 && (firstArr < firstObj || firstObj === -1) ? firstArr : firstObj;
  const end = Math.max(raw.lastIndexOf("}"), raw.lastIndexOf("]"));
  if (start !== -1 && end > start) attempts.push(raw.slice(start, end + 1));
  for (const a of attempts) {
    try { return JSON.parse(a); } catch (e) { /* try next shape */ }
  }
  return null;
}

module.exports = { askAI, aiConfigured, extractJson, resolveProvider, resolveModel, resolveAccountId };
