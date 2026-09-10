// Shared helper module for AI (LLM) text generation.
// Provider-agnostic — configured via .env:
//   AI_PROVIDER  one of: gemini | openai | groq | openrouter | cloudflare  (default: gemini)
//   AI_API_KEY   the provider API key
//   AI_MODEL     optional model override (provider default used otherwise)
//   CLOUDFLARE_ACCOUNT_ID  required when AI_PROVIDER=cloudflare (Workers AI)
// Uses plain fetch (Node 18+), no SDKs. Consumed by /api/ai-lesson and /api/tutor.

const PROVIDERS = {
  gemini:     { defaultModel: "gemini-2.0-flash",        baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
  openai:     { defaultModel: "gpt-4o-mini",             baseUrl: "https://api.openai.com/v1" },
  groq:       { defaultModel: "llama-3.3-70b-versatile", baseUrl: "https://api.groq.com/openai/v1" },
  openrouter: { defaultModel: "openrouter/auto",         baseUrl: "https://openrouter.ai/api/v1" },
  // Cloudflare Workers AI is OpenAI-compatible but its URL embeds the
  // account id, so baseUrl is built per-request from CLOUDFLARE_ACCOUNT_ID.
  cloudflare: { defaultModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
};

function resolveProvider() {
  const p = String(process.env.AI_PROVIDER || "gemini").toLowerCase().trim();
  return PROVIDERS[p] ? p : null;
}

function resolveModel() {
  const p = resolveProvider();
  return String(process.env.AI_MODEL || "").trim() || (p ? PROVIDERS[p].defaultModel : "");
}

function aiConfigured() {
  const p = resolveProvider();
  if (!p) return false;
  if (!String(process.env.AI_API_KEY || "").trim()) return false;
  if (p === "cloudflare" && !String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim()) return false;
  return true;
}

// OpenAI-compatible endpoint for cloudflare (account-scoped), or the static
// baseUrl for openai | groq | openrouter.
function chatCompletionsUrl(provider) {
  if (provider === "cloudflare") {
    const accountId = encodeURIComponent(String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim());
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

// askAI({ system, user, temperature?, maxOutputTokens?, timeoutMs? }) -> string
async function askAI(opts) {
  const o = opts || {};
  if (!aiConfigured()) {
    const e = new Error("AI_NOT_CONFIGURED");
    e.code = "not_configured";
    throw e;
  }
  const provider = resolveProvider();
  const key = String(process.env.AI_API_KEY).trim();
  const model = resolveModel();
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
  const url = chatCompletionsUrl(provider);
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
  return String(message.content || "").trim();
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

module.exports = { askAI, aiConfigured, extractJson, resolveProvider, resolveModel };
