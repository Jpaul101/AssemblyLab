// scripts/emu-conformance/admin-reports-spec.cjs
// Admin report generation on system user accounts:
//   1. Shared core builds rows/summary and persists one generated_reports row
//      per run, and reads history / a single report back.
//   2. The serverless entrypoint is a thin wrapper and the Express server
//      exposes the same route for local dev parity.
//   3. The dashboard ships a Reports tab, a generate form and designed
//      Excel + PDF downloads.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let failures = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (!cond) failures++;
}
function read(p) { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return ''; } }

const reports = require(path.join(ROOT, 'api', '_admin-reports.js'));
const { handleReports, _internals } = reports;

// ── Mock Supabase client ────────────────────────────────────────────
// Chainable query whose settled value comes from per-test handlers, so the
// report logic can be exercised without a database.
function makeSupabase(handlers = {}) {
  const state = { inserted: [], queries: [] };
  function from(table) {
    const q = {
      _table: table, _op: 'select', _row: null,
      select() { return q; },
      order() { return q; },
      limit(n) { q._limit = n; return q; },
      range(a, b) { q._range = [a, b]; return q; },
      in(col, val) { q._in = [col, val]; return q; },
      eq(col, val) { q._eq = [col, val]; return q; },
      or(expr) { q._or = expr; return q; },
      insert(row) { q._op = 'insert'; q._row = row; state.inserted.push(row); return q; },
      single() {
        if (q._op === 'insert') return Promise.resolve(handlers.insert ? handlers.insert(table, q._row, state.inserted.length) : { data: null, error: null });
        return Promise.resolve(handlers.single ? handlers.single(table, q, state) : { data: null, error: null });
      },
      then(resolve, reject) {
        state.queries.push(q);
        const result = handlers.then ? handlers.then(table, q, state) : { data: [], error: null };
        return Promise.resolve(result).then(resolve, reject);
      }
    };
    return q;
  }
  return { client: { from }, state };
}

function adminAuth(client) {
  return { user: { id: 'admin-1', email: 'admin@example.com' }, profile: { firstname: 'Ada', lastname: 'Admin' }, supabase: client };
}

const ACCOUNTS = [
  { firstname: 'Rosa', lastname: 'Reyes', email: 'rosa@example.com', role: 'student', account_status: 'active' },
  { firstname: 'Ben', lastname: 'Cruz', email: 'ben@example.com', role: 'student', account_status: 'suspended' },
  { firstname: 'Mia', lastname: 'Lim', email: 'mia@example.com', role: 'professor', account_status: 'active' }
];

