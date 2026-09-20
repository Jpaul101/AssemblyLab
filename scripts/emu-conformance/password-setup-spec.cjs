// scripts/emu-conformance/password-setup-spec.cjs — regression battery for the
// first-sign-in "Create your password" page (public/js/password-setup.js).
//
// Why this exists: the Save button ships `disabled` in set-password.html and
// updateRequirements() is the only thing that can enable it, but nothing wired
// the two password fields to it. The checklist and the button froze at their
// initial empty-password values, so a student who typed a fully valid password
// still saw a disabled button, and a disabled submit button swallows the click
// outright — no submit, no error message, nothing. The sibling page
// password-recovery.js did wire them; this page did not.
//
// Node only, no jsdom: loads the REAL public/js/password-setup.js against a DOM
// stub and drives it the way a browser would (input events, then submit).
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'public', 'js', 'password-setup.js');
const PAGE = path.join(ROOT, 'public', 'set-password.html');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ── Minimal DOM ───────────────────────────────────────────────────────────
function makeEl(id) {
  const el = {
    id, value: '', textContent: '', className: '', type: 'password', disabled: false,
    dataset: {}, style: {}, _attrs: {}, _listeners: {},
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
    removeAttribute(k) { delete this._attrs[k]; },
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
    // test-only: fire listeners like a real browser event
    dispatch(t) { (this._listeners[t] || []).slice().forEach((fn) => fn({ preventDefault() {}, target: this })); },
  };
  return el;
}

