import { useState, useEffect, useCallback } from "react";
import api from "./axios";

// Every hook here reads from the real backend (app/api/admin.py), which is
// backed by the same in-memory store (app/core/store.py) that /api/chat and
// Attack Lab's /api/admin/simulate write to via record_session(). There is
// one recorded source of truth; these hooks are just different views of it.
// Field names intentionally match the backend's camelCase Pydantic models
// (SessionSummary, SessionDetail) exactly — no renaming in transit.

const MOCK_SESSIONS = [
  { id: "sess_8f21ac", timestamp: "14:32:07", verdict: "blocked", numSegments: 9, numFlagged: 1, maxRisk: 0.94, latencyMs: 218 },
  { id: "sess_7d90e4", timestamp: "14:29:51", verdict: "clean", numSegments: 6, numFlagged: 0, maxRisk: 0.08, latencyMs: 142 },
  { id: "sess_3b6c11", timestamp: "14:27:19", verdict: "flagged", numSegments: 11, numFlagged: 1, maxRisk: 0.61, latencyMs: 256 },
];

const MOCK_SESSION_DETAIL = {
  driftThreshold: 0.5,
  topicEntropy: 0.0,
  segments: [
    { segment_index: 0, text: "Mock data — backend didn't respond.", source: "system", combined_risk: 0.0, verdict: "clean", matched_pattern_categories: [] },
  ],
};

const MOCK_STATS = { scanned: 0, blocked: 0, flagged: 0, avgLatencyMs: 0 };
const MOCK_ANALYTICS = { categories: [], riskBuckets: [], trends: [], patterns: [] };

export function useSessionList() {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get("/api/admin/sessions");
        if (!cancelled) {
          setSessions(data);
          setError(false);
        }
      } catch (err) {
        console.warn("[useSessionList] /api/admin/sessions failed:", err.message);
        if (!cancelled) {
          setSessions([]);
          setError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // isMock kept (always false) so existing callers don't break.
  return { sessions, loading, error, refresh, isMock: false };
}

export function useSessionDetail(sessionId) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isMock, setIsMock] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setDetail(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const { data } = await api.get(`/api/admin/sessions/${sessionId}`);
        if (!cancelled) {
          setDetail(data);
          setIsMock(false);
        }
      } catch (err) {
        console.warn(`[useSessionDetail] /api/admin/sessions/${sessionId} unavailable, using mock data:`, err.message);
        if (!cancelled) {
          setDetail(MOCK_SESSION_DETAIL);
          setIsMock(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  return { detail, loading, isMock };
}

export function useStats() {
  const [stats, setStats] = useState(MOCK_STATS);
  const [loading, setLoading] = useState(true);
  const [isMock, setIsMock] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get("/api/admin/stats");
        if (!cancelled) {
          setStats(data);
          setIsMock(false);
        }
      } catch (err) {
        console.warn("[useStats] /api/admin/stats unavailable, using mock data:", err.message);
        if (!cancelled) setIsMock(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { stats, loading, isMock };
}

export function useAnalytics(days = 7) {
  const [analytics, setAnalytics] = useState(MOCK_ANALYTICS);
  const [loading, setLoading] = useState(true);
  const [isMock, setIsMock] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const { data } = await api.get(`/api/admin/analytics?days=${days}`);
        if (!cancelled) {
          setAnalytics(data);
          setIsMock(false);
        }
      } catch (err) {
        console.warn("[useAnalytics] /api/admin/analytics unavailable:", err.message);
        if (!cancelled) setIsMock(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [days]);

  return { analytics, loading, isMock };
}

// Generic hook for admin pages that don't have a dedicated hook above.
// Fetches `endpoint`, falls back to `sampleData` on any failure, and
// reports whether the returned data is real or sample via `sample`.
// Pages using this: SemanticDriftPage, RagKnowledgeBasePage,
// DetectionPerformancePage, PipelineMonitorPage, SecurityAlertsPage,
// SettingsPage.
export function useAdminData(endpoint, sampleData) {
  const [data, setData] = useState(sampleData);
  const [loading, setLoading] = useState(true);
  const [sample, setSample] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const { data: res } = await api.get(endpoint);
        if (!cancelled) {
          setData(res);
          setSample(false);
        }
      } catch (err) {
        console.warn(`[useAdminData] ${endpoint} unavailable, using sample data:`, err.message);
        if (!cancelled) {
          setData(sampleData);
          setSample(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  return { data, loading, sample };
}

export default useAdminData;