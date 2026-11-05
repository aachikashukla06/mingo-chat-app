import { useEffect, useState } from "react";
import { applyMingoTheme, themeValues } from "../config/theme";

const options = [["aura", "Aura ✨"], ["matcha", "Matcha 🍵"], ["cyberpop", "Cyberpop ⚡"], ["cherry", "Cherry cola 🍒"], ["light", "Soft light"], ["dark", "Dark"], ["black", "Black"], ["spotify", "Spotify"], ["claude", "Claude"], ["corporate", "Corporate"], ["ghibli", "Ghibli"], ["halloween", "Halloween"]];

export default function ThemePicker({ compact = false }) {
  const [theme, setTheme] = useState(() => {
    let saved = "aura";
    try { saved = localStorage.getItem("mingoTheme") || "aura"; } catch { /* Private browsing can disable storage. */ }
    return themeValues.includes(saved) ? saved : "aura";
  });
  useEffect(() => {
    const sync = (event) => setTheme(event.detail);
    window.addEventListener("mingo:theme", sync);
    return () => window.removeEventListener("mingo:theme", sync);
  }, []);
  return <select className={`site-theme-select ${compact ? "theme-picker-compact" : ""}`} aria-label="App color theme" title="Change the app theme" value={theme} onChange={(event) => { setTheme(event.target.value); applyMingoTheme(event.target.value); }}>
    {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
  </select>;
}
