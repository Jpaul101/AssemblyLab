const express = require("express");
const cors = require("cors");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");
const dotenv = require("dotenv");
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const { sendStudentCredentials } = require("../api/_email");
const { decideTeachers } = require("../api/_teacher-decisions");
const { makeTemporaryPassword, validateStudentInput } = require("../api/_import-validation");
const adminGovernanceHandler = require("../api/admin-governance");
const adminAnalyticsHandler = require("../api/admin-analytics");
const adminReportsHandler = require("../api/admin-reports");
const { writeAudit } = require("../api/_admin-governance");
const aiLessonHandler = require("../api/ai-lesson");
const tutorHandler = require("../api/tutor");
const {
  roleRequestStore,
  checkRoleRequestRateLimit,
  recordRoleRequestAttempt,
} = require("../api/_role-request-limit");

const app = express();

// Middleware must be defined before routes
// Restrict CORS to same-origin + configured frontend (never allow-all with credentials).
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || true;
app.use(cors({ origin: FRONTEND_ORIGIN }));
// Cap JSON payloads so oversized bodies are rejected before any handler runs.
// (500 rows of student imports + lesson/quiz JSON comfortably fit; anything
// bigger is a flood or a bug.)
app.use(express.json({ limit: "500kb" }));

// Minimal security headers for local Express (Vercel headers cover prod).
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

// Old dashboard URLs redirect to the renamed home pages (student-home.html /
// professor-home.html) so stale bookmarks keep working.
const DASHBOARD_REDIRECTS = {
  "/student-dashboard.html": "/student-home.html",
  "/professor-home.html": "/professor-dashboard.html",
  "/public/professor-home.html": "/professor-dashboard.html",
};
app.use((req, res, next) => {
  const target = DASHBOARD_REDIRECTS[req.path];
  if (target) return res.redirect(301, target);
  next();
});

// Serve static frontend files from /public
// Cache policy: nothing may be held without revalidation. The document must
// always be re-fetched so it carries current `?v=` asset tags; otherwise a
// deploy can leave a browser pinning an old stylesheet/script (stale layout).
app.use(
  express.static(path.join(__dirname, "..", "public"), {
    etag: true,
    lastModified: true,
    setHeaders(res, filePath) {
      if (/\.html?$/i.test(filePath)) {
        res.setHeader("Cache-Control", "no-cache, must-revalidate");
      } else {
        res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
      }
    },
  })
);

// Optional: log requests for debugging
app.use((req, res, next) => {
  console.log(`${req.method} ${req.path}`);
  next();
});

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

// Middleware to verify admin role
async function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid authorization header" });
  }

  if (!supabase) {
    return res.status(500).json({ error: "Supabase service not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env" });
  }

  const token = authHeader.split(" ")[1];

  try {
    // 1. Verify the JWT with Supabase (rejects forged/expired tokens)
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }

    // 2. Confirm the caller actually has the admin role in user_profiles
    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("*")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return res.status(403).json({ error: "No profile found for this account" });
    }
    if (profile.role !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }
    if (profile.account_status === "suspended") {
      return res.status(403).json({ error: "This administrator account is suspended" });
    }

    req.adminUser = user;
    req.adminProfile = profile;
    next();
  } catch (err) {
    console.error("requireAdmin error:", err);
    return res.status(500).json({ error: "Authorization check failed" });
  }
}

// POST endpoint to simulate code execution
app.post("/run", (req, res) => {
  const { code, input } = req.body;

  let registers = { AX: 0, BX: 0, CX: 0, DX: 0 };
  let output = "";
  let steps = "";
  let userValue = ""; // store user input as a separate variable

  const lines = code.split("\n");

  for (let line of lines) {
    line = line.trim().toUpperCase();

    if (line.startsWith("MOV AX,")) {
      registers.AX = parseInt(line.split(",")[1]);
      steps += `➡️ ${line}\n`;
    } else if (line.startsWith("MOV BX,")) {
      registers.BX = parseInt(line.split(",")[1]);
      steps += `➡️ ${line}\n`;
    } else if (line === "ADD AX,BX") {
      registers.AX += registers.BX;
      steps += `➡️ ${line}\n`;
    } else if (line === "INPUT") {
      userValue = input;  // store user input in a separate variable
      steps += `➡️ INPUT\n`;
      output += `User entered: ${userValue}\n`;
    } else if (line === "PRINT") {
      output += `Hello ${userValue}!\n`;  // print user input
      steps += `➡️ PRINT\n`;
    }
  }

  res.json({ registers, steps, output });
});

