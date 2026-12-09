import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

// One shared theme for the whole app.
//   - First visit: follows the operating system (prefers-color-scheme) and keeps
//     following it if the OS switches between light and dark.
//   - Once the user clicks the toggle, their choice is saved and wins from then on.
//   - The theme is only an attribute on <html> (data-theme). It changes how things
//     look and nothing else: no detection, threshold or backend code reads it.

export const STORAGE_KEY = "pif_theme"; // "light" | "dark"; missing means "follow the OS"
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readStored() {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null; // storage blocked (private mode, policy): the theme still works for this visit
  }
}

function writeStored(value) {
  try {
    if (value === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // not saved, but the in-memory choice still applies
  }
}

function systemTheme() {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [stored, setStored] = useState(readStored); // the user's explicit choice, or null
  const [system, setSystem] = useState(systemTheme); // what the OS currently prefers

  // Follow OS changes (only matters while the user has not chosen).
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(DARK_QUERY);
    const onChange = (event) => setSystem(event.matches ? "dark" : "light");
    if (query.addEventListener) {
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    }
    query.addListener(onChange); // older Safari
    return () => query.removeListener(onChange);
  }, []);

  // Keep several open tabs in step.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === STORAGE_KEY || event.key === null) setStored(readStored());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const theme = stored ?? system;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // next: "light" | "dark" to choose, or "system" to go back to following the OS.
  const setTheme = useCallback((next) => {
    if (next === "system") {
      writeStored(null);
      setStored(null);
    } else if (next === "light" || next === "dark") {
      writeStored(next);
      setStored(next);
    }
  }, []);

  const toggleTheme = useCallback(() => setTheme(theme === "dark" ? "light" : "dark"), [theme, setTheme]);

  const value = useMemo(
    () => ({ theme, preference: stored ?? "system", setTheme, toggleTheme }),
    [theme, stored, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider");
  return context;
}