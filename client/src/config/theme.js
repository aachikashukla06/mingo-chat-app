export const themeValues = ["aura", "matcha", "cyberpop", "cherry", "light", "dark", "black", "spotify", "claude", "corporate", "ghibli", "halloween"];

export const applyMingoTheme = (theme) => {
  const safeTheme = themeValues.includes(theme) ? theme : "aura";
  document.documentElement.dataset.theme = safeTheme;
  document.documentElement.style.colorScheme = ["dark", "black", "spotify", "halloween", "cyberpop", "cherry"].includes(safeTheme) ? "dark" : "light";
  try { localStorage.setItem("mingoTheme", safeTheme); } catch { /* Private browsing can disable storage. */ }
  window.dispatchEvent(new CustomEvent("mingo:theme", { detail: safeTheme }));
};
