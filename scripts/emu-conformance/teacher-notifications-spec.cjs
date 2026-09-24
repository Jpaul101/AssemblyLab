// scripts/emu-conformance/teacher-notifications-spec.cjs — static source assertions, no Chrome.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }
const mig = read('scripts/migrations/038_teacher_notifications.sql');
check('migration 038 exists + adds quiz_submission type', /quiz_submission/.test(mig));
const nj = read('public/js/notifications.js');
check('migration 039 adds join + digest types', /student_joined/.test(read('scripts/migrations/039_teacher_inbox.sql')) && /quiz_deadline_risk/.test(read('scripts/migrations/039_teacher_inbox.sql')));
check('notifications exposes join notifier + digest checker', /notifyProfessorOfJoin/.test(nj) && /checkTeacherDigests/.test(nj));
check('new types have icon+color', /student_joined/.test(nj) && /quiz_deadline_risk/.test(nj) && /fa-user-plus/.test(nj));
const sq = read('public/js/student-quiz.js');
check('no per-submission hook remains', !/notifyTeachersForQuiz/.test(sq) && !/notifyTeachersForQuiz/.test(nj));
check('join hook fires after self-join', /joinClassByCodeWrap[\s\S]*?notifyProfessorOfJoin/.test(read('public/js/sections.js')));
check('digest collapses per quiz and auto-resolves', /quiz_deadline_risk/.test(nj) && /markAllRead|read_at/.test(nj) && /\.update/.test(nj));
const sb = read('public/js/shared-sidebar.js');
check('sidebar mounts bell for professors', /notifMount/.test(sb) && !/!isProfessor \? '    <div id="notifMount"/.test(sb));
const sp = read('public/js/shared-profile.js');
check('shared-profile inits bell for professors', /AssemblyLabNotifications/.test(sp) && !/if\s*\(\s*!isProfessor && userData\.uid/.test(sp));
check('quiz-take loads notifications.js before student-quiz.js', (function () {
  var html = read('public/quiz-take.html');
  var a = html.indexOf('js/notifications.js'), b = html.indexOf('js/student-quiz.js');
  return a !== -1 && b !== -1 && a < b;
})());
check('init skips deadline checker for teachers', /function init\(uid,\s*mountId,\s*opts\)/.test(nj) && /skipDeadlines/.test(nj));
check('checker double-guards teacher workspace', /getItem\(['"]assemblyLabActiveWorkspace['"]\)\s*===\s*['"]professor['"]/.test(nj));
check('professor-dashboard loads versioned notif scripts', /notifications\.js\?v=[\w\d]+/.test(read('public/professor-dashboard.html')) && /shared-sidebar\.js\?v=[\w\d]+/.test(read('public/professor-dashboard.html')) && /shared-profile\.js\?v=[\w\d]+/.test(read('public/js/shared-sidebar.js')));
check('quiz-take loads versioned notif script', /notifications\.js\?v=[\w\d]+/.test(read('public/quiz-take.html')));
check('shared-profile passes teacher flag to init', /AssemblyLabNotifications\.init\(userData\.uid,\s*'notifMount',\s*\{[^}]*skipDeadlines/.test(sp));
check('checker runs once per page load', /ensureCheckers|checkersRun/.test(nj));
check('digest self-heals duplicate rows', /extras/.test(nj) && /\.delete\(\)/.test(nj));
check('migration 040 guards digest uniqueness + delete own', (function () {
  var m40 = read('scripts/migrations/040_notification_hardening.sql');
  return /UNIQUE/.test(m40) && /quiz_deadline_risk/.test(m40) && /DELETE/.test(m40)
    && m40.indexOf('DELETE FROM notifications a') < m40.indexOf('CREATE UNIQUE INDEX');
})());
check('quiz deep link opens drawer for known id', (function () {
  var tq = read('public/js/teacher-quiz-home.js');
  return /get\(['"]quiz['"]\)/.test(tq) && /openQuizDrawer\(qid\)/.test(tq) && /state\.quizzes/.test(tq);
})());
check('click marks read before navigating', /markRead\(n\.id\)/.test(nj) && /window\.location\.href = href/.test(nj) && /setTimeout\(go/.test(nj));
check('digest skips already-nudged counts', /parseDigestCount/.test(nj) && /latest\.message/.test(nj));
check('deadline warnings open 24h before the due time, students and teachers alike',
  /soon24h = now \+ 24 \* 60 \* 60 \* 1000/.test(nj)
  && /window24h = now \+ 24 \* 60 \* 60 \* 1000/.test(nj)
  && !/48 \* 60 \* 60 \* 1000/.test(nj));
if (failures) { console.log('FAILURES: ' + failures); process.exit(1); }
console.log('All teacher-notifications checks passed.');
