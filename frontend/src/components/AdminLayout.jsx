import { NavLink, Outlet } from "react-router-dom";
import {
  Shield,
  LayoutGrid,
  BarChart2,
  MessageSquare,
  Crosshair,
  Activity,
  Database,
  Target,
  GitBranch,
  Bell,
  Settings as SettingsIcon,
} from "lucide-react";

const NAV_ITEMS = [
  { label: "Overview", icon: LayoutGrid, path: "/admin", end: true },
  { label: "Detection Analytics", icon: BarChart2, path: "/admin/analytics" },
  { label: "Chat Logs", icon: MessageSquare, path: "/admin/logs" },
  { label: "Attack Lab", icon: Crosshair, path: "/admin/attack-lab" },
  { label: "Semantic Drift", icon: Activity, path: "/admin/drift" },
  { label: "RAG Knowledge Base", icon: Database, path: "/admin/knowledge-base" },
  { label: "Detection Performance", icon: Target, path: "/admin/performance" },
  { label: "Pipeline Monitor", icon: GitBranch, path: "/admin/pipeline" },
  { label: "Security Alerts", icon: Bell, path: "/admin/alerts" },
  { label: "Settings", icon: SettingsIcon, path: "/admin/settings" },
];

export default function AdminLayout() {
  return (
    <div className="admin-shell">
      <style>{`
        .admin-shell {
          min-height: 100%;
          display: flex;
          background: var(--bg);
          color: var(--text);
          font-family: var(--font-body, Inter, sans-serif);
          font-size: 14px;
        }

        .admin-sidebar {
          width: 232px;
          flex-shrink: 0;
          border-right: 1px solid var(--sidebar-border);
          background: var(--sidebar-bg);
          color: var(--sidebar-text);
          display: flex;
          flex-direction: column;
          padding-bottom: 16px;
          overflow-y: auto;
        }

        .admin-brand {
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 16px;
          border-bottom: 1px solid var(--border);
          color: var(--text);
          font-weight: 600;
          font-size: 13.5px;
        }

        .admin-brand svg {
          color: var(--accent);
          flex-shrink: 0;
        }

        .admin-nav-list {
          padding: 10px 10px 0;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .admin-nav-item {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 6px;
          font-size: 12.5px;
          color: var(--sidebar-text);
          cursor: pointer;
          text-decoration: none;
        }

        .admin-nav-item svg {
          flex-shrink: 0;
          color: var(--text-dim);
        }

        .admin-nav-item:hover {
          background: var(--sidebar-hover-bg);
        }

        .admin-nav-item.active {
          background: var(--sidebar-active-bg);
          color: var(--sidebar-text-active);
        }

        .admin-nav-item.active svg {
          color: var(--accent);
        }

        .admin-main {
          flex: 1;
          min-width: 0;
          min-height: 100%;
          overflow-y: auto;
          background: var(--bg);
          color: var(--text);
        }

        @media (max-width: 700px) {
          .admin-sidebar {
            width: 190px;
          }
        }
      `}</style>

      <aside className="admin-sidebar">
        <div className="admin-brand">
          <Shield size={17} />
          Prompt Injection Firewall
        </div>

        <nav className="admin-nav-list">
          {NAV_ITEMS.map(({ label, icon: Icon, path, end }) => (
            <NavLink
              key={label}
              to={path}
              end={end}
              className={({ isActive }) =>
                `admin-nav-item ${isActive ? "active" : ""}`
              }
            >
              <Icon size={14} />
              {label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <main className="admin-main">
        <Outlet />
      </main>
    </div>
  );
}