// scripts/emu-conformance/series-path-ui-spec.cjs — Node battery for the topic
// path page (public/series-take.html).
//
// The page had three defects, each pinned here so it cannot come back:
//   1. The shell collapsed. `.student-theme .student-main { display: grid }`
//      (dashboard.css) capped the main column at content width, so the path
//      container rendered ~64px wide instead of ~520px. The page must claim its
//      own width/max-width, or the layout silently shrinks.
//   2. Two coordinate systems. The route SVG was scaled to the container width
//      while the nodes were placed in page pixels, so the line could not meet
//      the circles. Both must now use ONE system: viewBox 0..100 with
//      preserveAspectRatio="none", and nodes positioned by percent.
//   3. DESIGN.md violations: a blurred blue glow on a light surface ("light
//      surfaces never glow"), and locked nodes that were near-invisible.
//
// Static assertions plus an executed-geometry check on the real source.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
// `--page <path>` lets a mutation harness run this against a throwaway copy.
const pageArg = (function () {
  const i = process.argv.indexOf('--page');
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
})();
const PAGE = pageArg ? path.resolve(pageArg) : path.join(ROOT, 'public', 'series-take.html');
const html = fs.readFileSync(PAGE, 'utf8');

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Shell must not collapse
// ─────────────────────────────────────────────────────────────────────────────
check('the page claims its own main column width',
  /main\.student-main\.series-main\s*\{[^}]*width:\s*100%/.test(html)
  && /main\.student-main\.series-main\s*\{[^}]*max-width:\s*none/.test(html));
check('the main column is not left on the shared grid display',
  /main\.student-main\.series-main\s*\{[^}]*display:\s*flex/.test(html));
