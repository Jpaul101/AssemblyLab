// Shared logic for the admin report-generation endpoint.
//
// A report is built here (service role, so it can read every account and write
// the history) and persisted as one row in public.generated_reports, defined in
// scripts/migrations/037_reports_and_maintenance_log.sql. The stored payload is
// the report artifact: the browser renders it as an Excel or PDF download, and
// a past run can be re-downloaded later without re-querying live accounts.
//
// Every handler returns { status, data } and the thin api/admin-reports.js
// wrapper turns that into the JSON response.

const REPORT_MAX_ROWS = 10000;
const HISTORY_DEFAULT_LIMIT = 25;
const HISTORY_MAX_LIMIT = 100;

// Report catalog. Adding a report type is a code change only: generated_reports
// deliberately does not enumerate report_type in a CHECK constraint (037).
const REPORT_TYPES = {
    user_accounts: {
        title: 'System User Accounts',
        format: 'excel+pdf',
        columns: [
            { key: 'name', label: 'Name' },
            { key: 'email', label: 'Email' },
            { key: 'role', label: 'Role' },
            { key: 'status', label: 'Status' }
        ]
    }
};

const ROLE_LABELS = {
    student: 'Student',
    professor: 'Teacher',
    teacher: 'Teacher',
    teacher_pending: 'Pending teacher',
    admin: 'Administrator',
    guest: 'Guest'
};

function cleanText(value, max = 120) {
    return String(value === null || value === undefined ? '' : value).trim().slice(0, max);
}

// PostgREST splits .or() conditions on commas and treats ( ) % * as syntax, so a
// raw search box value would corrupt the filter expression. Collapse those to
// spaces before it reaches the query.
function cleanSearch(value) {
    return cleanText(value, 120).replace(/[,()%*]/g, ' ').replace(/\s+/g, ' ').trim();
}

function clampNumber(value, fallback, min, max) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(Math.max(Math.round(num), min), max);
}

function actorName(auth) {
    const profile = auth.profile || {};
    return cleanText(`${profile.firstname || ''} ${profile.lastname || ''}`) || auth.user.email || 'Administrator';
}

function roleLabel(role) {
    const normalized = String(role || '').trim().toLowerCase();
    return ROLE_LABELS[normalized] || (normalized ? normalized.replace(/_/g, ' ') : 'Unknown');
}

function statusLabel(status) {
    return String(status || '').trim().toLowerCase() === 'suspended' ? 'Suspended' : 'Active';
}

// Keep only filters the endpoint understands so nothing unexpected is persisted
// in generated_reports.filters or forwarded into the query.
function normalizeFilters(raw = {}) {
    const role = cleanText(raw.role, 30).toLowerCase();
    const status = cleanText(raw.status, 20).toLowerCase();
    const search = cleanSearch(raw.search);
    const filters = {};
    if (['student', 'educator', 'teacher', 'professor', 'teacher_pending', 'admin', 'guest'].includes(role)) {
        filters.role = ['teacher', 'professor'].includes(role) ? 'educator' : role;
    }
    if (status === 'active' || status === 'suspended') filters.status = status;
    if (search) filters.search = search;
    return filters;
}

function summarize(rows) {
    const byRole = {};
    const byStatus = {};
    rows.forEach(row => {
        byRole[row.role] = (byRole[row.role] || 0) + 1;
        byStatus[row.status] = (byStatus[row.status] || 0) + 1;
    });
    return { total: rows.length, byRole, byStatus };
}

// A missing generated_reports table means migration 037 has not been applied.
// Report the migration rather than a raw Postgres error so the admin knows the
// one thing that fixes it.
function isMissingTable(error) {
    if (!error) return false;
    if (error.code === '42P01' || error.code === 'PGRST205') return true;
    return /generated_reports/i.test(error.message || '') && /does not exist|not find/i.test(error.message || '');
}

function missingTableResult() {
    return {
        status: 501,
        data: {
            error: 'Report history is not installed. Run scripts/migrations/037_reports_and_maintenance_log.sql in Supabase first.'
        }
    };
}

