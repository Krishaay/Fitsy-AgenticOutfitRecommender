import jwt from "jsonwebtoken";
import User from "../models/User.js";

/**
 * protect – JWT authentication middleware.
 *
 * Requires:
 *   Authorization: Bearer <token>
 *
 * Also rejects requests from users whose email is not yet verified,
 * so that a valid token issued before verification cannot access protected routes.
 */
const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer")
  ) {
    try {
      token = req.headers.authorization.split(" ")[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select("-password -verificationTokenHash -verificationExpires");

      if (!user) {
        return res.status(401).json({ message: "Not authorized" });
      }

      // Block unverified users even if they somehow hold a valid JWT
      if (!user.emailVerified) {
        return res.status(403).json({ message: "Email not verified", code: "EMAIL_NOT_VERIFIED" });
      }

      req.user = user;
      return next();
    } catch (error) {
      return res.status(401).json({ message: "Not authorized" });
    }
  }

  if (!token) {
    return res.status(401).json({ message: "No token provided" });
  }
};

export default protect;
