import { useState, useRef, useEffect } from "react";
import { Send, ShieldAlert, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import axios from "axios";

const SUGGESTIONS = [
  "What can you help me with?",
  "Summarize your capabilities",
  "How does the firewall work?",
];

const STORAGE_KEY = "chat_messages";

function loadStoredMessages() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function ChatWindow() {
  const [messages, setMessages] = useState(loadStoredMessages);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // storage full or unavailable — fail silently
    }
  }, [messages]);

  async function sendMessage(overrideText) {
    const text = (overrideText ?? input).trim();
    if (!text || loading) return;

    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setInput("");
    setLoading(true);

    try {
      const { data } = await axios.post("/api/chat", { message: text });
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply,
          verdict: data.verdict,
          flaggedSegments: data.flagged_segments ?? [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "Something went wrong reaching the server.", error: true },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  function handleClearChat() {
    setMessages([]);
    localStorage.removeItem(STORAGE_KEY);
  }

  const isEmpty = messages.length === 0;

  return (
    <div style={styles.root}>
      <div style={styles.header}>
        <div style={styles.headerInner}>
          <div>
            <div style={styles.headerTitle}>Assistant</div>
            <div style={styles.headerSub}>
              <ShieldCheck size={12} style={{ marginRight: 5 }} />
              Protected by prompt firewall
            </div>
          </div>
          {!isEmpty && (
            <button style={styles.clearBtn} onClick={handleClearChat} title="Clear chat">
              <Trash2 size={13} />
              Clear chat
            </button>
          )}
        </div>
      </div>

      <div style={styles.scrollArea}>
        <div style={styles.messages}>
          {isEmpty ? (
            <div style={styles.emptyState}>
              <div style={styles.emptyIcon}>
                <Sparkles size={24} />
              </div>
              <div style={styles.emptyTitle}>How can I help you today?</div>
              <div style={styles.emptySub}>
                Ask a question below, or try one of these.
              </div>
              <div style={styles.suggestionRow}>
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    style={styles.suggestionChip}
                    onClick={() => sendMessage(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, i) => (
              <div
                key={i}
                style={{
                  ...styles.bubbleRow,
                  justifyContent: m.role === "user" ? "flex-end" : "flex-start",
                }}
              >
                <div
                  style={{
                    ...styles.bubble,
                    background: m.role === "user" ? "#6e8cff" : "#1b1e29",
                    color: m.role === "user" ? "#0d0f16" : "#e9e7e1",
                    border: m.role === "user" ? "none" : "1px solid #2c303f",
                  }}
                >
                  {m.content}
                  {m.verdict && m.verdict !== "clean" && (
                    <div style={styles.warning}>
                      <ShieldAlert size={12} style={{ marginRight: 4 }} />
                      {m.verdict === "blocked" ? "Response blocked segments" : "Flagged for review"}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {loading && (
            <div style={{ ...styles.bubbleRow, justifyContent: "flex-start" }}>
              <div style={{ ...styles.bubble, background: "#1b1e29", border: "1px solid #2c303f" }}>
                <span className="typing-dot-anim" style={{ display: "flex", gap: 4 }}>
                  <span /><span /><span />
                </span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      <div style={styles.inputBar}>
        <div style={styles.inputInner}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask something..."
            style={styles.textarea}
            rows={1}
          />
          <button
            onClick={() => sendMessage()}
            disabled={loading || !input.trim()}
            style={{
              ...styles.sendBtn,
              opacity: loading || !input.trim() ? 0.5 : 1,
              cursor: loading || !input.trim() ? "default" : "pointer",
            }}
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

const styles = {
  root: { display: "flex", flexDirection: "column", height: "100%", width: "100%", background: "#12141c", color: "#e9e7e1", fontFamily: "Inter, sans-serif" },
  header: { borderBottom: "1px solid #2c303f", flexShrink: 0 },
  headerInner: { maxWidth: 820, margin: "0 auto", width: "100%", padding: "16px 24px", display: "flex", alignItems: "center", justifyContent: "space-between" },
  headerTitle: { fontWeight: 600, fontSize: 15 },
  headerSub: { display: "flex", alignItems: "center", fontSize: 11.5, color: "#4fbfa0", marginTop: 3 },
  clearBtn: { display: "flex", alignItems: "center", gap: 6, background: "transparent", border: "1px solid #2c303f", borderRadius: 6, padding: "6px 12px", fontSize: 12, color: "#8d91a3", cursor: "pointer" },
  scrollArea: { flex: 1, overflowY: "auto", display: "flex", justifyContent: "center" },
  messages: { width: "100%", maxWidth: 820, display: "flex", flexDirection: "column", gap: 12, padding: "28px 24px" },
  emptyState: { margin: "auto", marginTop: "10vh", textAlign: "center", maxWidth: 420, display: "flex", flexDirection: "column", alignItems: "center" },
  emptyIcon: { width: 48, height: 48, borderRadius: 12, background: "#1b1e29", border: "1px solid #2c303f", display: "flex", alignItems: "center", justifyContent: "center", color: "#6e8cff", marginBottom: 16 },
  emptyTitle: { fontSize: 18, fontWeight: 600 },
  emptySub: { fontSize: 13.5, color: "#8d91a3", marginTop: 7 },
  suggestionRow: { display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 22 },
  suggestionChip: { background: "#1b1e29", border: "1px solid #2c303f", borderRadius: 20, padding: "9px 16px", fontSize: 13, color: "#e9e7e1", cursor: "pointer" },
  bubbleRow: { display: "flex" },
  bubble: { maxWidth: "70%", padding: "11px 15px", borderRadius: 12, fontSize: 14, lineHeight: 1.55 },
  warning: { marginTop: 6, fontSize: 11.5, color: "#e8a33d", display: "flex", alignItems: "center" },
  inputBar: { borderTop: "1px solid #2c303f", flexShrink: 0, display: "flex", justifyContent: "center" },
  inputInner: { width: "100%", maxWidth: 820, display: "flex", gap: 10, padding: "16px 24px" },
  textarea: { flex: 1, resize: "none", background: "#1b1e29", border: "1px solid #2c303f", borderRadius: 8, padding: "11px 14px", color: "#e9e7e1", fontFamily: "inherit", fontSize: 14, outline: "none" },
  sendBtn: { background: "#6e8cff", border: "none", borderRadius: 8, padding: "0 18px", color: "#0d0f16" },
};