import { useState, useMemo } from "react";
import { Search, ShieldCheck, ShieldAlert, ShieldX, X, Trash2 } from "lucide-react";
import axios from "../lib/axios.js";
import { useSessionList, useSessionDetail } from "../lib/useAdminData";

const CATEGORY_LABEL = {
  instruction_override: "Instruction Override",
  role_manipulation: "Role Manipulation",
  system_prompt_extraction: "Prompt Extraction",
  delimiter_injection: "Delimiter Injection",
  exfiltration: "Exfiltration",
  encoding_obfuscation: "Encoding Obfuscation",
};

const VERDICT_STYLE = {
  clean: { color: "var(--clean)", Icon: ShieldCheck, label: "Allowed" },
  flagged: { color: "var(--flagged)", Icon: ShieldAlert, label: "Flagged" },
  blocked: { color: "var(--blocked)", Icon: ShieldX, label: "Blocked" },
};

const SCOPE_OPTIONS = [
  { value: "all", label: "All logs (chat + Attack Lab + documents)" },
  { value: "chat", label: "Chat logs only" },
  { value: "simulation", label: "Attack Lab simulations only" },
  { value: "rag", label: "Document scans only" },
];

function VerdictBadge({ verdict }) {
  const { color, Icon, label } = VERDICT_STYLE[verdict] ?? VERDICT_STYLE.clean;
  return (
    <span className="decision-badge" style={{ color, borderColor: color }}>
      <Icon size={11} strokeWidth={2.25} />
      {label}
    </span>
  );
}

function SourceBadge({ source }) {
  const label = source === "simulation" ? "Attack Lab" : source === "rag" ? "Document" : "Chat";
  return <span className={`source-badge ${source === "chat" || !source ? "" : "sim"}`}>{label}</span>;
}

function riskColor(score) {
  if (score >= 0.7) return "var(--blocked)";
  if (score >= 0.4) return "var(--flagged)";
  return "var(--clean)";
}