check('the shell runs full-bleed with fluid gutters',
  /main\.student-main\.series-main\s*\{[^}]*max-width:\s*none/.test(html)
  && /main\.student-main\.series-main\s*\{[^}]*padding:\s*24px clamp\(/.test(html));
// Without this the path can never be wide enough to lay a route on.
check('the path container has a real width budget',
  /\.duo-path\s*\{[^}]*max-width:\s*520px/.test(html)
  && /\.duo-path\s*\{[^}]*width:\s*100%/.test(html));

// ─────────────────────────────────────────────────────────────────────────────
// 2. One coordinate system for route + nodes
// ─────────────────────────────────────────────────────────────────────────────
check('the route SVG viewBox spans 0..100 horizontally',
  /viewBox='0 0 100 |viewBox="0 0 100 /.test(html));
check('the SVG maps viewBox x linearly onto the container (no aspect scaling)',
  /preserveAspectRatio='none'/.test(html));
check('strokes do not scale with the non-uniform viewBox',
  /vector-effect='non-scaling-stroke'/.test(html));
check('nodes are positioned by percentage, not page pixels',
  /var left = nodeX\(i\)\.toFixed\(2\) \+ '%';/.test(html)
  && /style='left:" \+ left/.test(html));
check('a node is centred on its point via transform, not a pixel offset',
  /\.duo-step\s*\{[^}]*transform:\s*translate\(-50%,\s*-50%\)/.test(html));
check('the route x and the node x come from the same function',
  (function () {
    const calls = (html.match(/nodeX\(/g) || []).length;
    // defined once, used by both the route path builder and the node placement
    return calls >= 4 && /'M ' \+ nodeX\(0\)\.toFixed\(2\)/.test(html);
  })(),
  (html.match(/nodeX\(/g) || []).length + ' uses');
check('the label hangs outside the node box so the route cannot cross it',
  /\.duo-meta\s*\{[^}]*position:\s*absolute[^}]*left:\s*calc\(100% \+ 14px\)/.test(html));
// The route band is confined left; anything swinging past ~half the container
// would run under the labels.
check('the route stays in the left band, clear of the labels', (function () {
  const m = html.match(/var CENTRE = (\d+);/);
  const a = html.match(/var AMP = (\d+);/);
  if (!m || !a) return false;
  return Number(m[1]) + Number(a[1]) <= 50;
})(), { centre: (html.match(/var CENTRE = (\d+);/) || [])[1], amp: (html.match(/var AMP = (\d+);/) || [])[1] });

// Execute the real geometry helpers: nodes must be evenly pitched, in order,
// and inside the container.
(function () {
  // Slice from the PITCH constants through the pathHeight helper. Matching on a
  // literal block would break on comment/whitespace changes, so slice by
  // markers instead.
  const start = html.indexOf('var PITCH =');
  const endMarker = 'function pathHeight(count) {';
  const end = html.indexOf(endMarker, start);
  const src = (start === -1 || end === -1) ? '' : html.slice(start, html.indexOf('}', html.indexOf('return', end)) + 1);
  if (!src || src.indexOf('function nodeX') === -1 || src.indexOf('function pathHeight') === -1) {
    check('geometry helpers extracted for execution', false, src.length);
    return;
  }
  const sb = {};
  vmCreate(sb);
  sb.eval(src + '\n__geo = { nodeX: nodeX, nodeY: nodeY, pathHeight: pathHeight };');
  const geo = sb.__geo;
  check('geometry helpers extracted for execution', !!geo && typeof geo.nodeX === 'function');

  const xs = [], ys = [];
  for (let i = 0; i < 7; i++) { xs.push(geo.nodeX(i)); ys.push(geo.nodeY(i)); }
  check('every node x is a percentage inside the container',
    xs.every(function (x) { return x > 0 && x < 100; }), xs.map(function (x) { return Math.round(x); }));
  check('node x never reaches the label band (stays left of 50%)',
    xs.every(function (x) { return x < 50; }), Math.max.apply(null, xs).toFixed(1));
  check('nodes are evenly pitched down the path',
    (function () {
      const gaps = [];
      for (let i = 1; i < ys.length; i++) gaps.push(ys[i] - ys[i - 1]);
      return gaps.every(function (g) { return g === gaps[0] && g > 0; });
    })(), ys[1] - ys[0]);
  check('the path height covers the first and last node',
    geo.pathHeight(7) > ys[6] && geo.pathHeight(7) >= ys[6] + 30,
    { height: geo.pathHeight(7), lastNodeY: ys[6] });
  check('a single-lesson path still has a sane height',
    geo.pathHeight(1) > 0 && geo.pathHeight(1) < 200, geo.pathHeight(1));
})();

function vmCreate(sb) {
  const vm = require('vm');
  sb.console = console;
  vm.createContext(sb);
  sb.eval = function (code) { vm.runInContext(code, sb); };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. DESIGN.md compliance
// ─────────────────────────────────────────────────────────────────────────────
// The ban is on COLOURED glow on a light surface, not on elevation: DESIGN.md's
// Lift (rgba(15,23,42,...)) and quiz-pop (0 10px 28px rgba(15,23,42,...)) tokens
// are documented and allowed. Flag a blue-tinted shadow (b - r > 80), which is
// what the old `0 6px 0 #1d4ed8, 0 10px 26px rgba(37,99,235,.35)` was.
function colouredGlowsIn(src) {
  const light = src.split('</style>')[0];
  const pairs = light.match(/([^{}]+)\{([^{}]*)\}/g) || [];
  const out = [];
  pairs.forEach(function (rule) {
    const sel = rule.slice(0, rule.indexOf('{'));
    const body = rule.slice(rule.indexOf('{') + 1);
    if (/dark-mode/.test(sel)) return;
    const shadow = (body.match(/box-shadow:[^;]*/) || [''])[0];
    if (!shadow) return;
    const tints = shadow.match(/rgba?\(([^)]*)\)/g) || [];
    const blue = tints.some(function (fn) {
      const nums = (fn.match(/[\d.]+/g) || []).map(Number);
      if (nums.length < 3) return false;
      return (nums[2] - nums[0]) > 80;
    });
    if (blue) out.push(sel.trim().replace(/\s+/g, ' ').slice(-40) + ' :: ' + shadow.replace(/\s+/g, ' ').slice(0, 70));
  });
  return out;
}
check('no coloured glow on a light surface (One Glow Rule)',
  colouredGlowsIn(html).length === 0, colouredGlowsIn(html));
check('neutral elevation tokens are still allowed (Lift / quiz-pop)',
  /box-shadow:\s*var\(--lift\)/.test(html),
  /box-shadow:\s*var\(--lift\)/.test(html));
check('raised feel uses a solid lower edge, not a glow',
  /\.duo-node\.current\s*\{[^}]*box-shadow:\s*0 5px 0/.test(html));
check('locked nodes are legible: Wash fill + definite border + muted glyph',
  /\.duo-node\.locked\s*\{[^}]*background:\s*#f1f5f9/.test(html)
  && /\.duo-node\.locked\s*\{[^}]*border-color:\s*#cbd5e1/.test(html)
  && /\.duo-node\.locked\s*\{[^}]*color:\s*var\(--muted\)/.test(html));
check('state colors come from the documented semantics',
  /\.duo-node\.done\s*\{[^}]*background:\s*#16a34a/.test(html)   // Pass Green
  && /\.duo-node\.current\s*\{[^}]*background:\s*#3b82f6/.test(html)); // Signal Blue
check('shapes follow the system: 16px panel, 8px buttons, 999px pills',
  /\.series-panel\s*\{[^}]*border-radius:\s*16px/.test(html)
  && /\.duo-cta\s*\{[^}]*border-radius:\s*8px/.test(html)
  && /\.journey-bar\s*\{[^}]*border-radius:\s*999px/.test(html));
check('dark mode is handled for the page-local surfaces',
  (html.match(/html\.dark-mode body\.dashboard/g) || []).length >= 4,
  (html.match(/html\.dark-mode body\.dashboard/g) || []).length);
check('reduced motion is honoured',
  /prefers-reduced-motion:\s*reduce/.test(html));
check('keyboard focus is a 2px ring with offset',
  /\.duo-node:focus-visible\s*\{[^}]*outline:\s*2px solid[^}]*outline-offset:\s*3px/.test(html));
check('no emoji used as icons', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html));

// ─────────────────────────────────────────────────────────────────────────────
// 4. Contract: these ids are addressed by the inline script
// ─────────────────────────────────────────────────────────────────────────────
['seriesTitle', 'journeyStats', 'journeyPct', 'journeyBarFill', 'seriesFeedback', 'seriesMap'].forEach(function (id) {
  check('required id present: #' + id, new RegExp('id="' + id + '"').test(html));
});
check('the shared sidebar mount is present', /id="sharedSidebarMount"/.test(html));
check('the sidebar marks the lesson page active', /data-active-page="lesson"/.test(html));
check('no stale .map-wrap / .eyebrow / .duo-pop.is-current leftovers',
  !/class="[^"]*map-wrap/.test(html) && !/class="eyebrow"/.test(html) && !/is-current/.test(html));
// Assert the call is really made, not just that the helper exists — a stubbed
// `return ""` would otherwise pass while every failure showed a blank panel.
check('an empty topic gets an empty state, not a blank panel',
  /function emptyState\(/.test(html)
  && /dashboard-empty-state--panel/.test(html)
  && (html.match(/box\.innerHTML = emptyState\(/g) || []).length >= 3,
  (html.match(/box\.innerHTML = emptyState\(/g) || []).length + ' call site(s)');

// ── The popup must actually be EMITTED, not just built ───────────────────────
// Regression: the step template built the popup markup into `pop` but never
// interpolated it, so the page rendered fine and every node was silently inert
// (the click handler bails on a missing .duo-pop). Styling checks could not see
// this; the markup has to be asserted.
check('the step template interpolates the built popup markup',
  /\+\s*pop\s*\+/.test(html), (html.match(/\+\s*pop\s*\+/g) || []).length + ' interpolation(s)');
check('each step emits a .duo-pop element',
  /class='duo-pop/.test(html) || /class="duo-pop/.test(html));
check('the emitted popup is wrapped by the step it belongs to',
  (function () {
    const s = html.indexOf('var left = nodeX(i).toFixed(2)');
    const e = html.indexOf('}).join(\'\')', s);
    if (s === -1 || e === -1) return false;
    const tpl = html.slice(s, e);
    const stepOpen = tpl.indexOf("duo-step");
    const popAt = tpl.indexOf('duo-pop');
    const stepClose = tpl.lastIndexOf("'</div>'");
    return stepOpen !== -1 && popAt !== -1 && popAt > stepOpen && popAt < stepClose;
  })());
check('the click handler still looks the popup up inside the step',
  /st\.querySelector\('\.duo-pop'\)/.test(html));

// A popup must not be trapped under neighbouring nodes. `.duo-step` uses
// `transform`, which creates a stacking context, so the popup's own z-index is
// scoped to its step and later steps paint over it. The open step must be lifted.
check('the step holding an open popup is lifted above its siblings',
  /\.duo-step:has\(\.duo-pop:not\(\[hidden\]\)\)\s*\{[^}]*z-index:\s*[2-9]/.test(html));
check('steps carry a base z-index so the lift is meaningful',
  /\.duo-step\s*\{[^}]*z-index:\s*1/.test(html));
check('a missing popup would be silently inert, so the count must be clamped by data',
  /box\.innerHTML = buildCanvas\(lessons\.length, maxU\) \+ steps;/.test(html));
check('the empty-state helper is not stubbed out',
  (function () {
    const s = html.indexOf('function emptyState(title, copy) {');
    if (s === -1) return false;
    const body = html.slice(s, html.indexOf('\n      }', s));
    return /dashboard-empty-state--panel/.test(body) && !/^\s*return "";/.test(body.slice(body.indexOf('{') + 1));
  })());
check('a bad or missing series shows a message instead of failing silently',
  /missing its topic id/.test(html) && /could not find this topic/i.test(html));

// Balancing check so a truncated style block cannot pass the rest
const open = (html.match(/\{/g) || []).length;
const close = (html.match(/\}/g) || []).length;
check('style block braces balance', open === close, { open: open, close: close });

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
