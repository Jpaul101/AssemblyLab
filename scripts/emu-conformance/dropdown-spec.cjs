// scripts/emu-conformance/dropdown-spec.cjs — static source assertions for the
// shared custom dropdown (css/dropdown.css + js/dropdown.js).
// Every teacher select marked data-al-dropdown must be enhanced: styled
// button + listbox panel, two-way sync with the native select (existing
// change listeners keep working), keyboard support, dark mode.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

check('dropdown css exists', fs.existsSync(path.join(ROOT, 'public', 'css', 'dropdown.css')));
check('dropdown js exists', fs.existsSync(path.join(ROOT, 'public', 'js', 'dropdown.js')));
const js = read('public/js/dropdown.js');
check('watches dynamic fills', /MutationObserver/.test(js));
check('listbox semantics', /role.*listbox/.test(js) && /aria-activedescendant/.test(js) && /aria-selected/.test(js));
check('keyboard: arrows+enter+esc+tab', /ArrowDown/.test(js) && /ArrowUp/.test(js) && /Escape/.test(js) && /Tab/.test(js));
check('dispatches bubbling change', /new Event\('change', \{ bubbles: true \}\)/.test(js));
check('single-open manager', /openInst/.test(js));
var css = read('public/css/dropdown.css');
check('dark mode + reduced motion', /html\.dark-mode/.test(css) && /prefers-reduced-motion/.test(css));

var pages = {
  'public/teacherLesson.html': ['lessonSectionFilter', 'lessonDrawerSectionFilter'],
  'public/teacherQuiz.html': ['quizDrawerSectionFilter'],
  'public/teacherPrograms.html': ['programFilter', 'programDifficulty'],
  'public/teacher-reports.html': ['classSelect']
};
Object.keys(pages).forEach(function (page) {
  var html = read(page);
  pages[page].forEach(function (id) {
    var tag = (html.match(new RegExp('<select[^>]*id="' + id + '"[^>]*>', 'i')) || [''])[0];
    check(page + ' #' + id + ' marked', /data-al-dropdown/.test(tag));
  });
  check(page + ' includes dropdown assets', /css\/dropdown\.css/.test(html) && /js\/dropdown\.js/.test(html));
});

if (failures) { console.log('FAILURES: ' + failures); process.exit(1); }
console.log('All dropdown checks passed.');
