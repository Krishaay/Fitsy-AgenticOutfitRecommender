/**
 * server/services/emailService.js
 *
 * Nodemailer-based email service.
 * Fails fast at startup if required SMTP env vars are missing.
 * Required env vars:
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM, FRONTEND_URL
 */
import nodemailer from "nodemailer";

const REQUIRED_VARS = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM", "FRONTEND_URL"];
const missing = REQUIRED_VARS.filter((v) => !process.env[v]);

if (missing.length > 0) {
  console.error(`[FATAL] emailService: missing env vars: ${missing.join(", ")}`);
  process.exit(1);
}

// Export transport so tests can swap it via monkey-patching or module mocking.
export const transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT),
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

/**
 * Sends a verification email.
 * @param {string} toEmail   Recipient address (already normalized to lowercase).
 * @param {string} rawToken  The 64-hex raw token to embed in the link.
 */
export async function sendVerificationEmail(toEmail, rawToken) {
  const link = `${process.env.FRONTEND_URL}/verify-email?token=${rawToken}`;

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:sans-serif;max-width:480px;margin:auto;padding:24px">
  <h2 style="color:#333">Verify your Fitsy account</h2>
  <p>Click the button below to confirm your email address. The link expires in <strong>24 hours</strong>.</p>
  <a href="${link}"
     style="display:inline-block;padding:12px 24px;background:#4f46e5;color:#fff;
            text-decoration:none;border-radius:6px;font-weight:bold">
    Verify Email
  </a>
  <p style="color:#666;font-size:13px;margin-top:24px">
    Or copy this link into your browser:<br>
    <span style="word-break:break-all">${link}</span>
  </p>
  <p style="color:#999;font-size:12px">If you didn't create a Fitsy account, you can safely ignore this email.</p>
</body>
</html>
  `.trim();

  const text = `Verify your Fitsy account\n\nClick the link below (expires in 24 hours):\n${link}\n\nIf you didn't create a Fitsy account, ignore this email.`;

  await transport.sendMail({
    from: process.env.EMAIL_FROM,
    to: toEmail,
    subject: "Verify your Fitsy email address",
    text,
    html,
  });
}

