import { useMemo, useState } from "react";
import useAdminData from "../lib/useAdminData";

/* ------------------------------------------------------------------ */
/*  Detection Analytics (rule-based firewall, no ML)                   */
/*  One endpoint: GET /api/admin/detection-analytics?days=&source=     */
/*  See app/api/admin.py (get_detection_analytics) for how every       */
/*  number is computed. There is no sample data: if the request fails, */
/*  the page says so instead of showing made-up charts.                */
/* ------------------------------------------------------------------ */

const BASE = "/api/admin/detection-analytics";

const C = {
  card: "#1b1e29",
  cardBorder: "#2c303f",
  inner: "#12141c",
  track: "#21242f",
  text: "#e9e7e1",
  muted: "#8d91a3",
  accent: "#6e8cff",
  grid: "#2c303f",
  normal: "#6e8cff",
  clean: "#4fbfa0",
  flagged: "#e8a33d",
  blocked: "#e3506b",
};

// Same fixed colour per attack category as the Overview donut. None is the
// red / orange / blue used for blocked / flagged / normal.
const CATEGORY_COLORS = {
  instruction_override: "#a78bfa",
  role_manipulation: "#4fbfa0",
  system_prompt_extraction: "#5cc8d7",
  delimiter_injection: "#9bd14f",
  exfiltration: "#d16fd1",
  encoding_obfuscation: "#8d91a3",
};
const categoryColor = (key) => CATEGORY_COLORS[key] ?? "#5c6072";

const VERDICT_STYLE = {
  clean: { label: "Clean", color: C.clean },
  flagged: { label: "Flagged", color: C.flagged },
  blocked: { label: "Blocked", color: C.blocked },
};

const SOURCE_LABEL = { chat: "Chat", simulation: "Attack Lab" };
const SCOPES = [
  { value: "all", label: "All activity" },
  { value: "chat", label: "Chat only" },
  { value: "simulation", label: "Attack Lab only" },
];

const EMPTY = {
  window: { days: 30, source: "all" },
  thresholds: { flagged: 0.35, blocked: 0.6, weights: { heuristic: 0.65, phrase: 0.15, drift: 0.2 } },
  summary: { total: 0, clean: 0, flagged: 0, blocked: 0, detected: 0, detectionRate: 0, uniqueAttacks: 0, segments: 0 },
  sources: { chat: { total: 0, detected: 0, detectionRate: 0 }, simulation: { total: 0, detected: 0, detectionRate: 0 } },
  daily: [],
  riskBins: [],
  layers: {
    detectedSegments: 0, patternOnly: 0, phraseOnly: 0, both: 0, driftOnly: 0,
    avgContribution: { heuristic: 0, phrase: 0, drift: 0 }, avgDriftDetected: 0, avgDriftClean: 0, cleanSegments: 0,
  },
  categories: { requests: [], documents: [] },
  patterns: [],
  highestRisk: [],
  latency: { p50: 0, p95: 0, max: 0, avg: 0 },
};

/* ------------------------------ helpers ---------------------------- */
const fmt = (n) => (n ?? 0).toLocaleString("en-US");
const pct1 = (x) => `${((x ?? 0) * 100).toFixed(1)}%`;

// A readable axis maximum for small counts: 0..4 stays 0..4, larger values round to 10/20/50/100...
function niceTop(max) {
  if (max <= 5) return Math.max(1, Math.ceil(max));
  const mag = 10 ** Math.floor(Math.log10(max));
  const norm = max / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return step * mag;
}
const axisTicks = (top) =>
  top <= 5 ? Array.from({ length: top + 1 }, (_, i) => i) : Array.from({ length: 6 }, (_, i) => (top / 5) * i);

function riskColor(score, t) {
  if (score >= t.blocked) return C.blocked;
  if (score >= t.flagged) return C.flagged;
  return C.clean;
}

