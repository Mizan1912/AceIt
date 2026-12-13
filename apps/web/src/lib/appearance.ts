/**
 * Look and feel, kept on this device.
 *
 * - Theme: light / dark / same as device.
 * - World: the anime look and its palette (Scout Regiment, the default; Sakura,
 *   Night harbor, Cyber arena) or Classic.
 * - Effects: Full (animated scenes, glass, glow), Light (still scenes, no motion) or Off.
 * - Character: who cheers you on.
 * - Sound: little game sounds, off by default.
 * - Plain mode: hides XP, levels and quests (GAME-06) and turns effects off.
 *
 * The page reads these from <html data-world data-fx data-style data-theme>.
 */
export type Theme = "system" | "light" | "dark";
export type World = "scout" | "sakura" | "harbor" | "arena" | "classic";
export type Intensity = "full" | "light" | "off";
/** Kept for older code: anime is every world except Classic. */
export type Style = "anime" | "classic";

const THEME_KEY = "studyos.theme";
const PLAIN_KEY = "studyos.plain";
const STYLE_KEY = "studyos.style";
const WORLD_KEY = "studyos.world";
const FX_KEY = "studyos.fx";
const CHAR_KEY = "studyos.character";
const SOUND_KEY = "studyos.sound";
const BATTLE_KEY = "studyos.battle";

export const WORLDS: { id: World; label: string; sub: string }[] = [
  { id: "scout", label: "Scout Regiment", sub: "Ink, embers, walls and giants" },
  { id: "sakura", label: "Sakura", sub: "Pink skies, falling petals" },
  { id: "harbor", label: "Night harbor", sub: "Lanterns, stars, calm sea" },
  { id: "arena", label: "Cyber arena", sub: "Neon grid and sparks" },
  { id: "classic", label: "Classic", sub: "Plain and quiet, no effects" },
];

const fire = (name: string) => window.dispatchEvent(new Event(name));

export const getWorld = (): World => {
  const w = localStorage.getItem(WORLD_KEY) as World | null;
  if (w && WORLDS.some((x) => x.id === w)) return w;
  // Someone who picked Classic before worlds existed keeps it.
  return localStorage.getItem(STYLE_KEY) === "classic" ? "classic" : "scout";
};
export const getIntensity = (): Intensity => {
  const v = localStorage.getItem(FX_KEY) as Intensity | null;
  return v === "light" || v === "off" ? v : "full";
};
export const isPlain = () => localStorage.getItem(PLAIN_KEY) === "1";
export const getStyle = (): Style => (getWorld() === "classic" ? "classic" : "anime");
export const getCharacter = () =>
  localStorage.getItem(CHAR_KEY) ?? (getWorld() === "scout" ? "aya" : "mira");
export const soundOn = () => localStorage.getItem(SOUND_KEY) === "1";
/** Battle mode: the fight animation runs during mocks too (otherwise mocks stay still). */
export const battleOn = () => localStorage.getItem(BATTLE_KEY) !== "0";

/** What actually shows: effects are off in Classic, in plain mode and when set Off. */
export function effectLevel(): Intensity {
  if (getWorld() === "classic" || isPlain()) return "off";
  return getIntensity();
}

export const getTheme = (): Theme => (localStorage.getItem(THEME_KEY) as Theme | null) ?? "system";

export function applyTheme(t: Theme = getTheme()) {
  const dark =
    t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const el = document.documentElement;
  el.dataset.theme = dark ? "dark" : "light";
  el.dataset.style = getStyle();
  el.dataset.world = getWorld();
  el.dataset.fx = effectLevel();
}

export function setTheme(t: Theme) {
  localStorage.setItem(THEME_KEY, t);
  applyTheme(t);
}
export function setWorld(w: World) {
  localStorage.setItem(WORLD_KEY, w);
  localStorage.setItem(STYLE_KEY, w === "classic" ? "classic" : "anime");
  applyTheme();
  fire("studyos-style");
}
/** Older callers: anime means the default world. */
export function setStyle(s: Style) {
  setWorld(s === "classic" ? "classic" : getWorld() === "classic" ? "scout" : getWorld());
}
export function setIntensity(v: Intensity) {
  localStorage.setItem(FX_KEY, v);
  applyTheme();
  fire("studyos-style");
}
export function setPlain(on: boolean) {
  localStorage.setItem(PLAIN_KEY, on ? "1" : "0");
  applyTheme();
  fire("studyos-plain");
}
export function setCharacter(id: string) {
  localStorage.setItem(CHAR_KEY, id);
  fire("studyos-character");
}
export function setSound(on: boolean) {
  localStorage.setItem(SOUND_KEY, on ? "1" : "0");
}
export function setBattle(on: boolean) {
  localStorage.setItem(BATTLE_KEY, on ? "1" : "0");
  fire("studyos-style");
}

/**
 * Scout Regiment became the default in Dec 2026. Switch to it once (anyone on
 * Classic stays there); after that, the world picked in Setup is kept.
 */
export function introduceScout() {
  if (!localStorage.getItem("studyos.scoutIntro")) {
    localStorage.setItem("studyos.scoutIntro", "1");
    if (getWorld() !== "classic") localStorage.setItem(WORLD_KEY, "scout");
  }
  if (localStorage.getItem("studyos.scoutCast") || getWorld() !== "scout") return;
  localStorage.setItem("studyos.scoutCast", "1");
  // Mira was the old default partner; Aya leads the Scout world (changeable in Setup).
  for (const k of [CHAR_KEY, "studyos.fighter"])
    if ((localStorage.getItem(k) ?? "mira") === "mira") localStorage.setItem(k, "aya");
}

/** Follow the system setting live while the theme is "system". */
export function watchSystemTheme() {
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", () => getTheme() === "system" && applyTheme());
}
