import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,   // normalize to lowercase on save
      trim: true,
    },
    password: {
      type: String,
      required: false,   // optional – Google-only accounts have no password
    },
    // Google OAuth fields
    googleId: {
      type: String,
      unique: true,
      sparse: true,      // allows multiple nulls
    },
    name: {
      type: String,
      trim: true,
    },
    picture: {
      type: String,
    },
    // Email verification
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
    },
    verificationTokenHash: {
      type: String,
    },
    verificationExpires: {
      type: Date,
    },
  },
  { timestamps: true }
);

const User = mongoose.model("User", userSchema);

export default User;
