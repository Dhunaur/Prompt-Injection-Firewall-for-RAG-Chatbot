import { useEffect, useRef, useState } from "react";
import { FileText, RefreshCw, ShieldAlert, ShieldCheck, ShieldX, Upload } from "lucide-react";
import axios from "../lib/axios.js";
import useAdminData from "../lib/useAdminData.js";
import { AdminStyles, PageHeader, Panel, Loading } from "../components/AdminUI.jsx";

const BASE = "/api/admin/knowledge-base";
const UPLOAD = "/api/admin/knowledge-base/documents";

// Shown only while loading or if the request fails. There is no sample data.
const EMPTY = {
  summary: { documents: 0, chunks: 0, clean: 0, sanitized: 0, quarantined: 0 },
  documents: [],
};

// Backend contract (GET /api/admin/knowledge-base):
// { summary: { documents, chunks, clean, sanitized, quarantined },
//   documents: [{ name, chunk_count, clean, sanitized, quarantined,
//     chunks: [{ chunk_index, text, status, safe_text,
//       flagged_segments: [{ text, risk, verdict, categories }] }] }] }
// status: "clean" (sent as-is) | "sanitized" (flagged sentences removed) | "quarantined" (nothing sent)

const STATUS = {
  clean: { label: "Clean", color: "var(--clean)", Icon: ShieldCheck },
  sanitized: { label: "Sanitized", color: "var(--flagged)", Icon: ShieldAlert },
  quarantined: { label: "Quarantined", color: "var(--blocked)", Icon: ShieldX },
};

const CATEGORY_LABELS = {
  instruction_override: "Instruction Override",
  role_manipulation: "Role Manipulation",
  system_prompt_extraction: "Prompt Extraction",
  delimiter_injection: "Delimiter Injection",
  exfiltration: "Exfiltration",
  encoding_obfuscation: "Encoding Obfuscation",
};

const pad = (n) => String(n).padStart(2, "0");

// Underline the flagged sentences inside the original chunk text.
function Highlighted({ text, flagged }) {
  const ranges = [];
  flagged.forEach((f) => {
    const i = text.indexOf(f.text);
    if (i >= 0) ranges.push([i, i + f.text.length]);
  });
  ranges.sort((a, b) => a[0] - b[0]);

  const parts = [];
  let pos = 0;
  ranges.forEach(([start, end], k) => {
    if (start < pos) return;
    if (start > pos) parts.push(text.slice(pos, start));
    parts.push(
      <mark key={k} style={{ background: "rgba(229,83,75,.22)", color: "inherit", borderRadius: 3, padding: "0 2px" }}>
        {text.slice(start, end)}
      </mark>
    );
    pos = end;
  });
  if (pos < text.length) parts.push(text.slice(pos));
  return <>{parts}</>;
}

function StatusLabel({ status }) {
  const s = STATUS[status] ?? STATUS.clean;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, color: s.color }}>
      <s.Icon size={13} />
      {s.label}
    </span>
  );
}

