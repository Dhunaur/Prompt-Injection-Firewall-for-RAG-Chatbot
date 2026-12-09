import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext.jsx";

import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Layout from "./components/Layout.jsx";
import AdminLayout from "./components/AdminLayout.jsx";

import ChatPage from "./pages/ChatPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import SignupPage from "./pages/SignupPage.jsx";
import ForgotPasswordPage from "./pages/ForgotPasswordPage.jsx";
import ResetPasswordPage from "./pages/ResetPasswordPage.jsx";

import AdminOverviewPage from "./pages/AdminOverviewPage.jsx";
import DetectionAnalyticsPage from "./pages/DetectionAnalyticsPage.jsx";
import ChatLogsPage from "./pages/ChatLogsPage.jsx";
import AttackLabPage from "./pages/AttackLabPage.jsx";
import SemanticDriftPage from "./pages/Semanticdriftpage.jsx";
import RagKnowledgeBasePage from "./pages/Ragknowledgebasepage.jsx";
import DetectionPerformancePage from "./pages/Detectionperformancepage.jsx";
import PipelineMonitorPage from "./pages/Pipelinemonitorpage.jsx";
import SecurityAlertsPage from "./pages/Securityalertspage.jsx";
import SettingsPage from "./pages/Settingspage.jsx";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<ChatPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />

            {/* Password reset pages must stay outside /admin */}
            <Route
              path="/forgot-password"
              element={<ForgotPasswordPage />}
            />
            <Route
              path="/reset-password"
              element={<ResetPasswordPage />}
            />

            <Route
              path="/admin"
              element={
                <ProtectedRoute requireRole="admin">
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminOverviewPage />} />
              <Route path="analytics" element={<DetectionAnalyticsPage />} />
              <Route path="logs" element={<ChatLogsPage />} />
              <Route path="attack-lab" element={<AttackLabPage />} />
              <Route path="drift" element={<SemanticDriftPage />} />
              <Route path="knowledge-base" element={<RagKnowledgeBasePage />} />
              <Route path="performance" element={<DetectionPerformancePage />} />
              <Route path="pipeline" element={<PipelineMonitorPage />} />
              <Route path="alerts" element={<SecurityAlertsPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>

            <Route
              path="*"
              element={
                <div style={{ color: "var(--text)", padding: 24 }}>
                  Page not found.
                </div>
              }
            />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}