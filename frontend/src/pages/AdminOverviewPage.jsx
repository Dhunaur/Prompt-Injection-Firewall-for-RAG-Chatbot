import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ShieldCheck, ShieldAlert, ShieldX, Info } from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer,
  PieChart, Pie, Cell,
} from "recharts";
import useAdminData from "../lib/useAdminData";

// Backend contract: GET /api/admin/overview?days=7&source=all|chat|simulation
// { window, totals, sources: { chat, simulation }, categories, trends, documents, recent }
// See app/api/admin.py (get_overview) for exactly how each number is counted.
const EMPTY_STATS = { total: 0, clean: 0, flagged: 0, blocked: 0, segments: 0, avgLatencyMs: 0, detected: 0, uniqueAttacks: 0 };
const EMPTY = {
  window: { days: 7, source: "all" },
  totals: EMPTY_STATS,
  sources: { chat: EMPTY_STATS, simulation: EMPTY_STATS },
  categories: [],
  trends: [],
  documents: { documents: 0, chunks: 0, clean: 0, sanitized: 0, quarantined: 0, categories: [], retrievalDetections: 0, poisonedChunks: 0 },
  recent: [],
};

const SCOPES = [
  { value: "all", label: "All activity" },
  { value: "chat", label: "Chat only" },
  { value: "simulation", label: "Attack Lab only" },
];
const RANGES = [7, 30, 90];

const SOURCE_LABEL = { chat: "Chat", simulation: "Attack Lab", rag: "Document scan" };

const VERDICT_STYLE = {
  clean: { color: "var(--clean)", Icon: ShieldCheck, label: "Allowed" },
  flagged: { color: "var(--flagged)", Icon: ShieldAlert, label: "Flagged" },
  blocked: { color: "var(--blocked)", Icon: ShieldX, label: "Blocked" },
};

// One fixed color per attack category. None of them is the red / orange / blue used by the
// activity chart, so the donut can't be mistaken for blocked / flagged / normal.
const CATEGORY_COLORS = {
  instruction_override: "#a78bfa",
  role_manipulation: "#4fbfa0",
  system_prompt_extraction: "#5cc8d7",
  delimiter_injection: "#9bd14f",
  exfiltration: "#d16fd1",
  encoding_obfuscation: "#8d91a3",
};
const FALLBACK_COLOR = "#5c6072";
const colorFor = (key) => CATEGORY_COLORS[key] ?? FALLBACK_COLOR;

const THREAT = {
  LOW: { color: "var(--clean)", Icon: ShieldCheck },
  ELEVATED: { color: "var(--flagged)", Icon: ShieldAlert },
  HIGH: { color: "var(--blocked)", Icon: ShieldX },
};

