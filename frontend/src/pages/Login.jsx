import { useNavigate, useSearchParams } from "react-router-dom";
import { useState, useEffect } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { apiUrl } from "../utils/apiFetch";
import "./css/login.css";

export default function Login() {
  const [searchParams] = useSearchParams();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isUnverified, setIsUnverified] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendSuccess, setResendSuccess] = useState("");
  const [isResending, setIsResending] = useState(false);

  const navigate = useNavigate();

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "auto";
    };
  }, []);

  useEffect(() => {
    const reason = searchParams.get("reason");
    if (reason) {
      setError(reason);
    }
  }, [searchParams]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((c) => c - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.placeholder.toLowerCase()]: e.target.value,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setIsUnverified(false);

    try {
        const response = await fetch(apiUrl("/api/auth/login"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(formData),
        });

        const data = await response.json();

        if(response.ok) {
          localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));

      setMessage("Welcome back to Fitsy");
      setTimeout(() => {
        navigate("/home");
      }, 1500);
    } else if (response.status === 403 && data.code === "EMAIL_NOT_VERIFIED") {
      setIsUnverified(true);
      setError(data.message || "Please verify your email before logging in.");
    } else {
      setError(data.message || "Invalid credentials");
    }
  } catch {
    setError("Server error. Please try again later.");
  }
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
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ credential: credentialResponse.credential }),
    });

    const data = await response.json();

    if (response.ok) {
      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));

      setMessage("Welcome back to Fitsy");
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

return (
  <div className="login-container">
    <div className="login-image" />

    <div className="login-form-section">
      <form className="login-form" onSubmit={handleSubmit}>
        <h1 className="brand">Fitsy</h1>
        <h2>Welcome Back</h2>

        {message && <div className="success-msg">{message}</div>}
        {error && <div className="error-msg">{error}</div>}

        {isUnverified && (
          <div className="resend-inline-box">
            <p>Email not verified yet?</p>
            <button
              type="button"
              className="resend-inline-btn"
              disabled={resendCooldown > 0 || isResending}
              onClick={handleResend}
            >
              {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : isResending ? "Sending..." : "Resend Verification Email"}
            </button>
            {resendSuccess && <div className="success-msg" style={{ marginTop: "10px" }}>{resendSuccess}</div>}
          </div>
        )}

        <input
          type="email"
          placeholder="Email"
          required
          onChange={handleChange}
        />

        <input
          type="password"
          placeholder="Password"
          required
          onChange={handleChange}
        />

        <button type="submit">
          Login
        </button>

        <div className="auth-divider">
          <span>or</span>
        </div>

        <div className="google-btn-wrapper">
          <GoogleLogin
            onSuccess={handleGoogleSuccess}
            onError={() => setError("Google Sign-In failed")}
            text="continue_with"
            shape="pill"
            theme="outline"
            size="large"
            width="100%"
          />
        </div>

        <p className="switch-auth">
          Don't have an account?{" "}
          <span onClick={() => navigate("/register")}>
            Register
          </span>
        </p>
      </form>
    </div>
  </div>
);
}
