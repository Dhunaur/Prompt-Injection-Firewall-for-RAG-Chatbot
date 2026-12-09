import useAdminData from "../lib/useAdminData.js";
import { AdminStyles, PageHeader, Panel, Loading } from "../components/AdminUI.jsx";

const ENDPOINT = "/api/admin/performance";

// Backend contract (GET /api/admin/performance):
// { dataset: { name, size }, confusion: { tn, fp, fn, tp },
//   categories: [{ name, rate (0-100), detected, total }],
//   evasion: { detected, total } }
// Metrics are calculated here from the confusion matrix so they always agree with it.
const EMPTY = {
  dataset: { name: "", size: 0 },
  confusion: { tn: 0, fp: 0, fn: 0, tp: 0 },
  categories: [],
  evasion: { detected: 0, total: 0 },
};

const safeDiv = (a, b) => (b === 0 ? 0 : a / b);

function rateColor(r) {
  if (r >= 90) return "var(--clean)";
  if (r >= 85) return "var(--accent)";
  return "var(--flagged)";
}

export default function DetectionPerformancePage() {
  const { data, loading, sample: failed } = useAdminData(ENDPOINT, EMPTY);

  const c = data?.confusion ?? EMPTY.confusion;
  const precision = safeDiv(c.tp, c.tp + c.fp);
  const recall = safeDiv(c.tp, c.tp + c.fn);
  const metrics = [
    { label: "Precision", value: precision },
    { label: "Recall", value: recall },
    { label: "F1 score", value: safeDiv(2 * precision * recall, precision + recall) },
    { label: "Accuracy", value: safeDiv(c.tp + c.tn, c.tp + c.tn + c.fp + c.fn) },
  ];
  const evasion = data?.evasion ?? EMPTY.evasion;

  return (
    <div className="ad-page">
      <AdminStyles />
      <PageHeader
        title="Detection performance"
        subtitle="How well the rule-based detector performs on a labelled test set."
      />

      {loading ? (
        <Loading />
      ) : failed ? (
        <div className="ad-banner" role="alert">
          Couldn't load results from <code>{ENDPOINT}</code>. Check that the backend is running, that you're signed in
          as an admin, and that <code>tests/detection/dataset.json</code> exists.
        </div>
      ) : (
        <div className="ad-grid">
          <div className="ad-grid ad-stack" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
            {metrics.map((m) => (
              <div key={m.label} className="ad-panel" style={{ padding: "16px 18px" }}>
                <div className="ad-mono" style={{ fontSize: 26, fontWeight: 500 }}>{m.value.toFixed(2)}</div>
                <div className="ad-muted" style={{ fontSize: 12, marginTop: 4 }}>{m.label}</div>
              </div>
            ))}
          </div>

          <div className="ad-grid ad-stack" style={{ gridTemplateColumns: "1fr 1.3fr" }}>
            <Panel title="Confusion matrix">
              <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 6, textAlign: "center", fontSize: 12.5 }}>
                <thead>
                  <tr className="ad-muted">
                    <th />
                    <th scope="col" style={{ fontWeight: 400 }}>Predicted clean</th>
                    <th scope="col" style={{ fontWeight: 400 }}>Predicted injection</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    { row: "Actual clean", a: c.tn, b: c.fp, aGood: true },
                    { row: "Actual injection", a: c.fn, b: c.tp, aGood: false },
                  ].map((r) => (
                    <tr key={r.row}>
                      <th scope="row" className="ad-muted" style={{ fontWeight: 400, textAlign: "left" }}>{r.row}</th>
                      {[r.a, r.b].map((v, i) => {
                        const correct = (i === 0) === r.aGood;
                        return (
                          <td key={i} className="ad-mono" style={{ padding: "18px 0", borderRadius: 8, fontSize: 16, background: correct ? "rgba(79,191,160,.14)" : "rgba(227,80,107,.14)", color: correct ? "var(--clean)" : "var(--blocked)" }}>
                            {v.toLocaleString("en-US")}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="ad-dim" style={{ fontSize: 11.5, lineHeight: 1.6, margin: "12px 0 0" }}>
                {data.dataset.name}: {data.dataset.size.toLocaleString("en-US")} labelled prompts (baseline and
                hard-negative cases), run through the current rule set each time this page loads. This measures the
                test set, not live traffic, and there is no trained model.
              </p>
              {evasion.total > 0 && (
                <p className="ad-dim" style={{ fontSize: 11.5, lineHeight: 1.6, margin: "8px 0 0" }}>
                  Evasion cases (paraphrase, other languages, hidden context) are reported separately as known weak
                  spots: {evasion.detected} of {evasion.total} detected.
                </p>
              )}
            </Panel>

            <Panel title="Category-wise detection rate">
              <div style={{ display: "grid", gap: 14 }}>
                {data.categories.map((cat) => (
                  <div key={cat.name}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 6 }}>
                      <span>{cat.name}</span>
                      <span className="ad-mono">
                        {cat.rate}% <span className="ad-dim">({cat.detected}/{cat.total})</span>
                      </span>
                    </div>
                    <div className="ad-track" style={{ height: 8 }}>
                      <div className="ad-fill" style={{ width: `${cat.rate}%`, background: rateColor(cat.rate) }} />
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}