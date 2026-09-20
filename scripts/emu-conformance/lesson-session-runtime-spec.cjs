// scripts/emu-conformance/lesson-session-runtime-spec.cjs — load the real lesson
// session page with ALL of its scripts and fail on any runtime error.
//
// Why this exists: the other specs are static. They read source text, so they
// cannot see an `elements.X.addEventListener(...)` whose element was removed
// from the markup. Exactly that shipped once — removing the numbered step strip
// left an unguarded listener and the page threw "Cannot read properties of null
// (reading 'addEventListener')" on load. This spec would have caught it.
//
// How it works: generate a throwaway copy of the page under public/ with an
// error catcher first in <head> and a stub supabase (so it does not redirect to
// login), then drive it in headless Chrome and read back whatever was caught.
// The page's own scripts run for real; only the network boundary is stubbed.
//
// Requires Chrome. Skips with a clear notice when Chrome is not installed, so
// it stays portable; run it locally before shipping UI changes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const argPath = function (flag) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : null;
};
const PAGE = argPath('--page') || path.join(ROOT, 'public', 'lesson-take.html');
const CONTROLLER = argPath('--controller'); // optional override, for mutation runs

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  return candidates.find(function (p) { return fs.existsSync(p); }) || null;
}

const chrome = findChrome();
if (!chrome) {
  console.log('SKIP  lesson-session-runtime-spec: Chrome not found.');
  console.log('      Set CHROME_PATH to run this check; it is the only one that');
  console.log('      catches runtime errors from removed DOM elements.');
  process.exit(0);
}

// ── Build the harness ───────────────────────────────────────────────────────
const html = fs.readFileSync(PAGE, 'utf8');
const probeName = '__runtime-probe.html';
const probePath = path.join(ROOT, 'public', probeName);

const catcher = '<script>window.__errs=[];'
  + 'window.addEventListener("error",function(e){window.__errs.push("error: "+(e.message||e.error));});'
  + 'window.addEventListener("unhandledrejection",function(e){window.__errs.push("rejection: "+((e.reason&&e.reason.message)||e.reason));});'
  + 'var _ce=console.error;console.error=function(){try{window.__errs.push("console.error: "+Array.prototype.slice.call(arguments).join(" "));}catch(x){}return _ce.apply(console,arguments);};'
  + '</script>';

// A thenable that answers any query shape, plus a student profile so the page
// reaches its render path instead of bailing on auth.
const stub = '<script>(function(){'
  + 'var TABLES={user_profiles:{id:"u1",role:"student",account_status:"active",firstname:"Student",lastname:"One",email:"s@example.com"}};'
  + 'function chain(table){'
  + '  var result={data:TABLES[table]||null,error:null};'
  + '  var rows=TABLES[table]?[TABLES[table]]:[];'
  + '  function node(isList){'
  + '    var p={then:function(r){return Promise.resolve(isList?{data:rows,error:null}:result).then(r);},'
  + '      catch:function(){return Promise.resolve(isList?{data:rows,error:null}:result);},'
  + '      maybeSingle:function(){return Promise.resolve(result);},'
  + '      single:function(){return Promise.resolve(result);}};'
  + '    return new Proxy(p,{get:function(tg,k){if(k in tg)return tg[k];return function(){return node(true);};}});'
  + '  }'
  + '  return node(false);'
  + '}'
  + 'window.supabase={auth:{getSession:function(){return Promise.resolve({data:{session:{user:{id:"u1",email:"s@example.com"}}}});},'
  + '  onAuthStateChange:function(){return {data:{subscription:{unsubscribe:function(){}}}};}'
  + '  ,signOut:function(){return Promise.resolve({});}},from:function(tb){return chain(tb);}};'
  + '})();</script>';

// After load, exercise the interactive paths a passive load would miss: the
// keyboard shortcuts, the step buttons, and the start gate. Kept as a single
// flat callback — a nested one silently produced no probe when first written.
const report = [
  '<script>',
  'window.addEventListener("load", function () {',
  '  setTimeout(function () {',
  '    try {',
  '      ["n", "p", "c", "f", "f"].forEach(function (k) {',
  '        document.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));',
  '      });',
  '    } catch (e) { window.__errs.push("keydown: " + e.message); }',
  '    try {',
  '      ["prevSectionBtn", "nextSectionBtn", "doStartBtn", "checkChallengeBtn", "shortcutHintBtn", "focusModeBtn"].forEach(function (id) {',
  '        var el = document.getElementById(id);',
  '        if (el && !el.disabled) el.click();',
  '      });',
  '    } catch (e) { window.__errs.push("click: " + e.message); }',
  '    var lines = (window.__errs && window.__errs.length) ? window.__errs : ["NO RUNTIME ERRORS"];',
  '    var pre = document.createElement("pre");',
  '    pre.id = "probe";',
  '    pre.textContent = lines.join("\\n");',
  '    document.body.appendChild(pre);',
  '  }, 600);',
  '});',
  '</script>'
].join('\n');

let harness = html.replace('<head>', '<head>\n' + catcher);
harness = harness.replace('<script src="js/shared-sidebar.js"></script>', stub + '\n  <script src="js/shared-sidebar.js"></script>');
if (CONTROLLER) {
  harness = harness.replace('<script src="js/student-lesson.js"></script>', '<script src="' + CONTROLLER + '"></script>');
}
harness = harness.replace('</body>', report + '\n</body>');

try {
  fs.writeFileSync(probePath, harness);

  // Try the dev server first (its own origin, exactly like a real visit), then
  // fall back to file:// so the check still works with the server stopped.
  const urls = ['http://localhost:3000/' + probeName, 'file:///' + probePath.replace(/\\/g, '/')];

  function runChrome(url) {
    try {
      return execFileSync(chrome, [
        '--headless=new', '--disable-gpu', '--no-first-run',
        '--virtual-time-budget=9000', '--window-size=1600,1000',
        '--dump-dom', url
      ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (e) {
      return (e && e.stdout) ? String(e.stdout) : '';
    }
  }

  function readReport(dom) {
    const m = dom.match(/<pre[^>]*id="probe"[^>]*>([\s\S]*?)<\/pre>/);
    return m ? m[1]
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : '';
  }

  let report_ = '';
  let used = '';
  for (const url of urls) {
    const dom = runChrome(url);
    const r = readReport(dom);
    if (r) { report_ = r; used = url; break; }
  }

  check('the page ran far enough to report', report_.length > 0,
    report_ ? used : 'no probe produced (tried ' + urls.join(', ') + ')');
  check('no runtime errors on load or interaction',
    report_.indexOf('NO RUNTIME ERRORS') !== -1,
    report_.slice(0, 400));

  if (report_ && report_.indexOf('NO RUNTIME ERRORS') === -1) {
    console.log('--- captured ---');
    console.log(report_);
  }
} finally {
  try { fs.unlinkSync(probePath); } catch (e) {}
}

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
