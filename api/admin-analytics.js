const { handleOptions, sendJson, requireAdmin } = require('./_supabase');
const { handleAnalytics } = require('./_admin-analytics');

module.exports = async (req, res) => {
    if (handleOptions(req, res)) return;
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });

    const auth = await requireAdmin(req);
    if (!auth.ok) return sendJson(res, auth.status, { error: auth.error });

    try {
        const query = req.query || Object.fromEntries(new URL(req.url, 'http://localhost').searchParams.entries());
        const result = await handleAnalytics(auth, query);
        return sendJson(res, result.status, result.data);
    } catch (error) {
        console.error('Admin analytics error:', error);
        return sendJson(res, 500, { error: error.message || 'Admin analytics request failed' });
    }
};
