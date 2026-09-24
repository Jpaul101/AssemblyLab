const { handleOptions, sendJson, requireAdmin } = require('./_supabase');
const { handleReports } = require('./_admin-reports');

module.exports = async (req, res) => {
    if (handleOptions(req, res)) return;
    if (!['GET', 'POST'].includes(req.method)) return sendJson(res, 405, { error: 'Method not allowed' });

    const auth = await requireAdmin(req);
    if (!auth.ok) return sendJson(res, auth.status, { error: auth.error });

    try {
        const query = req.query || Object.fromEntries(new URL(req.url, 'http://localhost').searchParams.entries());
        const result = await handleReports(auth, req.method, query, req.body || {});
        return sendJson(res, result.status, result.data);
    } catch (error) {
        console.error('Admin reports error:', error);
        return sendJson(res, 500, { error: error.message || 'Report request failed' });
    }
};
