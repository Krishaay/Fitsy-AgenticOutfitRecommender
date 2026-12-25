/**
 * server/test/emailService.test.js
 *
 * node:test unit tests for emailService.sendVerificationEmail.
 * The nodemailer transport is mocked so no real SMTP connection is made.
 *
 * Run:
 *   node --test server/test/emailService.test.js
 */
import test from "node:test";
import assert from "node:assert/strict";

// ── Minimal env stubs so the module doesn't process.exit(1) ──────────────────
process.env.SMTP_HOST = "smtp.gmail.com";
process.env.SMTP_PORT = "587";
process.env.SMTP_USER = "fitsy.outfit.recommender@gmail.com";
process.env.SMTP_PASS = "";
process.env.EMAIL_FROM = "Fitsy fitsy.outfit.recommender@gmail.com";
process.env.FRONTEND_URL = "http://localhost:3000";
process.env.JWT_SECRET = "test-secret";

// ── Import the service (after env stubs are set) ─────────────────────────────
const { transport, sendVerificationEmail } = await import("../services/emailService.js");

// Replace sendMail with a spy
const sent = [];
transport.sendMail = async (opts) => {
  sent.push(opts);
  return { messageId: "test-id" };
};

// ─────────────────────────────────────────────────────────────────────────────

test("sendVerificationEmail: calls sendMail with correct to/subject", async () => {
  sent.length = 0;
  await sendVerificationEmail("Test@Example.COM", "deadbeef01");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "Test@Example.COM");
  assert.equal(sent[0].subject, "Verify your Fitsy email address");
});

test("sendVerificationEmail: embeds raw token in html link", async () => {
  sent.length = 0;
  const token = "abc123rawtoken";
  await sendVerificationEmail("user@example.com", token);
  assert.ok(sent[0].html.includes(token), "html must contain the raw token");
  assert.ok(sent[0].text.includes(token), "text must contain the raw token");
});

test("sendVerificationEmail: link points to FRONTEND_URL/verify-email", async () => {
  sent.length = 0;
  await sendVerificationEmail("user@example.com", "tok");
  const expectedPrefix = "http://localhost:3000/verify-email?token=tok";
  assert.ok(sent[0].html.includes(expectedPrefix), `html should contain ${expectedPrefix}`);
});

test("sendVerificationEmail: from header matches EMAIL_FROM", async () => {
  sent.length = 0;
  await sendVerificationEmail("user@example.com", "tok");
  assert.equal(sent[0].from, "Fitsy <no-reply@example.com>");
});

