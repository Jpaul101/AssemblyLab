// Shared logic for the admin analytics endpoint.
// Aggregation happens in PostgreSQL via the admin_analytics_* functions
// defined in scripts/migrations/017_admin_analytics.sql and
// scripts/migrations/018_admin_approval_funnel.sql; this module only
// validates query params and forwards the rpc call.

const RPC_BY_RESOURCE = {
    'overview': { fn: 'admin_analytics_overview', params: ['days'] },
    'top-quizzes': { fn: 'admin_analytics_top_quizzes', params: ['days', 'limit'] },
    'attempts-over-time': { fn: 'admin_analytics_attempts_over_time', params: ['days'] },
    'approval-funnel': { fn: 'admin_analytics_approval_funnel', params: ['days'] },
    'top-students': { fn: 'admin_analytics_top_students', params: ['days', 'limit'] }
};

const DEFAULTS = { days: 30, limit: 10 };

function clampNumber(value, fallback, min, max) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(Math.max(Math.round(num), min), max);
}

function buildArgs(resource, query) {
    const spec = RPC_BY_RESOURCE[resource];
    const args = {};
    spec.params.forEach(param => {
        if (param === 'days') args.p_days = clampNumber(query.days, DEFAULTS.days, 1, 365);
        if (param === 'limit') args.p_limit = clampNumber(query.limit, DEFAULTS.limit, 1, 100);
    });
    return args;
}

async function handleAnalytics(auth, query) {
    const resource = String(query.resource || '').trim();
    const spec = RPC_BY_RESOURCE[resource];
    if (!spec) return { status: 400, data: { error: 'Unknown analytics resource' } };

    const args = buildArgs(resource, query);
    const { data, error } = await auth.supabase.rpc(spec.fn, args);
    if (error) {
        if (error.code === 'PGRST202') {
            return {
                status: 501,
                data: { error: 'Analytics functions are not installed. Run scripts/migrations/017_admin_analytics.sql in Supabase first.' }
            };
        }
        console.error('Analytics rpc failed (' + resource + '):', error.message);
        return { status: 500, data: { error: error.message || 'Analytics query failed' } };
    }

    return { status: 200, data: { resource, days: args.p_days || null, data: data ?? null } };
}

module.exports = { handleAnalytics };
