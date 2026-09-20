// scripts/emu-conformance/emulator-ui-spec.cjs — Node battery for the
// emulator's input-wait terminal state.
//
// Bug guarded: on Run, termClear() inserts the idle "No output yet" teaching
// card into #terminal. When the program then blocks on input, only the
// `term-waiting` class is added, so with a read that prints nothing
// (INT 21h AH=08h never echoes) the idle card contradicted the caption and,
// being a block element, pushed the ::after block cursor onto its own line.
// The fix hides the card for the duration of the wait.
//
// These are static assertions over the real source: the CSS rule must exist,
// and the class it selects must be the exact class the JS toggles — renaming
// either side silently breaks the fix, which is the failure mode worth pinning.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public', 'emulator.html'), 'utf8');
const JS = fs.readFileSync(path.join(ROOT, 'public', 'js', '8086-emulator.js'), 'utf8');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ---- the idle card and the class name exist on both sides ----
check('the terminal markup starts with the idle "No output yet" card',
  /<div class="terminal"[^>]*>\s*<div class="empty-teach">[\s\S]*?No output yet/.test(HTML));

check('termClear() re-inserts the idle card (the reason it shows mid-run)',
  (function () {
    const m = JS.match(/function termClear\(\)\{([\s\S]*?)\n\}/);
    return !!m && m[1].indexOf('empty-teach') !== -1;
  })());

check('termWrite() clears the idle card when real output arrives',
  /termEl&&termEl\.querySelector\('\.empty-teach'\)[\s\S]{0,40}innerHTML=''/.test(JS));

const waitAdd = JS.match(/classList\.add\(\s*['"]([a-z-]+)['"]\s*\)/g) || [];
const waitClasses = waitAdd
  .map(function (s) { return /['"]([a-z-]+)['"]/.exec(s)[1]; })
  .filter(function (c) { return c.indexOf('wait') !== -1; });
check('the JS adds exactly one waiting-state class',
  waitClasses.length === 1, waitClasses);
const WAIT_CLASS = waitClasses[0];

check('the JS also removes that same waiting class when the wait ends',
  new RegExp('classList\\.remove\\(\\s*[\'"]' + WAIT_CLASS + '[\'"]\\s*\\)').test(JS));

// ---- the CSS must hide the idle card under that exact class ----
const hideRule = HTML.match(/\.terminal\.([a-z-]+)\s+\.empty-teach\s*\{([^}]*)\}/);
check('the stylesheet hides .empty-teach while the terminal is waiting',
  !!hideRule, hideRule && hideRule[0]);
check('the hide rule selects the class the JS actually toggles (no drift)',
  !!hideRule && hideRule[1] === WAIT_CLASS, { css: hideRule && hideRule[1], js: WAIT_CLASS });
check('the hide rule uses display:none',
  !!hideRule && /display\s*:\s*none/.test(hideRule[2]), hideRule && hideRule[2]);

// The hide must beat the base card styling `.terminal .empty-teach`.
check('the hide rule is more specific than the base card rule',
  (function () {
    const base = HTML.match(/\.terminal\s+\.empty-teach\s*\{/);
    if (!base || !hideRule) return false;
    const spec = function (sel) { return (sel.match(/\./g) || []).length; };
    return spec('.terminal.' + hideRule[1] + ' .empty-teach') > spec('.terminal .empty-teach');
  })());

// ---- the waiting affordances the card was competing with ----
check('the block cursor is drawn for the waiting state',
  /\.terminal\.term-waiting::after\s*\{[\s\S]{0,120}content:/.test(HTML));
check('the caption announces the wait',
  /waiting for input: click below and type/.test(JS));
check('the caption text is only swapped while the wait is marked',
  /cap\.dataset\.waiting==='1'/.test(JS));
check('the escape hatch is revealed on the wait transition',
  /getElementById\('input-wait-actions'\)[\s\S]{0,80}removeAttribute\('hidden'\)/.test(JS));

// ---- regression: the fix must not hide the card outside a wait ----
check('the hide rule is scoped to the waiting class (not bare .empty-teach)',
  !!hideRule && hideRule[0].indexOf('.terminal.' + WAIT_CLASS) === 0, hideRule && hideRule[0]);
check('no over-broad rule hides every .empty-teach',
  !/^\s*\.empty-teach\s*\{[^}]*display\s*:\s*none/m.test(HTML));

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