// Handle CORS preflight for API routes
app.options("/api/import-students", cors());
app.options("/api/decide-teacher", cors());
app.options("/api/admin-governance", cors());
app.options("/api/admin-analytics", cors());
app.options("/api/admin-reports", cors());

app.all("/api/admin-governance", adminGovernanceHandler);
app.all("/api/admin-analytics", adminAnalyticsHandler);
app.all("/api/admin-reports", adminReportsHandler);

app.post("/api/decide-teacher", requireAdmin, async (req, res) => {
  try {
    const auth = { user: req.adminUser, profile: req.adminProfile, supabase };
    const auditActions = { approve: "teacher.approved", reject: "teacher.rejected", reopen: "teacher.reopened" };
    const result = await decideTeachers(supabase, req.body || {}, {
      onDecision: ({ userId, action, reason, profile }) => writeAudit(auth, {
        action: auditActions[action], targetType: "user", targetId: userId,
        targetLabel: `${profile.firstname || ""} ${profile.lastname || ""}`.trim() || userId,
        reason, details: { previous_role: profile.role }
      })
    });
    return res.status(result.status).json(result.data);
  } catch (error) {
    console.error("Teacher decision error:", error);
    return res.status(500).json({ error: error.message || "Teacher decision failed" });
  }
});

// POST endpoint for admin to import students
app.post("/api/import-students", requireAdmin, async (req, res) => {
  if (!supabase) {
    return res.status(500).json({ error: "Supabase service not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env" });
  }

  const {
    email,
    firstname,
    lastname,
    program,
    section,
    year_level,
    student_id,
    sendEmail: shouldSendEmail
  } = req.body;

  const validation = validateStudentInput({ email, firstname, lastname, program, section, year_level, student_id });
  if (!validation.ok) {
    return res.status(400).json({ error: validation.errors.join("; "), fields: validation.errors });
  }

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
      return res.status(409).json({ error: emailConflict ? "Email already exists" : "Student ID already exists" });
    }

    // Create Supabase Auth user (auto-confirm so student can sign in immediately)
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password: password,
      email_confirm: true
    });

    if (authError) {
      // If user already exists, try to get their profile instead
      if (authError.message?.includes("already exists") || authError.message?.includes("User already exists")) {
        return res.status(409).json({ error: `Student ${email} already exists in the system` });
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

    // Manual-only classes: import saves program/section/year on the profile.
    // Teachers create classes manually; students join later via invite code.

    try {
      await writeAudit({ user: req.adminUser, profile: req.adminProfile, supabase }, {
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
    res.json({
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
    res.status(500).json({ error: message });
  }
});

// Handle CORS preflight for request-teacher-role
app.options("/api/request-teacher-role", cors());

// POST endpoint for student to request teacher role
app.post("/api/request-teacher-role", async (req, res) => {
  if (!supabase) {
    return res.status(500).json({ error: "Supabase service not configured." });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid authorization header" });
  }

  const token = authHeader.split(" ")[1];

  try {
    // 1. Verify the JWT token securely using supabase auth
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }

    // 2. Fetch the user's current profile from the database
    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("*")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return res.status(404).json({ error: "User profile not found" });
    }

    // 3. Enforce validation check on user role
    const role = profile.role || "student";

    if (role === "guest") {
      return res.status(403).json({ error: "Guest accounts cannot request teacher access. Sign in with a real account first." });
    }

    if (role === "admin") {
      return res.status(400).json({ error: "Admins cannot request to be teachers" });
    }

    if (role === "professor" || role === "teacher") {
      if (profile.approved) {
        return res.status(400).json({ error: "You are already an approved teacher" });
      }
      if (!profile.rejected) {
        return res.status(400).json({ error: "You already have a pending teacher request" });
      }
    }

    // If they already have a teacher_pending or rejected request, allow reset
    if (role === "teacher_pending" && !profile.rejected) {
      return res.status(400).json({ error: "You already have a pending teacher request" });
    }

    // 4. Rate-limiting / Flood prevention: 3 requests per 5-minute window
    //    per user (in-memory; best-effort). Only eligible attempts reach here
    //    — 400s above never consume quota — so a fresh account's first try
    //    always passes.
    const limit = checkRoleRequestRateLimit(roleRequestStore, user.id, Date.now());
    if (!limit.allowed) {
      return res.status(429).json({
        error: `Too many requests. Please wait ${limit.retryAfterSec} seconds before trying again.`,
        retryAfterSec: limit.retryAfterSec
      });
    }
    recordRoleRequestAttempt(roleRequestStore, user.id, Date.now());

    // 5. Securely update the user profile in database
    // IMPORTANT: We set role="teacher_pending" instead of "professor" so the user
    // can still sign in as student while the request is pending.
    const { error: updateError } = await supabase
      .from("user_profiles")
      .update({
        role: "teacher_pending",
        approved: false,
        rejected: false,
        updated_at: new Date().toISOString()
      })
      .eq("id", user.id);

    if (updateError) {
      throw updateError;
    }

    res.json({ success: true, message: "Teacher role request submitted successfully" });
  } catch (err) {
    console.error("Teacher request error:", err);
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

// Handle CORS preflight for ai-lesson
app.options("/api/ai-lesson", cors());

// POST endpoint for teacher AI drafting (simplified bites + questions).
// Requires AI_PROVIDER/AI_API_KEY in .env; returns 501 when not configured.
app.post("/api/ai-lesson", aiLessonHandler);

// POST endpoint for the emulator's AI tutor proxy (same-origin). The browser
// never handles the provider key — it lives in .env / Vercel env only.
app.options("/api/tutor", cors());
app.post("/api/tutor", tutorHandler);

// POST endpoint for the authoritative code-question judge (same-origin). Uses
// the real 8086 emulator headless; the server owns the hidden test cases.
const judgeHandler = require("../api/judge");
app.options("/api/judge", cors());
app.post("/api/judge", (req, res) => judgeHandler(req, res, { supabase }));

// POST endpoint for password resets (public, rate-limited inside the shared
// handler). Generates the recovery link with the service-role key and mails
// it via the app's Gmail sender, bypassing Supabase's own SMTP entirely.
app.options("/api/request-reset", cors());
app.post("/api/request-reset", async (req, res) => {
  const { handlePasswordResetRequest } = require("../api/_password-reset");
  const { sendPasswordReset } = require("../api/_email");
  try {
    const result = await handlePasswordResetRequest({
      body: req.body,
      headers: req.headers || {},
      ip: req.ip,
      supabase,
      sendMail: sendPasswordReset
    });
    return res.status(result.status).json(result.json);
  } catch (err) {
    console.error("Request reset error:", err);
    return res.status(500).json({ error: "We could not send the reset email right now. Please try again in a moment." });
  }
});

// POST endpoint for banned-login reason lookup (public, light rate limit inside
// the shared handler). Uses res.status().json() — never the serverless sendJson
// — so Express's cors() middleware keeps ownership of CORS headers.
app.options("/api/ban-reason", cors());
app.post("/api/ban-reason", async (req, res) => {
  const { handleBanReasonRequest } = require("../api/_ban-reason");
  try {
    const result = await handleBanReasonRequest({ body: req.body, ip: req.ip, supabase });
    return res.status(result.status).json(result.json);
  } catch (err) {
    console.error("Ban reason error:", err);
    return res.status(200).json({ suspended: false });
  }
});

app.listen(3000, () => console.log("Server running on port 3000"));