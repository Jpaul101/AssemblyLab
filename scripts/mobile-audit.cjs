#!/usr/bin/env node
/*
 * Mobile layout audit (offline; no Supabase connection required).
 *
 * Loads a real page from /public in headless Chrome with a stubbed Supabase
 * client, then measures whether the document is taller than its actual content
 * (i.e. you can scroll into empty space) and whether it overflows horizontally.
 *
 * Usage:
 *   node scripts/mobile-audit.cjs                              # dashboard @390x844
 *   node scripts/mobile-audit.cjs student-home.html 390 844
 *   node scripts/mobile-audit.cjs --sweep professor-dashboard.html
 *
 * Exit code 1 when a page fails, so it can gate CI.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const PUB = path.join(__dirname, '..', 'public'); // audit target directory
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const CHROME = process.env.CHROME_PATH || CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME) {
  console.error('Chrome not found. Set CHROME_PATH to a Chrome/Chromium executable.');
  process.exit(2);
}

// A few px of sub-pixel rounding is not a bug; real dead space is hundreds of px.
const TRAILING_TOLERANCE = 8;
const OVERFLOW_TOLERANCE = 1;
const SWEEP_WIDTHS = [360, 390, 430, 500, 620, 768, 820, 1024, 1280, 1440];

const STUB = `<script>
window.__errs = [];
window.onerror = function (m, s, l, c) { window.__errs.push(String(m) + ' @' + (s || '') + ':' + l); };
(function () {
  var IMG = "data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2232%22 height=%2232%22><rect width=%2232%22 height=%2232%22 rx=%2216%22 fill=%22%232563eb%22/></svg>";
  var db = {
    user_profiles: [
      { id: "t1", role: "professor", approved: true, firstname: "John Paul", lastname: "Santos", email: "t@x.com" },
      { id: "u1", firstname: "John Paul", lastname: "Santos", profilePhotoUrl: "", profilePhotoDataUrl: "" },
      { id: "u2", firstname: "Maria", lastname: "Lopez", profilePhotoUrl: IMG, profilePhotoDataUrl: "" }
    ],
    quizzes: [
      { id: "q1", title: "8086 Registers Quiz", status: "published", createdBy: "t1", created_by: "t1" },
      { id: "q2", title: "Midterm Review Quiz", status: "published", createdBy: "t1", created_by: "t1" },
      { id: "q3", title: "Draft Quiz", status: "draft", createdBy: "t1", created_by: "t1" }
    ],
    quiz_attempts: [
      { id: "a1", quizId: "q1", quiz_id: "q1", user_id: "u1", studentName: "John Paul Santos", percent: 35 },
      { id: "a2", quizId: "q1", quiz_id: "q1", user_id: "u2", studentName: "Maria Lopez", percent: 93 },
      { id: "a3", quizId: "q2", quiz_id: "q2", user_id: "u1", studentName: "John Paul Santos", percent: 0 },
      { id: "a4", quizId: "q2", quiz_id: "q2", user_id: "u3", studentName: "No Profile Student", percent: 58 }
    ],
    lessons: [
      { id: "l1", title: "Four main computer components", status: "published", series_id: "s1", created_by: "t1" },
      { id: "l2", title: "What is computer architecture?", status: "published", series_id: "s1", created_by: "t1" },
      { id: "l3", title: "Inside the CPU", status: "published", series_id: "s2", created_by: "t1" },
      { id: "l4", title: "Free floating lesson", status: "published", series_id: null, created_by: "t1" }
    ],
    lesson_series: [
      { id: "s1", title: "Computer Architecture Basics", status: "published", created_by: "t1", updated_at: "2026-09-13T02:00:00Z", created_at: "2026-09-01T02:00:00Z" },
      { id: "s2", title: "Inside the CPU", status: "published", created_by: "t1", updated_at: "2026-09-12T02:00:00Z", created_at: "2026-09-02T02:00:00Z" }
    ],
    classes: [{ id: "c1", title: "comp org", professor_id: "t1" }, { id: "c2", title: "hijn", professor_id: "t1" }],
    quiz_assignments: [{ quiz_id: "q1", class_id: "c1" }, { quiz_id: "q2", class_id: "c1" }],
    class_students: [{ class_id: "c1", student_id: "u1" }, { class_id: "c1", student_id: "u2" }, { class_id: "c2", student_id: "u1" }],
    lesson_progress: []
  };
  function mk(table) {
    var rows = db[table] || [], fs_ = [];
    var b = {
      select: function () { return b; },
      eq: function (c, v) { fs_.push(function (r) { return String(r[c]) === String(v); }); return b; },
      neq: function (c, v) { fs_.push(function (r) { return String(r[c]) !== String(v); }); return b; },
      in: function (c, vs) { fs_.push(function (r) { return (vs || []).map(String).indexOf(String(r[c])) !== -1; }); return b; },
      gte: function () { return b; }, lte: function () { return b; }, or: function () { return b; },
      order: function () { return b; }, limit: function () { return b; },
      single: function () { var o = rows.filter(function (r) { return fs_.every(function (f) { return f(r); }); }); return Promise.resolve({ data: o[0] || null, error: null }); },
      maybeSingle: function () { var o = rows.filter(function (r) { return fs_.every(function (f) { return f(r); }); }); return Promise.resolve({ data: o[0] || null, error: null }); },
      insert: function () { return b; }, update: function () { return b; }, delete: function () { return b; },
      then: function (res, rej) { var o = rows.filter(function (r) { return fs_.every(function (f) { return f(r); }); }); return Promise.resolve({ data: o, error: null, count: o.length }).then(res, rej); }
    };
    return b;
  }
  window.supabase = {
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: { user: { id: "t1", email: "t@x.com" } } }, error: null }); },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; }
    },
    from: mk
  };
})();
<\/script>`;
const MEASURE = `(function () {
  function r(el) { var b = el.getBoundingClientRect(); return { top: Math.round(b.top + window.scrollY), bottom: Math.round(b.bottom + window.scrollY), h: Math.round(b.height) }; }
  function lab(el) { var s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; var c = el.getAttribute && el.getAttribute('class'); if (c) s += '.' + c.trim().split(' ').filter(Boolean).slice(0, 2).join('.'); return s; }
  var doc = document.documentElement, main = document.querySelector('main');
  var out = { href: location.href, ready: document.readyState, innerWidth: innerWidth, innerHeight: innerHeight, errs: window.__errs || [], sections: [], below: [], appChildren: [] };
  out.scrollHeight = doc.scrollHeight;
  out.scrollWidth = doc.scrollWidth;
  out.hOverflow = out.scrollWidth - innerWidth;
  if (main) {
    out.mainBottom = Math.round(main.getBoundingClientRect().bottom + window.scrollY);
    out.trailing = out.scrollHeight - out.mainBottom;
    var list = main.querySelectorAll(':scope > section');
    for (var i = 0; i < list.length; i++) { out.sections.push(lab(list[i]) + ' h=' + r(list[i]).h + ' flex=' + getComputedStyle(list[i]).flex); }
    var all = document.querySelectorAll('body *');
    for (var k = 0; k < all.length; k++) { var b = r(all[k]); if (b.h <= 0 || b.bottom <= out.mainBottom + 1) continue; out.below.push(lab(all[k]) + ' bottom=' + b.bottom + ' h=' + b.h + ' pos=' + getComputedStyle(all[k]).position); }
  }
  var app = document.querySelector('.student-app, .emulator-app');
  if (app) { for (var j = 0; j < app.children.length; j++) { out.appChildren.push(lab(app.children[j]) + '(h=' + r(app.children[j]).h + ')'); } }
  return JSON.stringify(out);
})()`;

const SUPABASE_BLOCK_START = '<!-- Supabase Client -->';
const SUPABASE_CONFIG_TAG = '<script src="supabase-config.min.js"></script>';
const SUPABASE_CDN_TAG = /<script[^>]+src="[^"]*supabase[^"]*"[^>]*>\s*<\/script>/gi;

// The stub must claim the identity the page expects, or the page bounces to login.
function stubFor(pageFile) {
  if (!/student/i.test(pageFile)) return STUB;
  return STUB
    .replace('{ id: "t1", role: "professor", approved: true,', '{ id: "u1", role: "student", approved: true,')
    .replace('user: { id: "t1", email: "t@x.com" }', 'user: { id: "u1", email: "s@x.com" }');
}

function buildHarness(pageFile) {
  let html = fs.readFileSync(path.join(PUB, pageFile), 'utf8');
  const s = html.indexOf(SUPABASE_BLOCK_START);
  const e = html.indexOf(SUPABASE_CONFIG_TAG);
  const stub = stubFor(pageFile);
  if (s !== -1 && e !== -1) {
    html = html.slice(0, s) + stub + html.slice(e + SUPABASE_CONFIG_TAG.length);
  } else {
    html = html.replace(SUPABASE_CDN_TAG, '').replace(SUPABASE_CONFIG_TAG, stub);
  }
  return html;
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

async function fetchJson(url, tries) {
  let err;
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch (e) { err = e; }
    await sleep(150);
  }
  throw new Error('devtools endpoint unreachable: ' + url + (err ? ' (' + err.message + ')' : ''));
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let nextId = 1;
    ws.addEventListener('error', () => reject(new Error('websocket error')));
    ws.addEventListener('open', () => resolve({
      send(method, params) {
        return new Promise((res, rej) => {
          const id = nextId++;
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params: params || {} }));
        });
      },
      close() { try { ws.close(); } catch (err) { /* already closed */ } },
    }));
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (err) { return; }
      const p = msg.id && pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.rej(new Error(msg.error.message)); else p.res(msg.result);
    });
  });
}
// Read the layout repeatedly until two consecutive samples agree, so async
// rendering (data fetch, carousel setup) can't be mistaken for the final layout.
async function readStable(client) {
  let prev = null;
  for (let i = 0; i < 14; i++) {
    await sleep(300);
    const res = await client.send('Runtime.evaluate', { expression: MEASURE, returnByValue: true });
    const value = res && res.result && res.result.value;
    if (typeof value !== 'string') continue;
    let now;
    try { now = JSON.parse(value); } catch (err) { continue; }
    if (now.ready !== 'complete') continue;
    if (prev && prev.scrollHeight === now.scrollHeight && prev.scrollWidth === now.scrollWidth) return now;
    prev = now;
  }
  if (prev) return prev;
  throw new Error('layout never settled (page may not have rendered)');
}

