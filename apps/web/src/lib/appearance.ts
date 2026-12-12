/** Look and feel kept on this device: light/dark and the plain (no XP) mode. */
export type Theme = "system" | "light" | "dark";
const THEME_KEY = "studyos.theme";
const PLAIN_KEY = "studyos.plain";

export const getTheme = (): Theme => (localStorage.getItem(THEME_KEY) as Theme | null) ?? "system";
export const isPlain = () => localStorage.getItem(PLAIN_KEY) === "1";

export function applyTheme(t: Theme = getTheme()) {
  const dark =
    t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function setTheme(t: Theme) {
  localStorage.setItem(THEME_KEY, t);
  applyTheme(t);
}

export function setPlain(on: boolean) {
  localStorage.setItem(PLAIN_KEY, on ? "1" : "0");
  window.dispatchEvent(new Event("studyos-plain"));
}

/** Follow the system setting live while the theme is "system". */
export function watchSystemTheme() {
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", () => getTheme() === "system" && applyTheme());
}
