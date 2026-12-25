import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { apiUrl } from "../utils/apiFetch";
import "./css/login.css";

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const navigate = useNavigate();

  const [status, setStatus] = useState("verifying"); // "verifying" | "success" | "expired"
  const [message, setMessage] = useState("");
  const [resendEmail, setResendEmail] = useState("");
  const [resendMsg, setResendMsg] = useState("");
  const [resendErr, setResendErr] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [isResending, setIsResending] = useState(false);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "auto";
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const interval = setInterval(() => {
      setCooldown((c) => c - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldown]);

  useEffect(() => {
    if (!token) {
      setStatus("expired");
      setMessage("No verification token was provided.");
      return;
    }

    const verify = async () => {
      try {
        const res = await fetch(apiUrl("/api/auth/verify-email"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });

        const data = await res.json();
        if (res.ok) {
          setStatus("success");
          setMessage(data.message || "Email verified successfully! You can now log in.");
        } else {
          setStatus("expired");
          setMessage(data.message || "This verification link is invalid or has expired.");
        }
      } catch {
        setStatus("expired");
        setMessage("Could not connect to the server to verify your email. Please try again.");
      }
    };

    verify();
  }, [token]);

  const handleResend = async (e) => {
    e.preventDefault();
    if (!resendEmail || cooldown > 0 || isResending) return;

    setIsResending(true);
    setResendMsg("");
    setResendErr("");

    try {
      const res = await fetch(apiUrl("/api/auth/resend-verification"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resendEmail }),
      });
      const data = await res.json();
      setResendMsg(data.message || "If that address is registered, you'll receive a verification email shortly.");
      setCooldown(30);
    } catch {
      setResendErr("Failed to send verification email. Please try again.");
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-image" />

      <div className="login-form-section">
        <div className="login-form">
          <h1 className="brand">Fitsy</h1>

          {status === "verifying" && (
            <>
              <h2>Verifying Email</h2>
              <p style={{ color: "#555", fontSize: "16px" }}>
                Please wait while we verify your email address...
              </p>
            </>
          )}

          {status === "success" && (
            <>
              <h2>Email Verified!</h2>
              <div className="success-msg">{message}</div>
              <button
                type="button"
                onClick={() => navigate("/login")}
                style={{ marginTop: "10px" }}
              >
                Proceed to Login
              </button>
            </>
          )}

          {status === "expired" && (
            <>
              <h2>Verification Failed</h2>
              <div className="error-msg">{message}</div>

              <div className="resend-inline-box" style={{ marginTop: "15px" }}>
                <p style={{ marginBottom: "10px", fontSize: "14px", color: "#444" }}>
                  Request a new verification link:
                </p>

                {resendMsg && <div className="success-msg" style={{ marginBottom: "10px" }}>{resendMsg}</div>}
                {resendErr && <div className="error-msg" style={{ marginBottom: "10px" }}>{resendErr}</div>}

                <form onSubmit={handleResend} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <input
                    type="email"
                    placeholder="Enter your email"
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    required
                  />
                  <button
                    type="submit"
                    className="resend-inline-btn"
                    disabled={cooldown > 0 || isResending}
                  >
                    {cooldown > 0 ? `Resend in ${cooldown}s` : isResending ? "Sending..." : "Resend Verification Link"}
                  </button>
                </form>
              </div>

              <p className="switch-auth" style={{ marginTop: "15px" }}>
                Back to{" "}
                <span onClick={() => navigate("/login")}>
                  Login
                </span>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