// Fresh page state per scenario.
function boot() {
  const els = {};
  const docListeners = {};
  const documentStub = {
    readyState: 'loading',
    body: makeEl('body'),
    getElementById(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; },
    createElement: (t) => makeEl(t),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(t, fn) { (docListeners[t] = docListeners[t] || []).push(fn); },
  };

  const calls = { updateUser: [], rpc: [], redirects: [] };
  const session = { user: { id: 'user-1', email: 'bcarlfernando.04@gmail.com' } };

  const supabase = {
    auth: {
      getSession: async () => ({ data: { session } }),
      updateUser: async (payload) => { calls.updateUser.push(payload); return {}; },
      signOut: async () => ({}),
    },
    from() {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { role: 'student', must_change_password: true } }),
          }),
        }),
      };
    },
    rpc: async (name) => { calls.rpc.push(name); return {}; },
  };

  const sandbox = {
    console,
    document: documentStub,
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout: (fn) => { calls.redirects.push('timer'); return 0; },
    clearTimeout: () => {},
    Promise, Object, Boolean, String, Array,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.supabase = supabase;
  sandbox.window.location = {
    _href: '',
    get href() { return this._href; },
    set href(v) { this._href = v; calls.redirects.push(v); },
    replace(v) { calls.redirects.push(v); },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(SCRIPT, 'utf8'), sandbox, { filename: 'password-setup.js' });

  return {
    els, documentStub, sandbox, calls, session,
    // Run the page's DOMContentLoaded handler (init()) and let its awaits settle.
    async init() {
      for (const fn of docListeners.DOMContentLoaded || []) await fn();
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
    // Type into a field the way a browser does: set the value, then fire input.
    type(id, value) {
      const f = documentStub.getElementById(id);
      f.value = value;
      f.dispatch('input');
      return f;
    },
    submitForm() { documentStub.getElementById('passwordSetupForm').dispatch('submit'); },
  };
}

const VALID = '@A12345678a';
const VALID_ALT = '@A12345678b';

(async function main() {
  // ── 0. The page really does ship the button disabled ─────────────────────
  const page = fs.readFileSync(PAGE, 'utf8');
  check('set-password.html ships the Save button disabled',
    /id="passwordSetupBtn"[^>]*\sdisabled/.test(page), (page.match(/id="passwordSetupBtn"[^>]*/) || [])[0]);
  check('both password fields exist on the page',
    /id="newPassword"/.test(page) && /id="confirmNewPassword"/.test(page));

  // ── 1. Baseline: untouched page leaves the button disabled ───────────────
  let t = boot();
  await t.init();
  check('email is shown from the session', t.els.setupEmail && t.els.setupEmail.textContent === 'bcarlfernando.04@gmail.com',
    t.els.setupEmail && t.els.setupEmail.textContent);
  check('temp-password note is visible for must_change_password',
    !t.els.setupTempNote || t.els.setupTempNote.style.display !== 'none', t.els.setupTempNote && t.els.setupTempNote.style.display);
  check('button starts disabled with empty fields', t.els.passwordSetupBtn.disabled === true);
  check('requirements start invalid',
    ['reqLength', 'reqUpper', 'reqNumber', 'reqSpecial', 'reqMatch'].every((id) => t.els[id].className === 'invalid'));

  // ── 2. THE REGRESSION: typing must re-evaluate the button ────────────────
  t = boot();
  await t.init();
  t.type('newPassword', VALID);
  // Only the first field is filled: still not matchable, so still disabled.
  check('button stays disabled until the confirmation matches',
    t.els.passwordSetupBtn.disabled === true, t.els.passwordSetupBtn.disabled);
  check('match requirement is not yet valid', t.els.reqMatch.className === 'invalid');

  t.type('confirmNewPassword', VALID);
  check('typing flips every requirement to valid',
    ['reqLength', 'reqUpper', 'reqNumber', 'reqSpecial', 'reqMatch'].every((id) => t.els[id].className === 'valid'),
    ['reqLength', 'reqUpper', 'reqNumber', 'reqSpecial', 'reqMatch'].map((id) => id + '=' + t.els[id].className).join(' '));
  check('typing a valid password ENABLES the Save button (the regression)',
    t.els.passwordSetupBtn.disabled === false, t.els.passwordSetupBtn.disabled);

  // ── 3. Each rule is wired to the field, not just "all valid" ─────────────
  const CASES = [
    ['reqLength', 'Aa1!aaa'], ['reqUpper', 'aa1!aaaa'], ['reqNumber', 'Aa!aaaaa'], ['reqSpecial', 'Aa1aaaaa'],
  ];
  for (const [id, bad] of CASES) {
    const s = boot();
    await s.init();
    s.type('newPassword', bad);
    s.type('confirmNewPassword', bad);
    check(bad + ' leaves ' + id + ' invalid', s.els[id].className === 'invalid', s.els[id].className);
    check(bad + ' keeps the button disabled', s.els.passwordSetupBtn.disabled === true);
  }

  // ── 4. A mismatched confirmation keeps the button disabled ───────────────
  t = boot();
  await t.init();
  t.type('newPassword', VALID);
  t.type('confirmNewPassword', VALID_ALT);
  check('mismatched confirmation keeps reqMatch invalid', t.els.reqMatch.className === 'invalid');
  check('mismatched confirmation keeps the button disabled', t.els.passwordSetupBtn.disabled === true);
  // ...and correcting it enables the button.
  t.type('confirmNewPassword', VALID);
  check('correcting the confirmation enables the button', t.els.passwordSetupBtn.disabled === false);

  // ── 5. Submitting a valid form actually changes the password ─────────────
  t = boot();
  await t.init();
  t.type('newPassword', VALID);
  t.type('confirmNewPassword', VALID);
  t.submitForm();
  await new Promise((r) => setImmediate(r));
  check('submit calls auth.updateUser with the new password',
    t.calls.updateUser.length === 1 && t.calls.updateUser[0].password === VALID, t.calls.updateUser);
  check('submit clears the must_change_password flag via the RPC',
    t.calls.rpc.indexOf('complete_password_setup') !== -1, t.calls.rpc);
  check('success message is shown', /Password saved/.test(t.els.setupMessage.textContent), t.els.setupMessage.textContent);
  check('a redirect to the dashboard is scheduled', t.calls.redirects.length > 0, t.calls.redirects);

  // ── 6. Submitting an invalid form changes nothing and explains why ───────
  t = boot();
  await t.init();
  t.type('newPassword', 'weak');
  t.type('confirmNewPassword', 'weak');
  t.submitForm();
  await new Promise((r) => setImmediate(r));
  check('invalid submit never calls updateUser', t.calls.updateUser.length === 0, t.calls.updateUser);
  check('invalid submit shows the requirements message', /meets all requirements/.test(t.els.setupMessage.textContent),
    t.els.setupMessage.textContent);

  // ── 7. No session → straight back to the login page ─────────────────────
  t = boot();
  t.sandbox.window.supabase.auth.getSession = async () => ({ data: { session: null } });
  await t.init();
  check('signed-out visitor is redirected to login.html',
    t.calls.redirects.indexOf('login.html') !== -1, t.calls.redirects);

  console.log('');
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();
