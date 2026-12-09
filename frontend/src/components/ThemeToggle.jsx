import { Moon, Sun } from "lucide-react";
import { useTheme } from "../context/ThemeContext.jsx";

// Sun while the light theme is showing, moon while the dark theme is showing.
// The accessible name says what a click will do.
export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  const label = `Switch to ${next} theme`;

  return (
    <button type="button" className="theme-toggle" onClick={toggleTheme} aria-label={label} title={label}>
      {theme === "dark" ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
    </button>
  );
}