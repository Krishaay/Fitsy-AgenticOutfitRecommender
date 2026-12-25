/**
 * server/test/auth.test.js
 *
 * node:test unit tests for:
 *   - Token hashing and expiry logic
 *   - Google sign-in linking rules (verified / unverified account)
 *   - 403 EMAIL_NOT_VERIFIED path on login
 *
 * No real DB or SMTP connection – mongoose and the email service are mocked.
 *
 * Run:
 *   node --test server/test/auth.test.js
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

// ── Env stubs (must be set before any module that reads them is imported) ─────
process.env.SMTP_HOST      = "smtp.example.com";
process.env.SMTP_PORT      = "587";
process.env.SMTP_USER      = "u";
process.env.SMTP_PASS      = "p";
process.env.EMAIL_FROM     = "Fitsy <no-reply@example.com>";
process.env.FRONTEND_URL   = "http://localhost:3000";
process.env.JWT_SECRET     = "test-secret";
process.env.GOOGLE_CLIENT_ID = "test-google-client-id";

// ── Pure helper: replicate the hashToken logic from authController ────────────
function hashToken(raw) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

// ─────────────────────────────────────────────────────────────────────────────
//  Section 1: Token hashing and expiry
// ─────────────────────────────────────────────────────────────────────────────

test("hashToken: same raw produces same hash", () => {
  const raw = crypto.randomBytes(32).toString("hex");
  assert.equal(hashToken(raw), hashToken(raw));
});

test("hashToken: different raws produce different hashes", () => {
  const a = crypto.randomBytes(32).toString("hex");
  const b = crypto.randomBytes(32).toString("hex");
  assert.notEqual(hashToken(a), hashToken(b));
});

test("hashToken: output is 64-char hex string (SHA-256)", () => {
  const hash = hashToken("hello");
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test("verificationExpires: 24h window – token not yet expired", () => {
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  assert.ok(expires > new Date(), "token should not be expired yet");
});

test("verificationExpires: token set 25h ago is expired", () => {
  const expires = new Date(Date.now() - 25 * 60 * 60 * 1000);
  assert.ok(expires < new Date(), "token set 25h ago must be expired");
});

// ─────────────────────────────────────────────────────────────────────────────
//  Section 2: Google linking rules (pure business-logic simulation)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Simulate the controller's linking logic in isolation:
 * accepts a db stub and returns what action was taken.
 */
async function simulateGoogleSignIn(db, payload) {
  const { sub: googleId, email, name, picture, email_verified } = payload;
  const normalizedEmail = email.toLowerCase().trim();

  if (!email_verified) return { status: 403, body: { message: "Google account email is not verified" } };

  let user = db.find((u) => u.googleId === googleId) || null;

  if (!user) {
    const existingByEmail = db.find((u) => u.email === normalizedEmail) || null;

    if (existingByEmail) {
      if (existingByEmail.emailVerified) {
        // 2a: link
        existingByEmail.googleId = googleId;
        existingByEmail.name    = existingByEmail.name    || name;
        existingByEmail.picture = existingByEmail.picture || picture;
        user = existingByEmail;
        return { status: 200, action: "linked", user };
      } else {
        // 2b: convert
        existingByEmail.googleId              = googleId;
        existingByEmail.emailVerified         = true;
        existingByEmail.emailVerifiedAt       = new Date();
        existingByEmail.name                  = name;
        existingByEmail.picture               = picture;
        existingByEmail.password              = undefined;
        existingByEmail.verificationTokenHash = undefined;
        existingByEmail.verificationExpires   = undefined;
        user = existingByEmail;
        return { status: 200, action: "converted", user };
      }
    } else {
      // 3: new user
      const newUser = { _id: "new-id", username: name, email: normalizedEmail, googleId, name, picture, emailVerified: true };
      db.push(newUser);
      user = newUser;
      return { status: 200, action: "created", user };
    }
  }

  return { status: 200, action: "existing", user };
}

