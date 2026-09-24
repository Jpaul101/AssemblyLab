// scripts/emu-conformance/teacher-preview-spec.cjs — teacher "Preview as student"
// for lessons and quizzes. Static source checks (no browser):
//   1. student take controllers detect preview=teacher and disable persistence.
//   2. take pages carry a preview banner shell.
//   3. teacher library controllers expose a Preview entry point opening the take
//      pages with preview=teacher (no class join required).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra).slice(0, 300) : ''));
  if (!cond) failures++;
}

function read(p) {
  try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
  catch (e) { return ''; }
}

const studentLesson = read('public/js/student-lesson.js');
const studentQuiz = read('public/js/student-quiz.js');
const lessonTake = read('public/lesson-take.html');
const quizTake = read('public/quiz-take.html');
const teacherLessonHome = read('public/js/teacher-lesson-home.js');
const teacherQuizHome = read('public/js/teacher-quiz-home.js');
const seriesTake = read('public/series-take.html');

// 1. Preview-mode detection in student controllers
check('student-lesson.js detects preview=teacher param',
  /preview=teacher|isTeacherPreview|teacherPreview/i.test(studentLesson));
check('student-lesson.js disables progress persistence in preview',
  /preview=teacher|isTeacherPreview|teacherPreview/i.test(studentLesson) && /lesson_progress/i.test(studentLesson),
  'needs a preview guard around lesson_progress writes');
check('student-quiz.js detects preview=teacher param',
  /preview=teacher|isTeacherPreview|teacherPreview/i.test(studentQuiz));
check('student-quiz.js disables attempt persistence in preview',
  /preview=teacher|isTeacherPreview|teacherPreview/i.test(studentQuiz) && /quiz_attempts/i.test(studentQuiz),
  'needs a preview guard around quiz_attempts writes');

// 2. Preview banner shells on take pages
check('lesson-take.html has a preview banner shell',
  /preview/i.test(lessonTake) && /preview.*banner|banner.*preview|teacher-preview|previewBanner/i.test(lessonTake));
check('quiz-take.html has a preview banner shell',
  /preview/i.test(quizTake) && /preview.*banner|banner.*preview|teacher-preview|previewBanner/i.test(quizTake));

// 3. Teacher entry points
check('teacher-lesson-home.js opens lesson-take with preview=teacher',
  /lesson-take\.html/i.test(teacherLessonHome) && /preview=teacher|preview.*teacher/i.test(teacherLessonHome));
check('teacher-quiz-home.js opens quiz-take with preview=teacher',
  /quiz-take\.html/i.test(teacherQuizHome) && /preview=teacher|preview.*teacher/i.test(teacherQuizHome));

// 4. Series-aware preview: topic path stays pickable inside preview
check('teacher-lesson-home.js opens series-take with preview=teacher for topics',
  /series-take\.html/i.test(teacherLessonHome) && /preview=teacher/i.test(teacherLessonHome));
check('series-take.html supports preview=teacher mode',
  /preview=teacher|isTeacherPreview|teacherPreview/i.test(seriesTake));
check('series-take.html has a preview banner shell',
  /preview/i.test(seriesTake) && /preview.*banner|banner.*preview|teacher-preview|previewBanner/i.test(seriesTake));
check('lesson preview preserves seriesId alongside preview=teacher',
  /lesson-take\.html\?lessonId.*seriesId.*preview=teacher|seriesId.*lesson-take.*preview=teacher|openLessonPreview\([^)]*series/i.test(teacherLessonHome),
  'lesson preview URL must carry seriesId when the lesson belongs to a topic');

// 5. Library consistency: topics and solo lessons share the same preview entry
check('topic cards expose a card-level preview button',
  (function () {
    var i = teacherLessonHome.indexOf('function seriesCardHTML');
    if (i === -1) return false;
    var block = teacherLessonHome.slice(i, i + 3000);
    return /data-preview-series-id|openSeriesPreview/i.test(block);
  })(),
  'seriesCardHTML must carry a preview button like solo lesson cards do');
check('solo lesson cards do not masquerade as topics',
  !/sectionCount \+ " Lessons/i.test(teacherLessonHome),
  'solo card wording must not say "N Lessons" (that is the topic wording)');

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
