import { useState } from "react";
import { AlertTriangle, Info, ShieldAlert, Check } from "lucide-react";
import axios from "../lib/axios.js";
import useAdminData from "../lib/useAdminData.js";
import { AdminStyles, PageHeader, SampleBanner, Loading } from "../components/AdminUI.jsx";

const ENDPOINT = "/api/admin/alerts";
const WINDOW_DAYS = 90; // backend defaults to 7 days; ask for a longer window

const SEVERITY = {
  high: { label: "High", color: "var(--blocked)", Icon: ShieldAlert },
  medium: { label: "Medium", color: "var(--flagged)", Icon: AlertTriangle },
  low: { label: "Low", color: "var(--accent)", Icon: Info },
};

// Expected shape: { alerts: [{ id, severity: "high"|"medium"|"low", title, description, time, acknowledged }] }
const SAMPLE = {
  alerts: [
    { id: "a1", severity: "high", title: "New prompt injection variant detected", description: "A new variation of the instruction override pattern was detected in an incoming query.", time: "2 minutes ago" },
    { id: "a2", severity: "medium", title: "Semantic drift detected", description: "High similarity variation detected in the instruction override family.", time: "18 minutes ago" },
    { id: "a3", severity: "high", title: "Multiple blocked injection attempts", description: "5 consecutive blocked requests from the same user session.", time: "1 hour ago" },
    { id: "a4", severity: "high", title: "Indirect injection found in knowledge base", description: "A chunk in returns_policy.pdf matched rule rag_injection_01.", time: "2 hours ago" },
    { id: "a5", severity: "low", title: "Detection rules updated", description: "The rule-based detection set was reloaded.", time: "3 hours ago" },
  ],
};

export default function SecurityAlertsPage() {
  const { data, loading, sample } = useAdminData(`${ENDPOINT}?days=${WINDOW_DAYS}`, SAMPLE);
  const [filter, setFilter] = useState("all");
  const [acked, setAcked] = useState({});

  const alerts = (data?.alerts ?? []).map((a) => ({ ...a, acknowledged: a.acknowledged || acked[a.id] }));
  const count = (sev) => alerts.filter((a) => a.severity === sev && !a.acknowledged).length;
  const visible = alerts.filter((a) => filter === "all" || a.severity === filter);
  const openTotal = alerts.filter((a) => !a.acknowledged).length;

  async function acknowledge(id) {
    setAcked((m) => ({ ...m, [id]: true }));
    try {
      await axios.post(`${ENDPOINT}/${encodeURIComponent(id)}/ack`);
    } catch {
      /* stays acknowledged locally; the backend will pick it up when reachable */
    }
  }

  const tabs = [
    { id: "all", label: `All (${openTotal})` },
    { id: "high", label: `High (${count("high")})` },
    { id: "medium", label: `Medium (${count("medium")})` },
    { id: "low", label: `Low (${count("low")})` },
  ];

  return (
    <div className="ad-page">
      <AdminStyles />
      <PageHeader
        title="Security alerts"
        subtitle={`Security events and system notifications from the last ${WINDOW_DAYS} days.`}
      />
      <SampleBanner show={sample && !loading} endpoint={ENDPOINT} />

      <div role="tablist" aria-label="Filter by severity" style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={filter === t.id}
            className="ad-btn"
            onClick={() => setFilter(t.id)}
            style={filter === t.id ? { background: "var(--panel-alt)", borderColor: "var(--accent)" } : { color: "var(--text-muted)" }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <Loading />
      ) : visible.length === 0 ? (
        <p className="ad-muted" style={{ fontSize: 13 }}>No alerts in this category.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
          {visible.map((a) => {
            const sev = SEVERITY[a.severity] ?? SEVERITY.low;
            const Icon = sev.Icon;
            return (
              <li key={a.id} className="ad-panel" style={{ display: "flex", gap: 14, padding: "14px 18px", alignItems: "flex-start", opacity: a.acknowledged ? 0.55 : 1, borderLeft: `3px solid ${sev.color}` }}>
                <Icon size={18} style={{ color: sev.color, marginTop: 2, flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13.5, fontWeight: 500 }}>{a.title}</span>
                    <span className="ad-badge" style={{ color: sev.color }}>{sev.label}</span>
                  </div>
                  <div className="ad-muted" style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.5 }}>{a.description}</div>
                  <div className="ad-dim ad-mono" style={{ fontSize: 11, marginTop: 6 }}>{a.time}</div>
                </div>
                {a.acknowledged ? (
                  <span className="ad-muted" style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}><Check size={13} /> Acknowledged</span>
                ) : (
                  <button className="ad-btn" onClick={() => acknowledge(a.id)}>Acknowledge</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}