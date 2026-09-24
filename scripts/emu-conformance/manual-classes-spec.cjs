// scripts/emu-conformance/manual-classes-spec.cjs — manual-only classes contract:
//  1. No auto-creation on student import (api + backend only save profile).
//  2. No claim flow: myClasses returns owned classes only, no claim/unclaim
//     helpers, no Unclaimed tab / Claim button / Unclaim menu.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

// ── 1. No auto-creation ───────────────────────────────────────────────
const importApi = read('api/import-students.js');
check('import-students does not insert into classes', !/from\(\s*['"]classes['"]\s*\)[^;]*insert/i.test(importApi));
check('import-students has no auto-enroll block', !/auto-enroll/i.test(importApi));
check('import-students has no class_students upsert', !/class_students/.test(importApi));

const serverJs = read('backend/server.js');
check('server.js has no auto-enroll classes insert', !/from\(['"]classes['"]\)[\s\S]{0,200}?insert/.test(serverJs) || !/sectionTitle/.test(serverJs));

// ── 2. No claim flow ──────────────────────────────────────────────────
const sectionsJs = read('public/js/sections.js');
check('sections.js myClasses has no professor_id.is.null', !/professor_id\.is\.null/.test(sectionsJs));
check('sections.js has no claimClass helper', !/function\s+claimClass\s*\(/.test(sectionsJs));
check('sections.js has no unclaimClass helper', !/function\s+unclaimClass\s*\(/.test(sectionsJs));
check('sections.js does not call claim_class RPC', !/claim_class/.test(sectionsJs));
check('sections.js does not call unclaim_class RPC', !/unclaim_class/.test(sectionsJs));

const profSections = read('public/js/professor-sections.js');
check('professor-sections has no unclaimed tab logic', !/unclaimed/i.test(profSections));
check('professor-sections has no Claim button', !/data-claim/.test(profSections));
check('professor-sections has no sec-claim-btn', !/sec-claim-btn/.test(profSections));

const profHtml = read('public/professor-sections.html');
check('professor-sections.html has no Unclaimed tab', !/data-tab="unclaimed"/.test(profHtml));

const assignModal = read('public/js/assign-class-modal.js');
check('assign-modal has no professor_id.is.null fallback', !/professor_id\.is\.null/.test(assignModal));

const mig046 = read('scripts/migrations/046_manual_classes_only.sql');
check('migration 046 exists', mig046.length > 0);
check('migration 046 archives null-owner classes', /professor_id\s+IS\s+NULL/i.test(mig046));

if (failures) { console.log('\n' + failures + ' check(s) FAILED'); process.exit(1); }
else { console.log('\nAll manual-classes checks passed'); }
