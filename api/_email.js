// Shared email helper for Vercel serverless functions and Express backend
// Uses Gmail SMTP via nodemailer (free — requires a Google App Password)
// Env vars: SMTP_USER (Gmail address), SMTP_PASS (16-char App Password),
// optional EMAIL_FROM to override the sender display

const nodemailer = require("nodemailer");

const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const FROM_ADDRESS = process.env.EMAIL_FROM || `AssemblyLab <${SMTP_USER || "noreply@gmail.com"}>`;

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

  try {
    const info = await transport.sendMail({
      from: FROM_ADDRESS,
      to: [to],
      subject: "Your AssemblyLab Account — Login Credentials",
      html: `
        <div style="font-family: Arial, Helvetica, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #1e293b;">
          <div style="text-align: center; margin-bottom: 28px;">
            <h1 style="font-size: 22px; margin: 0; color: #2563eb;">AssemblyLab</h1>
          </div>
          <h2 style="font-size: 20px; margin: 0 0 8px;">Welcome to AssemblyLab${name}!</h2>
          <p style="font-size: 15px; line-height: 1.6; color: #475569;">
            Your account has been created. Use the credentials below to sign in:
          </p>

          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin: 20px 0;">
            <p style="margin: 0 0 10px; font-size: 13px; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em;">Email</p>
            <p style="margin: 0 0 18px; font-size: 16px; font-weight: 600; word-break: break-all;">${safeEmail}</p>
            <p style="margin: 0 0 10px; font-size: 13px; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em;">Temporary Password</p>
            <p style="margin: 0; font-size: 18px; font-weight: 700; letter-spacing: 0.08em; font-family: monospace; background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; display: inline-block;">${safePassword}</p>
          </div>

          <p style="font-size: 14px; color: #475569; line-height: 1.6;">
            For account security, change this temporary password after signing in.
          </p>

          <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-top: 32px;">
            If you did not request this account, please ignore this email.
          </p>
        </div>
      `
    });

    return { success: true, id: info.messageId };
  } catch (err) {
    console.error("sendStudentCredentials error:", err);
    return { success: false, error: err.message || String(err) };
  }
}

module.exports = { sendStudentCredentials };
