// scripts/emu-conformance/ban-reason-spec.cjs — banned login must show reason:
//  1. Public API api/ban-reason.js exists, looks up user_profiles by email
//     via service role, returns suspension_reason only when suspended.
//  2. backend/server.js exposes POST /api/ban-reason (local dev parity).
//  3. public/js/auth.js banned-error path fetches ban reason and displays it.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

// ── 1. API ──────────────────────────────────────────────────────────
const apiCore = read('api/_ban-reason.js');
const api = read('api/ban-reason.js');
check('shared core api/_ban-reason.js exists (request-reset pattern)', apiCore.length > 0);
check('core queries user_profiles by email', /from\(\s*['"]user_profiles['"]\s*\)[\s\S]{0,400}?email/i.test(apiCore));
check('core returns suspension_reason', /suspension_reason/.test(apiCore));
check('core only reveals reason when suspended', /suspended/.test(apiCore));
check('core falls back to admin_audit_events when profile reason is empty', /admin_audit_events/.test(apiCore));
check('api/ban-reason.js is a thin wrapper (no direct CORS headers)', api.length > 0 && !/setCorsHeaders|Access-Control-Allow-Origin/.test(api));

// ── 2. Backend parity ───────────────────────────────────────────────
const server = read('backend/server.js');
check('server exposes POST /api/ban-reason', /\/api\/ban-reason/.test(server));

// ── 3. Frontend ─────────────────────────────────────────────────────
const auth = read('public/js/auth.js');
check('auth handles banned error', /banned/i.test(auth));
check('auth fetches ban reason after banned error', /ban-reason/.test(auth));
check('auth displays suspension reason', /suspension_reason|banReason|reason/i.test(auth));
check('auth uses apiBase for ban-reason (Live Server :5500 + backend :3000)', /apiBase[\s\S]{0,200}?ban-reason|ban-reason[\s\S]{0,200}?apiBase/.test(auth));

// ── 4. Cache-busting ────────────────────────────────────────────────
const loginHtml = read('public/login.html');
check('login.html version-busts auth.js (no stale cached copy)', /js\/auth\.js\?v=/.test(loginHtml));

if (failures) { console.log('\n' + failures + ' check(s) FAILED'); process.exit(1); }
else { console.log('\nAll ban-reason checks passed'); }
