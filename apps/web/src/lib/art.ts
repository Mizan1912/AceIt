/**
 * The built-in Scout Regiment art pack: original illustrations generated on
 * Mizan's own PC with an open anime model (see docs/ASSETS.md), stored in
 * apps/web/public/art. Lists only files that exist.
 */
import type { SceneId } from "../components/Scene";
import type { Mood } from "../components/face";

/** Background picture per screen, and which part to keep in view on phones. */
export const ART_SCENES: Partial<Record<SceneId, { file: string; focusY: number }>> = {
  garden: { file: "bg-garden.webp", focusY: 55 },
  arena: { file: "bg-arena.webp", focusY: 55 },
  deck: { file: "bg-deck.webp", focusY: 50 },
  lair: { file: "bg-lair.webp", focusY: 45 },
  stars: { file: "bg-stars.webp", focusY: 40 },
  archive: { file: "bg-archive.webp", focusY: 55 },
  harbor: { file: "bg-harbor.webp", focusY: 45 },
};

export type Expression = "neutral" | "smile" | "battle";
/** Portraits per character and expression. */
export const ART_PORTRAITS: Record<string, Partial<Record<Expression, string>>> = {
  aya: { neutral: "aya-neutral.webp", smile: "aya-smile.webp", battle: "aya-battle.webp" },
  tobin: { neutral: "tobin-neutral.webp", smile: "tobin-smile.webp", battle: "tobin-battle.webp" },
  vera: { neutral: "vera-neutral.webp", smile: "vera-smile.webp", battle: "vera-battle.webp" },
  pip: { neutral: "pip-neutral.webp", smile: "pip-smile.webp", battle: "pip-battle.webp" },
};
export const ART_GIANTS: Record<string, string> = {
  grimhorn: "giant-grimhorn.webp",
  hollowjaw: "giant-hollowjaw.webp",
  ashwarden: "giant-ashwarden.webp",
};
export const ART_CUTINS: Record<string, string> = {
  aya: "cutin-aya.webp",
  tobin: "cutin-tobin.webp",
  vera: "cutin-vera.webp",
  pip: "cutin-pip.webp",
};

/** A sword-slash picture (light on black) screened over the page on a hit. */
export const ART_LAYERS: { slash?: string } = { slash: "layer-slash.webp" };
/** Backdrops that get distant cannon flashes and a pulsing ember glow. */
export const BATTLE_SCENES: SceneId[] = ["arena", "lair"];
/** Extra battle backdrops; the Tests screen rotates through them by day. */
export const ARENA_ROTATION = ["bg-clash.webp", "bg-arena.webp", "bg-battle.webp"];

export const artUrl = (file: string) => `/art/${file}`;

export function expressionFor(mood: Mood): Expression {
  if (mood === "fight" || mood === "hurt") return "battle";
  if (mood === "happy" || mood === "cheer" || mood === "victory") return "smile";
  return "neutral";
}

export function portraitFor(id: string, mood: Mood): string | null {
  const set = ART_PORTRAITS[id];
  if (!set) return null;
  const f = set[expressionFor(mood)] ?? set.neutral ?? Object.values(set)[0];
  return f ? artUrl(f) : null;
}
