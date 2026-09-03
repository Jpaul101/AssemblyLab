const { validateStudentInput } = require('./_import-validation');

const EDITABLE_STUDENT_FIELDS = new Set([
    'firstname', 'lastname', 'program', 'section', 'year_level', 'birthday', 'student_id'
]);

function cleanText(value, max = 120) {
    return String(value ?? '').trim().slice(0, max);
}

function actorName(auth) {
    const profile = auth.profile || {};
    return cleanText(`${profile.firstname || ''} ${profile.lastname || ''}`) || auth.user.email || 'Administrator';
}

function targetLabel(profile) {
    return cleanText(`${profile.firstname || ''} ${profile.lastname || ''}`) || profile.email || profile.id;
}

async function writeAudit(auth, event) {
    const { error } = await auth.supabase.from('admin_audit_events').insert({
        actor_id: auth.user.id,
        actor_email: auth.user.email || auth.profile?.email || null,
        actor_name: actorName(auth),
        action: event.action,
        target_type: event.targetType,
        target_id: event.targetId == null ? null : String(event.targetId),
        target_label: event.targetLabel || null,
        reason: cleanText(event.reason, 1000) || null,
        details: event.details || {}
    });
    if (error) throw new Error(`Audit record failed: ${error.message}`);
}

async function getProfile(supabase, id) {
    const { data, error } = await supabase.from('user_profiles').select('*').eq('id', id).single();
    if (error || !data) throw new Error('Account not found');
    return data;
}

async function preflightStudents(auth, body) {
    const students = Array.isArray(body.students) ? body.students.slice(0, 500) : [];
    if (!students.length) return { status: 400, data: { error: 'At least one student is required' } };

    const { data: existing, error } = await auth.supabase
        .from('user_profiles')
        .select('id,email,student_id');
    if (error) throw error;

    const existingEmails = new Map((existing || []).filter(x => x.email).map(x => [cleanText(x.email, 254).toLowerCase(), x.id]));
    const existingIds = new Map((existing || []).filter(x => x.student_id).map(x => [cleanText(x.student_id).toLowerCase(), x.id]));
    const seenEmails = new Set();
    const seenIds = new Set();

    const rows = students.map((student, index) => {
        const validation = validateStudentInput(student);
        const email = cleanText(student.email, 254).toLowerCase();
        const studentId = cleanText(student.student_id).toLowerCase();
        const errors = validation.errors.slice();
        if (email && seenEmails.has(email)) errors.push('Duplicate email in file');
        if (studentId && seenIds.has(studentId)) errors.push('Duplicate student ID in file');
        if (email && existingEmails.has(email)) errors.push('Email already exists');
        if (studentId && existingIds.has(studentId)) errors.push('Student ID already exists');
        if (email) seenEmails.add(email);
        if (studentId) seenIds.add(studentId);
        return { index, student, normalized: validation.values, errors: [...new Set(errors)] };
    });

    return {
        status: 200,
        data: {
            rows,
            validCount: rows.filter(row => !row.errors.length).length,
            invalidCount: rows.filter(row => row.errors.length).length
        }
    };
}

async function updateStudent(auth, body) {
    const userId = cleanText(body.userId, 80);
    const current = await getProfile(auth.supabase, userId);
    if (current.role !== 'student') return { status: 409, data: { error: 'Only student accounts can be edited here' } };

    const updates = {};
    for (const field of EDITABLE_STUDENT_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(body.updates || {}, field)) updates[field] = body.updates[field];
    }
    const validation = validateStudentInput({ ...current, ...updates, email: current.email });
    if (!validation.ok) return { status: 400, data: { error: validation.errors.join('; '), fields: validation.errors } };

    const next = {};
    for (const field of EDITABLE_STUDENT_FIELDS) next[field] = validation.values[field];
    const previous = Object.fromEntries([...EDITABLE_STUDENT_FIELDS].map(field => [field, current[field]]));
    const { data, error } = await auth.supabase.from('user_profiles').update(next).eq('id', userId).eq('role', 'student').select('*').single();
    if (error) return { status: error.code === '23505' ? 409 : 500, data: { error: error.message } };
    try {
        await writeAudit(auth, {
            action: 'account.student_edited', targetType: 'user', targetId: userId,
            targetLabel: targetLabel(current), details: { before: previous, after: next }
        });
    } catch (auditError) {
        await auth.supabase.from('user_profiles').update(previous).eq('id', userId);
        throw auditError;
    }
    return { status: 200, data: { success: true, user: data } };
}

