import "dotenv/config";

// Startup Guards for Required Models and Agent Provider
if (!process.env.VISION_MODEL || !process.env.AGENT_MODEL) {
  console.error("[FATAL] Both VISION_MODEL and AGENT_MODEL environment variables must be set.");
  process.exit(1);
}
console.log(`[STARTUP] Resolved models: VISION_MODEL=${process.env.VISION_MODEL}, AGENT_MODEL=${process.env.AGENT_MODEL}`);

const provider = process.env.AGENT_PROVIDER || "gemini";
if (provider !== "gemini") {
  console.error(`[FATAL] AGENT_PROVIDER is set to '${provider}', but only 'gemini' is fully supported. Exiting to prevent runtime failures.`);
  process.exit(1);
}

import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import connectDB from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import wardrobeRoutes from "./routes/wardrobeRoutes.js";
import { configureCloudinary } from "./config/cloudinary.js";
import recommendRoutes from "./routes/recommendRoutes.js";
import historyRoutes from "./routes/historyRoutes.js";

configureCloudinary();

const app = express();

// Trust the first proxy hop in production so express-rate-limit reads
// req.ip correctly behind load-balancers / reverse-proxies (nginx, Fly, etc.)
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

connectDB();

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet());

// ── CORS – restrict to FRONTEND_URL ──────────────────────────────────────────
// An origin never ends in "/", so strip one from a pasted URL
const allowedOrigin = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
app.use(cors({
  origin: allowedOrigin,
  credentials: true,
}));

app.use(express.json());

// ── Global auth rate limiter (login, register, google, resend-verification) ──
// ~10 requests per 15 minutes per IP
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later." },
});

app.use("/api/auth/login",               authLimiter);
app.use("/api/auth/register",            authLimiter);
app.use("/api/auth/google",              authLimiter);
app.use("/api/auth/resend-verification", authLimiter);

app.use("/api/auth", authRoutes);
app.use("/api/wardrobe", wardrobeRoutes);
app.use("/api/recommend", recommendRoutes);
app.use("/api/history", historyRoutes);

app.get("/", (req, res) => {
  res.send("API running");
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () =>
  console.log(`Server running on port ${PORT}`)
);
