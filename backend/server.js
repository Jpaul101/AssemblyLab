const express = require("express");
const cors = require("cors");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");
const dotenv = require("dotenv");
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const { sendStudentCredentials } = require("../api/_email");

const app = express();

// Middleware must be defined before routes
app.use(cors());
app.use(express.json());

// Serve static frontend files from /public
app.use(express.static(path.join(__dirname, "..", "public")));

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
      .select("role")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return res.status(403).json({ error: "No profile found for this account" });
    }
    if (profile.role !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }

    req.adminUser = user;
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

// Helper function to normalize dates from various formats to YYYY-MM-DD
function normalizeDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;

  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // Pattern: YYYY-DD-MM or YYYY-MM-DD (4 digits first)
  // This catches cases like 2005-15-08 or 2004-05-20
  const isoWithYearFirst = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoWithYearFirst) {
    const [, year, a, b] = isoWithYearFirst.map(x => x.trim());
    const first = parseInt(a, 10);
    const second = parseInt(b, 10);

    // If first > 12, it must be day, so format is YYYY-DD-MM
    // If second > 12, it must be day, so format is YYYY-MM-DD
    let month, day;
    if (first > 12 && second <= 12) {
      // YYYY-DD-MM format (invalid month in middle)
      day = first;
      month = second;
    } else {
      // YYYY-MM-DD format
      month = first;
      day = second;
    }

    const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const date = new Date(isoDate);
    if (!isNaN(date.getTime()) &&
      date.getFullYear() == year &&
      date.getMonth() + 1 == month &&
      date.getDate() == day) {
      return isoDate;
    }
    // Even if validation fails, return the reformatted date (let DB handle it)
    return isoDate;
  }

  // Pattern: MM-DD-YYYY or DD-MM-YYYY (hyphen-separated, 1-2 digits first)
  const hyphenMatch = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (hyphenMatch) {
    const [, a, b, year] = hyphenMatch.map(x => x.trim());
    const month = parseInt(a, 10);
    const day = parseInt(b, 10);

    // Assume MM-DD-YYYY format (US format)
    const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const date = new Date(isoDate);
    if (!isNaN(date.getTime()) && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return isoDate;
    }
  }

  // Pattern: DD/MM/YYYY or MM/DD/YYYY (slash-separated)
  const slashParts = trimmed.split('/');
  if (slashParts.length === 3) {
    const [a, b, c] = slashParts.map(x => x.trim());
    const first = parseInt(a, 10);
    const second = parseInt(b, 10);
    const third = parseInt(c, 10);

    let month, day, year;

    // Determine format based on values
    if (third > 31) {
      // YYYY/MM/DD
      year = third;
      month = first;
      day = second;
    } else if (first > 12) {
      // DD/MM/YYYY
      day = first;
      month = second;
      year = third;
    } else if (third >= 1900) {
      // MM/DD/YYYY (US format with slashes)
      month = first;
      day = second;
      year = third;
    } else {
      // DD/MM/YYYY
      day = first;
      month = second;
      year = third;
    }

    const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const date = new Date(isoDate);
    if (!isNaN(date.getTime())) {
      return isoDate;
    }
  }

  return null;
}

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
    birthday,
    student_id,
    tempPassword,
    sendEmail: shouldSendEmail
  } = req.body;

  // Validate required fields
  if (!email) {
    return res.status(400).json({ error: "Email is required" });
  }

  try {
    const normalizedEmail = email.toLowerCase().trim();
    const password = tempPassword || Math.random().toString(36).substring(2, 10);

    // Normalize birthday from various formats into YYYY-MM-DD
    // Handles: YYYY-DD-MM, YYYY-MM-DD, MM-DD-YYYY, DD/MM/YYYY, MM/DD/YYYY
    const normalizedBirthday = normalizeDate(birthday);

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

    // 4. Rate-limiting / Flood prevention: cooldown (TEMPORARILY DISABLED FOR TESTING)
    // const cooldownMs = 5 * 60 * 1000; // 5 minutes
    // const lastRequestTime = profile.updated_at ? new Date(profile.updated_at).getTime() : 0;
    // const now = Date.now();
    // if (now - lastRequestTime < cooldownMs) {
    //   const remainingSeconds = Math.ceil((cooldownMs - (now - lastRequestTime)) / 1000);
    //   return res.status(429).json({
    //     error: `Please wait ${remainingSeconds} seconds before submitting another request.`
    //   });
    // }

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

app.listen(3000, () => console.log("Server running on port 3000"));