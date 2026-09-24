// scripts/emu-conformance/lesson-move-to-topic-spec.cjs — a standalone
// (ungrouped) lesson must have a UI path into a topic builder.
//
// Root cause it guards: the lesson drawer offered Edit/Publish/Quiz/Assign
// only, and the series builder only creates NEW lessons, so a teacher with a
// solo lesson could never grow it into a topic ("how am I gonna add more
// lessons inside the topic?").
//
// Static source checks (no browser):
//   1. The lesson drawer carries a Move-to-topic entry + picker modal.
//   2. The library controller loads the teacher's topics for the picker,
//      attaches via setLessonSeries, and opens teacherSeries-build.html.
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

const homeHtml = read('public/teacherLesson.html');
const homeJs = read('public/js/teacher-lesson-home.js');

check('lesson drawer has a Move-to-topic button',
  /drawerTopicBtn|move-to-topic|Move to topic/i.test(homeHtml));
check('lesson drawer has a topic picker modal',
  /topicMoveModal|topicMoveSelect/i.test(homeHtml));
check('library loads the teacher topics for the picker',
  /mySeries/i.test(homeJs) && /topicMoveSelect|drawerTopicBtn|moveToTopic|openTopicMove/i.test(homeJs),
  'needs to fetch topics into the move picker');
check('move attaches the lesson via setLessonSeries',
  /setLessonSeries/i.test(homeJs) && /topicMove|drawerTopic/i.test(homeJs),
  'needs setLessonSeries(lessonId, seriesId, order) on confirm');
check('move lands in the series builder',
  /teacherSeries-build\.html\?seriesId=/i.test(homeJs) && /topicMove|drawerTopic/i.test(homeJs),
  'after attach, open teacherSeries-build.html?seriesId= so more lessons can be added');

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