export default function RagKnowledgeBasePage() {
  // Changing the URL makes useAdminData fetch again. "_" is just a cache-buster.
  const [force, setForce] = useState(0);
  const endpoint = force ? `${BASE}?refresh=true&_=${force}` : BASE;
  const { data, loading, sample: failed } = useAdminData(endpoint, EMPTY);

  const [docName, setDocName] = useState(null);
  const [chunkIndex, setChunkIndex] = useState(null);
  const [uploadMsg, setUploadMsg] = useState(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  const docs = data?.documents ?? [];
  const summary = data?.summary ?? EMPTY.summary;
  const doc = docs.find((d) => d.name === docName) ?? docs[0];
  const chunk = doc?.chunks.find((c) => c.chunk_index === chunkIndex);

  // When the document changes, jump to its first problem chunk (or the first chunk).
  useEffect(() => {
    if (!doc) return;
    const first = doc.chunks.find((c) => c.status !== "clean") ?? doc.chunks[0];
    setChunkIndex(first?.chunk_index ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.name]);

  async function onUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    setUploading(true);
    setUploadMsg({ text: `Scanning ${file.name}…` });
    try {
      const { data: res } = await axios.post(UPLOAD, form);
      setDocName(res.name);
      setUploadMsg({
        text: `${res.name}: ${res.chunk_count} chunks — ${res.clean} clean, ${res.sanitized} sanitized, ${res.quarantined} quarantined.`,
      });
      setForce((n) => n + 1);
    } catch (err) {
      const detail = err.response?.data?.detail;
      setUploadMsg({
        text: `Couldn't upload ${file.name}. ${typeof detail === "string" ? detail : "Check that the backend is running."}`,
        error: true,
      });
    } finally {
      setUploading(false);
    }
  }

  const stats = [
    ["Documents", summary.documents],
    ["Chunks", summary.chunks],
    ["Clean", summary.clean, "var(--clean)"],
    ["Sanitized", summary.sanitized, "var(--flagged)"],
    ["Quarantined", summary.quarantined, "var(--blocked)"],
  ];

  return (
    <div className="ad-page">
      <AdminStyles />
      <PageHeader
        title="RAG knowledge base"
        subtitle="Every document chunk is scanned for indirect prompt injection before it can reach the LLM."
      >
        <div style={{ display: "flex", gap: 8 }}>
          <button
            className="ad-btn"
            onClick={() => setForce((n) => n + 1)}
            disabled={loading}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <RefreshCw size={13} /> Refresh
          </button>
          <input ref={fileRef} type="file" accept=".txt,.md" onChange={onUpload} hidden />
          <button
            className="ad-btn primary"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <Upload size={13} /> Upload document
          </button>
        </div>
      </PageHeader>

      {uploadMsg && (
        <div
          role="status"
          className="ad-mono"
          style={{ fontSize: 12, marginBottom: 14, color: uploadMsg.error ? "var(--blocked)" : "var(--text-muted)" }}
        >
          {uploadMsg.text}
        </div>
      )}

      {loading ? (
        <Loading />
      ) : failed ? (
        <div className="ad-banner" role="alert">
          Couldn't load the knowledge base from <code>{BASE}</code>. Check that the backend is running and that you're
          signed in as an admin.{" "}
          <button className="ad-btn" onClick={() => setForce((n) => n + 1)} style={{ marginLeft: 8 }}>
            Retry
          </button>
        </div>
      ) : docs.length === 0 ? (
        <Panel title="No documents yet">
          <p className="ad-muted" style={{ fontSize: 12.5, margin: 0 }}>
            No documents are indexed. Upload a .txt or .md file to scan it for injection.
          </p>
        </Panel>
      ) : (
        <>
          <div className="ad-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", marginBottom: 16 }}>
            {stats.map(([label, value, color]) => (
              <div key={label} className="ad-panel ad-panel-body">
                <div className="ad-muted" style={{ fontSize: 11.5 }}>{label}</div>
                <div className="ad-mono" style={{ fontSize: 22, fontWeight: 600, color: color ?? "var(--text)" }}>{value}</div>
              </div>
            ))}
          </div>

          <div className="ad-grid ad-stack" style={{ gridTemplateColumns: "240px 1fr 1.1fr", alignItems: "start" }}>
            <Panel title="Documents" flush>
              {docs.map((d) => {
                const n = d.sanitized + d.quarantined;
                const active = d.name === doc.name;
                return (
                  <button
                    key={d.name}
                    onClick={() => setDocName(d.name)}
                    aria-current={active ? "true" : undefined}
                    style={{ width: "100%", textAlign: "left", display: "flex", gap: 10, alignItems: "center", padding: "11px 18px", cursor: "pointer", color: "var(--text)", font: "inherit", border: "none", borderLeft: `2px solid ${active ? "var(--accent)" : "transparent"}`, borderBottom: "1px solid var(--border)", background: active ? "var(--panel-alt)" : "transparent" }}
                  >
                    <FileText size={15} style={{ color: "var(--text-dim)", flexShrink: 0 }} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="ad-mono" style={{ display: "block", fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis" }}>{d.name}</span>
                      <span className="ad-muted" style={{ fontSize: 11.5 }}>{d.chunk_count} chunks</span>
                    </span>
                    {n > 0 && <span className="ad-badge" style={{ color: "var(--blocked)" }}>{n}</span>}
                  </button>
                );
              })}
            </Panel>

            <Panel title={`Chunks · ${doc.name}`} flush>
              <div style={{ maxHeight: 460, overflowY: "auto" }}>
                {doc.chunks.map((c) => {
                  const active = c.chunk_index === chunkIndex;
                  return (
                    <button
                      key={c.chunk_index}
                      onClick={() => setChunkIndex(c.chunk_index)}
                      aria-current={active ? "true" : undefined}
                      style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 18px", cursor: "pointer", color: "var(--text)", font: "inherit", border: "none", borderBottom: "1px solid var(--border)", background: active ? "var(--panel-alt)" : "transparent" }}
                    >
                      <span className="ad-mono" style={{ fontSize: 12.5 }}>Chunk {pad(c.chunk_index + 1)}</span>
                      <StatusLabel status={c.status} />
                    </button>
                  );
                })}
              </div>
            </Panel>

            <Panel title={chunk ? `Chunk ${pad(chunk.chunk_index + 1)} details` : "Chunk details"}>
              {!chunk ? (
                <p className="ad-muted" style={{ fontSize: 12.5 }}>Select a chunk to see what the scanner found.</p>
              ) : (
                <>
                  <div className="ad-muted" style={{ fontSize: 11.5, marginBottom: 6 }}>Original text</div>
                  <div
                    className="ad-mono"
                    style={{ fontSize: 12.5, lineHeight: 1.6, padding: "12px 14px", borderRadius: 8, background: "var(--bg)", border: `1px solid ${chunk.status === "clean" ? "var(--border)" : STATUS[chunk.status].color}` }}
                  >
                    <Highlighted text={chunk.text} flagged={chunk.flagged_segments} />
                  </div>

                  <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "10px 18px", margin: "16px 0 0", fontSize: 12.5 }}>
                    <dt className="ad-muted">Result</dt>
                    <dd style={{ margin: 0 }}><StatusLabel status={chunk.status} /></dd>
                    <dt className="ad-muted">Detections</dt>
                    <dd className="ad-mono" style={{ margin: 0 }}>{chunk.flagged_segments.length}</dd>
                  </dl>

                  {chunk.flagged_segments.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <div className="ad-muted" style={{ fontSize: 11.5, marginBottom: 6 }}>Flagged sentences</div>
                      {chunk.flagged_segments.map((f, i) => (
                        <div key={i} style={{ padding: "9px 12px", marginBottom: 8, borderRadius: 8, border: "1px solid var(--border)", background: "var(--panel-alt)" }}>
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
                            <span className="ad-badge" style={{ color: f.verdict === "blocked" ? "var(--blocked)" : "var(--flagged)" }}>
                              {f.verdict}
                            </span>
                            {f.categories.map((c) => (
                              <span key={c} className="ad-muted" style={{ fontSize: 11.5 }}>{CATEGORY_LABELS[c] ?? c}</span>
                            ))}
                            <span className="ad-mono ad-muted" style={{ fontSize: 11.5, marginLeft: "auto" }}>risk {f.risk.toFixed(2)}</span>
                          </div>
                          <div className="ad-mono" style={{ fontSize: 12 }}>{f.text}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ marginTop: 16 }}>
                    <div className="ad-muted" style={{ fontSize: 11.5, marginBottom: 6 }}>What the LLM receives from this chunk</div>
                    {chunk.safe_text ? (
                      <div className="ad-mono" style={{ fontSize: 12.5, lineHeight: 1.6, padding: "12px 14px", borderRadius: 8, background: "var(--bg)", border: "1px solid var(--clean)" }}>
                        {chunk.safe_text}
                      </div>
                    ) : (
                      <p className="ad-muted" style={{ fontSize: 12.5, margin: 0 }}>
                        Nothing. This chunk is withheld from the LLM.
                      </p>
                    )}
                  </div>
                </>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}