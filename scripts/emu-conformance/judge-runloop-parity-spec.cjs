// scripts/emu-conformance/judge-runloop-parity-spec.cjs — the browser judge and
// the server judge must execute a program identically.
//
// Why this exists: the run loop was written twice — once as a string evaluated in
// the server's Node VM, once as a function in the page. Two copies of "how a
// program is executed and what counts as capped" can drift, and the student sees
// the browser judge while the grade comes from the server. The loop now has ONE
// definition (public/js/grading-rules.js runLoop); the server instantiates it by
// source inside its VM because execOne must see live REP-prefixed instructions in
// that realm, and the emulator's state is `let`-declared so it cannot be passed in
// as an object. This spec drives both and compares the raw run result.
//
// Usage: node judge-runloop-parity-spec.cjs
// Requires Chrome. Skips with a notice when Chrome is not installed.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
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
  console.log('SKIP  judge-runloop-parity-spec: Chrome not found.');
  process.exit(0);
}

const engine = require(path.join(ROOT, 'api', '_judge-engine.js'));

// Programs chosen to exercise each branch of the shared loop.
const PROGRAMS = [
  {
    name: 'prints a literal character',
    source: ["org 100h", "start:", "  mov dl, 'Y'", "  mov ah, 02h", "  int 21h", "  mov ax, 4C00h", "  int 21h", "end start"].join('\n'),
    inputs: []
  },
  {
    name: 'echoes a printed newline sequence',
    source: ["org 100h", "start:", "  mov dl, 'A'", "  mov ah, 02h", "  int 21h", "  mov dl, 'B'", "  mov ah, 02h", "  int 21h", "  mov ax, 4C00h", "  int 21h", "end start"].join('\n'),
    inputs: []
  },
  {
    name: 'doubles a scanned number (reads stdin)',
    source: ["include 'emu8086.inc'", "org 100h", "start:", "  call scan_num", "  mov ax, cx", "  add ax, ax", "  call print_num", "  ret", "define_scan_num", "define_print_num", "end start"].join('\n'),
    inputs: ['4']
  },
  {
    name: 'reads two queued inputs',
    source: ["include 'emu8086.inc'", "org 100h", "start:", "  call scan_num", "  call scan_num", "  mov ax, cx", "  call print_num", "  ret", "define_scan_num", "define_print_num", "end start"].join('\n'),
    inputs: ['3', '4']
  },
  {
    name: 'infinite loop is capped',
    source: ['org 100h', 'start:', 'jmp start', 'end start'].join('\n'),
    inputs: [],
    maxSteps: 300
  },
  {
    name: 'bad assembly is reported',
    source: ['org 100h', 'start:', 'not_an_instruction ax, bx', 'end start'].join('\n'),
    inputs: []
  }
];

