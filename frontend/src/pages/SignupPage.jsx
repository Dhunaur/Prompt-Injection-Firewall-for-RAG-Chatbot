import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { Shield, Mail, User, Lock, Eye, EyeOff, ShieldCheck, Radar, ScanSearch } from "lucide-react";

const FEATURES = [
  { icon: ShieldCheck, text: "Real-time protection for your RAG pipeline" },
  { icon: ScanSearch, text: "Segment-level detection, not whole-document guessing" },
  { icon: Radar, text: "Adaptive drift thresholds tuned to your app" },
];

export default function SignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const navigate = useNavigate();
  const { register } = useAuth();

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await register(name, email, password, confirmPassword);
      setSuccess(true);
      // Give the person a moment to see the confirmation before bouncing
      // them to sign in with the account they just created.
      setTimeout(() => {
        navigate("/login", { replace: true });
      }, 1200);
    } catch (err) {
      setError(err.message || "Could not create account. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');

        .login-root {
          --bg: #12141c;
          --panel: #1b1e29;
          --panel-alt: #21242f;
          --border: #2c303f;
          --text: #e9e7e1;
          --text-muted: #8d91a3;
          --text-dim: #5c6072;
          --accent: #6e8cff;
          --clean: #4fbfa0;

          background: var(--bg);
          color: var(--text);
          font-family: 'Inter', sans-serif;
          min-height: 100vh;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 14px;
        }

        .login-shell {
          display: flex;
          width: 860px;
          max-width: calc(100vw - 32px);
          border: 1px solid var(--border);
          border-radius: 12px;
          overflow: hidden;
          background: var(--panel);
        }

        .form-side {
          flex: 1;
          padding: 40px 40px 32px;
          display: flex;
          flex-direction: column;
        }

        .brand-mark {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 28px;
        }
        .brand-mark-icon {
          width: 34px; height: 34px;
          border-radius: 8px;
          background: var(--panel-alt);
          border: 1px solid var(--border);
          display: flex; align-items: center; justify-content: center;
          color: var(--accent);
        }
        .brand-mark-text { font-weight: 600; font-size: 15px; }
        .brand-mark-sub { font-size: 11.5px; color: var(--text-dim); margin-top: 1px; }

        h1.login-title {
          font-size: 21px;
          font-weight: 600;
          margin: 0 0 4px;
          letter-spacing: -0.01em;
        }
        .login-subtitle {
          color: var(--text-muted);
          font-size: 13px;
          margin-bottom: 24px;
        }

        label.field-label {
          font-size: 12px;
          color: var(--text-muted);
          margin-bottom: 6px;
          display: block;
        }
        .field-wrap {
          position: relative;
          margin-bottom: 16px;
        }
        .field-wrap svg.field-icon {
          position: absolute;
          left: 12px; top: 50%;
          transform: translateY(-50%);
          color: var(--text-dim);
        }
        .field-wrap input {
          width: 100%;
          background: var(--panel-alt);
          border: 1px solid var(--border);
          border-radius: 7px;
          padding: 10px 12px 10px 36px;
          color: var(--text);
          font-family: 'Inter', sans-serif;
          font-size: 13.5px;
          outline: none;
          box-sizing: border-box;
        }
        .field-wrap input::placeholder { color: var(--text-dim); }
        .field-wrap input:focus { border-color: var(--accent); }
        .toggle-visibility {
          position: absolute;
          right: 10px; top: 50%;
          transform: translateY(-50%);
          background: none;
          border: none;
          color: var(--text-dim);
          cursor: pointer;
          display: flex;
        }

        .submit-btn {
          width: 100%;
          background: var(--accent);
          color: #0e1020;
          border: none;
          border-radius: 8px;
          padding: 11px;
          font-family: 'Inter', sans-serif;
          font-weight: 600;
          font-size: 13.5px;
          cursor: pointer;
          margin-top: 6px;
        }
        .submit-btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .error-text {
          color: #e3506b;
          font-size: 12.5px;
          margin-bottom: 14px;
        }

        .success-text {
          color: var(--clean);
          font-size: 12.5px;
          margin-bottom: 14px;
        }

        .form-footer {
          margin-top: auto;
          padding-top: 20px;
          font-size: 12px;
          color: var(--text-dim);
          text-align: center;
        }
        .form-footer a {
          color: var(--accent);
          text-decoration: none;
        }

        .feature-side {
          flex: 0.85;
          background: var(--panel-alt);
          border-left: 1px solid var(--border);
          padding: 40px 34px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: 26px;
        }
        .feature-heading {
          font-size: 17px;
          font-weight: 600;
          line-height: 1.4;
          margin-bottom: 4px;
        }
        .feature-item {
          display: flex;
          align-items: flex-start;
          gap: 12px;
        }
        .feature-item-icon {
          width: 28px; height: 28px;
          border-radius: 7px;
          background: var(--bg);
          border: 1px solid var(--border);
          color: var(--accent);
          display: flex; align-items: center; justify-content: center;
          flex-shrink: 0;
        }
        .feature-item-text {
          font-size: 12.5px;
          color: var(--text-muted);
          line-height: 1.5;
          padding-top: 4px;
        }

        @media (max-width: 720px) {
          .feature-side { display: none; }
        }
      `}</style>

      <div className="login-shell">
        <div className="form-side">
          <div className="brand-mark">
            <div className="brand-mark-icon">
              <Shield size={18} />
            </div>
            <div>
              <div className="brand-mark-text">Prompt Injection Firewall</div>
              <div className="brand-mark-sub">Segment-level protection for RAG applications</div>
            </div>
          </div>

          <h1 className="login-title">Create your account</h1>
          <p className="login-subtitle">Get access to your protected chat workspace.</p>

          <form onSubmit={handleSubmit}>
            <label className="field-label">Name</label>
            <div className="field-wrap">
              <User size={14} className="field-icon" />
              <input
                type="text"
                placeholder="Jane Doe"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
              />
            </div>

            <label className="field-label">Email</label>
            <div className="field-wrap">
              <Mail size={14} className="field-icon" />
              <input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <label className="field-label">Password</label>
            <div className="field-wrap">
              <Lock size={14} className="field-icon" />
              <input
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <button
                type="button"
                className="toggle-visibility"
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>

            <label className="field-label">Confirm password</label>
            <div className="field-wrap">
              <Lock size={14} className="field-icon" />
              <input
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </div>

            {error && <div className="error-text">{error}</div>}
            {success && <div className="success-text">Account created successfully — signing you in…</div>}

            <button type="submit" className="submit-btn" disabled={submitting || success}>
              {submitting ? "Creating account..." : "Sign up"}
            </button>
          </form>

          <div className="form-footer">
            Already have an account? <a href="/login">Sign in</a>
          </div>
        </div>

        <div className="feature-side">
          <div className="feature-heading">Ask questions with confidence.</div>
          {FEATURES.map(({ icon: Icon, text }) => (
            <div className="feature-item" key={text}>
              <div className="feature-item-icon">
                <Icon size={14} />
              </div>
              <div className="feature-item-text">{text}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}