async function cdpMeasure(pageFile, width, height) {
  const tempPath = path.join(PUB, '__audit-' + pageFile);
  fs.writeFileSync(tempPath, buildHarness(pageFile));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-profile-'));
  const port = 9333 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox',
    '--allow-file-access-from-files', '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
  let client;
  try {
    const targets = await fetchJson('http://127.0.0.1:' + port + '/json/list', 80);
    const target = targets.find((t) => t.type === 'page') || targets[0];
    if (!target || !target.webSocketDebuggerUrl) throw new Error('no debuggable page target');
    client = await connect(target.webSocketDebuggerUrl);
    await client.send('Page.enable');
    await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await client.send('Page.navigate', { url: 'file:///' + tempPath.replace(/\\/g, '/') });
    return await readStable(client);
  } finally {
    if (client) client.close();
    try { chrome.kill(); } catch (err) { /* already dead */ }
    await sleep(150);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (err) { /* locked */ }
    try { fs.unlinkSync(tempPath); } catch (err) { /* already gone */ }
  }
}

function failures(m, pageFile) {
  if (!m) return ['no measurement (page produced no result)'];
  const out = [];
  if (m.href && !m.href.includes(pageFile)) {
    out.push('redirected away to ' + m.href.split('/').pop() + ' (stub identity not accepted?)');
  }
  if (!(m.trailing <= TRAILING_TOLERANCE)) out.push(`phantom scroll: ${m.trailing}px of empty space below <main>`);
  if (!(m.hOverflow <= OVERFLOW_TOLERANCE)) out.push(`horizontal overflow: ${m.hOverflow}px wider than the viewport`);
  if (m.errs && m.errs.length) out.push('page errors: ' + JSON.stringify(m.errs));
  return out;
}

