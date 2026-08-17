// One-off test: send a student credentials email via Resend
// without creating or deleting any account.
// Usage: node scripts/test-send-email.js [recipient-email]

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const { sendStudentCredentials } = require("../api/_email");

async function main() {
  const to = process.argv[2] || "jpcsantos23@bpsu.edu.ph";
  const tempPassword = Math.random().toString(36).substring(2, 10);

  console.log(`Sending test credentials email to: ${to}`);
  console.log(`Temp password that would be emailed: ${tempPassword}`);
  console.log("...");

  const result = await sendStudentCredentials({
    to,
    firstname: "Test",
    email: to,
    tempPassword
  });

  if (result.success) {
    console.log(`\n✓ Email sent successfully! Message ID: ${result.id}`);
    console.log("Check the inbox (and spam folder) for the credentials email.");
  } else {
    console.error(`\n✗ Email failed: ${result.error}`);
    process.exitCode = 1;
  }
}

main();