// ── E1: the server judge, in Node ─────────────────────────────────────────
(async function main() {
  const serverResults = [];
  for (const p of PROGRAMS) {
    const res = await engine.runProgram(p.source, { inputs: p.inputs, maxSteps: p.maxSteps });
    serverResults.push({ asmErr: res.asmErr, out: res.out, steps: res.steps, capped: res.capped });
  }

  // ── E2: the browser judge, in a real page ──────────────────────────────
  const probeName = '__runloop-parity.html';
  const probePath = path.join(ROOT, 'public', probeName);

  const page = [
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>runloop parity</title></head><body>',
    '<pre id="__out" style="position:fixed;left:0;top:-9999px"></pre>',
    '<script src="js/8086-emulator.js"></script>',
    '<script src="js/grading-rules.js"></script>',
    '<script src="js/code-io-judge.js"></script>',
    '<script>',
    'var PROGRAMS = ' + JSON.stringify(PROGRAMS) + ';',
    'window.addEventListener("load", function () {',
    '  setTimeout(function () {',
    '    (async function () {',
    '      var out = [];',
    '      try {',
    '        if (!window.AssemblyLabCodeJudge || typeof window.AssemblyLabCodeJudge.runProgram !== "function") {',
    '          out.push({ error: "NO_BROWSER_JUDGE" });',
    '        } else {',
    '          for (var i = 0; i < PROGRAMS.length; i++) {',
    '            var p = PROGRAMS[i];',
    '            var r = await window.AssemblyLabCodeJudge.runProgram(p.source, { inputs: p.inputs, maxSteps: p.maxSteps });',
    '            out.push({ asmErr: r.asmErr, out: r.out, steps: r.steps, capped: r.capped });',
    '          }',
    '        }',
    '      } catch (e) { out.push({ error: String(e && e.message || e) }); }',
    '      document.getElementById("__out").textContent = "@@" + JSON.stringify(out) + "@@";',
    '    })();',
    '  }, 1200);',
    '});',
    '</script></body></html>'
  ].join('\n');

  let browserResults = [];
  try {
    fs.writeFileSync(probePath, page);
    const url = 'file:///' + probePath.replace(/\\/g, '/');
    let dom = '';
    try {
      dom = execFileSync(chrome, [
        '--headless=new', '--disable-gpu', '--no-first-run',
        '--allow-file-access-from-files', '--user-data-dir=' + path.join(ROOT, '.tmp-runloop-parity'),
        '--virtual-time-budget=20000', '--window-size=1200,800', '--dump-dom', url
      ], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (e) {
      dom = (e && e.stdout) ? String(e.stdout) : '';
    }
    const m = dom.match(/@@([\s\S]*?)@@/);
    if (m) {
      const decoded = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
      try { browserResults = JSON.parse(decoded); } catch (e) { browserResults = []; }
    }
  } finally {
    try { fs.unlinkSync(probePath); } catch (e) {}
    try { fs.rmSync(path.join(ROOT, '.tmp-runloop-parity'), { recursive: true, force: true }); } catch (e) {}
  }

  check('the browser judge produced results', browserResults.length === PROGRAMS.length,
    browserResults.length ? undefined : 'no browser results');
  if (browserResults.length !== PROGRAMS.length) {
    console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
    process.exit(1);
  }

  const first = browserResults[0];
  if (first && first.error) {
    check('the browser judge is reachable', false, first.error);
  } else {
    for (let i = 0; i < PROGRAMS.length; i++) {
      const s = serverResults[i];
      const b = browserResults[i];
      const same = s.asmErr === b.asmErr
        && s.out === b.out
        && s.steps === b.steps
        && s.capped === b.capped;
      check('parity: ' + PROGRAMS[i].name, same,
        same ? undefined : 'server=' + JSON.stringify(s) + ' browser=' + JSON.stringify(b));
    }
  }

  // Sanity: the fixtures must actually differentiate, or parity is vacuous.
  const RULES = require(path.join(ROOT, 'public', 'js', 'grading-rules.js'));
  check('the capped fixture really caps', serverResults[4].capped === true, JSON.stringify(serverResults[4]));
  check('the bad-assembly fixture really errors', !!serverResults[5].asmErr, JSON.stringify(serverResults[5]));
  check('the bad-assembly error names the instruction',
    /unknown instruction/i.test(String(serverResults[5].asmErr || '')), String(serverResults[5].asmErr));
  check('the stdin fixture really reads input', serverResults[2].out.indexOf('8') !== -1, JSON.stringify(serverResults[2]));

  // The queue must be honoured line by line, not collapsed. Feeding two lines has to
  // produce a different run from feeding one: this is what regressed when the browser
  // judge re-split an already-split array, because String(['3','4']) is the single
  // line '3,4'.
  const oneInput = await engine.runProgram(PROGRAMS[3].source, { inputs: ['3'] });
  const twoInput = await engine.runProgram(PROGRAMS[3].source, { inputs: ['3', '4'] });
  check('an extra queued line changes the run', oneInput.out !== twoInput.out,
    'one=' + JSON.stringify(oneInput.out) + ' two=' + JSON.stringify(twoInput.out));

  console.log('');
  console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})();