function line(m) {
  if (!m) return '  (no measurement)';
  return `  ${String(m.innerWidth).padStart(4)}px  scrollH=${String(m.scrollHeight).padStart(5)}  mainBottom=${String(m.mainBottom).padStart(5)}  trailing=${String(m.trailing).padStart(4)}  hOverflow=${String(m.hOverflow).padStart(4)}  `;
}

function detail(m) {
  if (!m) return;
  console.log('    href=' + m.href + '  ready=' + m.ready);
  if (m.appChildren.length) console.log('    app children: ' + m.appChildren.join(', '));
  m.sections.forEach((s, i) => console.log('    section[' + i + '] ' + s));
  if (m.below.length) {
    console.log('    BELOW MAIN BOTTOM (' + m.below.length + '):');
    m.below.slice(0, 8).forEach((b) => console.log('      ' + b));
  }
}

async function auditOne(pageFile, width, height, verbose) {
  const m = await cdpMeasure(pageFile, width, height);
  const bad = failures(m, pageFile);
  console.log(`${pageFile} @ ${width}x${height}`);
  console.log(line(m) + (bad.length ? 'FAIL' : 'ok'));
  if (verbose) detail(m);
  bad.forEach((b) => console.log('    ! ' + b));
  return bad.length === 0;
}

async function main() {
  const args = process.argv.slice(2);
  const verbose = args.includes('--verbose') || args.includes('-v');
  const sweep = args.includes('--sweep');
  const rest = args.filter((a) => !a.startsWith('-'));
  const pageFile = rest[0] || 'professor-dashboard.html';
  const width = Number(rest[1]) || 390;
  const height = Number(rest[2]) || 844;

  if (!fs.existsSync(path.join(PUB, pageFile))) {
    console.error('page not found: ' + path.join(PUB, pageFile));
    process.exit(2);
  }

  let ok = true;
  try {
    if (sweep) {
      console.log(`sweeping ${pageFile} at height ${height}`);
      for (const w of SWEEP_WIDTHS) {
        const m = await cdpMeasure(pageFile, w, height);
        const bad = failures(m, pageFile);
        if (bad.length) ok = false;
        console.log(line(m) + (bad.length ? 'FAIL' : 'ok'));
        bad.forEach((b) => console.log('    ! ' + b));
      }
    } else {
      ok = await auditOne(pageFile, width, height, verbose);
    }
  } catch (err) {
    console.error('audit failed: ' + err.message);
    process.exit(2);
  }

  console.log(ok ? '\nPASS - no phantom scroll, no horizontal overflow' : '\nFAIL - see items above');
  process.exit(ok ? 0 : 1);
}

if (require.main === module) main();

module.exports = { buildHarness, MEASURE };
