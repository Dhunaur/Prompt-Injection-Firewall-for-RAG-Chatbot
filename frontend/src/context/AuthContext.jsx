import { createContext, useContext, useState, useEffect } from "react";

const AuthContext = createContext(null);


export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Restore session on page load/refresh
  useEffect(() => {
    const storedUser = localStorage.getItem("pif_user");
    const storedToken = localStorage.getItem("admin_token");
    if (storedUser && storedToken) {
      try {
        setUser(JSON.parse(storedUser));
      } catch {
        localStorage.removeItem("pif_user");
        localStorage.removeItem("admin_token");
      }
    }
    setLoading(false);
  }, []);

  async function loginAdmin(username, password) {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || "Invalid admin username or password.");
    }

    const data = await res.json(); // { access_token, token_type }
    const sessionUser = { role: "admin", username };

    setUser(sessionUser);
    localStorage.setItem("pif_user", JSON.stringify(sessionUser));
    localStorage.setItem("admin_token", data.access_token);
    return sessionUser;
  }

    async function loginUser(email, password) {
    const res = await fetch("/api/auth/user-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const err = new Error(body.detail || "Invalid email or password.");
      err.noAccount = res.status === 404;
      throw err;
    }

    const data = await res.json(); // { access_token, token_type, user: { name, email } }
    const sessionUser = { role: "user", email: data.user.email, name: data.user.name };

    setUser(sessionUser);
    localStorage.setItem("pif_user", JSON.stringify(sessionUser));
    localStorage.setItem("admin_token", data.access_token);
    return sessionUser;
  }

  async function register(name, email, password, confirmPassword) {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        email,
        password,
        confirm_password: confirmPassword,
      }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || "Could not create account.");
    }

    return res.json(); // { status: "ok", message: "Account created successfully." }
  }

  // Back-compat shim for existing call sites (LoginPage currently calls
  // login(role, identifier, password)). Routes to the right real function.
  async function login(role, identifier, password) {
    if (role === "admin") {
      return loginAdmin(identifier, password);
    }
    return loginUser(identifier, password);
  }

  function logout() {
    setUser(null);
    localStorage.removeItem("pif_user");
    localStorage.removeItem("admin_token");
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, loginAdmin, loginUser, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}