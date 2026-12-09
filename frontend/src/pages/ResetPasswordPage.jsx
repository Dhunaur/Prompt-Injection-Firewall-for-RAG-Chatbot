import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Lock, Eye, EyeOff } from "lucide-react";
import axios from "../lib/axios.js";
import AuthShell from "../components/AuthShell.jsx";

const MIN_LENGTH = 8;

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();

  const [status, setStatus] = useState("checking"); // checking | valid | invalid
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  // Tell the person early if the link is already used or expired.
  useEffect(() => {
    if (!token) {
      setStatus("invalid");
      return;
    }
    let cancelled = false;
    axios
      .post("/api/auth/reset-password/check", { token })
      .then(({ data }) => !cancelled && setStatus(data.valid ? "valid" : "invalid"))
      .catch(() => !cancelled && setStatus("invalid"));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const longEnough = password.length >= MIN_LENGTH;
  const matches = password.length > 0 && password === confirm;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (!matches) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await axios.post("/api/auth/reset-password", {
        token,
        new_password: password,
        confirm_password: confirm,
      });
      setDone(true);
      setTimeout(() => navigate("/login", { replace: true }), 1800);
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Couldn't reset the password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  let body;
  if (status === "checking") {
    body = <div className="notice">Checking your link…</div>;
  } else if (status === "invalid") {
    body = (
      <>
        <div className="notice">This reset link is invalid or has expired. Links work once and last 30 minutes.</div>
        <button className="submit-btn" onClick={() => navigate("/forgot-password")}>
          Request a new link
        </button>
      </>
    );
  } else {
    body = (
      <form onSubmit={handleSubmit}>
        <label className="field-label">New password</label>
        <div className="field-wrap">
          <Lock size={14} className="field-icon" />
          <input
            type={show ? "text" : "password"}
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
          <button type="button" className="toggle-visibility" onClick={() => setShow((v) => !v)}>
            {show ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>

        <label className="field-label">Confirm new password</label>
        <div className="field-wrap">
          <Lock size={14} className="field-icon" />
          <input
            type={show ? "text" : "password"}
            placeholder="••••••••"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
        </div>

        <ul className="checklist">
          <li className={longEnough ? "ok" : ""}>At least {MIN_LENGTH} characters</li>
          <li className={matches ? "ok" : ""}>Both passwords match</li>
        </ul>

        {error && <div className="error-text">{error}</div>}
        {done && <div className="success-text">Password reset. Taking you to sign in…</div>}

        <button type="submit" className="submit-btn" disabled={submitting || done || !longEnough || !matches}>
          {submitting ? "Saving..." : "Reset password"}
        </button>
      </form>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle={status === "valid" ? "Pick a password you haven't used here before." : undefined}
      footer={<a href="/login">Back to sign in</a>}
    >
      {body}
    </AuthShell>
  );
}