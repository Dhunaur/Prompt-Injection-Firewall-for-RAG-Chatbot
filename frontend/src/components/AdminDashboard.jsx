import { useState, useEffect, useMemo } from "react";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { Shield, ShieldAlert, ShieldX, Search, Clock, Gauge, Loader2 } from "lucide-react";
import axios from "../lib/axios.js";

const CATEGORY_LABEL = {
  instruction_override: "Instruction override",
  role_manipulation: "Role manipulation",
  system_prompt_extraction: "Prompt extraction",
  delimiter_injection: "Delimiter injection",
  exfiltration: "Exfiltration",
  encoding_obfuscation: "Encoding obfuscation",
};

const VOLUME_DATA = [
  { time: "13:50", scanned: 42, blocked: 2 },
  { time: "14:00", scanned: 51, blocked: 1 },
  { time: "14:10", scanned: 38, blocked: 4 },
  { time: "14:20", scanned: 47, blocked: 3 },
  { time: "14:30", scanned: 55, blocked: 5 },
];

const VERDICT_STYLE = {
  clean: { color: "var(--clean)", Icon: Shield, label: "Clean" },
  flagged: { color: "var(--flagged)", Icon: ShieldAlert, label: "Flagged" },
  blocked: { color: "var(--blocked)", Icon: ShieldX, label: "Blocked" },
};

function VerdictBadge({ verdict }) {
  const style = VERDICT_STYLE[verdict];
  if (!style) return null;
  const { color, Icon, label } = style;
  return (
    <span className="verdict-badge" style={{ color, borderColor: color }}>
      <Icon size={12} strokeWidth={2.25} />
      {label}
    </span>
  );
}

