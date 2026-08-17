// Serverless function: POST /api/import-students
// Admin endpoint to create/import a new student account
// Ported from backend/server.js POST /api/import-students endpoint

const { handleOptions, sendJson, normalizeDate, requireAdmin } = require("./_supabase");
const { sendStudentCredentials } = require("./_email");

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
    birthday,
    student_id,
    tempPassword,
    sendEmail: shouldSendEmail
  } = req.body || {};

  // Validate required fields
  if (!email) {
    return sendJson(res, 400, { error: "Email is required" });
  }

  try {
    const normalizedEmail = email.toLowerCase().trim();
    const password = tempPassword || Math.random().toString(36).substring(2, 10);
    const normalizedBirthday = normalizeDate(birthday);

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
      firstname: firstname || "",
      lastname: lastname || "",
      program: program || null,
      section: section || null,
      year_level: year_level || null,
      birthday: normalizedBirthday,
      student_id: student_id || null,
      role: "student",
      approved: true,
      created_at: new Date().toISOString()
    };

    const { error: profileError } = await supabase
      .from("user_profiles")
      .insert(profile);

    if (profileError) {
      // Clean up the auth user if profile insert fails
      await supabase.auth.admin.deleteUser(userId);
      throw profileError;
    }

    // Send credential email if requested
    let emailResult = null;
    if (shouldSendEmail) {
      emailResult = await sendStudentCredentials({
        to: normalizedEmail,
        firstname: firstname || "",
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
