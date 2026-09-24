// scripts/emu-conformance/content-revision-spec.cjs — migration 042 must make
// "has the posted copy changed?" a data comparison, without touching RLS.
//
// Node only, no browser and no Postgres: the migration is static SQL applied by
// hand in the Supabase editor, so this spec asserts the file's contract — the
// columns, the recipe, the triggers, the idempotent backfill, the notification
// types — and that it does not widen a single SELECT policy (029 stays in
// charge of who can read draft content).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const MIGRATION = path.join(ROOT, 'scripts', 'migrations', '042_content_revisions.sql');
const sql = fs.readFileSync(MIGRATION, 'utf8');
// The verify notes at the foot legitimately run bare UPDATEs against the same
// tables; only the migration body is backfill logic.
const body = sql.split(/\r?\n--\s*Verify/i)[0];

let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}
function hasAlter(table, column, type) {
  return new RegExp(
    'alter table public\\.' + table +
    '\\s+add column if not exists ' + column + ' ' + type, 'i').test(sql);
}

// ── 1. Revision columns ─────────────────────────────────────────────────────
['lessons', 'quizzes', 'sample_programs', 'lesson_series'].forEach(function (t) {
  check(t + ' gains content_hash', hasAlter(t, 'content_hash', 'text'));
});
['lesson_assignments', 'quiz_assignments', 'program_assignments'].forEach(function (t) {
  check(t + ' gains content_hash', hasAlter(t, 'content_hash', 'text'));
  check(t + ' gains content_updated_at', hasAlter(t, 'content_updated_at', 'timestamptz'));
});
check('lesson_progress records the revision a completion was earned against',
  hasAlter('lesson_progress', 'content_hash', 'text'));

// ── 2. The hash recipe ──────────────────────────────────────────────────────
// Each shape gets its own function, md5 over a fixed, coalesced field list.
function fnBody(name) {
  const m = sql.match(new RegExp('create or replace function public\\.' + name + '\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$', 'i'));
  return m ? m[1] : '';
}
const lessonFn = fnBody('content_hash_lesson');
const quizFn = fnBody('content_hash_quiz');
const programFn = fnBody('content_hash_program');

check('lessons hash title + description + lesson_content in a fixed order',
  /p_title/.test(lessonFn) && /p_description/.test(lessonFn) && /p_lesson_content/.test(lessonFn)
  && lessonFn.indexOf('p_title') < lessonFn.indexOf('p_description')
  && lessonFn.indexOf('p_description') < lessonFn.indexOf('p_lesson_content'),
  lessonFn.replace(/\s+/g, ' ').trim().slice(0, 120));
check('quizzes hash title + description + questions + settings + duration + dueAt',
  ['p_title', 'p_description', 'p_questions', 'p_settings', 'p_duration', 'p_due_at']
    .every(function (p) { return quizFn.indexOf(p) !== -1; })
  && quizFn.indexOf('p_title') < quizFn.indexOf('p_questions')
  && quizFn.indexOf('p_questions') < quizFn.indexOf('p_settings')
  && quizFn.indexOf('p_settings') < quizFn.indexOf('p_duration')
  && quizFn.indexOf('p_duration') < quizFn.indexOf('p_due_at'),
  quizFn.replace(/\s+/g, ' ').trim().slice(0, 140));
check('programs hash title + description + code',
  programFn.indexOf('p_title') !== -1 && programFn.indexOf('p_description') !== -1
  && programFn.indexOf('p_code') !== -1
  && programFn.indexOf('p_title') < programFn.indexOf('p_description')
  && programFn.indexOf('p_description') < programFn.indexOf('p_code'));
