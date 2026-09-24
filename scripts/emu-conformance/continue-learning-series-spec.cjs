// scripts/emu-conformance/continue-learning-series-spec.cjs — the student
// home "Continue learning" card must behave like a lesson card that leads to
// the lesson series: when the continued lesson belongs to a topic, the card
// links to series-take.html?seriesId= (same rule as student-class-view.js),
// falling back to lesson-take.html?lessonId= for standalone lessons.
// Static source checks (no browser).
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

const dash = read('public/js/dashboard.js');

check('continue card can route through the series path',
  /series-take\.html\?seriesId=/.test(dash),
  'dashboard.js never links to series-take; the card always drops topic context');
check('continue href resolves the series from the lesson id',
  /dashLessonSeries\[\s*(nextLessonId|String\(nextLesson)/.test(dash),
  'the lesson->series map must feed the continue href, as it already feeds railOrigin');

// Series-level card: a continued lesson inside a POSTED topic is represented
// by its topic (hub rule), so the card shows the topic title, done-of-total
// progress, and opens the series — never a lone lesson.
check('continue card rolls up to the posted topic',
  /assigned\.series/.test(dash) && /continueSeries|postedTopic|rollUp/i.test(dash),
  'the continue block must resolve the posted topic for the lesson series');
check('continue topic card shows done-of-total progress',
  /of <strong>|lessons done|of .* lessons/.test(dash),
  'topic progress reads "N of M lessons done" like series-take');
check('standalone lessons keep the direct lesson card',
  /lesson-take\.html\?lessonId=/.test(dash),
  'regression guard: lessons with no posted topic still open directly');

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
