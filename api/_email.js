// Shared email helper for Vercel serverless functions and Express backend
// Uses Gmail SMTP via nodemailer (free — requires a Google App Password)
// Env vars: SMTP_USER (Gmail address), SMTP_PASS (16-char App Password),
// optional EMAIL_FROM to override the sender display.
// The AssemblyLab logo is embedded directly in each email (no hosted URL
// needed), and text styles mirror the website (Inter, same sizes/colors).

const nodemailer = require("nodemailer");
const fs = require("fs");
const path = require("path");

const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const FROM_ADDRESS = process.env.EMAIL_FROM || `AssemblyLab <${SMTP_USER || "noreply@gmail.com"}>`;
const LOGO_CID = "assemblylab-logo";
const LOGO_PATH = path.join(__dirname, "..", "public", "assets", "images", "assemblylab-logo.png");

let transporter = null;

function getTransporter() {
  if (!SMTP_USER || !SMTP_PASS) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: SMTP_USER, pass: SMTP_PASS }
    });
  }
  return transporter;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Send a student their account credentials (email + temporary password).
 * Returns { success: true } or { success: false, error: "..." }.
 */
async function sendStudentCredentials({ to, firstname, email, tempPassword }) {
  const transport = getTransporter();
  if (!transport) {
    return { success: false, error: "Email service not configured. Set SMTP_USER and SMTP_PASS (Gmail App Password) in environment." };
  }

  const safeEmail = escapeHtml(email || to);
  const safePassword = escapeHtml(tempPassword);
  const name = firstname ? ` ${escapeHtml(firstname)}` : "";
  // Logo embedded via CID so it displays without any hosted URL. Falls back
  // to the text wordmark if the logo file is missing.
  const logoExists = (() => { try { return fs.existsSync(LOGO_PATH); } catch (e) { return false; } })();
  const logoImg = logoExists
    ? `<img src="cid:${LOGO_CID}" alt="AssemblyLab" width="54" style="display: inline-block; vertical-align: middle; border: 0; outline: none;" />`
    : "";
  const attachments = logoExists
    ? [{ filename: "assemblylab-logo.png", path: LOGO_PATH, cid: LOGO_CID }]
    : [];

  try {
    const info = await transport.sendMail({
      from: FROM_ADDRESS,
      to: [to],
      subject: "Your AssemblyLab Account — Login Credentials",
      attachments,
      html: `
        <div style="font-family: 'Inter', Arial, Helvetica, sans-serif; background-color: #f1f5f9; padding: 24px;">
        <div style="max-width: 420px; margin: 0 auto; padding: 38px 36px 32px; color: #0f172a; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 18px;">
          <div style="text-align: center; margin-bottom: 22px;">
            ${logoImg}<span style="display: inline-block; vertical-align: middle; font-size: 13px; font-weight: 700; color: #0f172a; margin-left: 9px;">AssemblyLab</span>
          </div>
          <h1 style="font-size: 24px; margin: 0; color: #0f172a; text-align: center;">Welcome to AssemblyLab${name}!</h1>
          <p style="font-size: 13px; line-height: 1.55; color: #64748b; margin: 7px 0 21px; text-align: center;">
            Your account has been created. Use the credentials below to sign in:
          </p>

          <div style="margin-bottom: 14px;">
            <p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #334155;">Email address</p>
            <p style="margin: 0; font-size: 14px; font-weight: 600; color: #0f172a; word-break: break-all;">${safeEmail}</p>
          </div>
          <div style="margin-bottom: 14px;">
            <p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #334155;">Temporary password</p>
            <p style="margin: 0; font-size: 16px; font-weight: 700; letter-spacing: 0.08em; color: #0f172a; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px 13px; display: inline-block;">${safePassword}</p>
          </div>

          <p style="font-size: 13px; color: #64748b; line-height: 1.55; margin: 15px 0 0; text-align: center;">
            For account security, change this temporary password after signing in.
          </p>

          <p style="font-size: 11px; color: #64748b; text-align: center; margin-top: 15px; margin-bottom: 0;">
            If you did not request this account, please ignore this email.
          </p>
        </div>
        </div>
      `
    });

    return { success: true, id: info.messageId };
  } catch (err) {
    console.error("sendStudentCredentials error:", err);
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Send a password-reset email with a one-time recovery link.
 * The link is generated server-side (Supabase Admin API) so Supabase's own
 * SMTP is never used. Same AssemblyLab branding as the credentials email.
 * Returns { success: true } or { success: false, error: "..." }.
 */
async function sendPasswordReset({ to, resetLink }) {
  const transport = getTransporter();
  if (!transport) {
    return { success: false, error: "Email service not configured. Set SMTP_USER and SMTP_PASS (Gmail App Password) in environment." };
  }

  const safeEmail = escapeHtml(to);
  // Server-generated Supabase link; escaped for safe HTML embedding
  // (&amp; in href attributes is correct HTML and browsers decode it).
  const safeLink = escapeHtml(resetLink);
  const logoExists = (() => { try { return fs.existsSync(LOGO_PATH); } catch (e) { return false; } })();
  const logoImg = logoExists
    ? `<img src="cid:${LOGO_CID}" alt="AssemblyLab" width="54" style="display: inline-block; vertical-align: middle; border: 0; outline: none;" />`
    : "";
  const attachments = logoExists
    ? [{ filename: "assemblylab-logo.png", path: LOGO_PATH, cid: LOGO_CID }]
    : [];

  try {
    const info = await transport.sendMail({
      from: FROM_ADDRESS,
      to: [to],
      subject: "Reset your AssemblyLab password",
      attachments,
      html: `
        <div style="font-family: 'Inter', Arial, Helvetica, sans-serif; background-color: #f1f5f9; padding: 24px;">
        <div style="max-width: 420px; margin: 0 auto; padding: 38px 36px 32px; color: #0f172a; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 18px;">
          <div style="text-align: center; margin-bottom: 22px;">
            ${logoImg}<span style="display: inline-block; vertical-align: middle; font-size: 13px; font-weight: 700; color: #0f172a; margin-left: 9px;">AssemblyLab</span>
          </div>
          <h1 style="font-size: 24px; margin: 0; color: #0f172a; text-align: center;">Reset your password</h1>
          <p style="font-size: 13px; line-height: 1.55; color: #64748b; margin: 7px 0 21px; text-align: center;">
            We received a request to reset the password for the account below. Use the button to choose a new one:
          </p>

          <div style="margin-bottom: 14px;">
            <p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #334155;">Email address</p>
            <p style="margin: 0; font-size: 14px; font-weight: 600; color: #0f172a; word-break: break-all;">${safeEmail}</p>
          </div>
          <div style="text-align: center; margin: 20px 0 14px;">
            <a href="${safeLink}" style="display: inline-block; padding: 12px 28px; background-color: #2563eb; color: #ffffff; font-size: 15px; font-weight: 700; text-decoration: none; border-radius: 10px;">Reset password</a>
          </div>
          <p style="font-size: 13px; color: #64748b; line-height: 1.55; margin: 0; text-align: center;">
            Reset links expire and are single-use. If the button doesn't work, copy and paste this link into the same browser where you requested it:<br />
            <a href="${safeLink}" style="color: #1d4ed8; word-break: break-all;">${safeLink}</a>
          </p>
          <p style="font-size: 13px; color: #64748b; line-height: 1.55; margin: 15px 0 0; text-align: center;">
            If you didn't request this, you can safely ignore this email — your password stays unchanged.
          </p>

          <p style="font-size: 11px; color: #64748b; text-align: center; margin-top: 15px; margin-bottom: 0;">
            If you did not request this account action, please ignore this email.
          </p>
        </div>
        </div>
      `
    });

    return { success: true, id: info.messageId };
  } catch (err) {
    console.error("sendPasswordReset error:", err);
    return { success: false, error: err.message || String(err) };
  }
}

module.exports = { sendStudentCredentials, sendPasswordReset };
