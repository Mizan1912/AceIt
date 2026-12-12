import { useEffect, useState } from "react";
import { Blush, Extras, Eyes, Mouth, type Mood } from "./face";

/** Mira's looks; all but the cadet are earned through achievements (GAME-08). */
export const OUTFITS = {
  cadet: {
    label: "Cadet",
    hair: "#7b5cd6",
    fringe: "#8d6ee6",
    coat: "#1f3a6d",
    cap: "#ffffff",
    badge: "#c2306f",
  },
  sakura: {
    label: "Sakura",
    hair: "#e26a9a",
    fringe: "#f08bb4",
    coat: "#1f3a6d",
    cap: "#ffffff",
    badge: "#c2306f",
  },
  navy: {
    label: "Deck officer",
    hair: "#3b2a1f",
    fringe: "#5a4030",
    coat: "#0f2347",
    cap: "#ffffff",
    badge: "#d4a017",
  },
  gold: {
    label: "Gold braid",
    hair: "#7b5cd6",
    fringe: "#8d6ee6",
    coat: "#1f3a6d",
    cap: "#fff7d6",
    badge: "#d4a017",
  },
  night: {
    label: "Night watch",
    hair: "#2c2c54",
    fringe: "#40407a",
    coat: "#111133",
    cap: "#d6d6ff",
    badge: "#7b8cff",
  },
  captain: {
    label: "Captain",
    hair: "#cfcfcf",
    fringe: "#e5e5e5",
    coat: "#0b1a33",
    cap: "#0b1a33",
    badge: "#d4a017",
  },
} as const;
export type OutfitId = keyof typeof OUTFITS;
const OUTFIT_KEY = "studyos.outfit";
export const getOutfit = (): OutfitId => {
  const v = localStorage.getItem(OUTFIT_KEY) as OutfitId | null;
  return v && v in OUTFITS ? v : "cadet";
};
export function setOutfit(id: OutfitId) {
  localStorage.setItem(OUTFIT_KEY, id);
  window.dispatchEvent(new Event("studyos-outfit"));
}

/**
 * Mira, StudyOS's study companion: an original chibi sailing cadet drawn here in
 * SVG (no outside artwork). Her face follows your real progress.
 */
export function Mira({ mood, size = 128, still }: { mood: Mood; size?: number; still?: boolean }) {
  const [outfitId, setOutfitId] = useState<OutfitId>(getOutfit);
  useEffect(() => {
    const f = () => setOutfitId(getOutfit());
    window.addEventListener("studyos-outfit", f);
    return () => window.removeEventListener("studyos-outfit", f);
  }, []);
  const o = OUTFITS[outfitId];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      role="img"
      aria-label={`Mira, your study companion, looking ${mood}`}
      className={still ? "shrink-0" : "companion-bob shrink-0"}
    >
      {/* hair back */}
      <path
        d="M22 70 q-4 -44 42 -46 q46 2 42 46 q2 22 -8 34 l-68 0 q-10 -12 -8 -34z"
        fill={o.hair}
      />
      {/* collar */}
      <path d="M38 104 q26 16 52 0 l6 24 h-64z" fill={o.coat} />
      <path d="M52 106 l12 12 l12 -12" fill="#fff" />
      <path d="M60 112 l4 8 l4 -8z" fill="#c2306f" />
      {/* face */}
      <ellipse cx="64" cy="70" rx="34" ry="32" fill="#ffe6d8" />
      {/* fringe */}
      <path
        d="M30 62 q4 -26 34 -28 q30 2 34 28 q-10 -12 -20 -12 q-6 8 -14 6 q-8 6 -16 0 q-10 0 -18 6z"
        fill={o.fringe}
      />
      {/* cap */}
      <path
        d="M28 44 q36 -22 72 0 l-4 8 q-32 -12 -64 0z"
        fill={o.cap}
        stroke={o.coat}
        strokeWidth="2"
      />
      <rect x="30" y="46" width="68" height="7" rx="3" fill={o.coat} />
      {/* anchor badge */}
      <g
        transform="translate(64 34)"
        stroke={o.badge}
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      >
        <circle cx="0" cy="-4" r="2" />
        <path d="M0 -2 v9 M-5 3 q5 6 10 0 M-3 1 h6" />
      </g>
      <Eyes mood={mood} />
      <Blush />
      <Mouth mood={mood} />
      <Extras mood={mood} />
    </svg>
  );
}