/* --------------------------- primitives ---------------------------- */
function Panel({ title, subtitle, children, aside }) {
  return (
    <section style={{ background: C.card, border: `1px solid ${C.cardBorder}`, borderRadius: 12, padding: 20, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: C.text }}>{title}</h2>
          {subtitle && <p style={{ margin: "4px 0 0", fontSize: 12, color: C.muted }}>{subtitle}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Legend({ items }) {
  return (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
      {items.map((it) => (
        <span key={it.label} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: C.muted }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

function VerdictBadge({ verdict }) {
  const style = VERDICT_STYLE[verdict] ?? VERDICT_STYLE.clean;
  return (
    <span
      style={{
        display: "inline-flex", alignItems: "center", fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4,
        color: style.color, border: `1px solid ${style.color}`, borderRadius: 999, padding: "2px 8px", textTransform: "uppercase",
      }}
    >
      {style.label}
    </span>
  );
}

function SourceBadge({ source }) {
  const isLab = source === "simulation";
  return (
    <span
      style={{
        fontSize: 10.5, padding: "1px 7px", borderRadius: 5, whiteSpace: "nowrap",
        border: `1px solid ${isLab ? C.accent : C.cardBorder}`, color: isLab ? C.accent : C.muted,
      }}
    >
      {SOURCE_LABEL[source] ?? source}
    </span>
  );
}

function Kpi({ label, value, sub, color }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.cardBorder}`, borderRadius: 12, padding: "14px 16px", minWidth: 0 }}>
      <div style={{ fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 600, color: color ?? C.text, marginTop: 6, fontFamily: "'JetBrains Mono', monospace" }}>{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: C.muted, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function BarRow({ label, value, total, color, note }) {
  const share = total ? value / total : 0;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6, gap: 10 }}>
        <span style={{ color: C.text }}>{label}</span>
        <span style={{ color: C.muted, whiteSpace: "nowrap" }}>
          {fmt(value)} <span style={{ opacity: 0.7 }}>({pct1(share)})</span>
        </span>
      </div>
      <div style={{ height: 8, background: C.track, borderRadius: 4, overflow: "hidden" }}>
        <div style={{ width: `${share * 100}%`, height: "100%", background: color, borderRadius: 4 }} />
      </div>
      {note && <div style={{ fontSize: 11.5, color: C.muted, marginTop: 4 }}>{note}</div>}
    </div>
  );
}

/* ----------------------------- charts ------------------------------ */
// Requests per day by verdict. Flagged and blocked are often equal (or both 0), so flagged is drawn
// last, dashed, with smaller dots inside blocked's bigger dots: neither line hides the other.
function CountsChart({ daily, height = 240 }) {
  const W = 640, H = height, padL = 40, padR = 12, padT = 12, padB = 30;
  const series = [
    { key: "normal", label: "Normal", color: C.normal, width: 2, r: 0 },
    { key: "blocked", label: "Blocked", color: C.blocked, width: 2.5, r: 4 },
    { key: "flagged", label: "Flagged", color: C.flagged, width: 2, r: 2.5, dash: "6 4" },
  ];
  const top = niceTop(Math.max(...daily.flatMap((d) => series.map((s) => d[s.key])), 1));
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const x = (i) => padL + (daily.length === 1 ? chartW / 2 : (i / (daily.length - 1)) * chartW);
  const y = (v) => padT + chartH - (v / top) * chartH;
  const labelEvery = Math.ceil(daily.length / 7) || 1;
  const sparse = daily.length > 14;

  return (
    <>
      <div style={{ marginBottom: 8 }}>
        <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Requests per day by verdict" style={{ width: "100%", height: "auto" }}>
        {axisTicks(top).map((v) => (
          <g key={v}>
            <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke={C.grid} strokeDasharray="3 4" />
            <text x={padL - 8} y={y(v) + 4} textAnchor="end" fontSize="10" fill={C.muted}>{v}</text>
          </g>
        ))}
        {daily.map((d, i) =>
          i % labelEvery === 0 ? (
            <text key={d.date + i} x={x(i)} y={H - 10} textAnchor="middle" fontSize="10" fill={C.muted}>{d.date}</text>
          ) : null
        )}
        {series.map((s) => (
          <g key={s.key} data-series={s.key}>
            <polyline
              fill="none" stroke={s.color} strokeWidth={s.width} strokeLinejoin="round" strokeDasharray={s.dash}
              points={daily.map((d, i) => `${x(i)},${y(d[s.key])}`).join(" ")}
            />
            {s.r > 0 &&
              daily.map((d, i) =>
                d[s.key] > 0 || !sparse ? (
                  <circle key={i} cx={x(i)} cy={y(d[s.key])} r={s.r} fill={s.color}>
                    <title>{`${d.date} · ${s.label}: ${d[s.key]}`}</title>
                  </circle>
                ) : null
              )}
          </g>
        ))}
      </svg>
    </>
  );
}

// Share of each day's requests that were flagged or blocked. Days without requests have no bar.
function RateBars({ daily, height = 200 }) {
  const W = 640, H = height, padL = 40, padR = 12, padT = 12, padB = 30;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const slot = chartW / Math.max(daily.length, 1);
  const labelEvery = Math.ceil(daily.length / 7) || 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Detection rate per day" style={{ width: "100%", height: "auto" }}>
      {[0, 25, 50, 75, 100].map((v) => {
        const yy = padT + chartH - (v / 100) * chartH;
        return (
          <g key={v}>
            <line x1={padL} x2={W - padR} y1={yy} y2={yy} stroke={C.grid} strokeDasharray="3 4" />
            <text x={padL - 8} y={yy + 4} textAnchor="end" fontSize="10" fill={C.muted}>{v}%</text>
          </g>
        );
      })}
      {daily.map((d, i) => {
        const cx = padL + slot * i + slot / 2;
        const h = d.total > 0 ? Math.max(d.detectionRate * chartH, d.detectionRate > 0 ? 2 : 0) : 0;
        return (
          <g key={d.date + i}>
            {d.total > 0 && (
              <rect
                data-testid="rate-bar" x={cx - Math.min(slot * 0.34, 14)} y={padT + chartH - h}
                width={Math.min(slot * 0.68, 28)} height={h} rx="2" fill={C.blocked} opacity="0.85"
              >
                <title>{`${d.date}: ${d.flagged + d.blocked} of ${d.total} requests detected (${pct1(d.detectionRate)})`}</title>
              </rect>
            )}
            {i % labelEvery === 0 && (
              <text x={cx} y={H - 10} textAnchor="middle" fontSize="10" fill={C.muted}>{d.date}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// 20 bins of 0.05, stacked by the verdict recorded for each segment, with the current thresholds drawn in.
function RiskHistogram({ bins, thresholds, height = 240 }) {
  const W = 640, H = height, padL = 40, padR = 12, padT = 22, padB = 30;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const top = niceTop(Math.max(...bins.map((b) => b.total), 1));
  const bw = chartW / bins.length;
  const y = (v) => padT + chartH - (v / top) * chartH;
  const xAt = (risk) => padL + risk * chartW;
  const stack = [
    { key: "clean", color: C.clean },
    { key: "flagged", color: C.flagged },
    { key: "blocked", color: C.blocked },
  ];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Segment risk score distribution" style={{ width: "100%", height: "auto" }}>
      {axisTicks(top).map((v) => (
        <g key={v}>
          <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke={C.grid} strokeDasharray="3 4" />
          <text x={padL - 8} y={y(v) + 4} textAnchor="end" fontSize="10" fill={C.muted}>{v}</text>
        </g>
      ))}
      {bins.map((b, i) => {
        let acc = 0;
        return (
          <g key={b.from}>
            {stack.map((s) => {
              const v = b[s.key];
              if (!v) return null;
              const rect = (
                <rect key={s.key} data-bin={`${b.from}-${s.key}`} x={padL + i * bw + 1} y={y(acc + v)} width={bw - 2} height={y(acc) - y(acc + v)} fill={s.color}>
                  <title>{`${b.from.toFixed(2)}–${b.to.toFixed(2)} · ${s.key}: ${v}`}</title>
                </rect>
              );
              acc += v;
              return rect;
            })}
          </g>
        );
      })}
      {[
        { at: thresholds.flagged, label: `flagged ≥ ${thresholds.flagged.toFixed(2)}`, color: C.flagged },
        { at: thresholds.blocked, label: `blocked ≥ ${thresholds.blocked.toFixed(2)}`, color: C.blocked },
      ].map((t) => (
        <g key={t.label} data-threshold={t.label}>
          <line x1={xAt(t.at)} x2={xAt(t.at)} y1={padT - 6} y2={padT + chartH} stroke={t.color} strokeDasharray="4 3" />
          <text x={xAt(t.at) + 4} y={padT - 8} fontSize="10" fill={t.color}>{t.label}</text>
        </g>
      ))}
      {[0, 0.25, 0.5, 0.75, 1].map((r) => (
        <text key={r} x={xAt(r)} y={H - 10} textAnchor="middle" fontSize="10" fill={C.muted}>{r.toFixed(2)}</text>
      ))}
    </svg>
  );
}

/* ------------------------------ tabs ------------------------------- */
function TrendsTab({ data }) {
  const { daily, latency, summary } = data;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Panel title="Requests per day" subtitle="Normal, flagged and blocked requests (one request = one analysed message)">
        <CountsChart daily={daily} />
      </Panel>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
        <Panel title="Detection rate per day" subtitle="Share of each day's requests that were flagged or blocked">
          <RateBars daily={daily} />
        </Panel>
        <Panel title="Pipeline latency" subtitle={`Per request, ${fmt(summary.total)} requests`}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 10 }}>
            {[["Median", latency.p50], ["95th percentile", latency.p95], ["Slowest", latency.max], ["Average", latency.avg]].map(([label, ms]) => (
              <div key={label} style={{ background: C.inner, border: `1px solid ${C.cardBorder}`, borderRadius: 10, padding: "12px 12px" }}>
                <div style={{ fontSize: 11, color: C.muted }}>{label}</div>
                <div style={{ fontSize: 20, fontWeight: 600, color: C.text, marginTop: 4, fontFamily: "'JetBrains Mono', monospace" }}>
                  {fmt(ms)}<span style={{ fontSize: 12, color: C.muted }}> ms</span>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function RiskTab({ data }) {
  const { riskBins, thresholds, highestRisk } = data;
  const totals = riskBins.reduce(
    (acc, b) => ({ clean: acc.clean + b.clean, flagged: acc.flagged + b.flagged, blocked: acc.blocked + b.blocked }),
    { clean: 0, flagged: 0, blocked: 0 }
  );
  const all = totals.clean + totals.flagged + totals.blocked;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Panel
        title="Segment risk score distribution"
        subtitle="Every analysed segment (sentence), stacked by the verdict recorded for it. Dashed lines are the current thresholds."
        aside={<Legend items={[{ label: "Clean", color: C.clean }, { label: "Flagged", color: C.flagged }, { label: "Blocked", color: C.blocked }]} />}
      >
        <RiskHistogram bins={riskBins} thresholds={thresholds} />
      </Panel>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
        <Panel title="Segments by verdict">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
            {["clean", "flagged", "blocked"].map((k) => (
              <div key={k} style={{ background: C.inner, border: `1px solid ${C.cardBorder}`, borderRadius: 10, padding: "14px 12px", textAlign: "center" }}>
                <div style={{ fontSize: 10.5, color: VERDICT_STYLE[k].color, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase" }}>{VERDICT_STYLE[k].label}</div>
                <div style={{ fontSize: 24, fontWeight: 600, color: C.text, marginTop: 6 }}>{fmt(totals[k])}</div>
                <div style={{ fontSize: 11.5, color: C.muted, marginTop: 2 }}>{pct1(all ? totals[k] / all : 0)}</div>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Highest risk requests" subtitle="Top 8 by final risk score, Chat and Attack Lab labelled">
          <div style={{ display: "grid", gap: 8 }}>
            {highestRisk.map((s) => (
              <div
                key={s.id}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", background: C.inner, borderRadius: 8, borderLeft: `3px solid ${riskColor(s.maxRisk, thresholds)}` }}
              >
                <span
                  title={s.query}
                  style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: C.text, fontFamily: "'JetBrains Mono', monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {s.query || "—"}
                </span>
                <SourceBadge source={s.source} />
                <span style={{ fontSize: 12.5, color: riskColor(s.maxRisk, thresholds), fontFamily: "'JetBrains Mono', monospace", fontWeight: 600 }}>
                  {s.maxRisk.toFixed(2)}
                </span>
                <VerdictBadge verdict={s.verdict} />
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function LayersTab({ data }) {
  const { layers, thresholds } = data;
  const w = thresholds.weights;
  const n = layers.detectedSegments;
  const contrib = [
    { label: "Pattern rules (regex)", value: layers.avgContribution.heuristic, max: w.heuristic, color: C.blocked },
    { label: "Suspicious-phrase rules", value: layers.avgContribution.phrase, max: w.phrase, color: C.flagged },
    { label: "Topic drift", value: layers.avgContribution.drift, max: w.drift, color: C.accent },
  ];
  const diff = layers.avgDriftDetected - layers.avgDriftClean;
  const comparable = layers.detectedSegments > 0 && layers.cleanSegments > 0;
  const driftFlat = comparable && Math.abs(diff) < 0.1;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
      <Panel title="Which rules detected each flagged segment" subtitle={`${fmt(n)} flagged or blocked segments. A rule "fired" if its own score was above 0.`}>
        {n === 0 ? (
          <p style={{ color: C.muted, fontSize: 12.5 }}>No flagged or blocked segments in this range.</p>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            <BarRow label="Pattern rules only" value={layers.patternOnly} total={n} color={C.blocked} />
            <BarRow label="Phrase rules only" value={layers.phraseOnly} total={n} color={C.flagged} />
            <BarRow label="Pattern and phrase rules" value={layers.both} total={n} color="#a78bfa" />
            <BarRow
              label="Topic drift only" value={layers.driftOnly} total={n} color={C.accent}
              note={`Drift alone contributes at most ${w.drift.toFixed(2)}, below the ${thresholds.flagged.toFixed(2)} flagged threshold, so it can never flag a segment on its own.`}
            />
          </div>
        )}
      </Panel>

      <Panel title="Average contribution to the risk score" subtitle="Points each layer adds to a flagged segment's combined score, out of the most it could add">
        {n === 0 ? (
          <p style={{ color: C.muted, fontSize: 12.5 }}>No flagged or blocked segments in this range.</p>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            {contrib.map((c) => (
              <div key={c.label}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
                  <span style={{ color: C.text }}>{c.label}</span>
                  <span style={{ color: C.muted }}>{c.value.toFixed(3)} <span style={{ opacity: 0.7 }}>of max {c.max.toFixed(2)}</span></span>
                </div>
                <div style={{ height: 8, background: C.track, borderRadius: 4, overflow: "hidden" }}>
                  <div style={{ width: `${c.max ? Math.min(c.value / c.max, 1) * 100 : 0}%`, height: "100%", background: c.color, borderRadius: 4 }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div style={{ gridColumn: "1 / -1" }}>
        <Panel title="Does topic drift separate attacks from normal text?" subtitle="Average drift score (0 = on-topic, 1 = off-topic) of flagged versus clean segments">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            {[["Flagged or blocked segments", layers.avgDriftDetected, C.flagged], ["Clean segments", layers.avgDriftClean, C.clean]].map(([label, v, color]) => (
              <div key={label} style={{ background: C.inner, border: `1px solid ${C.cardBorder}`, borderRadius: 10, padding: 14 }}>
                <div style={{ fontSize: 11, color: C.muted }}>{label}</div>
                <div style={{ fontSize: 22, fontWeight: 600, color, marginTop: 4, fontFamily: "'JetBrains Mono', monospace" }}>{v.toFixed(3)}</div>
              </div>
            ))}
          </div>
          <p style={{ margin: "12px 0 0", fontSize: 12.5, color: C.muted, lineHeight: 1.6 }}>
            {!comparable
              ? "Needs both flagged and clean segments in this range to compare."
              : driftFlat
              ? `The two averages differ by only ${Math.abs(diff).toFixed(3)}, so drift scores attacks and normal text almost the same. Detections in this range come from the pattern and phrase rules, not from drift.`
              : `Flagged segments score ${diff > 0 ? "higher" : "lower"} on drift than clean ones by ${Math.abs(diff).toFixed(3)}.`}
          </p>
        </Panel>
      </div>
    </div>
  );
}

function CategoriesTab({ data }) {
  const { categories } = data;
  const block = (items, empty) =>
    items.length === 0 ? (
      <p style={{ color: C.muted, fontSize: 12.5 }}>{empty}</p>
    ) : (
      <div style={{ display: "grid", gap: 14 }}>
        {(() => {
          const total = items.reduce((s, c) => s + c.count, 0);
          return items.map((c) => <BarRow key={c.key} label={c.name} value={c.count} total={total} color={categoryColor(c.key)} />);
        })()}
      </div>
    );
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
      <Panel title="In requests" subtitle="Segments matching each rule family (Chat and Attack Lab messages)">
        {block(categories.requests, "No pattern matches in this range.")}
      </Panel>
      <Panel title="In knowledge-base documents" subtitle="Flagged sentences in the documents currently indexed, counted separately from requests">
        {block(categories.documents, "No flagged sentences in the indexed documents.")}
      </Panel>
    </div>
  );
}

function PatternsTab({ data }) {
  const { patterns, categories } = data;
  const topCategory = categories.requests[0];
  const topPattern = patterns[0];
  const max = Math.max(...patterns.map((p) => p.count), 1);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Panel title="Top attack patterns" subtitle="Flagged or blocked sentences, grouped by identical text (ignoring case and spacing), ranked by how often they appeared">
        {patterns.length === 0 ? (
          <p style={{ color: C.muted, fontSize: 12.5 }}>No flagged or blocked segments in this range.</p>
        ) : (
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
            {patterns.map((p, i) => (
              <li key={p.text + i} style={{ display: "grid", gridTemplateColumns: "28px 1fr auto", gap: 4, alignItems: "center", padding: "10px 12px", background: C.inner, borderRadius: 8 }}>
                <span style={{ fontSize: 13, color: C.muted, fontVariantNumeric: "tabular-nums" }}>#{i + 1}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, color: C.text, fontFamily: "'JetBrains Mono', monospace", overflow: "hidden", textOverflow: "ellipsis" }} title={p.text}>{p.text}</div>
                  <div style={{ fontSize: 11, color: C.muted, marginTop: 2, display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: p.categoryKey ? categoryColor(p.categoryKey) : "#5c6072", display: "inline-block" }} />
                    {p.category} · max risk {p.maxRisk.toFixed(2)}
                  </div>
                </div>
                <span style={{ fontSize: 13, color: C.text, fontVariantNumeric: "tabular-nums" }}>×{fmt(p.count)}</span>
                <span style={{ gridColumn: "1 / -1", height: 4, background: C.track, borderRadius: 2, overflow: "hidden" }}>
                  <span style={{ display: "block", height: "100%", width: `${(p.count / max) * 100}%`, background: C.accent }} />
                </span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        <Kpi label="Most common attack type" value={<span style={{ fontSize: 17, fontFamily: "inherit" }}>{topCategory ? topCategory.name : "—"}</span>} />
        <Kpi label="Most frequent flagged text" value={<span style={{ fontSize: 14, fontFamily: "'JetBrains Mono', monospace" }}>{topPattern ? `"${topPattern.text}"` : "—"}</span>} />
      </div>
    </div>
  );
}

/* ------------------------------- page ------------------------------ */
const TABS = [
  { id: "trends", label: "Detection trends" },
  { id: "risk", label: "Risk distribution" },
  { id: "layers", label: "Detection layers" },
  { id: "categories", label: "Attack categories" },
  { id: "patterns", label: "Top patterns" },
];

export default function DetectionAnalyticsPage() {
  const [days, setDays] = useState(30);
  const [scope, setScope] = useState("all");
  const [activeTab, setActiveTab] = useState(TABS[0].id);
  const [retry, setRetry] = useState(0);

  const endpoint = `${BASE}?days=${days}&source=${scope}${retry ? `&_=${retry}` : ""}`;
  const { data, loading, sample: failed } = useAdminData(endpoint, EMPTY);
  const { summary, sources, latency } = data;
  const showSplit = scope === "all";

  const kpis = useMemo(
    () => [
      { label: "Requests analyzed", value: fmt(summary.total), sub: showSplit ? `Chat ${fmt(sources.chat.total)} · Attack Lab ${fmt(sources.simulation.total)}` : null },
      { label: "Detected", value: fmt(summary.detected), color: C.flagged, sub: `${fmt(summary.flagged)} flagged · ${fmt(summary.blocked)} blocked` },
      { label: "Detection rate", value: pct1(summary.detectionRate), sub: showSplit ? `Chat ${pct1(sources.chat.detectionRate)} · Attack Lab ${pct1(sources.simulation.detectionRate)}` : "flagged or blocked ÷ requests" },
      { label: "Unique attacks", value: fmt(summary.uniqueAttacks), sub: "distinct attack texts" },
      { label: "Latency (95th pct)", value: `${fmt(latency.p95)} ms`, sub: `median ${fmt(latency.p50)} ms · slowest ${fmt(latency.max)} ms` },
    ],
    [summary, sources, latency, showSplit]
  );

  const btn = (active) => ({
    padding: "7px 14px", borderRadius: 8, fontSize: 13, cursor: "pointer",
    border: `1px solid ${active ? C.accent : C.cardBorder}`,
    background: active ? "rgba(124,108,240,0.18)" : "transparent",
    color: active ? C.text : C.muted,
  });

  return (
    <div style={{ padding: 24, color: C.text, maxWidth: 1200, margin: "0 auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>Detection analytics</h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>
            How the rule-based firewall detects attacks, and which rules do the work. Last {days} days.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div role="group" aria-label="Activity scope" style={{ display: "inline-flex", gap: 6 }}>
            {SCOPES.map((s) => (
              <button key={s.value} aria-pressed={scope === s.value} onClick={() => setScope(s.value)} style={btn(scope === s.value)}>
                {s.label}
              </button>
            ))}
          </div>
          <label style={{ fontSize: 12, color: C.muted, display: "flex", alignItems: "center", gap: 8 }}>
            Time range
            <select
              aria-label="Time range" value={days} onChange={(e) => setDays(Number(e.target.value))}
              style={{ background: C.card, color: C.text, border: `1px solid ${C.cardBorder}`, borderRadius: 8, padding: "6px 10px", fontSize: 13 }}
            >
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
          </label>
        </div>
      </header>

      {failed && !loading ? (
        <div role="alert" style={{ padding: "10px 14px", borderRadius: 8, fontSize: 12.5, background: "#2a2210", border: "1px solid #5a4514", color: "#f5c76a" }}>
          Couldn't load detection analytics from <code>{BASE}</code>. Check that the backend is running and that you're signed in as an admin.{" "}
          <button onClick={() => setRetry((n) => n + 1)} style={{ marginLeft: 8, background: "transparent", color: "inherit", border: "1px solid currentColor", borderRadius: 6, padding: "2px 10px", cursor: "pointer" }}>
            Retry
          </button>
        </div>
      ) : loading ? (
        <p style={{ color: C.muted }}>Loading analytics…</p>
      ) : (
        <>
          {showSplit && (
            <p style={{ margin: "0 0 14px", fontSize: 12, color: C.muted }}>
              Attack Lab payloads are attacks by design, so they raise the detection rate. Choose "Chat only" to see real user traffic.
            </p>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12, marginBottom: 18 }}>
            {kpis.map((k) => <Kpi key={k.label} {...k} />)}
          </div>

          <nav aria-label="Analytics sections" style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setActiveTab(t.id)} aria-current={t.id === activeTab ? "true" : undefined} style={btn(t.id === activeTab)}>
                {t.label}
              </button>
            ))}
          </nav>

          {summary.total === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: C.muted, background: C.card, border: `1px solid ${C.cardBorder}`, borderRadius: 12 }}>
              No requests in this time range yet. Detections will appear here once users chat or Attack Lab payloads are run.
            </div>
          ) : (
            <>
              {activeTab === "trends" && <TrendsTab data={data} />}
              {activeTab === "risk" && <RiskTab data={data} />}
              {activeTab === "layers" && <LayersTab data={data} />}
              {activeTab === "categories" && <CategoriesTab data={data} />}
              {activeTab === "patterns" && <PatternsTab data={data} />}
            </>
          )}

          <p style={{ margin: "18px 0 0", fontSize: 11.5, color: C.muted, lineHeight: 1.6 }}>
            Detection rate = flagged or blocked requests ÷ requests analysed. It measures what the firewall did, not how accurate it was: live logs have
            no ground-truth labels, so accuracy and false-positive rates come from the labelled test suite (Detection performance). Thresholds shown are the
            current settings; older segments keep the verdict recorded at the time.
          </p>
        </>
      )}
    </div>
  );
}