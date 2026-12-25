import { useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { apiUrl } from "../utils/apiFetch";
import "./css/register.css";

export default function Register() {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "auto";
    };
  }, []);

const [message, setMessage] = useState("");
const [error, setError] = useState("");
const [isSubmitted, setIsSubmitted] = useState(false);
const [signedUpEmail, setSignedUpEmail] = useState("");
const [resendCooldown, setResendCooldown] = useState(0);
const [resendMessage, setResendMessage] = useState("");
const [isResending, setIsResending] = useState(false);

const navigate = useNavigate();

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
    [e.target.placeholder.toLowerCase()]: e.target.value,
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
    <div className="register-container">
      <div className="register-image" />

      <div className="register-form-section">
        <div className="register-form">
          <h1 className="brand">Fitsy</h1>
          <h2>Check your inbox</h2>

          {resendMessage && <div className="success-msg">{resendMessage}</div>}
          {error && <div className="error-msg">{error}</div>}

          <p style={{ lineHeight: "1.6", color: "#333", fontSize: "15px" }}>
            We've sent a verification link to <strong>{signedUpEmail}</strong>.
            Please check your email to activate your account.
          </p>

          <button
            type="button"
            className="resend-inline-btn"
            disabled={resendCooldown > 0 || isResending}
            onClick={handleResend}
          >
            {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : isResending ? "Sending..." : "Resend Verification Email"}
          </button>

          <p className="switch-auth">
            Back to{" "}
            <span onClick={() => navigate("/login")}>
              Login
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

return (
  <div className="register-container">
    <div className="register-image" />

    <div className="register-form-section">
      <form className="register-form" onSubmit={handleSubmit}>
        <h1 className="brand">Fitsy</h1>
        <h2>Create Account</h2>

        {message && <div className="success-msg">{message}</div>}
        {error && <div className="error-msg">{error}</div>}

        <input
          type="text"
          placeholder="Username"
          required
          onChange={handleChange}
        />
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

        <button type="submit">Register</button>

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
          Already have an account?{" "}
          <span onClick={() => navigate("/login")}>
            Login
          </span>
        </p>
      </form>
    </div>
  </div>
);
}
