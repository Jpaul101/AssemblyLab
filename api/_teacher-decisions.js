const ALLOWED_ACTIONS = new Set(["approve", "reject", "reopen"]);

function buildDecisionUpdate(action, reason, decidedAt) {
    if (action === "approve") {
        return {
            role: "professor",
            approved: true,
            approved_at: decidedAt,
            rejected: false,
            rejected_at: null,
            decision_note: null,
            updated_at: decidedAt
        };
    }

    if (action === "reject") {
        return {
            role: "student",
            approved: false,
            approved_at: null,
            rejected: true,
            rejected_at: decidedAt,
            decision_note: reason || null,
            updated_at: decidedAt
        };
    }

    return {
        role: "teacher_pending",
        approved: false,
        approved_at: null,
        rejected: false,
        rejected_at: null,
        decision_note: null,
        updated_at: decidedAt
    };
}

async function decideTeachers(supabase, body, options = {}) {
    const action = String(body?.action || "").trim().toLowerCase();
    const reason = String(body?.reason || "").trim().slice(0, 1000);
    const rawIds = Array.isArray(body?.userIds) ? body.userIds : [body?.userId];
    const userIds = [...new Set(rawIds.map((id) => String(id || "").trim()).filter(Boolean))];

    if (!ALLOWED_ACTIONS.has(action)) {
        return { status: 400, data: { error: "Action must be approve, reject, or reopen" } };
    }
    if (!userIds.length) {
        return { status: 400, data: { error: "At least one user ID is required" } };
    }
    if (userIds.length > 100) {
        return { status: 400, data: { error: "A maximum of 100 teacher requests can be updated at once" } };
    }

    const { data: profiles, error: lookupError } = await supabase
        .from("user_profiles")
        .select("id, email, firstname, lastname, role, approved, approved_at, rejected, rejected_at, decision_note, updated_at")
        .in("id", userIds);

    if (lookupError) throw lookupError;

    const byId = new Map((profiles || []).map((profile) => [profile.id, profile]));
    const succeeded = [];
    const failed = [];

    for (const userId of userIds) {
        const profile = byId.get(userId);
        if (!profile) {
            failed.push({ userId, error: "User profile not found" });
            continue;
        }
        if (profile.role === "admin") {
            failed.push({ userId, error: "Administrator accounts cannot be changed through teacher decisions" });
            continue;
        }

        const isPending = profile.role === "teacher_pending" && !profile.approved && !profile.rejected;
        const isRejected = profile.rejected === true;
        const isApproved = profile.approved === true && ["professor", "teacher"].includes(profile.role);
        const allowed = action === "approve"
            ? isPending || isRejected
            : action === "reject"
                ? isPending || isApproved
                : isApproved || isRejected;

        if (!allowed) {
            failed.push({ userId, error: `This account cannot be ${action}d from its current state` });
            continue;
        }

        const decidedAt = new Date().toISOString();
        const update = buildDecisionUpdate(action, reason, decidedAt);
        const { data: updated, error: updateError } = await supabase
            .from("user_profiles")
            .update(update)
            .eq("id", userId)
            .eq("role", profile.role)
            .eq("approved", profile.approved)
            .eq("rejected", profile.rejected)
            .select("id")
            .maybeSingle();

        if (updateError || !updated) {
            failed.push({ userId, error: updateError?.message || "No profile was updated" });
        } else {
            try {
                if (typeof options.onDecision === "function") {
                    await options.onDecision({ userId, action, reason, profile, update });
                }
                succeeded.push(userId);
            } catch (auditError) {
                const rollback = {
                    role: profile.role,
                    approved: profile.approved,
                    approved_at: profile.approved_at,
                    rejected: profile.rejected,
                    rejected_at: profile.rejected_at,
                    decision_note: profile.decision_note,
                    updated_at: profile.updated_at
                };
                const { error: rollbackError } = await supabase.from("user_profiles").update(rollback).eq("id", userId);
                failed.push({
                    userId,
                    error: rollbackError
                        ? `Audit failed and rollback failed: ${rollbackError.message}`
                        : auditError.message || "Audit record failed"
                });
            }
        }
    }

    const status = failed.length && !succeeded.length ? 409 : 200;
    return {
        status,
        data: {
            success: failed.length === 0,
            action,
            succeeded,
            failed
        }
    };
}

module.exports = { decideTeachers };