// ── 1. Static wiring ────────────────────────────────────────────────
const core = read('api/_admin-reports.js');
const entry = read('api/admin-reports.js');
check('shared core api/_admin-reports.js exists', core.length > 0);
check('core persists into generated_reports', /from\(\s*['"]generated_reports['"]\s*\)/.test(core));
check('core reads user_profiles', /from\(\s*['"]user_profiles['"]\s*\)/.test(core));
check('core uses the minimal columns only', /key:\s*'name'[\s\S]*key:\s*'role'[\s\S]*key:\s*'status'/.test(core)
  && !/student_id/.test(core) && !/year_level/.test(core));
check('entrypoint is a thin wrapper (no direct CORS headers)', entry.length > 0 && !/setCorsHeaders|Access-Control-Allow-Origin/.test(entry));

const server = read('backend/server.js');
check('server exposes /api/admin-reports', /\/api\/admin-reports/.test(server));

const html = read('public/admin-dashboard.html');
check('dashboard has a Reports tab', /data-main-tab="reports"/.test(html) && /id="mainTabReports"/.test(html));
check('dashboard has the generate form controls', /id="reportRoleFilter"/.test(html) && /id="reportStatusFilter"/.test(html) && /id="generateReportBtn"/.test(html));
check('dashboard has report history mount', /id="reportHistoryList"/.test(html));
check('dashboard loads jsPDF + AutoTable for PDF export', /jspdf\.umd\.min\.js/.test(html) && /jspdf\.plugin\.autotable\.min\.js/.test(html));
check('reports tab mirrors the teacher KPI + tabbed layout', /class="rep-kpi-row"/.test(html) && /class="rep-tab-bar"/.test(html) && /data-rep-tab="history"/.test(html));

const adminJs = read('public/js/admin.js');
check('admin.js registers the reports tab', /MAIN_TABS\s*=\s*\[[^\]]*'reports'/.test(adminJs));
check('admin.js calls the reports API', /\/api\/admin-reports/.test(adminJs));
check('admin.js renders designed Excel export', /function downloadReportExcel/.test(adminJs));
check('admin.js renders designed PDF export', /function downloadReportPdf/.test(adminJs));
check('admin.js loads history lazily on tab open', /name === 'reports'[\s\S]{0,80}loadReportHistory\(\)/.test(adminJs));
check('admin.js drives the inner report tabs', /function setReportTab/.test(adminJs));

const css = read('public/css/admin-dashboard.css');
check('report styles are shipped', /\.rep-list-item/.test(css) && /\.rep-link/.test(css) && /\.rep-kpi-row/.test(css));

// ── 2. Pure helpers ─────────────────────────────────────────────────
check('cleanSearch strips PostgREST syntax characters', _internals.cleanSearch('a,b(c)%*') === 'a b c');
check('normalizeFilters maps teacher to educator', _internals.normalizeFilters({ role: 'teacher' }).role === 'educator');
check('normalizeFilters drops unknown filters', Object.keys(_internals.normalizeFilters({ role: 'hacker', status: 'nope' })).length === 0);
check('normalizeFilters keeps search and status', (() => {
  const f = _internals.normalizeFilters({ status: 'suspended', search: 'rosa' });
  return f.status === 'suspended' && f.search === 'rosa';
})());
check('roleLabel maps professor to Teacher', _internals.roleLabel('professor') === 'Teacher');
check('summarize counts roles and statuses', (() => {
  const s = _internals.summarize([{ role: 'Student', status: 'Active' }, { role: 'Student', status: 'Suspended' }]);
  return s.total === 2 && s.byRole.Student === 2 && s.byStatus.Suspended === 1;
})());

// ── 3. Generate ─────────────────────────────────────────────────────
(async () => {
  let client = makeSupabase({
    then: () => ({ data: ACCOUNTS, error: null }),
    insert: (table, row) => ({ data: { id: 'report-1', ...row }, error: null })
  });
  let result = await handleReports(adminAuth(client.client), 'POST', {}, { action: 'generate', reportType: 'user_accounts', filters: { role: 'all', status: 'all' } });
  const row = client.state.inserted[0] || {};
  check('generate returns 201', result.status === 201);
  check('generate persists a completed run', row.status === 'completed' && row.report_type === 'user_accounts');
  check('generate records row_count', row.row_count === 3);
  check('generate stores actor snapshot', row.generated_by_name === 'Ada Admin' && row.generated_by_email === 'admin@example.com');
  check('payload uses only minimal columns', JSON.stringify((row.payload || {}).columns) === JSON.stringify([
    { key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'role', label: 'Role' }, { key: 'status', label: 'Status' }
  ]));
  check('payload maps rows to display labels', (row.payload || {}).rows[2].role === 'Teacher' && (row.payload || {}).rows[1].status === 'Suspended');
  check('payload summary counts accounts', (row.payload || {}).summary.total === 3);

  result = await handleReports(adminAuth(makeSupabase().client), 'POST', {}, { action: 'generate', reportType: 'nope' });
  check('unknown report type is rejected', result.status === 400);

  result = await handleReports(adminAuth(makeSupabase().client), 'POST', {}, { action: 'nope' });
  check('unknown action is rejected', result.status === 400);

  const missingTable = makeSupabase({ insert: () => ({ data: null, error: { code: '42P01', message: 'relation "generated_reports" does not exist' } }) });
  const originalError = console.error;
  console.error = () => {};
  result = await handleReports(adminAuth(missingTable.client), 'POST', {}, { action: 'generate', reportType: 'user_accounts' });
  console.error = originalError;
  check('missing migration yields a 501 hint', result.status === 501 && /037_reports_and_maintenance_log/.test(result.data.error));

  // ── 4. History ────────────────────────────────────────────────────
  let historyClient = makeSupabase({ then: () => ({ data: [{ id: 'r1', report_title: 'System User Accounts' }], error: null, count: 1 }) });
  result = await handleReports(adminAuth(historyClient.client), 'GET', { resource: 'history', limit: '999', offset: '-5' }, {});
  check('history clamps the limit', result.data.limit === 100);
  check('history clamps the offset', result.data.offset === 0);
  check('history returns rows and total', result.data.reports.length === 1 && result.data.total === 1);

  result = await handleReports(adminAuth(makeSupabase().client), 'GET', { resource: 'nope' }, {});
  check('unknown resource is rejected', result.status === 400);

  // ── 5. Single report ──────────────────────────────────────────────
  result = await handleReports(adminAuth(makeSupabase().client), 'GET', { resource: 'report' }, {});
  check('missing report id is rejected', result.status === 400);

  const notFound = makeSupabase({ single: () => ({ data: null, error: { code: 'PGRST116', message: 'no rows' } }) });
  result = await handleReports(adminAuth(notFound.client), 'GET', { resource: 'report', id: 'missing' }, {});
  check('unknown report id returns 404', result.status === 404);

  const found = makeSupabase({ single: () => ({ data: { id: 'r1', payload: { rows: [] } }, error: null }) });
  result = await handleReports(adminAuth(found.client), 'GET', { resource: 'report', id: 'r1' }, {});
  check('known report id returns the payload', result.status === 200 && result.data.report.id === 'r1');

  if (failures) { console.log('\n' + failures + ' check(s) FAILED'); process.exit(1); }
  else { console.log('\nAll admin-reports checks passed'); }
})();