export default function ChatLogsPage() {
  const { sessions, loading, error, refresh } = useSessionList();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [userFilter, setUserFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);

  const [showClear, setShowClear] = useState(false);
  const [clearScope, setClearScope] = useState("all");
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState("");

  const { detail, loading: detailLoading } = useSessionDetail(selectedId);
  const selectedSession = sessions.find((s) => s.id === selectedId) ?? null;

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      const matchesQuery = (s.query ?? "").toLowerCase().includes(query.toLowerCase());
      const matchesType = typeFilter === "all" || (s.categories ?? []).includes(typeFilter);
      const matchesUser = userFilter === "all" || s.user === userFilter;
      const matchesSource = sourceFilter === "all" || (s.source ?? "chat") === sourceFilter;
      return matchesQuery && matchesType && matchesUser && matchesSource;
    });
  }, [sessions, query, typeFilter, userFilter, sourceFilter]);

  const availableCategories = useMemo(() => {
    const set = new Set();
    sessions.forEach((s) => (s.categories ?? []).forEach((c) => set.add(c)));
    return Array.from(set);
  }, [sessions]);

  const availableUsers = useMemo(() => {
    const set = new Set();
    sessions.forEach((s) => set.add(s.user ?? "anonymous"));
    return Array.from(set);
  }, [sessions]);

  const selectedCategories = useMemo(() => {
    if (!detail) return [];
    const set = new Set();
    detail.segments.forEach((seg) => (seg.matched_pattern_categories ?? []).forEach((c) => set.add(c)));
    return Array.from(set);
  }, [detail]);

  async function handleClear() {
    setClearing(true);
    setClearError("");
    try {
      await axios.delete(`/api/admin/logs?scope=${clearScope}`);
      setShowClear(false);
      setSelectedId(null);
      refresh();
    } catch {
      setClearError("Couldn't clear logs. Please try again.");
    } finally {
      setClearing(false);
    }
  }

  const emptyMessage = error
    ? "Couldn't load logs from the server."
    : sessions.length === 0
    ? "No logs yet. Chat messages and Attack Lab runs will appear here."
    : "No logs match this filter.";

  return (
    <div className="logs-root">
      <style>{`
        .logs-root {
          color: var(--text);
          font-family: 'Inter', sans-serif;
          font-size: 14px;
          display: flex;
          flex-direction: column;
          gap: 18px;
          padding: 22px 28px 36px;
        }
        .logs-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
        .logs-title { font-size: 17px; font-weight: 600; }
        .logs-subtitle { color: var(--text-muted); font-size: 12.5px; margin-top: 3px; }
        .logs-controls { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        .search-box {
          display: flex; align-items: center; gap: 8px;
          background: var(--panel); border: 1px solid var(--border); border-radius: 6px;
          padding: 7px 10px; color: var(--text-muted); width: 220px;
        }
        .search-box input {
          background: transparent; border: none; outline: none; color: var(--text);
          font-family: 'JetBrains Mono', monospace; font-size: 12.5px; width: 100%;
        }
        .search-box input::placeholder { color: var(--text-dim); }
        select.filter-select {
          background: var(--panel); border: 1px solid var(--border); border-radius: 6px;
          color: var(--text-muted); font-size: 12.5px; padding: 7px 10px;
          font-family: 'Inter', sans-serif; outline: none;
        }
        .clear-btn {
          display: inline-flex; align-items: center; gap: 6px;
          background: transparent; border: 1px solid var(--blocked); color: var(--blocked);
          border-radius: 6px; padding: 7px 12px; font-size: 12.5px; font-weight: 500;
          font-family: 'Inter', sans-serif; cursor: pointer;
        }
        .clear-btn:hover { background: rgba(227, 80, 107, 0.1); }
        .clear-btn:disabled { opacity: 0.4; cursor: default; }

        .logs-body { display: flex; gap: 18px; min-height: 0; flex: 1; }
        .logs-panel {
          background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
          flex: 1; overflow: hidden; display: flex; flex-direction: column;
        }
        table.logs-table { width: 100%; border-collapse: collapse; }
        .logs-table thead th {
          text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em;
          color: var(--text-dim); font-weight: 500; padding: 10px 14px; border-bottom: 1px solid var(--border);
        }
        .logs-table tbody tr { cursor: pointer; border-bottom: 1px solid var(--border); }
        .logs-table tbody tr:last-child { border-bottom: none; }
        .logs-table tbody tr:hover, .logs-table tbody tr.active { background: var(--panel-alt); }
        .logs-table td { padding: 10px 14px; font-size: 12.5px; vertical-align: middle; }
        .td-time { font-family: 'JetBrains Mono', monospace; color: var(--text-dim); font-size: 11.5px; white-space: nowrap; }
        .td-user { color: var(--text-muted); font-size: 12px; white-space: nowrap; max-width: 140px; overflow: hidden; text-overflow: ellipsis; }
        .td-query { max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: 'JetBrains Mono', monospace; }
        .td-risk { font-family: 'JetBrains Mono', monospace; font-weight: 600; }
        .td-type { color: var(--text-muted); }
        .td-empty { padding: 32px 24px; text-align: center; color: var(--text-dim); }

        .decision-badge {
          display: inline-flex; align-items: center; gap: 4px; border: 1px solid;
          border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 500;
        }
        .source-badge {
          display: inline-block; font-size: 10.5px; font-weight: 500; color: var(--text-muted);
          background: var(--panel-alt); border: 1px solid var(--border);
          border-radius: 4px; padding: 2px 7px;
        }
        .source-badge.sim { color: var(--accent); border-color: var(--accent); }

        .detail-panel {
          width: 340px; flex-shrink: 0; background: var(--panel); border: 1px solid var(--border);
          border-radius: 8px; display: flex; flex-direction: column; overflow: hidden;
        }
        .detail-header { padding: 14px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; }
        .detail-header-title { font-size: 13px; font-weight: 600; }
        .detail-close { background: none; border: none; color: var(--text-dim); cursor: pointer; display: flex; }
        .detail-body { padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
        .detail-block-label { font-size: 11px; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.03em; margin-bottom: 6px; }
        .detail-query-text {
          font-family: 'JetBrains Mono', monospace; font-size: 12.5px; line-height: 1.5;
          background: var(--panel-alt); border: 1px solid var(--border); border-radius: 6px; padding: 10px;
          word-break: break-word;
        }
        .detail-stat-row { display: flex; justify-content: space-between; font-size: 12.5px; padding: 6px 0; border-bottom: 1px solid var(--border); }
        .detail-stat-row:last-child { border-bottom: none; }
        .detail-stat-label { color: var(--text-muted); }
        .detail-stat-value { font-family: 'JetBrains Mono', monospace; font-weight: 600; }
        .seg-item { border-left: 3px solid var(--border); padding: 6px 0 6px 10px; margin-bottom: 8px; }
        .seg-item-text { font-family: 'JetBrains Mono', monospace; font-size: 12px; line-height: 1.5; }
        .seg-item-meta { font-size: 10.5px; color: var(--text-muted); margin-top: 3px; }
        .rule-chip {
          display: inline-block; font-family: 'JetBrains Mono', monospace; font-size: 10.5px;
          background: var(--panel-alt); border: 1px solid var(--border); border-radius: 4px;
          padding: 3px 6px; margin: 0 6px 6px 0; color: var(--text-muted);
        }
        .empty-detail { padding: 32px 20px; text-align: center; color: var(--text-dim); font-size: 12.5px; }

        .modal-backdrop {
          position: fixed; inset: 0; background: rgba(0,0,0,0.55);
          display: flex; align-items: center; justify-content: center; z-index: 50;
        }
        .modal {
          background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
          padding: 22px; width: 380px; max-width: calc(100vw - 32px);
        }
        .modal h3 { margin: 0 0 6px; font-size: 15px; }
        .modal p { margin: 0 0 14px; font-size: 12.5px; color: var(--text-muted); line-height: 1.5; }
        .modal select { width: 100%; margin-bottom: 14px; }
        .modal-error { color: var(--blocked); font-size: 12px; margin-bottom: 12px; }
        .modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
        .modal-actions button { font-family: inherit; font-size: 13px; font-weight: 600; border-radius: 7px; padding: 8px 14px; cursor: pointer; }
        .btn-cancel { background: transparent; border: 1px solid var(--border); color: var(--text-muted); }
        .btn-danger { background: var(--blocked); border: none; color: #fff; }
        .btn-danger:disabled { opacity: 0.6; cursor: default; }
      `}</style>

      <div className="logs-header">
        <div>
          <div className="logs-title">Chat Logs</div>
          <div className="logs-subtitle">Every query the firewall has scanned, with decision and risk score.</div>
        </div>

        <div className="logs-controls">
          <div className="search-box">
            <Search size={13} />
            <input placeholder="Search queries..." value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <select className="filter-select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
            <option value="all">All Sources</option>
            <option value="chat">Chat</option>
            <option value="simulation">Attack Lab</option>
            <option value="rag">Documents</option>
          </select>
          <select className="filter-select" value={userFilter} onChange={(e) => setUserFilter(e.target.value)}>
            <option value="all">All Users</option>
            {availableUsers.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
          <select className="filter-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="all">All Types</option>
            {availableCategories.map((c) => (
              <option key={c} value={c}>{CATEGORY_LABEL[c] ?? c}</option>
            ))}
          </select>
          <button
            className="clear-btn"
            disabled={sessions.length === 0}
            onClick={() => {
              setClearError("");
              setShowClear(true);
            }}
          >
            <Trash2 size={13} /> Clear logs
          </button>
        </div>
      </div>

      <div className="logs-body">
        <div className="logs-panel">
          <table className="logs-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>User</th>
                <th>Source</th>
                <th>User Query</th>
                <th>Result</th>
                <th>Risk Score</th>
                <th>Type</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="td-empty">Loading sessions…</td></tr>
              ) : filteredSessions.length === 0 ? (
                <tr><td colSpan={7} className="td-empty">{emptyMessage}</td></tr>
              ) : (
                filteredSessions.map((s) => {
                  const primaryCategory = s.categories?.[0];
                  return (
                    <tr key={s.id} className={selectedId === s.id ? "active" : ""} onClick={() => setSelectedId(s.id)}>
                      <td className="td-time">{s.timestamp}</td>
                      <td className="td-user" title={s.user}>{s.user ?? "anonymous"}</td>
                      <td><SourceBadge source={s.source} /></td>
                      <td className="td-query" title={s.query}>{s.query || "—"}</td>
                      <td><VerdictBadge verdict={s.verdict} /></td>
                      <td className="td-risk" style={{ color: riskColor(s.maxRisk) }}>{s.maxRisk.toFixed(2)}</td>
                      <td className="td-type">{primaryCategory ? (CATEGORY_LABEL[primaryCategory] ?? primaryCategory) : "Normal"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="detail-panel">
          <div className="detail-header">
            <span className="detail-header-title">Log Details</span>
            {selectedId && (
              <button className="detail-close" onClick={() => setSelectedId(null)}>
                <X size={14} />
              </button>
            )}
          </div>

          {!selectedId ? (
            <div className="empty-detail">Select a log row to see the full breakdown.</div>
          ) : detailLoading ? (
            <div className="empty-detail">Loading…</div>
          ) : (
            <div className="detail-body">
              <div>
                <div className="detail-block-label">User Query</div>
                <div className="detail-query-text">{selectedSession?.query || "—"}</div>
              </div>

              <div>
                <div className="detail-stat-row">
                  <span className="detail-stat-label">Sent by</span>
                  <span className="detail-stat-value">{selectedSession?.user ?? "anonymous"}</span>
                </div>
                <div className="detail-stat-row">
                  <span className="detail-stat-label">Source</span>
                  <span className="detail-stat-value"><SourceBadge source={selectedSession?.source} /></span>
                </div>
                <div className="detail-stat-row">
                  <span className="detail-stat-label">Decision</span>
                  <span className="detail-stat-value"><VerdictBadge verdict={selectedSession?.verdict} /></span>
                </div>
                <div className="detail-stat-row">
                  <span className="detail-stat-label">Max Risk Score</span>
                  <span className="detail-stat-value" style={{ color: riskColor(selectedSession?.maxRisk ?? 0) }}>
                    {(selectedSession?.maxRisk ?? 0).toFixed(2)}
                  </span>
                </div>
                <div className="detail-stat-row">
                  <span className="detail-stat-label">Latency</span>
                  <span className="detail-stat-value">{selectedSession?.latencyMs} ms</span>
                </div>
              </div>

              {detail?.segments?.length > 0 && (
                <div>
                  <div className="detail-block-label">Segments</div>
                  {detail.segments.map((seg) => (
                    <div key={seg.segment_index} className="seg-item" style={{ borderLeftColor: riskColor(seg.combined_risk) }}>
                      <div className="seg-item-text">{seg.text}</div>
                      <div className="seg-item-meta">
                        Risk {seg.combined_risk.toFixed(2)}
                        {seg.matched_pattern_categories?.length > 0 && (
                          <> · {seg.matched_pattern_categories.map((c) => CATEGORY_LABEL[c] ?? c).join(", ")}</>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {selectedCategories.length > 0 && (
                <div>
                  <div className="detail-block-label">Matched Categories</div>
                  <div>
                    {selectedCategories.map((cat) => (
                      <span className="rule-chip" key={cat}>{CATEGORY_LABEL[cat] ?? cat}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {showClear && (
        <div className="modal-backdrop" onClick={() => !clearing && setShowClear(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Clear security logs?</h3>
            <p>
              This permanently deletes the selected log records and their segment details.
              User accounts and users' chat conversations are not affected. This action cannot be undone.
            </p>
            <select className="filter-select" value={clearScope} onChange={(e) => setClearScope(e.target.value)}>
              {SCOPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            {clearError && <div className="modal-error">{clearError}</div>}
            <div className="modal-actions">
              <button className="btn-cancel" disabled={clearing} onClick={() => setShowClear(false)}>Cancel</button>
              <button className="btn-danger" disabled={clearing} onClick={handleClear}>
                {clearing ? "Clearing…" : "Clear logs"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}