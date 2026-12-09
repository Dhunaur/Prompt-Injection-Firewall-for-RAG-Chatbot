import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Mail } from "lucide-react";
import axios from "../lib/axios.js";
import AuthShell from "../components/AuthShell.jsx";

const COOLDOWN_SECONDS = 30;

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState(null);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);

  // Counts the "Send again" cooldown down once a second.
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function send(address) {
    setError("");
    setSubmitting(true);
    try {
      // The backend replies the same way whether or not the account exists.
      await axios.post("/api/auth/forgot-password", { email: address });
      setSentTo(address);
      setCooldown(COOLDOWN_SECONDS);
    } catch (err) {
      setError(
        err.response?.status === 422
          ? "Please enter a valid email address."
          : "Something went wrong. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    send(email.trim());
  }

  const footer = (
    <>
      Remembered it? <Link to="/login">Back to sign in</Link>
    </>
  );

  if (sentTo) {
    return (
      <AuthShell title="Check your email" footer={footer}>
        <div className="notice" role="status">
          If an account exists for <b>{sentTo}</b>, we've sent a link to reset its password. The link expires in 30
          minutes. If it doesn't arrive, check your spam folder.
        </div>
        {error && <div className="error-text" style={{ marginTop: 14 }}>{error}</div>}
        <button
          type="button"
          className="secondary-btn"
          disabled={cooldown > 0 || submitting}
          onClick={() => send(sentTo)}
        >
          {cooldown > 0 ? `Send again in ${cooldown}s` : submitting ? "Sending..." : "Send again"}
        </button>
        <button type="button" className="secondary-btn" onClick={() => setSentTo(null)}>
          Use a different email
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Enter the email you signed up with and we'll send you a link to choose a new one."
      footer={footer}
    >
      <form onSubmit={handleSubmit}>
        <label className="field-label" htmlFor="forgot-email">Email</label>
        <div className="field-wrap">
          <Mail size={14} className="field-icon" />
          <input
            id="forgot-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            autoFocus
          />
        </div>

        {error && <div className="error-text">{error}</div>}

        <button type="submit" className="submit-btn" disabled={submitting}>
          {submitting ? "Sending..." : "Send reset link"}
        </button>
      </form>
    </AuthShell>
  );
}