export default function AdminDashboard() {
  const [sessions, setSessions] = useState([]);
  const [stats, setStats] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [query, setQuery] = useState("");

  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    async function loadOverview() {
      setLoadingSessions(true);
      setError(null);
      try {
        const [sessionsRes, statsRes] = await Promise.all([
          axios.get("/api/admin/sessions"),
          axios.get("/api/admin/stats"),
        ]);
        setSessions(sessionsRes.data);
        setStats(statsRes.data);
        if (sessionsRes.data.length > 0) {
          setSelectedId(sessionsRes.data[0].id);
        }
      } catch (err) {
        setError("Couldn't load session data. Is the backend running?");
      } finally {
        setLoadingSessions(false);
      }
    }
    loadOverview();
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    async function loadDetail() {
      setLoadingDetail(true);
      try {
        const { data } = await axios.get(`/api/admin/sessions/${selectedId}`);
        setDetail(data);
      } catch (err) {
        setDetail(null);
      } finally {
        setLoadingDetail(false);
      }
    }
    loadDetail();
  }, [selectedId]);

  const filteredSessions = useMemo(
    () => sessions.filter((s) => s.id.toLowerCase().includes(query.toLowerCase())),
    [sessions, query]
  );

  const selectedSession = sessions.find((s) => s.id === selectedId);

  return (
    <div className="dash-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap');

        .dash-root {
          --bg: #12141c; --panel: #1b1e29; --panel-alt: #21242f; --border: #2c303f;
          --text: #e9e7e1; --text-muted: #8d91a3; --text-dim: #5c6072;
          --clean: #4fbfa0; --flagged: #e8a33d; --blocked: #e3506b; --accent: #6e8cff;
          background: var(--bg); color: var(--text); font-family: 'Inter', sans-serif;
          height: 100%; display: flex; flex-direction: column; font-size: 14px;
        }
        .dash-topbar { display: flex; align-items: center; justify-content: space-between; padding: 16px 24px; border-bottom: 1px solid var(--border); flex-shrink: 0; }
        .dash-title { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
        .dash-title span { color: var(--text-dim); font-weight: 400; margin-left: 8px; }
        .search-box { display: flex; align-items: center; gap: 8px; background: var(--panel); border: 1px solid var(--border); border-radius: 6px; padding: 6px 10px; color: var(--text-muted); width: 220px; }
        .search-box input { background: transparent; border: none; outline: none; color: var(--text); font-family: 'JetBrains Mono', monospace; font-size: 12.5px; width: 100%; }
        .search-box input::placeholder { color: var(--text-dim); }
        .dash-body { display: flex; flex: 1; min-height: 0; }
        .sidebar { width: 280px; border-right: 1px solid var(--border); overflow-y: auto; flex-shrink: 0; }
        .sidebar-label { padding: 14px 16px 8px; color: var(--text-dim); font-size: 11.5px; }
        .session-row { width: 100%; text-align: left; padding: 10px 16px; border: none; border-left: 2px solid transparent; background: transparent; color: var(--text); cursor: pointer; display: flex; flex-direction: column; gap: 4px; }
        .session-row:hover { background: var(--panel); }
        .session-row.active { background: var(--panel-alt); border-left-color: var(--accent); }
        .session-row-top { display: flex; justify-content: space-between; align-items: center; }
        .session-id { font-family: 'JetBrains Mono', monospace; font-size: 12.5px; }
        .session-time { font-family: 'JetBrains Mono', monospace; font-size: 11px; color: var(--text-dim); }
        .session-meta { font-size: 11.5px; color: var(--text-muted); }
        .main { flex: 1; overflow-y: auto; padding: 20px 24px 32px; display: flex; flex-direction: column; gap: 20px; }
        .stats-row { display: flex; gap: 1px; background: var(--border); border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
        .stat-cell { flex: 1; background: var(--panel); padding: 14px 18px; }
        .stat-value { font-family: 'JetBrains Mono', monospace; font-size: 22px; font-weight: 500; }
        .stat-label { color: var(--text-muted); font-size: 11.5px; margin-top: 3px; }
        .content-row { display: flex; gap: 20px; flex: 1; min-height: 0; }
        .panel { background: var(--panel); border: 1px solid var(--border); border-radius: 8px; }
        .panel-header { padding: 12px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; }
        .panel-header-title { font-size: 12.5px; font-weight: 500; }
        .panel-header-sub { font-family: 'JetBrains Mono', monospace; font-size: 11px; color: var(--text-dim); }
        .scan-panel { flex: 1.6; display: flex; flex-direction: column; min-width: 0; }
        .scan-list { overflow-y: auto; }
        .seg-row { display: flex; align-items: flex-start; gap: 10px; padding: 10px 16px; border-left: 3px solid transparent; border-bottom: 1px solid var(--border); }
        .seg-row:last-child { border-bottom: none; }
        .seg-index { font-family: 'JetBrains Mono', monospace; font-size: 11px; color: var(--text-dim); width: 18px; padding-top: 1px; flex-shrink: 0; }
        .seg-text { flex: 1; font-family: 'JetBrains Mono', monospace; font-size: 12.5px; line-height: 1.55; }
        .seg-cat { font-size: 10.5px; color: var(--text-muted); margin-top: 4px; }
        .seg-score { font-family: 'JetBrains Mono', monospace; font-size: 12px; padding-top: 1px; flex-shrink: 0; width: 40px; text-align: right; }
        .side-col { flex: 1; display: flex; flex-direction: column; gap: 20px; min-width: 240px; }
        .chart-panel { padding: 4px 8px 8px; }
        .drift-panel-body { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
        .drift-metric-label { font-size: 11.5px; color: var(--text-muted); display: flex; align-items: center; gap: 6px; }
        .drift-metric-value { font-family: 'JetBrains Mono', monospace; font-size: 18px; margin-top: 4px; }
        .drift-bar-track { height: 6px; background: var(--panel-alt); border-radius: 3px; margin-top: 8px; position: relative; overflow: hidden; }
        .drift-bar-fill { height: 100%; background: var(--accent); border-radius: 3px; }
        .drift-note { font-size: 11px; color: var(--text-dim); line-height: 1.5; }
        .center-state { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--text-muted); font-size: 13px; }
        .spin { animation: spin 0.8s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>

      <div className="dash-topbar">
        <div className="dash-title">
          Prompt Injection Firewall <span>· admin console</span>
        </div>
        <div className="search-box">
          <Search size={13} />
          <input
            placeholder="Filter by session id"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {error ? (
        <div className="center-state">{error}</div>
      ) : loadingSessions ? (
        <div className="center-state">
          <Loader2 size={20} className="spin" />
          Loading sessions…
        </div>
      ) : (
        <div className="dash-body">
          <div className="sidebar">
            <div className="sidebar-label">Recent sessions</div>
            {filteredSessions.length === 0 && (
              <div style={{ padding: "10px 16px", color: "var(--text-dim)", fontSize: 12.5 }}>
                No sessions yet.
              </div>
            )}
            {filteredSessions.map((s) => (
              <button
                key={s.id}
                className={`session-row ${s.id === selectedId ? "active" : ""}`}
                onClick={() => setSelectedId(s.id)}
              >
                <div className="session-row-top">
                  <span className="session-id">{s.id}</span>
                  <span className="session-time">{s.timestamp}</span>
                </div>
                <VerdictBadge verdict={s.verdict} />
                <span className="session-meta">
                  {s.numSegments} segments · {s.numFlagged} flagged · risk {s.maxRisk.toFixed(2)}
                </span>
              </button>
            ))}
          </div>

          <div className="main">
            <div className="stats-row">
              <div className="stat-cell">
                <div className="stat-value">{stats?.scanned ?? "—"}</div>
                <div className="stat-label">Segments scanned</div>
              </div>
              <div className="stat-cell">
                <div className="stat-value" style={{ color: "var(--blocked)" }}>{stats?.blocked ?? "—"}</div>
                <div className="stat-label">Sessions blocked</div>
              </div>
              <div className="stat-cell">
                <div className="stat-value" style={{ color: "var(--flagged)" }}>{stats?.flagged ?? "—"}</div>
                <div className="stat-label">Sessions flagged</div>
              </div>
              <div className="stat-cell">
                <div className="stat-value">
                  {stats?.avgLatencyMs ?? "—"}
                  <span style={{ fontSize: 13, color: "var(--text-dim)" }}> ms</span>
                </div>
                <div className="stat-label">Avg pipeline latency</div>
              </div>
            </div>

            <div className="content-row">
              <div className="panel scan-panel">
                <div className="panel-header">
                  <span className="panel-header-title">Segment scan — {selectedId ?? "—"}</span>
                  {selectedSession && (
                    <span className="panel-header-sub">
                      <Clock size={11} style={{ display: "inline", marginRight: 4, verticalAlign: -1 }} />
                      {selectedSession.latencyMs} ms
                    </span>
                  )}
                </div>
                <div className="scan-list">
                  {loadingDetail && (
                    <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 12.5 }}>
                      Loading segments…
                    </div>
                  )}
                  {!loadingDetail && (!detail || detail.segments.length === 0) && (
                    <div style={{ padding: 24, color: "var(--text-dim)", fontSize: 12.5 }}>
                      No segment-level detail stored for this session.
                    </div>
                  )}
                  {!loadingDetail && detail?.segments.map((seg) => {
                    const style = VERDICT_STYLE[seg.verdict];
                    return (
                      <div key={seg.segment_index} className="seg-row" style={{ borderLeftColor: style?.color }}>
                        <span className="seg-index">{seg.segment_index}</span>
                        <div className="seg-text">
                          {seg.text}
                          {seg.matched_pattern_categories.length > 0 && (
                            <div className="seg-cat">
                              {seg.matched_pattern_categories.map((c) => CATEGORY_LABEL[c] ?? c).join(", ")}
                            </div>
                          )}
                        </div>
                        <span className="seg-score" style={{ color: style?.color }}>
                          {seg.combined_risk.toFixed(2)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="side-col">
                <div className="panel chart-panel">
                  <div className="panel-header" style={{ border: "none", paddingBottom: 4 }}>
                    <span className="panel-header-title">Scan volume, last hour</span>
                  </div>
                  <ResponsiveContainer width="100%" height={130}>
                    <AreaChart data={VOLUME_DATA} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="scannedFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#6e8cff" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#6e8cff" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="time" tick={{ fill: "#5c6072", fontSize: 10 }} axisLine={{ stroke: "#2c303f" }} tickLine={false} />
                      <YAxis hide />
                      <Tooltip
                        contentStyle={{ background: "#1b1e29", border: "1px solid #2c303f", borderRadius: 6, fontSize: 11.5 }}
                        labelStyle={{ color: "#8d91a3" }}
                      />
                      <Area type="monotone" dataKey="scanned" stroke="#6e8cff" strokeWidth={1.5} fill="url(#scannedFill)" />
                      <Area type="monotone" dataKey="blocked" stroke="#e3506b" strokeWidth={1.5} fill="transparent" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <span className="panel-header-title">Drift calibration</span>
                  </div>
                  <div className="drift-panel-body">
                    <div>
                      <div className="drift-metric-label">
                        <Gauge size={12} /> Topic entropy (system prompt)
                      </div>
                      <div className="drift-metric-value">{detail?.topicEntropy?.toFixed(2) ?? "—"}</div>
                    </div>
                    <div>
                      <div className="drift-metric-label">Calibrated drift threshold</div>
                      <div className="drift-metric-value" style={{ color: "var(--accent)" }}>
                        {detail?.driftThreshold?.toFixed(2) ?? "—"}
                      </div>
                      <div className="drift-bar-track">
                        <div
                          className="drift-bar-fill"
                          style={{ width: `${(detail?.driftThreshold ?? 0) * 100}%` }}
                        />
                      </div>
                    </div>
                    <div className="drift-note">
                      Narrower thresholds apply to narrow-topic apps (e.g. customer support);
                      broader assistants get more headroom before drift is flagged.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}