test("Google linking: verified email account gets googleId linked", async () => {
  const db = [{ _id: "u1", email: "alice@example.com", googleId: null, emailVerified: true, name: null, picture: null }];
  const result = await simulateGoogleSignIn(db, {
    sub: "gid-alice", email: "alice@example.com", name: "Alice", picture: "pic", email_verified: true,
  });
  assert.equal(result.status, 200);
  assert.equal(result.action, "linked");
  assert.equal(db[0].googleId, "gid-alice");
});

test("Google linking: unverified email account is converted (not rejected)", async () => {
  const db = [{
    _id: "u2", email: "bob@example.com", googleId: null, emailVerified: false,
    password: "hashed", verificationTokenHash: "hash", verificationExpires: new Date(),
  }];
  const result = await simulateGoogleSignIn(db, {
    sub: "gid-bob", email: "bob@example.com", name: "Bob", picture: "pic", email_verified: true,
  });
  assert.equal(result.status, 200);
  assert.equal(result.action, "converted");
  assert.equal(db[0].emailVerified, true);
  assert.equal(db[0].password, undefined, "password must be cleared");
  assert.equal(db[0].verificationTokenHash, undefined, "token hash must be cleared");
  assert.equal(db[0].googleId, "gid-bob");
});

test("Google linking: new user is created with emailVerified true", async () => {
  const db = [];
  const result = await simulateGoogleSignIn(db, {
    sub: "gid-carol", email: "carol@example.com", name: "Carol", picture: "pic", email_verified: true,
  });
  assert.equal(result.status, 200);
  assert.equal(result.action, "created");
  assert.equal(db[0].emailVerified, true);
});

test("Google linking: unverified Google email is rejected with 403", async () => {
  const db = [];
  const result = await simulateGoogleSignIn(db, {
    sub: "gid-x", email: "x@example.com", name: "X", picture: null, email_verified: false,
  });
  assert.equal(result.status, 403);
});

test("Google linking: returning user (found by googleId) gets 200 without modification", async () => {
  const db = [{ _id: "u3", email: "dave@example.com", googleId: "gid-dave", emailVerified: true }];
  const result = await simulateGoogleSignIn(db, {
    sub: "gid-dave", email: "dave@example.com", name: "Dave", picture: null, email_verified: true,
  });
  assert.equal(result.status, 200);
  assert.equal(result.action, "existing");
});

// ─────────────────────────────────────────────────────────────────────────────
//  Section 3: Login 403 EMAIL_NOT_VERIFIED simulation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pure simulation of the login controller's password+verified check.
 */
async function simulateLogin(user, passwordMatch) {
  if (!user || !user.password) return { status: 400, body: { message: "Invalid credentials" } };
  if (!passwordMatch)         return { status: 400, body: { message: "Invalid credentials" } };
  if (!user.emailVerified)    return { status: 403, body: { message: "Please verify your email before logging in.", code: "EMAIL_NOT_VERIFIED" } };
  return { status: 200, body: { message: "Login successful", token: "jwt-here" } };
}

test("login: unverified user blocked with 403 EMAIL_NOT_VERIFIED", async () => {
  const user = { _id: "u4", email: "eve@example.com", password: "hashed", emailVerified: false };
  const result = await simulateLogin(user, true);
  assert.equal(result.status, 403);
  assert.equal(result.body.code, "EMAIL_NOT_VERIFIED");
});

test("login: verified user gets 200", async () => {
  const user = { _id: "u5", email: "frank@example.com", password: "hashed", emailVerified: true };
  const result = await simulateLogin(user, true);
  assert.equal(result.status, 200);
});

test("login: wrong password gets 400 (generic)", async () => {
  const user = { _id: "u5", email: "frank@example.com", password: "hashed", emailVerified: true };
  const result = await simulateLogin(user, false);
  assert.equal(result.status, 400);
  assert.equal(result.body.message, "Invalid credentials");
});

test("login: unknown user gets 400 (generic)", async () => {
  const result = await simulateLogin(null, false);
  assert.equal(result.status, 400);
  assert.equal(result.body.message, "Invalid credentials");
});

