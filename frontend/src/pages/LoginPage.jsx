import { useState } from "react";
import { useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { Shield, Mail, User, Lock, Eye, EyeOff, ShieldCheck, Radar, ScanSearch } from "lucide-react";

const FEATURES = [
  { icon: ShieldCheck, text: "Real-time protection for your RAG pipeline" },
  { icon: ScanSearch, text: "Segment-level detection, not whole-document guessing" },
  { icon: Radar, text: "Adaptive drift thresholds tuned to your app" },
];

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();

  // Admin nav links send users here as /login?mode=admin so the correct
  // tab is pre-selected instead of defaulting to User and forcing an extra
  // click — matters most for the "logged-in user clicks Admin" case.
  const [role, setRole] = useState(searchParams.get("mode") === "admin" ? "admin" : "user");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [noAccount, setNoAccount] = useState(false);

  const navigate = useNavigate();
  const { login } = useAuth();

    async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setNoAccount(false);
    setSubmitting(true);

    const identifier = role === "user" ? email : username;

    try {
      const sessionUser = await login(role, identifier, password);

      const from = location.state?.from?.pathname;
      const fallback = sessionUser.role === "admin" ? "/admin" : "/";
      navigate(from && from !== "/login" ? from : fallback, { replace: true });
    } catch (err) {
      setError(err.message || "Sign in failed. Please try again.");
      setNoAccount(Boolean(err.noAccount));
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

        .role-toggle {
          display: flex;
          background: var(--panel-alt);
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 3px;
          margin-bottom: 22px;
        }
        .role-toggle button {
          flex: 1;
          border: none;
          background: transparent;
          color: var(--text-muted);
          padding: 8px 0;
          border-radius: 6px;
          font-family: 'Inter', sans-serif;
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
        }
        .role-toggle button.active {
          background: var(--accent);
          color: #0e1020;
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

        .row-between {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 12px;
          color: var(--text-muted);
          margin-bottom: 22px;
        }
        .remember-check {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .row-between a { color: var(--accent); text-decoration: none; }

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

          <h1 className="login-title">Sign in</h1>
          <p className="login-subtitle">
            {role === "user"
              ? "Access your chat workspace."
              : "Access detection analytics, logs, and pipeline settings."}
          </p>

          <div className="role-toggle">
            <button className={role === "user" ? "active" : ""} onClick={() => setRole("user")}>
              User
            </button>
            <button className={role === "admin" ? "active" : ""} onClick={() => setRole("admin")}>
              Admin
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            {role === "user" ? (
              <>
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
              </>
            ) : (
              <>
                <label className="field-label">Username</label>
                <div className="field-wrap">
                  <User size={14} className="field-icon" />
                  <input
                    type="text"
                    placeholder="admin"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    required
                  />
                </div>
              </>
            )}

            <label className="field-label">Password</label>
            <div className="field-wrap">
              <Lock size={14} className="field-icon" />
              <input
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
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

            <div className="row-between">
              <label className="remember-check">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                Remember me
              </label>
              <a href="/forgot-password">Forgot password?</a>
            </div>

            {error && (
              <div className="error-text">
                {error}
                {noAccount && (
                  <>
                    {" "}
                    <a href="/signup">Create an account</a>
                  </>
                )}
              </div>
            )}

            <button type="submit" className="submit-btn" disabled={submitting}>
              {submitting ? "Signing in..." : `Sign in${role === "admin" ? " to admin console" : ""}`}
            </button>
          </form>

          <div className="form-footer">
            {role === "user" && (
              <>
                Don't have an account? <a href="/signup">Sign up</a>
                <br />
              </>
            )}
            Protecting your RAG-based LLM applications from adversarial prompts.
          </div>
        </div>

        <div className="feature-side">
          <div className="feature-heading">
            {role === "user"
              ? "Ask questions with confidence."
              : "See exactly what's being blocked, and why."}
          </div>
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