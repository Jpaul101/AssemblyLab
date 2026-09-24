// scripts/emu-conformance/role-request-limit-spec.cjs
// Role-request rate limit: 3 POSTs per 5-min window per user, in-memory.
// 1st/2nd/3rd -> allowed, 4th within window -> 429 with retryAfterSec.
// Window slides; different users isolated; must NOT key on profile.updated_at.
//
// Usage:
//   node scripts/emu-conformance/role-request-limit-spec.cjs
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}

let mod;
try {
  mod = require(path.join(ROOT, 'api', '_role-request-limit.js'));
} catch (e) {
  console.log('FAIL  helper loads :: ' + (e && e.message));
  process.exit(1);
}
check('helper exports check + record', typeof mod.checkRoleRequestRateLimit === 'function' && typeof mod.recordRoleRequestAttempt === 'function');

const WINDOW_MS = 5 * 60 * 1000;
const store = new Map();
const now = Date.now();
const uid = 'user-1';

// 1st, 2nd, 3rd allowed
for (let i = 1; i <= 3; i++) {
  const r = mod.checkRoleRequestRateLimit(store, uid, now);
  check(`attempt ${i}/3 allowed`, r && r.allowed === true, JSON.stringify(r));
  mod.recordRoleRequestAttempt(store, uid, now);
}

// 4th blocked within same window
const blocked = mod.checkRoleRequestRateLimit(store, uid, now);
check('4th attempt blocked', blocked && blocked.allowed === false, JSON.stringify(blocked));
check('blocked gives retryAfterSec 1..300', blocked && Number(blocked.retryAfterSec) >= 1 && Number(blocked.retryAfterSec) <= 300, JSON.stringify(blocked));

// Different user isolated
const other = mod.checkRoleRequestRateLimit(store, 'user-2', now);
check('different user still allowed', other && other.allowed === true, JSON.stringify(other));

// Window slides: after WINDOW_MS passes, allowed again
const later = mod.checkRoleRequestRateLimit(store, uid, now + WINDOW_MS + 1000);
check('allowed again after window', later && later.allowed === true, JSON.stringify(later));

// Static guard: handlers must not rate-limit on profile.updated_at anymore
const apiSrc = fs.readFileSync(path.join(ROOT, 'api', 'request-teacher-role.js'), 'utf8');
const srvSrc = fs.readFileSync(path.join(ROOT, 'backend', 'server.js'), 'utf8');
check('api handler uses shared limiter', /_role-request-limit|checkRoleRequestRateLimit/.test(apiSrc), 'must require helper');
check('backend handler uses shared limiter', /_role-request-limit|checkRoleRequestRateLimit/.test(srvSrc), 'must require helper');
check('api handler drops updated_at cooldown', !/lastRequestTime\s*=\s*profile\.updated_at/.test(apiSrc), 'old updated_at check must go');
check('backend handler drops updated_at cooldown', !/lastRequestTime\s*=\s*profile\.updated_at/.test(srvSrc), 'old updated_at check must go');

if (failures) {
  console.log(`\n${failures} check(s) failed.`);
  process.exit(1);
} else {
  console.log('\nAll role-request-limit checks passed.');
}
