import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { apiUrl } from "../utils/apiFetch";
import "./css/auth.css";
import { usePageEnter } from "../utils/motion";

export default function Login() {
  const [searchParams] = useSearchParams();
  const [message, setMessage] = useState("");
  const [error, setError] = useState(() => searchParams.get("reason") || "");
  const [isUnverified, setIsUnverified] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendSuccess, setResendSuccess] = useState("");
  const [isResending, setIsResending] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({ email: "", password: "" });

  const navigate = useNavigate();
  const panelRef = useRef(null);
  usePageEnter(panelRef);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((c) => c - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const startSession = (data) => {
    localStorage.setItem("token", data.token);
    localStorage.setItem("user", JSON.stringify(data.user));
    setMessage("Welcome back to Fitsy");
    setTimeout(() => navigate("/home"), 1500);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setIsUnverified(false);
    setIsSubmitting(true);

    try {
      const response = await fetch(apiUrl("/api/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });
      const data = await response.json();

      if (response.ok) {
        startSession(data);
        return; // stay disabled until the redirect
      }
      if (response.status === 403 && data.code === "EMAIL_NOT_VERIFIED") {
        setIsUnverified(true);
        setError(data.message || "Please verify your email before logging in.");
      } else {
        setError(data.message || "Invalid credentials");
      }
    } catch {
      setError("Server error. Please try again later.");
    }
    setIsSubmitting(false);
  };

  const handleResend = async () => {
    if (!formData.email || resendCooldown > 0 || isResending) return;
    setIsResending(true);
    setResendSuccess("");
    setError("");

    try {
      const response = await fetch(apiUrl("/api/auth/resend-verification"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: formData.email }),
      });
      const data = await response.json();
      setResendSuccess(data.message || "If that address is registered, you'll receive a verification email shortly.");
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: credentialResponse.credential }),
      });
      const data = await response.json();

      if (response.ok) {
        startSession(data);
      } else {
        setError(data.message || "Google sign-in failed");
      }
    } catch {
      setError("Server error during Google sign-in");
    }
  };

  return (
    <div className="auth">
      <div className="auth-image" />

      <main className="auth-section">
        <div className="auth-panel" ref={panelRef}>
          <h1 className="brand">Fitsy</h1>
          <h2>Welcome back</h2>

          {message && <div className="alert alert--success" role="status">{message}</div>}
          {error && <div className="alert alert--error" role="alert">{error}</div>}

          {isUnverified && (
            <div className="auth-box">
              <p>Email not verified yet?</p>
              <button
                type="button"
                className="btn btn--secondary btn--small"
                disabled={resendCooldown > 0 || isResending}
                onClick={handleResend}
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : isResending ? "Sending..." : "Resend verification email"}
              </button>
              {resendSuccess && <div className="alert alert--success">{resendSuccess}</div>}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <label className="field">
              <span className="field-label">Email</span>
              <input className="input" type="email" name="email" autoComplete="email" required onChange={handleChange} />
            </label>

            <label className="field">
              <span className="field-label">Password</span>
              <input className="input" type="password" name="password" autoComplete="current-password" required onChange={handleChange} />
            </label>

            <button type="submit" className="btn" disabled={isSubmitting}>
              {isSubmitting ? "Logging in..." : "Log in"}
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
            Don't have an account? <Link to="/register">Register</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
