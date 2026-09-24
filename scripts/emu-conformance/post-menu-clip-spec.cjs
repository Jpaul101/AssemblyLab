// scripts/emu-conformance/post-menu-clip-spec.cjs — the class-detail "..."
// action menus (.post-menu: Edit / Remove, and the invite Copy/New menu) are
// absolutely positioned inside #postedWorkList, which is a scroll container
// (overflow-y: auto, class-detail.html) nested in overflow-hidden ancestors
// (#panelPosted, .dashboard-panel, main.student-main). An absolute menu gets
// clipped at that container's edge, so the items below the cut are only
// reachable by scrolling and the container grows a scrollbar.
// Contract: on open the menu must be re-placed with position: fixed using
// viewport coordinates from its trigger button, so it escapes all ancestor
// clipping (no ancestor of .post-menu sets transform/filter/contain).
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

const sectionsJs = read('public/js/professor-sections.js');
check('professor-sections.js defines placePostMenu', /function\s+placePostMenu\s*\(/.test(sectionsJs));
const helperMatch = sectionsJs.match(/function\s+placePostMenu\s*\([^)]*\)\s*\{[\s\S]*?\n  \}/);
const helper = helperMatch ? helperMatch[0] : '';
check('helper switches menu to fixed positioning', helper.indexOf("= 'fixed'") !== -1, helper ? 'helper found' : 'helper body not found');
check('helper anchors to trigger rect (viewport coords)', /getBoundingClientRect/.test(helper));
check('helper flips up when short on space below', /innerHeight/.test(helper) && /b\.top\s*-\s*m\.height/.test(helper));
check('helper exposed for shared pages', /window\.alPlacePostMenu\s*=/.test(sectionsJs));
check('posted-work menu open calls the helper', /placePostMenu\s*\(\s*menu\s*,\s*b\s*\)/.test(sectionsJs));

const detailHtml = read('public/class-detail.html');
check('page loads professor-sections.js before inline scripts', /js\/professor-sections\.js/.test(detailHtml) && detailHtml.indexOf('js/professor-sections.js') < detailHtml.indexOf('alPlacePostMenu'));
check('invite menu open also calls the helper', /alPlacePostMenu\s*\(\s*menu\s*,\s*btn\s*\)/.test(detailHtml));

if (failures) { console.log('FAILURES: ' + failures); process.exit(1); }
console.log('All post-menu clip checks passed.');
