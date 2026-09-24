// Shared role-request rate limit for Express (backend/server.js) and
// Vercel (api/request-teacher-role.js). Keeps behavior identical on both runtimes.
//
// Policy: 3 POSTs per 5-min window per user, in-memory (best-effort on
// serverless; cold starts reset it). 1st/2nd/3rd -> allowed, 4th+ within the
// window -> 429 with retryAfterSec. Window slides; users isolated.
//
// Why not profile.updated_at: updated_at defaults to now() on signup and is
// bumped by EVERY profile write (trigger_set_timestamp) plus admin decisions,
// so a 1-per-5min check on updated_at 429s brand-new users on their very first
// try. This limiter only counts actual eligible role-request POSTs.
const ROLE_REQUEST_WINDOW_MS = 5 * 60 * 1000;
const ROLE_REQUEST_MAX_PER_WINDOW = 3;

// Module-level store shared per process. On serverless this is best-effort
// (cold starts reset it); the pending-state 400s still bound most abuse.
const roleRequestStore = new Map();

function getBucket(store, key, now, windowMs) {
  let stamps = store.get(key);
  if (!stamps) {
    stamps = [];
    store.set(key, stamps);
  }
  while (stamps.length && now - stamps[0] > windowMs) stamps.shift();
  return stamps;
}

function pruneStore(store, now) {
  if (store.size <= 2000) return;
  for (const [k, stamps] of store) {
    while (stamps.length && now - stamps[0] > ROLE_REQUEST_WINDOW_MS) stamps.shift();
    if (!stamps.length) store.delete(k);
    if (store.size <= 1500) break;
  }
}

function checkRoleRequestRateLimit(store, userId, now) {
  const timestamp = typeof now === "number" ? now : Date.now();
  const key = `role:${String(userId || "unknown").slice(0, 128)}`;
  const stamps = getBucket(store, key, timestamp, ROLE_REQUEST_WINDOW_MS);
  if (stamps.length >= ROLE_REQUEST_MAX_PER_WINDOW) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((ROLE_REQUEST_WINDOW_MS - (timestamp - stamps[0])) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordRoleRequestAttempt(store, userId, now) {
  const timestamp = typeof now === "number" ? now : Date.now();
  const key = `role:${String(userId || "unknown").slice(0, 128)}`;
  getBucket(store, key, timestamp, ROLE_REQUEST_WINDOW_MS).push(timestamp);
  pruneStore(store, timestamp);
}

module.exports = {
  ROLE_REQUEST_WINDOW_MS,
  ROLE_REQUEST_MAX_PER_WINDOW,
  roleRequestStore,
  checkRoleRequestRateLimit,
  recordRoleRequestAttempt,
};
