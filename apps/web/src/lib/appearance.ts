/** Look and feel kept on this device: light/dark and the plain (no XP) mode. */
export type Theme = "system" | "light" | "dark";
const THEME_KEY = "studyos.theme";
const PLAIN_KEY = "studyos.plain";
const STYLE_KEY = "studyos.style";

/** Anime: pastel colours and the study companion (default). Classic: the plain blue look. */
export type Style = "anime" | "classic";
export const getStyle = (): Style =>
  (localStorage.getItem(STYLE_KEY) as Style | null) === "classic" ? "classic" : "anime";
export function setStyle(s: Style) {
  localStorage.setItem(STYLE_KEY, s);
  document.documentElement.dataset.style = s;
  window.dispatchEvent(new Event("studyos-style"));
}

export const getTheme = (): Theme => (localStorage.getItem(THEME_KEY) as Theme | null) ?? "system";
export const isPlain = () => localStorage.getItem(PLAIN_KEY) === "1";

export function applyTheme(t: Theme = getTheme()) {
  const dark =
    t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.style = getStyle();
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
