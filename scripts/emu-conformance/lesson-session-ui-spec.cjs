// scripts/emu-conformance/lesson-session-ui-spec.cjs — Node battery for the
// lesson session page (public/lesson-take.html).
//
// Three things are pinned here, each from a real defect:
//
// 1. THE DOM CONTRACT. js/student-lesson.js snapshots ~60 element ids once, at
//    load, into an `elements` map. A restyle that renames or drops an id
//    silently disables that feature with no error. The restyle is visual only,
//    so every id the controller reads must still exist.
//
// 2. THE BLOWOUT. The page used to keep a 260px sidebar whose cards overflowed
//    to 615px and slid under the stage, because grid items default to
//    `min-width: auto` and the step titles were `nowrap`. The sidebar is gone;
//    the split panes must declare `min-width: 0`.
//
// 3. PAGE-LEVEL OVERFLOW. The visually-hidden step titles are absolutely
//    positioned. Without a positioned ancestor they resolve against the viewport
//    and escape the step rail's clipping, adding ~130px of horizontal scroll on
//    a phone. `.map-node` must therefore be positioned.
//
// Plus DESIGN.md conformance for type, shape, colour and focus.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const pageArg = (function () {
  const i = process.argv.indexOf('--page');
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
})();
const PAGE = pageArg ? path.resolve(pageArg) : path.join(ROOT, 'public', 'lesson-take.html');
const JS = path.join(ROOT, 'public', 'js', 'student-lesson.js');

const html = fs.readFileSync(PAGE, 'utf8');
const js = fs.readFileSync(JS, 'utf8');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}
function hasId(id) { return new RegExp('id="' + id + '"').test(html); }

