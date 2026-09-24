// scripts/emu-conformance/teacher-reports-pdf-spec.cjs
// The teacher Reports page gains a designed PDF export that shares one table
// description with the existing Excel export.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

const html = read('public/teacher-reports.html');
const js = read('public/js/teacher-reports.js');

check('Reports page has an Export PDF button', /id="exportPdfBtn"/.test(html));
check('Reports page loads jsPDF + AutoTable', /jspdf\.umd\.min\.js/.test(html) && /jspdf\.plugin\.autotable\.min\.js/.test(html));
check('teacher-reports.js is version-busted', /js\/teacher-reports\.js\?v=/.test(html));

check('export table description is shared', /function buildExportTable/.test(js) && /buildExportTable\(\)[\s\S]{0,120}dlXls/.test(js));
check('Excel export still renders via dlXls', /function exportCsv[\s\S]{0,120}dlXls\(/.test(js));
check('PDF export is defined', /function exportPdf/.test(js));
check('PDF export guards on the library', /window\.jspdf && window\.jspdf\.jsPDF/.test(js));
check('PDF export draws a designed header band', /setFill\(brand\)/.test(js) && /setFill\(accent\)/.test(js) && /doc\.text\('AssemblyLab'/.test(js));
check('PDF export uses AutoTable', /doc\.autoTable\(/.test(js));
check('PDF export stripes rows and colors the head', /alternateRowStyles/.test(js) && /headStyles/.test(js));
check('PDF export adds a page footer', /didDrawPage/.test(js) && /getCurrentPageInfo/.test(js));
check('PDF export saves a .pdf', /\.replace\(\/\\\.xls\$\/, '\.pdf'\)/.test(js));
check('PDF button is wired', /exportPdfBtn'\)\.addEventListener\('click', exportPdf\)/.test(js));

if (failures) { console.log('\n' + failures + ' check(s) FAILED'); process.exit(1); }
else { console.log('\nAll teacher-reports-pdf checks passed'); }