async function buildUserAccountRows(supabase, filters) {
    let query = supabase
        .from('user_profiles')
        .select('firstname,lastname,email,role,account_status')
        .order('created_at', { ascending: false })
        .limit(REPORT_MAX_ROWS);

    if (filters.role === 'educator') query = query.in('role', ['teacher', 'professor']);
    else if (filters.role) query = query.eq('role', filters.role);
    if (filters.status) query = query.eq('account_status', filters.status);
    if (filters.search) {
        const term = `%${filters.search}%`;
        query = query.or(`email.ilike.${term},firstname.ilike.${term},lastname.ilike.${term}`);
    }

    const { data, error } = await query;
    if (error) throw error;

    return (data || []).map(account => ({
        name: `${account.firstname || ''} ${account.lastname || ''}`.trim() || 'Unnamed account',
        email: cleanText(account.email, 254),
        role: roleLabel(account.role),
        status: statusLabel(account.account_status)
    }));
}

async function generateReport(auth, body) {
    const type = cleanText(body.reportType || 'user_accounts', 60);
    const spec = REPORT_TYPES[type];
    if (!spec) return { status: 400, data: { error: 'Unknown report type' } };

    const filters = normalizeFilters(body.filters || {});
    const generatedAt = new Date().toISOString();
    const baseRow = {
        report_type: type,
        report_title: spec.title,
        format: spec.format,
        filters,
        generated_by: auth.user.id,
        generated_by_name: actorName(auth),
        generated_by_email: auth.user.email || null
    };

    try {
        const rows = await buildUserAccountRows(auth.supabase, filters);
        const payload = {
            generatedAt,
            generatedBy: baseRow.generated_by_name,
            generatedByEmail: baseRow.generated_by_email || '',
            filters,
            columns: spec.columns,
            rows,
            summary: summarize(rows)
        };
        const { data, error } = await auth.supabase
            .from('generated_reports')
            .insert({ ...baseRow, status: 'completed', row_count: rows.length, payload })
            .select('*')
            .single();
        if (error) {
            if (isMissingTable(error)) return missingTableResult();
            throw error;
        }
        return { status: 201, data: { report: data } };
    } catch (error) {
        if (isMissingTable(error)) return missingTableResult();
        // Record the failed attempt so the trail shows who tried and what broke,
        // then surface the failure to the caller.
        try {
            await auth.supabase.from('generated_reports').insert({
                ...baseRow,
                status: 'failed',
                row_count: 0,
                payload: null,
                error_message: cleanText(error.message || 'Report generation failed', 500)
            });
        } catch (recordError) {
            console.error('Failed to record report failure:', recordError.message);
        }
        console.error('Report generation failed (' + type + '):', error.message);
        return { status: 500, data: { error: error.message || 'Report generation failed' } };
    }
}

async function listReportHistory(auth, query) {
    const limit = clampNumber(query.limit, HISTORY_DEFAULT_LIMIT, 1, HISTORY_MAX_LIMIT);
    const offset = clampNumber(query.offset, 0, 0, 100000);
    const { data, error, count } = await auth.supabase
        .from('generated_reports')
        .select('id,report_type,report_title,format,filters,status,row_count,error_message,generated_by_name,generated_by_email,created_at', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

    if (error) {
        if (isMissingTable(error)) return missingTableResult();
        throw error;
    }
    return {
        status: 200,
        data: { reports: data || [], total: count === null || count === undefined ? (data || []).length : count, limit, offset }
    };
}

async function getReport(auth, query) {
    const id = cleanText(query.id, 80);
    if (!id) return { status: 400, data: { error: 'A report id is required' } };

    const { data, error } = await auth.supabase
        .from('generated_reports')
        .select('*')
        .eq('id', id)
        .single();
    if (error) {
        if (isMissingTable(error)) return missingTableResult();
        if (error.code === 'PGRST116') return { status: 404, data: { error: 'Report not found' } };
        throw error;
    }
    if (!data) return { status: 404, data: { error: 'Report not found' } };
    return { status: 200, data: { report: data } };
}

async function handleReports(auth, method, query = {}, body = {}) {
    if (method === 'GET') {
        if (query.resource === 'history') return listReportHistory(auth, query);
        if (query.resource === 'report') return getReport(auth, query);
        return { status: 400, data: { error: 'Unknown resource' } };
    }
    if (method === 'POST') {
        if (body.action === 'generate') return generateReport(auth, body);
        return { status: 400, data: { error: 'Unknown report action' } };
    }
    return { status: 405, data: { error: 'Method not allowed' } };
}

module.exports = {
    handleReports,
    REPORT_TYPES,
    REPORT_MAX_ROWS,
    // Exposed for the conformance spec: pure helpers keep the report shape and
    // filters testable without a live database.
    _internals: { cleanSearch, normalizeFilters, summarize, roleLabel, statusLabel, isMissingTable, clampNumber }
};
