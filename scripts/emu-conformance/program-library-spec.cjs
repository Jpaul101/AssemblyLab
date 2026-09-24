// scripts/emu-conformance/program-library-spec.cjs — static source assertions, no Chrome.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }
const mig = read('scripts/migrations/036_program_library.sql');
check('migration creates sample_programs', /create table if not exists public\.sample_programs/i.test(mig));
check('migration creates program_assignments', /create table if not exists public\.program_assignments/i.test(mig));
check('unique class+program', /unique\s*\(\s*class_id\s*,\s*program_id\s*\)/i.test(mig));
check('RLS references class_students enrollment', /sp_select[\s\S]*?program_assignments[\s\S]*?class_students[\s\S]*?sample_programs\.id/i.test(mig));
check('sections exposes assignProgram', /assignProgram/.test(read('public/js/sections.js')));
check('teacher page exists', fs.existsSync(path.join(ROOT, 'public', 'teacherPrograms.html')));
check('emulator merges class programs', /From your class|program_assignments|myAssignments/i.test(read('public/js/8086-emulator.js')));
const sec = read('public/js/sections.js');
check('sections assignProgram upserts class+program', /assignProgram/.test(sec) && /program_assignments/.test(sec) && /onConflict/.test(sec));
check('myAssignments fetches programs', /sample_programs/.test(sec) && /programLinks/.test(sec));
check('unassign cache clears program detail', /myAssignments:/.test(sec) && /classDetail:/.test(sec));
const tp = read('public/teacherPrograms.html');
check('teacher page has list + search + tabs', /id="programList"/.test(tp) && /id="programSearch"/.test(tp) && /data-tab/.test(tp));
check('teacher page loads teacher-programs.js', /teacher-programs\.js/.test(tp));
check('sidebar has Programs link', /teacherPrograms\.html/.test(read('public/js/shared-sidebar.js')));
const tj = read('public/js/teacher-programs.js');
check('validates title/code limits', /120/.test(tj) && /20000/.test(tj) && /validateAssemblySyntax/.test(tj));
check('CRUD uses sample_programs', /from\(['"]sample_programs['"]\)/.test(tj) && /\.insert/.test(tj) && /\.update/.test(tj) && /\.delete/.test(tj));
check('assign uses assignProgram', /assignProgram/.test(tj));
check('my-class shows class details only, not their contents', !/emulator\.html\?program=/.test(read('public/js/my-class.js')) && !/programs-rail/.test(read('public/js/my-class.js')));
check('class view renders programs', /emulator\.html\?program=/.test(read('public/js/student-class-view.js')));
const emu = read('public/js/8086-emulator.js');
check('emulator has class group + deep link', /From your class/.test(emu) && /\?program=|URLSearchParams/.test(emu) && /loadClassProgram|sample_programs/.test(emu));
check('hardcoded samples kept as fallback', /generateSamplePrograms/.test(emu));
check('emulator deep link fetches code by id', /from\(['"]sample_programs['"]\)/.test(emu) && /maybeSingle/.test(emu));
check('emulator has class example container', /id="class-example-list"/.test(read('public/emulator.html')));
const mcj = read('public/js/my-class.js');
check('my-class no longer previews programs in place', !/from\(['"]sample_programs['"]\)/.test(mcj) && !/program-preview/.test(mcj));
const scv = read('public/js/student-class-view.js');
check('class view preview fetches code on click', /from\(['"]sample_programs['"]\)/.test(scv) && /select\(['"]id,title,code['"]\)/.test(scv) && /maybeSingle/.test(scv));
check('migration has is_active + difficulty columns', /is_active/.test(mig) && /difficulty/.test(mig));
check('teacher page has modal error + class list', /id="programModalError"/.test(tp) && /id="programClassList"/.test(tp));
check('emulator escapes class program titles', /textContent\s*=\s*p\.title|esc\(\s*p\.title/.test(emu));
check('emulator has class filter selector', /id="class-example-filter"/.test(read('public/emulator.html')));
check('emulator groups class programs by class', /programLinks/.test(emu) && /class-example-filter|filterClassExamples|selectedClassId/.test(emu));
check('emulator labels program cards with class', /data-class-id/.test(emu));
check('emulator loads sections.js for class metadata', /js\/sections\.js/.test(read('public/emulator.html')));
check('class filter hidden attribute beats display:flex', /\.example-class-filter\[hidden\]/.test(read('public/emulator.html')));
check('specific class hides built-in samples', /updateBuiltinSamplesVisibility/.test(emu));
check('example default view is built-in samples', /['"]builtin['"]/.test(emu));
check('builtin view hides the class list', /class-example-list[\s\S]*?style\.display\s*=\s*['"]none['"]/.test(emu));
check('no merged all-classes view', !/All my classes/.test(emu));
if (failures) { console.log('FAILURES: ' + failures); process.exit(1); }
console.log('All program-library checks passed.');
