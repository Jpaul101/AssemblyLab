const { handleOptions, sendJson, requireAdmin } = require("./_supabase");
const { decideTeachers } = require("./_teacher-decisions");
const { writeAudit } = require("./_admin-governance");

module.exports = async (req, res) => {
    if (handleOptions(req, res)) return;
    if (req.method !== "POST") {
        return sendJson(res, 405, { error: "Method not allowed" });
    }

    const auth = await requireAdmin(req);
    if (!auth.ok) {
        return sendJson(res, auth.status, { error: auth.error });
    }

    try {
        const auditActions = { approve: "teacher.approved", reject: "teacher.rejected", reopen: "teacher.reopened" };
        const result = await decideTeachers(auth.supabase, req.body || {}, {
            onDecision: ({ userId, action, reason, profile }) => writeAudit(auth, {
                action: auditActions[action],
                targetType: "user",
                targetId: userId,
                targetLabel: `${profile.firstname || ""} ${profile.lastname || ""}`.trim() || userId,
                reason,
                details: { previous_role: profile.role }
            })
        });
        return sendJson(res, result.status, result.data);
    } catch (error) {
        console.error("Teacher decision error:", error);
        return sendJson(res, 500, { error: error.message || "Teacher decision failed" });
    }
};