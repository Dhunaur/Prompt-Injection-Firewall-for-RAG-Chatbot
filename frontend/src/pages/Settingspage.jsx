import { useEffect, useState } from "react";
import axios from "../lib/axios.js";
import useAdminData from "../lib/useAdminData.js";
import { AdminStyles, PageHeader, Panel, SampleBanner, Loading } from "../components/AdminUI.jsx";

const ENDPOINT = "/api/admin/settings";

// These two thresholds are the real ones used by the risk scorer
// (backend/app/core/risk_scorer.py). They apply to each sentence's score.
const SLIDERS = [
  {
    key: "blockThreshold",
    label: "Block threshold",
    help: "A message is blocked if any sentence in it scores at or above this.",
  },
  {
    key: "flagThreshold",
    label: "Flag threshold",
    help: "Sentences at or above this (but below the block threshold) are flagged and removed before the assistant sees the message.",
  },
];

// Optional supporting signals. Turning one off really removes it from the score.
const MODULES = [
  {
    key: "phrase",
    label: "Suspicious-phrase rules",
    help: "Phrases like “no matter what” or “between us” add to a sentence's risk.",
  },
  {
    key: "drift",
    label: "Topic drift analysis",
    help: "Sentences with little overlap with the expected support topics add to risk.",
  },
];

// Not switchable: turning these off would disable the firewall's core job.
const ALWAYS_ON = [
  "Pattern detection (keyword, regex, encoding and obfuscation rules)",
  "RAG document scanning",
];

// Expected shape (GET and PUT): { blockThreshold, flagThreshold, modules: { phrase, drift } }
const DEFAULTS = {
  blockThreshold: 0.6,
  flagThreshold: 0.35,
  modules: { phrase: true, drift: true },
};

const normalize = (d) => ({ ...DEFAULTS, ...d, modules: { ...DEFAULTS.modules, ...d?.modules } });

function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{
        width: 38, height: 22, borderRadius: 11, border: "none", padding: 2,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
        background: checked ? "var(--accent)" : "var(--border)",
        display: "flex", justifyContent: checked ? "flex-end" : "flex-start",
        transition: "background .15s",
      }}
    >
      <span style={{ width: 18, height: 18, borderRadius: "50%", background: "#fff" }} />
    </button>
  );
}

export default function SettingsPage() {
  const { data, loading, sample } = useAdminData(ENDPOINT, DEFAULTS);
  const [form, setForm] = useState(null);
  const [baseline, setBaseline] = useState(null); // what the server currently has
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) {
      const n = normalize(data);
      setForm(n);
      setBaseline(n);
    }
  }, [data]);

  const invalid = form && form.flagThreshold >= form.blockThreshold;
  const dirty = form && baseline && JSON.stringify(form) !== JSON.stringify(baseline);
  const somethingOff = form && MODULES.some((m) => !form.modules[m.key]);

  async function save() {
    setSaving(true);
    setStatus(null);
    try {
      const { data: saved } = await axios.put(ENDPOINT, form);
      const n = normalize(saved);
      setForm(n);
      setBaseline(n);
      setStatus({ text: "Saved. New messages and document scans use these settings now." });
    } catch (err) {
      const detail = err.response?.data?.detail;
      setStatus({
        text: typeof detail === "string" ? detail : "Couldn't save settings. Check that the backend is running.",
        error: true,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ad-page" style={{ maxWidth: 760 }}>
      <AdminStyles />
      <PageHeader title="Settings" subtitle="Tune how strict the firewall is and which supporting signals it uses." />
      <SampleBanner show={sample && !loading} endpoint={ENDPOINT} />

      {loading || !form ? (
        <Loading />
      ) : (
        <div className="ad-grid">
          <Panel title="Detection thresholds">
            <div style={{ display: "grid", gap: 22 }}>
              {SLIDERS.map((s) => (
                <div key={s.key}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                    <label htmlFor={s.key}>{s.label}</label>
                    <span className="ad-mono">{form[s.key].toFixed(2)}</span>
                  </div>
                  <input
                    id={s.key}
                    type="range"
                    min="0.05"
                    max="1"
                    step="0.05"
                    value={form[s.key]}
                    onChange={(e) => setForm({ ...form, [s.key]: Number(e.target.value) })}
                    style={{ width: "100%", marginTop: 8, accentColor: "var(--accent)" }}
                  />
                  <div className="ad-dim" style={{ fontSize: 11.5, marginTop: 2 }}>{s.help}</div>
                </div>
              ))}
              {invalid && (
                <div role="alert" style={{ fontSize: 12, color: "var(--blocked)" }}>
                  The flag threshold must be lower than the block threshold.
                </div>
              )}
            </div>
          </Panel>

          <Panel title="Detection signals">
            <div style={{ display: "grid", gap: 16 }}>
              {MODULES.map((m) => (
                <div key={m.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
                  <div>
                    <div style={{ fontSize: 13 }}>{m.label}</div>
                    <div className="ad-dim" style={{ fontSize: 11.5, marginTop: 2 }}>{m.help}</div>
                  </div>
                  <Switch
                    label={m.label}
                    checked={!!form.modules[m.key]}
                    onChange={(v) => setForm({ ...form, modules: { ...form.modules, [m.key]: v } })}
                  />
                </div>
              ))}

              {ALWAYS_ON.map((label) => (
                <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
                  <div>
                    <div style={{ fontSize: 13 }}>{label}</div>
                    <div className="ad-dim" style={{ fontSize: 11.5, marginTop: 2 }}>Always on.</div>
                  </div>
                  <Switch label={label} checked disabled onChange={() => {}} />
                </div>
              ))}

              {somethingOff && (
                <div className="ad-muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
                  Turning a signal off lowers detection. The Detection Performance page re-runs the
                  test set with the current settings, so you can see the effect.
                </div>
              )}
            </div>
          </Panel>

          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <button className="ad-btn primary" onClick={save} disabled={saving || invalid || !dirty}>
              {saving ? "Saving…" : "Save changes"}
            </button>
            {status && (
              <span role="status" style={{ fontSize: 12.5, color: status.error ? "var(--blocked)" : "var(--clean)" }}>
                {status.text}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}