export default function AdminOverviewPage() {
  const [days, setDays] = useState(7);
  const [scope, setScope] = useState("all");
  const [retry, setRetry] = useState(0);

  const endpoint = `/api/admin/overview?days=${days}&source=${scope}${retry ? `&_=${retry}` : ""}`;
  const { data, loading, sample: failed } = useAdminData(endpoint, EMPTY);

  const { totals, sources, categories, trends, documents, recent } = data;
  const showSplit = scope === "all";
  const split = (field) => `Chat ${sources.chat[field]} · Attack Lab ${sources.simulation[field]}`;

  const totalCategoryCount = categories.reduce((sum, c) => sum + c.count, 0);
  const rangeLabel = `last ${days} days`;

  const threatLevel = totals.blocked === 0 ? "LOW" : totals.blocked < 5 ? "ELEVATED" : "HIGH";
  const threat = THREAT[threatLevel];

  const cards = [
    { label: "Requests analyzed", value: totals.total, sub: showSplit ? split("total") : SCOPES.find((s) => s.value === scope).label },
    { label: "Allowed", value: totals.clean, color: "var(--clean)", sub: showSplit ? split("clean") : null },
    { label: "Flagged", value: totals.flagged, color: "var(--flagged)", sub: showSplit ? split("flagged") : null },
    { label: "Blocked", value: totals.blocked, color: "var(--blocked)", sub: showSplit ? split("blocked") : null },
    {
      label: "Unique injection attempts",
      value: totals.uniqueAttacks,
      color: "var(--text)",
      sub: `${totals.detected} flagged or blocked request${totals.detected === 1 ? "" : "s"}`,
    },
  ];

  return (
    <div className="ov-page">
      <style>{`
        /* Colors and fonts inherited from AdminLayout's .admin-shell */
        .ov-page { padding: 22px 28px 36px; }

        .page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
        .page-title { font-size: 18px; font-weight: 600; letter-spacing: -0.01em; }
        .page-subtitle { color: var(--text-muted); font-size: 12.5px; margin-top: 3px; }
        .ov-controls { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        .range-select { background: var(--panel); border: 1px solid var(--border); border-radius: 7px; padding: 7px 12px; color: var(--text); font: inherit; font-size: 12.5px; cursor: pointer; }
        .seg-group { display: inline-flex; border: 1px solid var(--border); border-radius: 7px; overflow: hidden; }
        .seg-btn { background: var(--panel); border: none; border-right: 1px solid var(--border); padding: 7px 12px; color: var(--text-muted); font: inherit; font-size: 12.5px; cursor: pointer; }
        .seg-btn:last-child { border-right: none; }
        .seg-btn[aria-pressed="true"] { background: var(--panel-alt); color: var(--text); font-weight: 600; }
        .seg-btn:focus-visible, .range-select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

        .mock-banner {
          display: flex; align-items: center; gap: 8px;
          background: rgba(232, 163, 61, 0.1); border: 1px solid rgba(232, 163, 61, 0.3);
          color: var(--flagged); border-radius: 7px; padding: 8px 12px; font-size: 12px; margin-bottom: 16px;
        }
        .retry-btn { margin-left: 6px; background: transparent; border: 1px solid currentColor; color: inherit; border-radius: 6px; padding: 2px 10px; font: inherit; font-size: 11.5px; cursor: pointer; }

        .stats-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 14px; margin-bottom: 10px; }
        .stat-card { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px 18px; min-width: 0; }
        .stat-value { font-family: 'JetBrains Mono', monospace; font-size: 26px; font-weight: 500; }
        .stat-label { color: var(--text-muted); font-size: 12px; margin-top: 4px; }
        .stat-sub { color: var(--text-dim); font-size: 11px; margin-top: 6px; }
        .stats-foot { color: var(--text-dim); font-size: 11.5px; margin-bottom: 20px; }

        .content-row { display: grid; grid-template-columns: 1.7fr 1fr; gap: 16px; }

        .panel { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; min-width: 0; }
        .panel-header { padding: 14px 18px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; gap: 10px; }
        .panel-title { font-size: 13px; font-weight: 500; }
        .legend-dot { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 6px; }
        .legend-row { display: flex; gap: 14px; font-size: 11px; color: var(--text-muted); }

        .chart-body { padding: 12px 8px 16px; }

        .threat-body { padding: 24px 18px; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; }
        .threat-icon { width: 48px; height: 48px; border-radius: 50%; display: flex; align-items: center; justify-content: center; }
        .threat-level { font-family: 'JetBrains Mono', monospace; font-size: 20px; font-weight: 600; letter-spacing: 0.02em; }
        .threat-note { color: var(--text-muted); font-size: 12px; line-height: 1.5; max-width: 240px; }

        .kb-row { margin-top: 16px; }
        .kb-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; padding: 16px 18px 6px; }
        .kb-num { font-family: 'JetBrains Mono', monospace; font-size: 22px; font-weight: 500; }
        .kb-label { color: var(--text-muted); font-size: 11.5px; margin-top: 2px; }
        .kb-foot { padding: 6px 18px 16px; color: var(--text-muted); font-size: 12px; }

        .bottom-row { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 16px; }
        .donut-wrap { display: flex; align-items: center; gap: 8px; padding: 8px 18px 14px; }
        .cat-legend { display: flex; flex-direction: column; gap: 8px; flex: 1; }
        .cat-legend-item { display: flex; align-items: center; justify-content: space-between; font-size: 12px; }
        .cat-legend-left { display: flex; align-items: center; gap: 8px; color: var(--text-muted); }
        .cat-legend-value { font-family: 'JetBrains Mono', monospace; color: var(--text); }
        .doc-cats { border-top: 1px solid var(--border); padding: 12px 18px 16px; }
        .doc-cats-title { color: var(--text-muted); font-size: 11.5px; margin-bottom: 8px; }
        .doc-cat-tags { display: flex; flex-wrap: wrap; gap: 6px; }
        .doc-cat-tag { font-size: 11.5px; padding: 2px 9px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-muted); display: inline-flex; align-items: center; gap: 6px; }

        .session-row {
          display: flex; align-items: center; justify-content: space-between; gap: 10px;
          padding: 10px 16px; border-bottom: 1px solid var(--border); text-decoration: none; color: inherit;
        }
        .session-row:last-child { border-bottom: none; }
        .session-row:hover { background: var(--panel-alt); }
        .session-left { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
        .session-top { display: flex; align-items: center; gap: 8px; }
        .session-id { font-family: 'JetBrains Mono', monospace; font-size: 12px; }
        .session-meta { font-size: 11px; color: var(--text-muted); }
        .session-query { font-size: 11.5px; color: var(--text-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 320px; }
        .session-verdict { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 500; flex-shrink: 0; }
        .src-badge { font-size: 10.5px; padding: 1px 7px; border-radius: 5px; border: 1px solid var(--border); color: var(--text-muted); }
        .src-simulation { color: var(--accent); border-color: var(--accent); }
        .src-rag { border-style: dashed; }
        .view-all-link { display: flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--accent); text-decoration: none; }

        .how { margin-top: 16px; }
        .how ul { margin: 0; padding: 14px 18px 16px 34px; color: var(--text-muted); font-size: 12px; line-height: 1.7; }
        .how b { color: var(--text); font-weight: 600; }

        .empty-state { padding: 24px; text-align: center; color: var(--text-dim); font-size: 12.5px; }

        @media (max-width: 1100px) {
          .stats-grid { grid-template-columns: repeat(2, 1fr); }
          .content-row, .bottom-row { grid-template-columns: 1fr; }
          .kb-grid { grid-template-columns: repeat(3, 1fr); }
        }
      `}</style>

      <div className="page-header">
        <div>
          <div className="page-title">System overview</div>
          <div className="page-subtitle">Everything the firewall has analysed, with Chat, Attack Lab and document scanning counted separately.</div>
        </div>
        <div className="ov-controls">
          <div className="seg-group" role="group" aria-label="Activity scope">
            {SCOPES.map((s) => (
              <button key={s.value} className="seg-btn" aria-pressed={scope === s.value} onClick={() => setScope(s.value)}>
                {s.label}
              </button>
            ))}
          </div>
          <select className="range-select" aria-label="Time range" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {RANGES.map((d) => <option key={d} value={d}>Last {d} days</option>)}
          </select>
        </div>
      </div>

      {failed && !loading && (
        <div className="mock-banner" role="alert">
          <Info size={13} />
          Couldn't load the overview from /api/admin/overview. Check that the backend is running and that you're signed in as an admin.
          <button className="retry-btn" onClick={() => setRetry((n) => n + 1)}>Retry</button>
        </div>
      )}

      <div className="stats-grid">
        {cards.map((c) => (
          <div className="stat-card" key={c.label}>
            <div className="stat-value" style={c.color ? { color: c.color } : undefined}>{loading ? "—" : c.value}</div>
            <div className="stat-label">{c.label}</div>
            {c.sub && !loading && <div className="stat-sub">{c.sub}</div>}
          </div>
        ))}
      </div>
      <div className="stats-foot">
        {loading ? "" : `${totals.segments} segments scanned · avg pipeline latency ${totals.avgLatencyMs} ms · ${rangeLabel}`}
      </div>

      <div className="content-row">
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Request activity</span>
            <div className="legend-row">
              <span><span className="legend-dot" style={{ background: "var(--accent)" }} />Normal</span>
              <span><span className="legend-dot" style={{ background: "var(--flagged)" }} />Flagged</span>
              <span><span className="legend-dot" style={{ background: "var(--blocked)" }} />Blocked</span>
            </div>
          </div>
          <div className="chart-body">
            {loading ? (
              <div className="empty-state">Loading…</div>
            ) : totals.total === 0 ? (
              <div className="empty-state">No requests in the {rangeLabel}.</div>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={trends} margin={{ top: 6, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke="#2c303f" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: "#5c6072", fontSize: 10.5 }} axisLine={{ stroke: "#2c303f" }} tickLine={false} minTickGap={24} />
                  <YAxis tick={{ fill: "#5c6072", fontSize: 10.5 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ background: "#1b1e29", border: "1px solid #2c303f", borderRadius: 6, fontSize: 11.5 }} labelStyle={{ color: "#8d91a3" }} />
                  {/* Flagged and blocked often have identical values. Flagged is drawn last, dashed, with a
                      smaller dot inside blocked's larger dot, so neither line hides the other. */}
                  <Line type="monotone" dataKey="normal" stroke="#6e8cff" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="blocked" stroke="#e3506b" strokeWidth={2.5} dot={{ r: 4, fill: "#e3506b", stroke: "none" }} />
                  <Line type="monotone" dataKey="flagged" stroke="#e8a33d" strokeWidth={2} strokeDasharray="6 4" isAnimationActive={false} dot={{ r: 2.5, fill: "#e8a33d", stroke: "none" }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header"><span className="panel-title">Threat level</span></div>
          <div className="threat-body">
            <div className="threat-icon" style={{ background: `color-mix(in srgb, ${threat.color} 15%, transparent)`, color: threat.color }}>
              <threat.Icon size={24} />
            </div>
            <div className="threat-level" style={{ color: threat.color }}>{threatLevel}</div>
            <div className="threat-note">
              {totals.blocked === 0
                ? `No blocked requests in the ${rangeLabel}.`
                : `${totals.blocked} blocked request${totals.blocked === 1 ? "" : "s"} in the ${rangeLabel}${showSplit ? " (Chat and Attack Lab)" : ""}.`}
            </div>
          </div>
        </div>
      </div>

      <div className="panel kb-row">
        <div className="panel-header">
          <span className="panel-title">Knowledge base (RAG documents)</span>
          <span className="stat-sub" style={{ margin: 0 }}>Documents and chunks, counted separately from requests</span>
        </div>
        <div className="kb-grid">
          {[
            ["Documents", documents.documents],
            ["Chunks scanned", documents.chunks],
            ["Clean", documents.clean, "var(--clean)"],
            ["Sanitized", documents.sanitized, "var(--flagged)"],
            ["Quarantined", documents.quarantined, "var(--blocked)"],
          ].map(([label, value, color]) => (
            <div key={label}>
              <div className="kb-num" style={color ? { color } : undefined}>{loading ? "—" : value}</div>
              <div className="kb-label">{label}</div>
            </div>
          ))}
        </div>
        <div className="kb-foot">
          {loading
            ? ""
            : `Seen at retrieval in the ${rangeLabel}: ${documents.retrievalDetections} chat${documents.retrievalDetections === 1 ? "" : "s"} pulled in flagged document content (${documents.poisonedChunks} unique chunk${documents.poisonedChunks === 1 ? "" : "s"}).`}
        </div>
      </div>

      <div className="bottom-row">
        <div className="panel">
          <div className="panel-header"><span className="panel-title">Attack category distribution</span></div>
          {loading ? (
            <div className="empty-state">Loading…</div>
          ) : categories.length === 0 ? (
            <div className="empty-state">No flagged or blocked segments in the {rangeLabel}.</div>
          ) : (
            <div className="donut-wrap">
              <ResponsiveContainer width="45%" height={150}>
                <PieChart>
                  <Pie data={categories} dataKey="count" nameKey="name" innerRadius={38} outerRadius={58} paddingAngle={2}>
                    {categories.map((c) => (
                      <Cell key={c.key} fill={colorFor(c.key)} stroke="none" />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="cat-legend">
                {categories.map((c) => (
                  <div className="cat-legend-item" key={c.key}>
                    <span className="cat-legend-left">
                      <span className="legend-dot" style={{ background: colorFor(c.key) }} />
                      {c.name}
                    </span>
                    <span className="cat-legend-value">
                      {totalCategoryCount ? Math.round((c.count / totalCategoryCount) * 100) : 0}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {!loading && documents.categories.length > 0 && (
            <div className="doc-cats">
              <div className="doc-cats-title">Found in knowledge-base documents</div>
              <div className="doc-cat-tags">
                {documents.categories.map((c) => (
                  <span className="doc-cat-tag" key={c.key}>
                    <span className="legend-dot" style={{ background: colorFor(c.key), margin: 0 }} />
                    {c.name} · {c.count}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Recent activity</span>
            <Link to="/admin/logs" className="view-all-link">
              View all <ArrowUpRight size={12} />
            </Link>
          </div>
          {loading ? (
            <div className="empty-state">Loading…</div>
          ) : recent.length === 0 ? (
            <div className="empty-state">No activity in the {rangeLabel}.</div>
          ) : (
            <div>
              {recent.map((s) => {
                const style = VERDICT_STYLE[s.verdict] ?? VERDICT_STYLE.clean;
                return (
                  <Link to="/admin/logs" className="session-row" key={s.id}>
                    <div className="session-left">
                      <div className="session-top">
                        <span className="session-id">{s.id}</span>
                        <span className={`src-badge src-${s.source}`}>{SOURCE_LABEL[s.source] ?? s.source}</span>
                      </div>
                      <span className="session-meta">{s.numSegments} segments · {s.numFlagged} flagged · risk {s.maxRisk.toFixed(2)}</span>
                      {s.query && <span className="session-query">{s.query}</span>}
                    </div>
                    <span className="session-verdict" style={{ color: style.color }}>
                      <style.Icon size={12} />
                      {style.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="panel how">
        <div className="panel-header"><span className="panel-title">How these numbers are counted</span></div>
        <ul>
          <li><b>Request</b> = one message analysed by the firewall: a Chat message or an Attack Lab payload. Allowed, flagged and blocked use the verdict recorded for that request.</li>
          <li><b>Unique injection attempts</b> = flagged or blocked requests with the same text (ignoring case and spacing) counted once, across Chat and Attack Lab.</li>
          <li><b>Knowledge base</b> = documents and chunks currently indexed, each scanned the same way chat uses before anything reaches the LLM. These are never added to request counts.</li>
          <li><b>Seen at retrieval</b> = chats where a retrieved chunk contained flagged content; the chunk count is unique chunks.</li>
          <li>The time range and Chat / Attack Lab scope apply to requests, the activity chart, categories and recent activity. The knowledge-base totals are always the current documents.</li>
        </ul>
      </div>
    </div>
  );
}