async function bulkUpdateStudents(auth, body) {
    const userIds = [...new Set((Array.isArray(body.userIds) ? body.userIds : []).map(id => cleanText(id, 80)).filter(Boolean))].slice(0, 500);
    if (!userIds.length) return { status: 400, data: { error: 'Select at least one student' } };
    const updates = {};
    if (body.updates?.program !== undefined) updates.program = cleanText(body.updates.program);
    if (body.updates?.section !== undefined) updates.section = cleanText(body.updates.section);
    if (body.updates?.year_level !== undefined) {
        const year = Number(body.updates.year_level);
        if (!Number.isInteger(year) || year < 1 || year > 6) return { status: 400, data: { error: 'Year level must be between 1 and 6' } };
        updates.year_level = year;
    }
    if (!Object.keys(updates).length || Object.values(updates).some(value => value === '')) {
        return { status: 400, data: { error: 'Provide a non-empty program, section, or year level' } };
    }
    const { data: profiles, error: lookupError } = await auth.supabase.from('user_profiles').select('*').in('id', userIds);
    if (lookupError) throw lookupError;
    if ((profiles || []).length !== userIds.length) {
        return { status: 404, data: { error: 'One or more selected accounts no longer exist' } };
    }
    if ((profiles || []).some(profile => profile.role !== 'student')) return { status: 409, data: { error: 'Bulk updates may contain student accounts only' } };

    const rollback = (profiles || []).map(profile => ({ id: profile.id, values: Object.fromEntries(Object.keys(updates).map(key => [key, profile[key]])) }));
    const { data, error } = await auth.supabase.from('user_profiles').update(updates).in('id', userIds).eq('role', 'student').select('id');
    if (error) throw error;
    try {
        await writeAudit(auth, {
            action: 'account.students_bulk_updated', targetType: 'user_batch',
            targetLabel: `${data?.length || 0} students`, details: { userIds, updates }
        });
    } catch (auditError) {
        for (const item of rollback) await auth.supabase.from('user_profiles').update(item.values).eq('id', item.id);
        throw auditError;
    }
    return { status: 200, data: { success: true, updatedCount: data?.length || 0 } };
}

async function setAccountStatus(auth, body) {
    const userId = cleanText(body.userId, 80);
    const status = body.status === 'suspended' ? 'suspended' : body.status === 'active' ? 'active' : '';
    const reason = cleanText(body.reason, 1000);
    if (!status) return { status: 400, data: { error: 'Status must be active or suspended' } };
    if (status === 'suspended' && !reason) return { status: 400, data: { error: 'A suspension reason is required' } };
    if (userId === auth.user.id && status === 'suspended') return { status: 409, data: { error: 'You cannot suspend your own account' } };

    const current = await getProfile(auth.supabase, userId);
    if (current.account_status === status) return { status: 200, data: { success: true, unchanged: true, user: current } };
    const banDuration = status === 'suspended' ? '876000h' : 'none';
    const { error: authError } = await auth.supabase.auth.admin.updateUserById(userId, { ban_duration: banDuration });
    if (authError) throw authError;
    const { data: result, error } = await auth.supabase.rpc('set_account_status_guarded', {
        p_actor_id: auth.user.id, p_target_id: userId, p_status: status, p_reason: reason || null
    });
    if (error) {
        const { error: compensationError } = await auth.supabase.auth.admin.updateUserById(userId, {
            ban_duration: status === 'suspended' ? 'none' : '876000h'
        });
        if (compensationError) console.error('Auth status compensation failed:', compensationError);
        return { status: 409, data: { error: error.message } };
    }
    const user = await getProfile(auth.supabase, userId);
    return { status: 200, data: { success: true, result, user } };
}

async function setAdminRole(auth, body) {
    const userId = cleanText(body.userId, 80);
    const makeAdmin = body.makeAdmin === true;
    const reason = cleanText(body.reason, 1000);
    if (!reason) return { status: 400, data: { error: 'A reason is required for administrator role changes' } };
    const { data, error } = await auth.supabase.rpc('set_admin_role_guarded', {
        p_actor_id: auth.user.id, p_target_id: userId, p_make_admin: makeAdmin, p_reason: reason
    });
    if (error) return { status: 409, data: { error: error.message } };
    return { status: 200, data: { success: true, result: data } };
}

async function getAudit(auth, query) {
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
    const { data, error } = await auth.supabase.from('admin_audit_events').select('*').order('created_at', { ascending: false }).limit(limit);
    if (error) throw error;
    return { status: 200, data: { events: data || [] } };
}

async function handleGovernance(auth, method, query, body) {
    if (method === 'GET') {
        if (query.resource === 'audit') return getAudit(auth, query);
        return { status: 400, data: { error: 'Unknown resource' } };
    }
    const handlers = {
        'preflight-import': preflightStudents,
        'update-student': updateStudent,
        'bulk-update-students': bulkUpdateStudents,
        'set-account-status': setAccountStatus,
        'set-admin-role': setAdminRole
    };
    const handler = handlers[body.action];
    if (!handler) return { status: 400, data: { error: 'Unknown governance action' } };
    return handler(auth, body);
}

module.exports = { handleGovernance, writeAudit, targetLabel };