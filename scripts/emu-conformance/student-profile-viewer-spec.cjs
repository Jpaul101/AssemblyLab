// scripts/emu-conformance/student-profile-viewer-spec.cjs — teachers open a
// read-only student profile (photo, name, email, program, year, section +
// own-section enrollment signal) by clicking the student in the lesson
// drawer roster, the quiz drawer submissions, or a class list.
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

const viewer = read('public/js/student-profile-view.js');
const lessonHome = read('public/js/teacher-lesson-home.js');
const quizHome = read('public/js/teacher-quiz-home.js');
const sections = read('public/js/professor-sections.js');

// 1. Shared viewer module
check('viewer module exposes AssemblyLabStudentProfile.open',
  /AssemblyLabStudentProfile/.test(viewer) && /\.open\b|open:\s*function|function openStudentProfile/.test(viewer),
  'public/js/student-profile-view.js must expose an open(studentId) entry point');
check('viewer reads academic fields plus enrollments',
  /year_level/.test(viewer) && /program/.test(viewer) && /section/.test(viewer)
  && /class_students/.test(viewer) && /professor_id/.test(viewer),
  'profile needs program/year/section plus a classes join to flag own sections');

// 2. Lesson drawer roster entries open the viewer
check('lesson roster rows carry clickable student ids',
  /data-student-id/.test(lessonHome) && /AssemblyLabStudentProfile/.test(lessonHome),
  'teacher-lesson-home.js roster must stamp data-student-id and call the viewer');

// 3. Quiz drawer submissions open the viewer without breaking review
check('quiz submission rows carry clickable student ids',
  /data-student-id/.test(quizHome) && /AssemblyLabStudentProfile/.test(quizHome),
  'teacher-quiz-home.js submissions must stamp data-student-id and call the viewer');

// 4. Class lists open the viewer
check('sections roster rows carry clickable student ids',
  /data-student-id/.test(sections) && /AssemblyLabStudentProfile/.test(sections),
  'professor-sections.js roster must stamp data-student-id and call the viewer');

// 5. Module loaded where the lists live
check('viewer module loads on lesson, quiz, and sections pages',
  /student-profile-view\.js/.test(read('public/teacherLesson.html'))
  && /student-profile-view\.js/.test(read('public/teacherQuiz.html'))
  && /student-profile-view\.js/.test(read('public/professor-sections.html')),
  'all three pages must include the viewer script');

console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
