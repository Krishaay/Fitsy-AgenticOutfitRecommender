/**
 * server/services/emailService.js
 *
 * Sends over Brevo's web API when BREVO_API_KEY is set, otherwise over SMTP.
 * Some hosts (Render's free plan) block outbound SMTP ports.
 * Fails fast at startup if required env vars are missing.
 * Required env vars:
 *   EMAIL_FROM, FRONTEND_URL, and either BREVO_API_KEY or
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS
 */
import nodemailer from "nodemailer";

const SMTP_VARS = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS"];
const REQUIRED_VARS = [
  "EMAIL_FROM",
  "FRONTEND_URL",
  ...(process.env.BREVO_API_KEY ? [] : SMTP_VARS),
];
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

/** Splits "Name <address>", "Name address" or a bare address. */
function parseSender(value) {
  const match = value.match(/^\s*(?:(.*?)\s+)?<?([^\s<>]+@[^\s<>]+)>?\s*$/);
  if (!match) return { email: value.trim() };
  const name = match[1]?.replace(/^"|"$/g, "");
  return name ? { name, email: match[2] } : { email: match[2] };
}

async function sendWithBrevo({ from, to, subject, text, html }) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": process.env.BREVO_API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: parseSender(from),
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`Brevo replied ${res.status}: ${await res.text()}`);
  }
}

/**
 * Sends a verification email.
 * @param {string} toEmail   Recipient address (already normalized to lowercase).
 * @param {string} rawToken  The 64-hex raw token to embed in the link.
 */
export async function sendVerificationEmail(toEmail, rawToken) {
  const frontendUrl = process.env.FRONTEND_URL.replace(/\/+$/, "");
  const link = `${frontendUrl}/verify-email?token=${rawToken}`;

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

  const message = {
    from: process.env.EMAIL_FROM,
    to: toEmail,
    subject: "Verify your Fitsy email address",
    text,
    html,
  };

  if (process.env.BREVO_API_KEY) {
    await sendWithBrevo(message);
  } else {
    await transport.sendMail(message);
  }
}

