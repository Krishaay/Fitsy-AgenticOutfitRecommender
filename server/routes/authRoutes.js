import express from "express";
import rateLimit from "express-rate-limit";
import {
  registerUser,
  loginUser,
  verifyEmail,
  resendVerification,
  googleSignIn,
} from "../controllers/authController.js";

const router = express.Router();

// ── Extra rate-limit for resend-verification (3 per hour per IP) ──────────────
// Applied here in addition to the global authLimiter on the path in server.js.
const resendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3,
  keyGenerator: (req) => {
    // Key on IP + email body (lowercased), so each email address is limited independently.
    const email = (req.body?.email || "").toLowerCase().trim();
    return `${req.ip}:${email}`;
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many resend requests. Please wait before trying again." },
});

router.post("/register",             registerUser);
router.post("/login",                loginUser);
router.post("/verify-email",         verifyEmail);
router.post("/resend-verification",  resendLimiter, resendVerification);
router.post("/google",               googleSignIn);

export default router;