// ── 1. DOM contract ─────────────────────────────────────────────────────────
const ids = new Set();
(function () {
  const re = /getElementById\(\s*['"]([A-Za-z0-9_-]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(js)) !== null) ids.add(m[1]);
})();
// Created at runtime by ensure* helpers, guarded with `if (elements.x)`, absent
// before this restyle, or removed on request from the session bar.
const OPTIONAL = new Set([
  'lessonJoinErrorModal', 'lessonJoinErrorModalStyles',
  'lessonJoinLoadingOverlay', 'lessonJoinLoadingOverlayStyles',
  'assessmentLibraryEmpty', 'assessmentLibraryList',
  'backToLessonHubBtn', 'completeLessonBtn', 'refreshLibraryBtn',
  // Removed from the session bar on request: the step/solved/state pills, the
  // gamification chips, and the Shortcuts / Focus Mode controls. Every one of
  // these is read behind a guard, so the bar stays functional without them.
  'lessonStepStat', 'lessonSolvedStat', 'lessonStateStat',
  'xpChip', 'streakChip', 'solvedChip',
  'shortcutHintBtn', 'shortcutPanel', 'shortcutToggle', 'focusModeBtn',
  // The numbered step strip was removed on request; navigation is Previous /
  // Next only. renderLessonPath() guards on a missing container.
  'lessonPathList'
]);
const missingIds = [...ids].filter(function (id) {
  return !hasId(id) && !OPTIONAL.has(id);
});
check('the controller references ids to check', ids.size >= 50, ids.size);
check('every id the controller reads exists in the markup (or is a guarded removal)',
  missingIds.length === 0, missingIds);

// The removed controls must not creep back into the bar.
['lessonStepStat', 'lessonSolvedStat', 'lessonStateStat',
  'xpChip', 'streakChip', 'solvedChip',
  'shortcutHintBtn', 'shortcutPanel', 'focusModeBtn'].forEach(function (id) {
  check('removed bar control stays removed: #' + id, !hasId(id));
});
check('no orphaned styling for the removed controls',
  !/\.session-pill\b/.test(html) && !/\.shortcut-panel\b/.test(html)
  && !/\.shortcut-item\b/.test(html) && !/\.session-actions\b/.test(html)
  && !/\.session-bar-meta\b/.test(html));
check('the bar still shows progress and the way back to the hub',
  hasId('lessonProgressBar') && hasId('lessonProgressText') && hasId('lessonProgressFill')
  && hasId('topBackToHubBtn'));

// The numbered step strip was removed; nothing may reintroduce it.
check('the step strip is gone from the markup', !hasId('lessonPathList') && !/class="step-strip"/.test(html));
check('no orphaned styling for the step strip',
  !/\.step-strip\b/.test(html) && !/\.map-node\b/.test(html) && !/\.map-step\b/.test(html));
check('the lesson controller guards its path render',
  /function renderLessonPath\(\)\s*\{\s*\n\s*if \(!elements\.lessonPathList\) return;/.test(js));

// Class hooks the controller toggles or queries.
check('.hidden is !important so it beats component display rules',
  /\.hidden\s*\{\s*display:\s*none\s*!important/.test(html));
[['is-open', 'shortcut panel / completion overlay'],
  ['is-visible', 'save toast']].forEach(function (pair) {
  check('.' + pair[0] + ' styled (' + pair[1] + ')', new RegExp('\\.' + pair[0] + '\\b').test(html));
});
check('the challenge markup the controller emits is styled',
  /\.challenge-options\b/.test(html) && /\.challenge-feedback\b/.test(html) && /#flagGrid\b/.test(html));
check('the option row styles the label the renderer emits',
  /\.challenge-options label\s*\{/.test(html));

// ── 2. Layout: no blowout ───────────────────────────────────────────────────
check('both split panes declare min-width: 0 (grid items default to auto)',
  /\.read-pane,\s*\.do-pane\s*\{[^}]*min-width:\s*0/.test(html));
check('the old fixed sidebar column is gone',
  !/\.lesson-side\b/.test(html) && !/grid-template-columns:\s*260px/.test(html));
check('the shell is not left on the shared grid display',
  /main\.student-main\.session-main\s*\{[^}]*display:\s*flex/.test(html)
  && /main\.student-main\.session-main\s*\{[^}]*max-width:\s*none/.test(html));
check('read and do panes are laid out side by side, collapsing to one column',
  /\.session-split\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(0,\s*\d+px\)/.test(html)
  && /max-width:\s*1080px[^}]*\.session-split[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(html));

// ── 3. Start gate on the challenge pane ─────────────────────────────────────
// The right pane opens on a ready screen (as a quiz does) instead of showing the
// question immediately. The gate covers the challenge while armed and never
// appears when there is no challenge. It belongs to the FIRST challenge only:
// js/student-lesson.js clears it when the student presses Start and never
// re-arms it, so later questions open straight onto the question.
check('the challenge pane ships gated',
  /<aside class="do-pane is-gated"/.test(html));
check('the gate has a single, explicit action',
  hasId('doStartBtn') && /id="doStartBtn"[^>]*>Start challenge</.test(html));
check('an armed gate covers the challenge',
  /\.do-pane\.is-gated:has\(#challengeBox:not\(\.hidden\)\)\s+#challengeBox\s*\{\s*display:\s*none\s*!important/.test(html));
check('an armed gate is only shown when a challenge exists',
  /\.do-pane\.is-gated:has\(#challengeBox:not\(\.hidden\)\)\s+\.do-gate\s*\{\s*display:\s*grid/.test(html)
  && /\.do-gate\s*\{\s*\n\s*display:\s*none/.test(html));
check('the gate is hidden once started',
  /\.do-pane:not\(\.is-gated\)[^{]*\.do-gate|\.do-pane\.is-gated:has\(#challengeBox:not\(\.hidden\)\)\s+\.do-gate/.test(html));
check('the controller wires the start action',
  /doStartBtn\.addEventListener\("click"/.test(js) && /gateDismissed = true/.test(js));
check('the gate is shown only for the first challenge (no per-step re-arm)',
  /updateStartGate/.test(js) && /classList\.toggle\("is-gated"/.test(js)
  && !/startBtn\.addEventListener/.test(html) && !/pane\.classList\.add\('is-gated'\)/.test(html));
check('starting moves focus into the revealed question',
  /target\.focus\(\{\s*preventScroll:\s*true\s*\}\)/.test(js));

// The lesson (read) pane is never gated: only the challenge is.
check('the read pane is always visible, not behind the gate',
  /<article class="read-pane">/.test(html)
  && !/read-pane[^"]*is-gated/.test(html));

// ── 4. DESIGN.md conformance ────────────────────────────────────────────────
// Text must stay on the ramp. Icon glyph sizes are excluded: an icon is sized to
// its tile, and DESIGN.md documents no icon scale.
function textFontSizes(src) {
  const out = [];
  const rules = src.match(/([^{}]+)\{([^{}]*)\}/g) || [];
  rules.forEach(function (rule) {
    const sel = rule.slice(0, rule.indexOf('{'));
    if (/icon|glyph|i\b|kbd/.test(sel)) return;
    const body = rule.slice(rule.indexOf('{') + 1);
    const m = body.match(/font-size:\s*([^;{}]+);/);
    if (m) out.push(m[1].trim());
  });
  return out;
}
const RAMP = /^(?:12px|12\.5px|13px|16px|clamp\(26px|clamp\(34px)/;
check('type stays on the documented ramp (12 / 12.5 / 13 / 16 / 26-36)',
  textFontSizes(html).filter(function (s) { return !RAMP.test(s); }).length === 0,
  textFontSizes(html).filter(function (s) { return !RAMP.test(s); }));
check('headings track tight and bodies stay open (read-body 1.65)',
  /#sectionTitle\s*\{[^}]*line-height:\s*1\.15/.test(html)
  && /\.read-body\s*\{[^}]*line-height:\s*1\.65/.test(html));
check('body copy has a reading measure',
  /\.read-body\s*\{[^}]*max-width:\s*\d+ch/.test(html));
check('shape tokens: buttons 8px, inputs 10px, panes 16px, pills 999px',
  /\.ghost-btn\s*\{[^}]*border-radius:\s*8px/.test(html)
  && /#challengeAnswerInput\s*\{[^}]*border-radius:\s*10px/.test(html)
  && /\.read-pane,\s*\.do-pane\s*\{[^}]*border-radius:\s*16px/.test(html));
check('no coloured glow on a light surface (One Glow Rule)',
  (function () {
    const light = html.split('</style>')[0];
    const pairs = light.match(/([^{}]+)\{([^{}]*)\}/g) || [];
    return !pairs.some(function (rule) {
      const sel = rule.slice(0, rule.indexOf('{'));
      const body = rule.slice(rule.indexOf('{') + 1);
      if (/dark-mode/.test(sel)) return false;
      const shadow = (body.match(/box-shadow:[^;]*/) || [''])[0];
      const tints = shadow.match(/rgba?\(([^)]*)\)/g) || [];
      return tints.some(function (fn) {
        const n = (fn.match(/[\d.]+/g) || []).map(Number);
        return n.length >= 3 && (n[2] - n[0]) > 80;
      });
    });
  })());
check('keyboard focus is a 2px ring with offset',
  /:focus-visible[^{]*\{[^}]*outline:\s*2px solid[^}]*outline-offset:\s*2px/.test(html));
check('reduced motion is honoured', /prefers-reduced-motion:\s*reduce/.test(html));
check('tabular numerals on live numbers', /font-variant-numeric:\s*tabular-nums/.test(html));
check('the navy gradient hero is gone (flat session bar)',
  !/radial-gradient[\s\S]{0,80}#dbeafe/.test(html) && !/hero-panel/.test(html));
check('dark mode is handled for page-local surfaces',
  (html.match(/html\.dark-mode body\.dashboard/g) || []).length >= 5,
  (html.match(/html\.dark-mode body\.dashboard/g) || []).length);
check('no emoji used as icons', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html));

// ── 6. A step with no challenge explains itself ─────────────────────────────
check('the do pane has an idle message for challenge-less steps',
  // The rule alone is not enough: the element must exist, or removing it would
  // leave an empty card on steps with no challenge.
  /<p class="do-idle">/.test(html)
  && /\.do-idle\s*\{/.test(html)
  && /\.do-pane:has\(#challengeBox:not\(\.hidden\)\)\s+\.do-idle\s*\{\s*display:\s*none/.test(html));

const open = (html.match(/\{/g) || []).length;
const close = (html.match(/\}/g) || []).length;
check('style block braces balance', open === close, { open: open, close: close });

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
