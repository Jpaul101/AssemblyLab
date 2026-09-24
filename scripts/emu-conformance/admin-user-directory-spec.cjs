// scripts/emu-conformance/admin-user-directory-spec.cjs
// An administrator must not see their own account in the User Directory and
// must not be able to suspend it — in the UI, with the server as the backstop.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

const adminJs = read('public/js/admin.js');
const governance = read('api/_admin-governance.js');

check('directory cache excludes the signed-in admin', /allUsersCache = \(users \|\| \[\]\)\.filter\(user => String\(user\.id\) !== String\(session\.user\.id\)\)/.test(adminJs));
check('directory count reflects the exclusion', /allUsersCache\.length \+ ' accounts'/.test(adminJs));
check('account details hide the status toggle for self', /String\(user\.id\) === String\(session\.user\.id\) \? '' : '<button class="btn '[\s\S]{0,120}data-toggle-status/.test(adminJs));
check('server rejects self-suspension', /userId === auth\.user\.id && status === 'suspended'/.test(governance));
check('server returns a clear self-suspension error', /You cannot suspend your own account/.test(governance));

if (failures) { console.log('\n' + failures + ' check(s) FAILED'); process.exit(1); }
else { console.log('\nAll admin-user-directory checks passed'); }
