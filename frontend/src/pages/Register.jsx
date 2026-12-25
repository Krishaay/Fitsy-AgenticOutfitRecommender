import { Link, useNavigate } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { apiUrl } from "../utils/apiFetch";
import "./css/auth.css";
import { usePageEnter } from "../utils/motion";

export default function Register() {
const [message, setMessage] = useState("");
const [error, setError] = useState("");
const [isSubmitted, setIsSubmitted] = useState(false);
const [signedUpEmail, setSignedUpEmail] = useState("");
const [resendCooldown, setResendCooldown] = useState(0);
const [resendMessage, setResendMessage] = useState("");
const [isResending, setIsResending] = useState(false);
const [isSubmitting, setIsSubmitting] = useState(false);

const navigate = useNavigate();
  const panelRef = useRef(null);
  usePageEnter(panelRef, [isSubmitted]);

useEffect(() => {
  if (resendCooldown <= 0) return;
  const interval = setInterval(() => {
    setResendCooldown((c) => c - 1);
  }, 1000);
  return () => clearInterval(interval);
}, [resendCooldown]);

const [formData, setFormData] = useState({
  username: "",
  email: "",
  password: "",
});

const handleChange = (e) => {
  setFormData({
    ...formData,
    [e.target.name]: e.target.value,
  });
};

const handleSubmit = async (e) => {
  e.preventDefault();
  setError("");
  setMessage("");

  const passwordRegex =
    /^(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*(),.?":{}|<>])[A-Za-z\d!@#$%^&*(),.?":{}|<>]{7,14}$/;

  if (!passwordRegex.test(formData.password)) {
    setError(
      "Password must be 7-14 characters long, contain one uppercase letter, one number, and one special character."
    );
    return;
  }

  setIsSubmitting(true);

  try {
      const response = await fetch(apiUrl("/api/auth/register"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();

      if(response.ok) {
    setSignedUpEmail(formData.email);
    setIsSubmitted(true);
  } else {
    setError(data.message || "Registration failed");
  }
} catch {
  setError("Server error. Please try again later.");
} finally {
  setIsSubmitting(false);
}
  };

const handleResend = async () => {
  if (!signedUpEmail || resendCooldown > 0 || isResending) return;
  setIsResending(true);
  setResendMessage("");
  setError("");

  try {
    const res = await fetch(apiUrl("/api/auth/resend-verification"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: signedUpEmail }),
    });
    const data = await res.json();
    setResendMessage(data.message || "If that address is registered, you'll receive a verification email shortly.");
    setResendCooldown(30);
  } catch {
    setError("Failed to resend verification email.");
  } finally {
    setIsResending(false);
  }
};

const handleGoogleSuccess = async (credentialResponse) => {
  setError("");
  setMessage("");
  try {
    const response = await fetch(apiUrl("/api/auth/google"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ credential: credentialResponse.credential }),
    });

    const data = await response.json();

    if (response.ok) {
      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));

      setMessage("Welcome to Fitsy");
      setTimeout(() => {
        navigate("/home");
      }, 1500);
    } else {
      setError(data.message || "Google sign-in failed");
    }
  } catch {
    setError("Server error during Google sign-in");
  }
};

  if (isSubmitted) {
    return (
      <div className="auth">
        <div className="auth-image" />

        <main className="auth-section">
          <div className="auth-panel" ref={panelRef}>
            <h1 className="brand">Fitsy</h1>
            <h2>Check your inbox</h2>

            {resendMessage && <div className="alert alert--success" role="status">{resendMessage}</div>}
            {error && <div className="alert alert--error" role="alert">{error}</div>}

            <p className="auth-text">
              We've sent a verification link to <strong>{signedUpEmail}</strong>.
              Please check your email to activate your account.
            </p>

            <button
              type="button"
              className="btn btn--secondary"
              disabled={resendCooldown > 0 || isResending}
              onClick={handleResend}
            >
              {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : isResending ? "Sending..." : "Resend verification email"}
            </button>

            <p className="switch-auth">
              Back to <Link to="/login">Log in</Link>
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="auth-image" />

      <main className="auth-section">
        <div className="auth-panel" ref={panelRef}>
          <h1 className="brand">Fitsy</h1>
          <h2>Create account</h2>

          {message && <div className="alert alert--success" role="status">{message}</div>}
          {error && <div className="alert alert--error" role="alert">{error}</div>}

          <form onSubmit={handleSubmit}>
            <label className="field">
              <span className="field-label">Username</span>
              <input className="input" type="text" name="username" autoComplete="username" required onChange={handleChange} />
            </label>

            <label className="field">
              <span className="field-label">Email</span>
              <input className="input" type="email" name="email" autoComplete="email" required onChange={handleChange} />
            </label>

            <div className="field">
              <label className="field-label" htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                name="password"
                autoComplete="new-password"
                aria-describedby="password-rules"
                required
                onChange={handleChange}
              />
              <span id="password-rules" className="field-hint">
                7 to 14 characters, with an uppercase letter, a number and a symbol such as ! or @.
              </span>
            </div>

            <button type="submit" className="btn" disabled={isSubmitting}>
              {isSubmitting ? "Creating account..." : "Register"}
            </button>
          </form>

          <div className="auth-divider">or</div>

          <div className="google-btn-wrapper">
            <GoogleLogin
              onSuccess={handleGoogleSuccess}
              onError={() => setError("Google Sign-In failed")}
              text="continue_with"
              shape="pill"
              theme="outline"
              size="large"
              width="300"
            />
          </div>

          <p className="switch-auth">
            Already have an account? <Link to="/login">Log in</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
