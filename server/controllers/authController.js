import User from "../models/User.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { sendVerificationEmail } from "../services/emailService.js";

// ─── helpers ──────────────────────────────────────────────────────────────────

/** SHA-256 hex hash of a raw token string. */
function hashToken(raw) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/** Issue the standard 7-day session JWT. */
function issueJWT(userId) {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: "7d" });
}

/** Generic "check your inbox" response (never reveals whether the address exists). */
const INBOX_RESPONSE = { message: "If that address is registered, you'll receive a verification email shortly." };

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// ─── Register ─────────────────────────────────────────────────────────────────

export const registerUser = async (req, res) => {
  try {
    const { username, email, password } = req.body;
    if (!username || !email || !password) {
      return res.status(400).json({ message: "username, email, and password are required" });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Case (a): email exists and is already verified → reject clearly
    // Case (b): email exists but is unverified → resend a fresh token, generic response
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      if (existingUser.emailVerified) {
        // (a) verified – tell the user the account exists
        return res.status(400).json({ message: "An account with that email already exists." });
      } else {
        // (b) unverified – silently resend a fresh verification link
        const rawToken = crypto.randomBytes(32).toString("hex");
        existingUser.verificationTokenHash = hashToken(rawToken);
        existingUser.verificationExpires   = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await existingUser.save();
        sendVerificationEmail(normalizedEmail, rawToken).catch((err) =>
          console.error("[emailService] resend on re-register failed:", err.message)
        );
        // Same generic message – don't reveal the account already exists
        return res.status(201).json({ message: "Account created. Please check your inbox to verify your email." });
      }
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Generate verification token
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const tokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 h

    // Create user (not verified, no token issued)
    await User.create({
      username,
      email: normalizedEmail,
      password: hashedPassword,
      emailVerified: false,
      verificationTokenHash: tokenHash,
      verificationExpires: tokenExpires,
    });

    // Case (c): SMTP failure – user record is already saved; log the error and
    // return a message that tells the user they can request a new link via resend.
    // Never leak the SMTP error details to the client.
    sendVerificationEmail(normalizedEmail, rawToken).catch((err) => {
      console.error("[emailService] failed to send verification email:", err.message);
    });

    // Never log in on register; return generic message
    return res.status(201).json({ message: "Account created. Please check your inbox to verify your email. If it doesn't arrive, use the resend option on the login page." });
  } catch (error) {
    console.error("[register]", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── Login ────────────────────────────────────────────────────────────────────

export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    // Generic message for not-found or wrong-password
    if (!user || !user.password) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // Block unverified password accounts
    if (!user.emailVerified) {
      return res.status(403).json({ message: "Please verify your email before logging in.", code: "EMAIL_NOT_VERIFIED" });
    }

    const token = issueJWT(user._id);

    return res.json({
      message: "Login successful",
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("[login]", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── Verify email (POST) ──────────────────────────────────────────────────────

export const verifyEmail = async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ message: "Token is required" });
    }

    const tokenHash = hashToken(token);
    const user = await User.findOne({
      verificationTokenHash: tokenHash,
      verificationExpires: { $gt: new Date() },
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid or expired verification token" });
    }

    // Single-use: clear the token fields
    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
    user.verificationTokenHash = undefined;
    user.verificationExpires = undefined;
    await user.save();

    return res.json({ message: "Email verified successfully. You can now log in." });
  } catch (error) {
    console.error("[verifyEmail]", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── Resend verification (POST) ───────────────────────────────────────────────

export const resendVerification = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      // Return generic even for missing field to prevent enumeration
      return res.json(INBOX_RESPONSE);
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    // Always return generic – don't reveal whether the account exists
    if (!user || user.emailVerified) {
      return res.json(INBOX_RESPONSE);
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const tokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    user.verificationTokenHash = tokenHash;
    user.verificationExpires = tokenExpires;
    await user.save();

    sendVerificationEmail(normalizedEmail, rawToken).catch((err) =>
      console.error("[emailService] resend failed:", err.message)
    );

    return res.json(INBOX_RESPONSE);
  } catch (error) {
    console.error("[resendVerification]", error.message);
    res.status(500).json({ message: "Server error" });
  }
};

// ─── Google sign-in (POST) ────────────────────────────────────────────────────
//
// Linking strategy for an existing email match that is NOT yet verified:
//   The unverified account has never proven ownership of the email, but Google
//   has (email_verified === true from Google's token). We therefore clear the
//   unverified record's password and verification-token fields and attach the
//   Google identity to it, effectively converting it to a Google-backed account
//   that is now marked verified. This avoids dangling ghost accounts while
//   honouring the fact that Google has done the email verification for us.

export const googleSignIn = async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential) {
      return res.status(400).json({ message: "Google credential is required" });
    }

    // Verify the ID token with Google
    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ message: "Invalid Google credential" });
    }

    // Require that Google has verified the email
    if (!payload.email_verified) {
      return res.status(403).json({ message: "Google account email is not verified" });
    }

    const { sub: googleId, email, name, picture } = payload;
    const normalizedEmail = email.toLowerCase().trim();

    // 1. Find by googleId first (fastest path – returning user)
    let user = await User.findOne({ googleId });

    if (!user) {
      // 2. Find by email (first-time Google sign-in for an existing email)
      const existingByEmail = await User.findOne({ email: normalizedEmail });

      if (existingByEmail) {
        if (existingByEmail.emailVerified) {
          // 2a. Verified account: link googleId to it
          existingByEmail.googleId = googleId;
          existingByEmail.name    = existingByEmail.name    || name;
          existingByEmail.picture = existingByEmail.picture || picture;
          await existingByEmail.save();
          user = existingByEmail;
        } else {
          // 2b. Unverified account: Google has proven ownership; convert it.
          existingByEmail.googleId              = googleId;
          existingByEmail.emailVerified         = true;
          existingByEmail.emailVerifiedAt       = new Date();
          existingByEmail.name                  = name;
          existingByEmail.picture               = picture;
          existingByEmail.password              = undefined;
          existingByEmail.verificationTokenHash = undefined;
          existingByEmail.verificationExpires   = undefined;
          await existingByEmail.save();
          user = existingByEmail;
        }
      } else {
        // 3. Brand-new user – create with emailVerified: true
        user = await User.create({
          username:      name || normalizedEmail.split("@")[0],
          email:         normalizedEmail,
          googleId,
          name,
          picture,
          emailVerified: true,
          emailVerifiedAt: new Date(),
        });
      }
    }

    const token = issueJWT(user._id);

    return res.json({
      message: "Login successful",
      token,
      user: {
        id:       user._id,
        username: user.username,
        email:    user.email,
        picture:  user.picture,
      },
    });
  } catch (error) {
    console.error("[googleSignIn]", error.message);
    res.status(500).json({ message: "Server error" });
  }
};
