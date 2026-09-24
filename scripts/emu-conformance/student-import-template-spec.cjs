// scripts/emu-conformance/student-import-template-spec.cjs
// The Student Import sample template must be a designed Excel file, and it must
// not carry the dropped birthday column (migration 024) in any sample row.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

const adminJs = read('public/js/admin.js');
const handler = adminJs.slice(adminJs.indexOf('=== Sample template download ==='), adminJs.indexOf('=== Main dashboard tabs'));

check('template handler exists', handler.length > 0);
check('template is a designed Excel workbook', /mso-number-format/.test(handler) && /background:#1d4ed8/.test(handler));
check('template downloads as .xls', /student-import-template\.xls/.test(handler));
check('template keeps the header in row 1', /'<tr>' \+ headerCells \+ '<\/tr>' \+ bodyRows/.test(handler));
check('template has no birthday column or value', !/['"]birthday['"]/i.test(handler) && !/\d{4}-\d{2}-\d{2}/.test(handler));
check('template sample rows have 7 fields', (() => {
  const rows = [...handler.matchAll(/\[('[^']*'(?:, '[^']*'){6})\]/g)];
  return rows.length >= 3 && rows.every(m => m[1].split("', '").length === 7);
})());

const html = read('public/admin-dashboard.html');
check('button advertises the Excel template', /Download sample Excel template/.test(html));
check('required columns block has no birthday', /Required columns:[\s\S]{0,160}student_id/.test(html) && !/Required columns:[\s\S]{0,160}birthday/.test(html));

check('registrar sample CSV drops birthday', /email,firstname,lastname,program,section,year_level,student_id/.test(read('scripts/registrar_users.csv')) && !/birthday/.test(read('scripts/registrar_users.csv')));
check('DSA template field list drops birthday', !/year_level,\s*birthday/.test(read('docs/DSA_TEMPLATE.md')));
check('DPA checklist field list drops birthday', !/year_level,\s*birthday/.test(read('docs/DPA_CHECKLIST.md')));

if (failures) { console.log('\n' + failures + ' check(s) FAILED'); process.exit(1); }
else { console.log('\nAll student-import-template checks passed'); }
