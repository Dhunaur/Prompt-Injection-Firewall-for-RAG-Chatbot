import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  MessageSquare,
  ShieldHalf,
  LogOut,
  Sun,
  Moon,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const isAuthenticated = !!user;
  const isAdmin = user?.role === "admin";

  const [theme, setTheme] = useState(
    () => document.documentElement.getAttribute("data-theme") || "dark"
  );

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", nextTheme);
    setTheme(nextTheme);
  }

  function handleChatClick() {
    if (isAdmin) {
      logout();
    }
  }

  return (
    <div style={styles.root}>
      <div style={styles.switcher}>
        <NavLink
          to="/"
          end
          onClick={handleChatClick}
          style={({ isActive }) => ({
            ...styles.tab,
            ...(isActive ? styles.tabActive : {}),
          })}
        >
          <MessageSquare size={14} />
          Chat
        </NavLink>

        <NavLink
          to={isAdmin ? "/admin" : "/login?mode=admin"}
          style={({ isActive }) => ({
            ...styles.tab,
            ...(isActive ? styles.tabActive : {}),
          })}
        >
          <ShieldHalf size={14} />
          Admin
        </NavLink>

        {isAuthenticated && (
          <div style={styles.actions}>
            <button
              type="button"
              style={styles.themeBtn}
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <button
              type="button"
              style={styles.logoutBtn}
              onClick={() => {
                logout();
                navigate("/");
              }}
            >
              <LogOut size={13} />
              Log out
            </button>
          </div>
        )}
      </div>

      <div style={styles.content}>
        <Outlet />
      </div>
    </div>
  );
}

const styles = {
  root: {
    display: "flex",
    flexDirection: "column",
    height: "100vh",
    background: "var(--bg, #12141c)",
    color: "var(--text, #e9e7e1)",
  },

  switcher: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    padding: "8px 12px",
    borderBottom: "1px solid var(--border, #2c303f)",
    background: "var(--sidebar-bg, #171923)",
    flexShrink: 0,
  },

  tab: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 14px",
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 500,
    color: "var(--text-muted, #8d91a3)",
    textDecoration: "none",
    fontFamily: "var(--font-body, Inter, sans-serif)",
  },

  tabActive: {
    background: "var(--panel-alt, #21242f)",
    color: "var(--text, #e9e7e1)",
  },

  actions: {
    marginLeft: "auto",
    display: "flex",
    alignItems: "center",
    gap: 8,
  },

  themeBtn: {
    width: 34,
    height: 34,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--panel, #1b1e29)",
    border: "1px solid var(--border, #2c303f)",
    borderRadius: 7,
    color: "var(--text-muted, #8d91a3)",
    cursor: "pointer",
  },

  logoutBtn: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "transparent",
    border: "1px solid var(--border, #2c303f)",
    borderRadius: 6,
    padding: "6px 12px",
    fontSize: 12.5,
    color: "var(--text-muted, #8d91a3)",
    cursor: "pointer",
  },

  content: {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
    background: "var(--bg, #12141c)",
  },
};