import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export default function ProtectedRoute({ children, requireRole }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return null;
  }

  const satisfiesRole = user && (!requireRole || user.role === requireRole);

  if (!satisfiesRole) {
    // A logged-in regular user hitting an admin-only route gets sent through
    // admin login too, not silently bounced to "/" — same destination as an
    // anonymous visitor clicking Admin.
    const loginPath = requireRole === "admin" ? "/login?mode=admin" : "/login";
    return <Navigate to={loginPath} replace state={{ from: location }} />;
  }

  return children;
}