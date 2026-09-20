/* Audit before the consolidation plan's deletions.
   Step 1 of .kilo/plans/rule-based-scoring-one-file.md

   Finds two things:
     A. legacy code items  -> type "code-output" with NO gradingKind but WITH testCases
                              (these are the ones E3 / code-runner.js grades; deleting E3
                               would change them)
     B. removed rule modes -> questions whose gradingRule.mode (or .rule.mode) is one of
                              regex / containsall / order / partial / manual
                              (deleting those branches would change their score)

   Read-only. Run: node _audit-grading-data.cjs
*/
const fs = require('fs');
const path = require('path');

const ROOT = 'C:\\Users\\John Paul\\source\\repos\\AssemblyLab';
const env = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');

function envValue(name) {
  const m = env.match(new RegExp('^\\s*' + name + '\\s*=\\s*(.+)$', 'm'));
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
}

const URL = envValue('SUPABASE_URL');
const KEY = envValue('SUPABASE_SERVICE_ROLE_KEY');

if (!URL || !KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const REMOVED_MODES = ['regex', 'containsall', 'order', 'partial', 'manual'];

(async function main() {
  const res = await fetch(URL + '/rest/v1/quizzes?select=id,title,status,questions', {
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY }
  });
  if (!res.ok) {
    console.error('Query failed:', res.status, await res.text());
    process.exit(1);
  }
  const quizzes = await res.json();

  let totalQuestions = 0;
  const legacyCode = [];   // audit A
  const removedModes = []; // audit B
  const modeCounts = {};
  const typeCounts = {};

  for (const quiz of quizzes) {
    const qs = Array.isArray(quiz.questions) ? quiz.questions : [];
    for (const q of qs) {
      totalQuestions += 1;
      const type = String(q.type || q.kind || '');
      typeCounts[type] = (typeCounts[type] || 0) + 1;

      const gradingKind = String(q.gradingKind || '');
      const testCases = Array.isArray(q.testCases) ? q.testCases : [];
      if (type === 'code-output' && !gradingKind && testCases.length) {
        legacyCode.push({
          quiz: quiz.title, quizId: quiz.id, status: quiz.status,
          qid: String(q.id || ''), cases: testCases.length,
          hasRegisterExpectation: testCases.some((c) => c && c.expected && typeof c.expected === 'object')
        });
      }

      const rule = q.gradingRule || q.rule || {};
      const mode = String(rule.mode || '').toLowerCase();
      if (mode) modeCounts[mode] = (modeCounts[mode] || 0) + 1;
      if (REMOVED_MODES.indexOf(mode) !== -1) {
        removedModes.push({
          quiz: quiz.title, quizId: quiz.id, status: quiz.status,
          qid: String(q.id || ''), type: type, mode: mode
        });
      }
    }
  }

  console.log('quizzes scanned        :', quizzes.length);
  console.log('questions scanned      :', totalQuestions);
  console.log('');
  console.log('rule modes in stored data:', JSON.stringify(modeCounts, null, 0));
  console.log('');
  console.log('question types          :', JSON.stringify(typeCounts, null, 0));
  console.log('');
  console.log('=== AUDIT A: legacy code items (gates deleting E3) ===');
  if (!legacyCode.length) {
    console.log('NONE - code-runner.js / E3 is unused by stored data.');
  } else {
    console.log('FOUND', legacyCode.length, 'legacy code items:');
    legacyCode.forEach((r) => console.log('  -', r.quiz, '| q', r.qid, '| cases=' + r.cases,
      '| registerExpectation=' + r.hasRegisterExpectation, '| status=' + r.status));
  }
  console.log('');
  console.log('=== AUDIT B: removed rule modes (gates deleting regex/containsall/order/partial/manual) ===');
  if (!removedModes.length) {
    console.log('NONE - the four unreachable modes and manual are unused by stored data.');
  } else {
    console.log('FOUND', removedModes.length, 'questions using a mode to be removed:');
    removedModes.forEach((r) => console.log('  -', r.quiz, '| q', r.qid, '| type=' + r.type,
      '| mode=' + r.mode, '| status=' + r.status));
  }
})().catch((e) => {
  console.error('Audit error:', e && e.message);
  process.exit(1);
});
