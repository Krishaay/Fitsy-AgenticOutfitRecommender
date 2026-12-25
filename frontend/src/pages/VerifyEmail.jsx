import { useState, useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiUrl } from "../utils/apiFetch";
import "./css/auth.css";
import { usePageEnter } from "../utils/motion";

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");

  const [status, setStatus] = useState("verifying"); // "verifying" | "success" | "expired"
  const [message, setMessage] = useState("");
  const [resendEmail, setResendEmail] = useState("");
  const [resendMsg, setResendMsg] = useState("");
  const [resendErr, setResendErr] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [isResending, setIsResending] = useState(false);
  const panelRef = useRef(null);
  usePageEnter(panelRef, [status]);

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
    <div className="auth">
      <div className="auth-image" />

      <main className="auth-section">
        <div className="auth-panel" ref={panelRef}>
          <h1 className="brand">Fitsy</h1>

          {status === "verifying" && (
            <>
              <h2>Verifying email</h2>
              <p className="auth-text" role="status">
                Please wait while we verify your email address...
              </p>
            </>
          )}

          {status === "success" && (
            <>
              <h2>Email verified</h2>
              <div className="alert alert--success">{message}</div>
              <Link to="/login" className="btn">Proceed to log in</Link>
            </>
          )}

          {status === "expired" && (
            <>
              <h2>Verification failed</h2>
              <div className="alert alert--error" role="alert">{message}</div>

              <div className="auth-box">
                <p>Request a new verification link:</p>

                {resendMsg && <div className="alert alert--success">{resendMsg}</div>}
                {resendErr && <div className="alert alert--error">{resendErr}</div>}

                <form onSubmit={handleResend}>
                  <input
                    className="input"
                    type="email"
                    aria-label="Email"
                    placeholder="Enter your email"
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    required
                  />
                  <button type="submit" className="btn btn--secondary" disabled={cooldown > 0 || isResending}>
                    {cooldown > 0 ? `Resend in ${cooldown}s` : isResending ? "Sending..." : "Resend verification link"}
                  </button>
                </form>
              </div>

              <p className="switch-auth">
                Back to <Link to="/login">Log in</Link>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