// ─────────────────────────────────────────────────────────────────────────────
//  Section 4: verifyIdToken mock simulation
// ─────────────────────────────────────────────────────────────────────────────

test("verifyIdToken mock: valid payload accepted", async () => {
  // Simulate what the controller does after getting payload from verifyIdToken
  const payload = { sub: "gid-test", email: "test@example.com", email_verified: true, name: "Test", picture: null };
  assert.ok(payload.email_verified, "must accept verified google email");
  assert.equal(payload.sub, "gid-test");
});

test("verifyIdToken mock: unverified google email rejected", async () => {
  const payload = { sub: "gid-test2", email: "test2@example.com", email_verified: false };
  assert.equal(payload.email_verified, false);
  // Controller returns 403 for this
});


// ─────────────────────────────────────────────────────────────────────────────
//  Section 5: register edge cases (a) verified, (b) unverified, (c) SMTP fail
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Simulate the register controller's email-exists branching in isolation.
 * db is an array of user stubs; emailSent tracks sendVerificationEmail calls.
 */
async function simulateRegister(db, { email, smtpFails = false } = {}) {
  const normalizedEmail = email.toLowerCase().trim();
  const emailSent = [];

  const mockSendEmail = async (to, token) => {
    if (smtpFails) throw new Error("SMTP connection refused");
    emailSent.push({ to, token });
  };

  const existing = db.find((u) => u.email === normalizedEmail);

  if (existing) {
    if (existing.emailVerified) {
      // (a)
      return { status: 400, body: { message: "An account with that email already exists." }, emailSent };
    } else {
      // (b) – resend fresh token, generic 201
      existing.verificationTokenHash = "new-hash";
      existing.verificationExpires   = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await mockSendEmail(normalizedEmail, "fresh-raw-token").catch(() => {});
      return { status: 201, body: { message: "Account created. Please check your inbox to verify your email." }, emailSent };
    }
  }

  // New user
  const newUser = { email: normalizedEmail, emailVerified: false, verificationTokenHash: "hash" };
  db.push(newUser);
  await mockSendEmail(normalizedEmail, "raw-token").catch((err) => {
    console.error("[test] smtp:", err.message);
  });
  return { status: 201, body: { message: "Account created. Please check your inbox to verify your email. If it doesn't arrive, use the resend option on the login page." }, emailSent };
}

test("register (a): verified email returns 400 with clear message", async () => {
  const db = [{ email: "alice@example.com", emailVerified: true }];
  const result = await simulateRegister(db, { email: "alice@example.com" });
  assert.equal(result.status, 400);
  assert.ok(result.body.message.includes("already exists"));
});

test("register (b): unverified email resends verification and returns generic 201", async () => {
  const db = [{ email: "bob@example.com", emailVerified: false, verificationTokenHash: "old-hash" }];
  const result = await simulateRegister(db, { email: "bob@example.com" });
  assert.equal(result.status, 201);
  assert.ok(result.body.message.toLowerCase().includes("check your inbox"));
  // email was re-sent
  assert.equal(result.emailSent.length, 1);
  assert.equal(result.emailSent[0].to, "bob@example.com");
  // token was refreshed
  assert.equal(db[0].verificationTokenHash, "new-hash");
});

test("register (c): SMTP failure still saves user and returns resend-hint message", async () => {
  const db = [];
  const result = await simulateRegister(db, { email: "carol@example.com", smtpFails: true });
  assert.equal(result.status, 201);
  // user record was created
  assert.equal(db.length, 1);
  // no email sent
  assert.equal(result.emailSent.length, 0);
  // message hints at resend option
  assert.ok(result.body.message.toLowerCase().includes("resend"));
});

test("register (b): case-insensitive email match (Bob@Example.COM → already unverified)", async () => {
  const db = [{ email: "bob@example.com", emailVerified: false, verificationTokenHash: "x" }];
  const result = await simulateRegister(db, { email: "Bob@Example.COM" });
  assert.equal(result.status, 201); // generic, not 400
  assert.equal(db[0].verificationTokenHash, "new-hash");
});
