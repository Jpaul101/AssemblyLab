const { handleOptions, sendJson, requireAdmin } = require('./_supabase');
const { handleGovernance } = require('./_admin-governance');

module.exports = async (req, res) => {
    if (handleOptions(req, res)) return;
    if (!['GET', 'POST'].includes(req.method)) return sendJson(res, 405, { error: 'Method not allowed' });

    const auth = await requireAdmin(req);
    if (!auth.ok) return sendJson(res, auth.status, { error: auth.error });

    try {
        const query = req.query || Object.fromEntries(new URL(req.url, 'http://localhost').searchParams.entries());
        const result = await handleGovernance(auth, req.method, query, req.body || {});
        return sendJson(res, result.status, result.data);
    } catch (error) {
        console.error('Admin governance error:', error);
        const status = error.code === '23505' ? 409 : 500;
        return sendJson(res, status, { error: error.message || 'Admin governance request failed' });
    }
};