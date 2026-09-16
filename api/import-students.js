// Serverless function: POST /api/import-students
// Admin endpoint to create/import a new student account
// Ported from backend/server.js POST /api/import-students endpoint

const { handleOptions, sendJson, requireAdmin } = require("./_supabase");
const { sendStudentCredentials } = require("./_email");
const { makeTemporaryPassword, validateStudentInput } = require("./_import-validation");
const { writeAudit } = require("./_admin-governance");

module.exports = async (req, res) => {
  // Handle CORS preflight
  if (handleOptions(req, res)) return;

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  // Verify admin role
  const auth = await requireAdmin(req);
  if (!auth.ok) {
    return sendJson(res, auth.status, { error: auth.error });
  }

  const { supabase } = auth;

  const {
    email,
    firstname,
    lastname,
    program,
    section,
    year_level,
    student_id,
    sendEmail: shouldSendEmail
  } = req.body || {};

  const validation = validateStudentInput({ email, firstname, lastname, program, section, year_level, student_id });
  if (!validation.ok) return sendJson(res, 400, { error: validation.errors.join("; "), fields: validation.errors });

  try {
    const { values } = validation;
    const normalizedEmail = values.email;
    const password = makeTemporaryPassword();

    const { data: conflicts, error: conflictError } = await supabase
      .from("user_profiles")
      .select("email,student_id")
      .or(`email.ilike.${normalizedEmail},student_id.ilike.${values.student_id}`);
    if (conflictError) throw conflictError;
    const emailConflict = (conflicts || []).some(item => String(item.email || "").trim().toLowerCase() === normalizedEmail);
    const idConflict = (conflicts || []).some(item => String(item.student_id || "").trim().toLowerCase() === values.student_id.toLowerCase());
    if (emailConflict || idConflict) {
      return sendJson(res, 409, { error: emailConflict ? "Email already exists" : "Student ID already exists" });
    }

    // Create Supabase Auth user (auto-confirm so student can sign in immediately)
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password: password,
      email_confirm: true
    });

    if (authError) {
      if (authError.message?.includes("already exists") || authError.message?.includes("User already exists")) {
        return sendJson(res, 409, { error: `Student ${email} already exists in the system` });
      }
      throw authError;
    }

    const userId = authData?.user?.id || authData?.id;

    // Create user profile
    const profile = {
      id: userId,
      email: normalizedEmail,
      firstname: values.firstname,
      lastname: values.lastname,
      program: values.program,
      section: values.section,
      year_level: values.year_level,
      student_id: values.student_id,
      role: "student",
      approved: true,
      account_status: "active",
      must_change_password: true,
      created_at: new Date().toISOString()
    };

    let { error: profileError } = await supabase
      .from("user_profiles")
      .insert(profile);

    // The onboarding flag needs migration 032. If it has not been applied yet,
    // still create the account rather than failing the whole import.
    if (profileError && /must_change_password/i.test(profileError.message || "")) {
      const { must_change_password, ...legacyProfile } = profile;
      ({ error: profileError } = await supabase.from("user_profiles").insert(legacyProfile));
    }

    if (profileError) {
      // Clean up the auth user if profile insert fails
      await supabase.auth.admin.deleteUser(userId);
      throw profileError;
    }

    // Auto-enroll to section (reuse classes): upsert class by title, enroll student.
    // professor_id stays null until a professor claims the section in professor-sections.
    try {
      const sectionTitle = String(values.section || '').trim();
      if (sectionTitle) {
        let classId = null;
        const { data: existing } = await supabase.from('classes').select('id').ilike('title', sectionTitle).limit(1).maybeSingle();
        if (existing && existing.id) classId = existing.id;
        else {
          const { data: created, error: cErr } = await supabase.from('classes')
            .insert({ title: sectionTitle, program: values.program || '', year_level: values.year_level || '' })
            .select('id').single();
          if (!cErr && created) classId = created.id;
        }
        if (classId) {
          await supabase.from('class_students').upsert({ class_id: classId, student_id: userId }, { onConflict: 'class_id,student_id' });
        }
      }
    } catch (enrollErr) { console.warn('auto-enroll failed (non-blocking):', enrollErr.message); }

    try {
      await writeAudit(auth, {
        action: "account.student_imported",
        targetType: "user",
        targetId: userId,
        targetLabel: `${values.firstname} ${values.lastname}`.trim(),
        details: { email: normalizedEmail, student_id: values.student_id }
      });
    } catch (auditError) {
      await supabase.from("user_profiles").delete().eq("id", userId);
      await supabase.auth.admin.deleteUser(userId);
      throw auditError;
    }

    // Send credential email if requested
    let emailResult = null;
    if (shouldSendEmail) {
      emailResult = await sendStudentCredentials({
        to: normalizedEmail,
        firstname: values.firstname,
        email: normalizedEmail,
        tempPassword: password
      });
      if (emailResult.success) {
        console.log(`[email] Credentials sent to ${normalizedEmail} (id: ${emailResult.id})`);
      } else {
        console.warn(`[email] FAILED for ${normalizedEmail}: ${emailResult.error}`);
      }
    } else {
      console.log(`[email] Skipped for ${normalizedEmail} (send email unchecked)`);
    }

    // Return success with temp password (admin can distribute manually)
    return sendJson(res, 200, {
      success: true,
      email: normalizedEmail,
      userId: userId,
      tempPassword: password,
      emailSent: emailResult ? emailResult.success : false,
      emailWarning: emailResult && !emailResult.success ? emailResult.error : null
    });
  } catch (err) {
    console.error("Import error:", err);
    const message = err.message || String(err);
    console.error("Import error details:", {
      message: err.message,
      stack: err.stack,
      name: err.name,
      details: err.details,
      hint: err.hint,
      code: err.code
    });
    return sendJson(res, 500, { error: message });
  }
};
