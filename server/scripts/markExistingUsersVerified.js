/**
 * One-off migration: marks every existing user (emailVerified: false) as verified.
 *
 * Run ONLY after confirming with the user:
 *   node server/scripts/markExistingUsersVerified.js
 *
 * Safe to run multiple times (idempotent). Does NOT print any user emails.
 */
import "dotenv/config";
import mongoose from "mongoose";
import User from "../models/User.js";

await mongoose.connect(process.env.MONGO_URI);

const result = await User.updateMany(
  { emailVerified: { $ne: true } },
  {
    $set: {
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
    $unset: {
      verificationTokenHash: "",
      verificationExpires: "",
    },
  }
);

console.log(`[migration] marked ${result.modifiedCount} user(s) as verified`);

await mongoose.disconnect();
process.exit(0);

