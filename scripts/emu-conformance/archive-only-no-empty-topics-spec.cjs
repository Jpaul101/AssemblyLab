// scripts/emu-conformance/archive-only-no-empty-topics-spec.cjs — prevent the
// two Draft-debris leaks at the source (no browser, static source checks):
//
//   A. Archive-only: permanent delete is removed for lessons/topics/quizzes,
//      so a deleted series row can never orphan its lessons via
//      `on delete set null` again.
//   B. No empty topics: opening the builder writes no rows; the topic row is
//      created lazily on the first real content action, and discarding one
//      verifies zero surviving lessons.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra).slice(0, 200) : ''));
  if (!cond) failures++;
}

function read(p) {
  try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
  catch (e) { return ''; }
}

// Comments lie (they mention delete without doing it); string literals in
// removed dialogs would too. Strip both so the checks see real calls only.
function stripNoise(src) {
  return String(src || "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^\S\n]|;)\/\/[^\n]*/g, "$1");
}

function blockOf(src, startMarker, indent) {
  var i = src.indexOf(startMarker);
  if (i === -1) return "";
  var close = "\n" + (indent || "  ") + "}\n";
  var j = src.indexOf(close, i);
  if (j === -1) return "";
  return src.slice(i, j);
}

const lessonHome = stripNoise(read('public/js/teacher-lesson-home.js'));
const lessonHtml = read('public/teacherLesson.html');
const quizHome = stripNoise(read('public/js/teacher-quiz-home.js'));
const quizHtml = read('public/teacherQuiz.html');
const builder = stripNoise(read('public/teacherSeries-build.html'));

// ── A. Archive-only ──────────────────────────────────────────────────────
check('lesson library never deletes lesson rows',
  !/\.from\(\s*["']lessons["']\s*\)\s*\.delete\(\)/.test(lessonHome));
check('lesson library never deletes topic rows',
  !/\.from\(\s*["']lesson_series["']\s*\)\s*\.delete\(\)/.test(lessonHome));
check('lesson library has no permanent-delete dialogs or helpers',
  !/Permanently delete/i.test(lessonHome)
  && !/delete_lesson_force/i.test(lessonHome)
  && !/bulkDelete/i.test(lessonHome));
check('lesson bulk bar has no Delete button',
  !/bulkDeleteBtn/i.test(lessonHtml));
check('quiz library never deletes quiz rows',
  !/\.from\(\s*["']quizzes["']\s*\)\s*\.delete\(\)/.test(quizHome));
check('quiz library has no permanent-delete dialogs or bulk delete',
  !/Permanently delete/i.test(quizHome) && !/quizBulkDelete/i.test(quizHome));
check('quiz bulk bar has no Delete button',
  !/quizBulkDeleteBtn/i.test(quizHtml));

// ── B. No empty topics ───────────────────────────────────────────────────
var createBlock = blockOf(stripNoise(read('public/js/teacher-lesson-home.js')), 'async function createTopicAndGo');
check('Create Lesson navigates without a series id',
  /teacherSeries-build\.html\?new=1/.test(createBlock || lessonHome));
check('Create Lesson writes no rows up front',
  createBlock.length > 0 && !/createSeries/.test(createBlock) && !/\.insert\(/.test(createBlock),
  'createTopicAndGo must not insert before the builder opens');
check('builder creates the topic lazily on first content action',
  /async function ensureSeries\(\)/.test(builder) && /await ensureSeries\(\)/.test(builder));
check('builder discard verifies zero surviving lessons',
  (function () {
    var d = blockOf(builder, 'async function discardNewSessionRows', '      ');
    if (!d) return false;
    var m = d.match(/\.from\(\s*["']lessons["']\s*\)\s*\.select\(/g);
    return (m || []).length >= 1 && d.indexOf('.delete(') !== -1
      && d.lastIndexOf('.select(') > d.indexOf('.delete(');
  })(),
  'discard must re-query the series lessons after deleting');

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