check('every shape is an md5 with coalesced fields',
  [lessonFn, quizFn, programFn].every(function (b) { return /md5\(/i.test(b); })
  && [lessonFn, quizFn, programFn].every(function (b) { return (b.match(/coalesce\(/gi) || []).length >= 3; }));
check('missing (null) fields hash as empty rather than null',
  !/md5\s*\(\s*p_/.test(lessonFn), lessonFn.replace(/\s+/g, ' ').trim().slice(0, 90));

// One dispatcher keyed on the table, so the recipe is never duplicated.
const setFn = fnBody('set_content_hash');
check('one trigger function dispatches by table',
  /tg_table_name\s*=\s*'lessons'/.test(setFn) && /tg_table_name\s*=\s*'quizzes'/.test(setFn)
  && /tg_table_name\s*=\s*'sample_programs'/.test(setFn));
check('the dispatcher calls the three recipe functions',
  /public\.content_hash_lesson\(new\.title, new\.description, new\.lesson_content\)/.test(setFn)
  && /public\.content_hash_quiz\(/.test(setFn)
  && /public\.content_hash_program\(new\.title, new\.description, new\.code\)/.test(setFn));

// ── 3. Triggers attached once each ──────────────────────────────────────────
['lessons', 'quizzes', 'sample_programs'].forEach(function (t) {
  check(t + ' has a BEFORE INSERT OR UPDATE content-hash trigger',
    new RegExp('create trigger trg_' + t + '_content_hash\\s+before insert or update on public\\.' + t, 'i').test(sql)
    && new RegExp('drop trigger if exists trg_' + t + '_content_hash on public\\.' + t, 'i').test(sql));
});

// ── 4. Topic composite ──────────────────────────────────────────────────────
const seriesFn = fnBody('series_content_hash');
check('a topic composite hash function exists',
  /create or replace function public\.series_content_hash\(p_series_id uuid\)/.test(sql));
check('the composite is md5 over the ordered (lesson_id, content_hash) list',
  /md5\(/i.test(seriesFn) && /string_agg\(/.test(seriesFn)
  && /l\.id::text/.test(seriesFn) && /l\.content_hash/.test(seriesFn)
  && /order by l\.order_index/.test(seriesFn));
check('the composite is ordered so reordering marks the topic stale',
  /order by\s+l\.order_index[\s\S]{0,40}l\.id/.test(seriesFn));
check('the composite reads every lesson in the series regardless of caller scope',
  /series_content_hash\(p_series_id uuid\)[\s\S]{0,160}security definer/i.test(sql));
const refreshFn = fnBody('refresh_series_content_hash');
check('a lessons trigger refreshes the owning topic composite',
  /after insert or update or delete on public\.lessons/.test(sql)
  && /execute function public\.refresh_series_content_hash\(\)/.test(sql));
check('the refresh re-parents correctly: the new and the former series both update',
  /new\.series_id/.test(refreshFn) && /old\.series_id/.test(refreshFn)
  && /is distinct from new\.series_id/.test(refreshFn));

// ── 5. Backfill is present and idempotent ───────────────────────────────────
['lessons', 'quizzes', 'sample_programs'].forEach(function (t) {
  check(t + ' content rows are backfilled from the recipe',
    new RegExp('update public\\.' + t + '[\\s\\S]{0,160}content_hash is null', 'i').test(sql));
});
check('series composite is backfilled',
  /update public\.lesson_series[\s\S]{0,160}content_hash is null/i.test(sql));
check('lesson assignments are backfilled from the lesson or the topic composite',
  /update public\.lesson_assignments la[\s\S]{0,400}public\.series_content_hash\(la\.series_id\)[\s\S]{0,200}content_hash is null/i.test(sql));
check('quiz assignments are backfilled from the quiz',
  /update public\.quiz_assignments qa[\s\S]{0,200}content_hash is null/i.test(sql));
check('program assignments are backfilled from the program',
  /update public\.program_assignments pa[\s\S]{0,200}content_hash is null/i.test(sql));
// Every backfill is guarded on null: re-running changes nothing.
// Section 5 is the backfill block; the trigger function bodies in section 4 also
// contain `update public.lesson_series`, but those are real edits, not backfill.
const backfillSection = (sql.split(/--\s*5\.\s*Backfill/i)[1] || '').split(/--\s*6\.\s*Notification types/i)[0];
const backfills = backfillSection.match(/update public\.(lessons|quizzes|sample_programs|lesson_series|lesson_assignments|quiz_assignments|program_assignments)[\s\S]*?;/gi) || [];
check('every backfill is guarded on the column being null (idempotent)',
  backfills.length >= 7 && backfills.every(function (b) { return /content_hash is null|content_updated_at is null/i.test(b); }),
  backfills.length + ' backfill(s)');

// ── 6. Notification types ───────────────────────────────────────────────────
const checkDef = (sql.match(/add constraint notifications_type_check check \(type in \(([\s\S]*?)\)\)/i) || [])[1] || '';
check('the notification CHECK is dropped and rebuilt (an existing CHECK cannot be widened in place)',
  /drop constraint if exists notifications_type_check/i.test(sql) && checkDef.length > 0);
['updated_lesson', 'updated_quiz', 'updated_program'].forEach(function (t) {
  check("notification type '" + t + "' is allowed", checkDef.indexOf("'" + t + "'") !== -1, checkDef.replace(/\s+/g, ' ').trim().slice(0, 160));
});
// 039's list must survive, or the inbox starts rejecting existing writers.
['new_lesson', 'new_quiz', 'new_program', 'quiz_deadline', 'quiz_overdue',
  'student_removed', 'class_archived', 'quiz_submission', 'student_joined', 'quiz_deadline_risk'
].forEach(function (t) {
  check("notification type '" + t + "' is preserved", checkDef.indexOf("'" + t + "'") !== -1);
});

// ── 7. RLS is not relaxed anywhere ──────────────────────────────────────────
check('no policy is created or altered',
  !/create policy/i.test(sql) && !/alter policy/i.test(sql));
check('no policy is dropped',
  !/drop policy/i.test(sql));
check('no table has RLS disabled',
  !/disable row level security/i.test(sql));
check('nothing is granted to the anonymous role',
  !/to\s+anon\b/i.test(sql) && !/from\s+public,\s*anon/i.test(sql));
check('the file never writes to the progress tables (student work is untouched)',
  !/(update|delete from|insert into)\s+public\.(lesson_progress|quiz_attempts|lesson_attempts)/i.test(body));

// ── 8. Self-verification travels with the migration ─────────────────────────
check('the file carries verification queries',
  /--\s*Verify/i.test(sql) && /information_schema\.columns/i.test(sql) && /pg_constraint/i.test(sql));

console.log('');
console.log(failures === 0 ? 'ALL PASS' : failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
