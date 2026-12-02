/**
 * Light/dark theme switch, persisted per browser.
 *
 * The CSS carries both palettes: every surface reads a `--surface*` token and the
 * dark values live under `[data-theme="dark"]` on <html>. Keeping the attribute on
 * <html> (not a React wrapper) means modals rendered into the body and the SVG
 * charts inherit it too.
 */
export type Theme = "light" | "dark";

const KEY = "studiokit.theme";

export function storedTheme(): Theme {
  try {
    if (localStorage.getItem(KEY) === "dark") return "dark";
  } catch {
    /* private mode / storage disabled: fall back to light */
  }
  return "light";
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* nothing to persist if storage is unavailable */
  }
}
