import { Loader2 } from "lucide-react";

export const LEVEL_COLOR = {
  Low: "var(--clean)",
  Medium: "var(--flagged)",
  High: "var(--blocked)",
  Critical: "var(--blocked)",
};

// Shared styles for admin pages. Colors come from the CSS variables that
// AdminLayout defines. All classes are prefixed "ad-" to avoid collisions.
export function AdminStyles() {
  return (
    <style>{`
      .ad-page { padding: 22px 28px 36px; }
      .ad-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 20px; flex-wrap: wrap; }
      .ad-title { font-size: 18px; font-weight: 600; letter-spacing: -0.01em; }
      .ad-sub { color: var(--text-muted); font-size: 12.5px; margin-top: 3px; }
      .ad-grid { display: grid; gap: 16px; }
      .ad-panel { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; min-width: 0; }
      .ad-panel-head { padding: 13px 18px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; gap: 10px; }
      .ad-panel-title { font-size: 13px; font-weight: 500; }
      .ad-panel-body { padding: 16px 18px; }
      .ad-mono { font-family: 'JetBrains Mono', monospace; }
      .ad-muted { color: var(--text-muted); }
      .ad-dim { color: var(--text-dim); }
      .ad-select, .ad-btn { background: var(--panel); border: 1px solid var(--border); border-radius: 7px; padding: 7px 12px; color: var(--text); font: inherit; font-size: 12.5px; cursor: pointer; }
      .ad-btn:hover { background: var(--panel-alt); }
      .ad-btn.primary { background: var(--accent); border-color: var(--accent); color: #0d1020; font-weight: 600; }
      .ad-btn.primary:hover { filter: brightness(1.08); }
      .ad-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .ad-select:focus-visible, .ad-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .ad-badge { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; padding: 2px 8px; border: 1px solid currentColor; border-radius: 999px; }
      .ad-track { height: 6px; background: var(--panel-alt); border-radius: 3px; overflow: hidden; }
      .ad-fill { height: 100%; border-radius: 3px; background: var(--accent); }
      .ad-banner { margin-bottom: 16px; padding: 8px 12px; border-radius: 8px; font-size: 12px; background: rgba(232,163,61,.1); border: 1px solid rgba(232,163,61,.4); color: var(--flagged); }
      .ad-center { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 60px 0; color: var(--text-muted); }
      .ad-spin { animation: ad-spin .8s linear infinite; }
      @keyframes ad-spin { to { transform: rotate(360deg); } }
      @media (max-width: 960px) { .ad-stack { grid-template-columns: 1fr !important; } }
    `}</style>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="ad-head">
      <div>
        <div className="ad-title">{title}</div>
        {subtitle && <div className="ad-sub">{subtitle}</div>}
      </div>
      {children}
    </div>
  );
}

export function Panel({ title, aside, children, flush, style }) {
  return (
    <section className="ad-panel" style={style}>
      {(title || aside) && (
        <div className="ad-panel-head">
          <span className="ad-panel-title">{title}</span>
          {aside}
        </div>
      )}
      <div className={flush ? "" : "ad-panel-body"}>{children}</div>
    </section>
  );
}

export function SampleBanner({ show, endpoint }) {
  if (!show) return null;
  return (
    <div className="ad-banner" role="status">
      Showing sample data. Couldn't reach <code>{endpoint}</code>. Connect the endpoint to see real results.
    </div>
  );
}

export function Loading({ label = "Loading…" }) {
  return (
    <div className="ad-center">
      <Loader2 size={18} className="ad-spin" />
      {label}
    </div>
  );
}