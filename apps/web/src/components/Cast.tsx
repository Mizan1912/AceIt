import type { ReactNode } from "react";
import { Mira } from "./Mira";
import { Blush, Extras, Eyes, Mouth, type Mood } from "./face";
import { GIANTS, SCOUT_CAST, giantArt, scoutArt, type GiantId, type ScoutId } from "./ScoutCast";
import { getWorld } from "../lib/appearance";
import { ART_GIANTS, artUrl, portraitFor } from "../lib/art";

/**
 * StudyOS's original cast, drawn here in SVG (no outside artwork):
 * study partners you can pick in Setup, and cute bosses for boss tests and mocks.
 */
export const CAST = {
  ...SCOUT_CAST,
  mira: {
    name: "Mira",
    role: "Study buddy",
    bio: "A cheerful sailing cadet. Counts every right answer with you.",
  },
  hoshi: {
    name: "Captain Hoshi",
    role: "Mentor",
    bio: "Calm old captain. Explains, never scolds.",
  },
  kai: {
    name: "Kai",
    role: "Rival",
    bio: "Loud, competitive, secretly kind. Wants to beat your score.",
  },
  nori: { name: "Nori", role: "Ship cat", bio: "The ship's cat. Naps a lot, purrs at streaks." },
  sena: { name: "Sena", role: "Star mage", bio: "Casts formula spells. Loves a clean derivation." },
  ren: {
    name: "Ren",
    role: "Shadow scout",
    bio: "Quiet and quick. Finds the trap in every option.",
  },
} as const;
export type CastId = keyof typeof CAST;
export const isCastId = (v: string): v is CastId => v in CAST;

export const BOSSES = {
  ...GIANTS,
  inko: { name: "Inko the Ink Kraken", line: "Blub! My ink will smudge your answers!" },
  fogmo: { name: "Fogmo the Fog Slime", line: "Poof! Can you see the answer through my fog?" },
  rustle: { name: "Rustle the Rust Crab", line: "Click-clack! These formulas are mine!" },
} as const;
export type BossId = keyof typeof BOSSES;
/** The same chapter always meets the same boss. */
export function bossFor(key: string): BossId {
  // Giants in the Scout world, the cute sea bosses elsewhere.
  const ids = (
    getWorld() === "scout" ? Object.keys(GIANTS) : ["inko", "fogmo", "rustle"]
  ) as BossId[];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ids[h % ids.length]!;
}

/** How the character moves: CSS classes in index.css (still when effects are off or reduced). */
export type Pose = "idle" | "jump" | "shake" | "lunge" | "slump" | "none";

function Frame({
  size,
  label,
  pose,
  flip,
  children,
}: {
  size: number;
  label: string;
  pose: Pose;
  flip?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`cast-pose cast-${pose} inline-block shrink-0`}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 128 128"
        role="img"
        aria-label={label}
        style={flip ? { transform: "scaleX(-1)" } : undefined}
      >
        {children}
      </svg>
    </span>
  );
}

/** An illustrated portrait from the art pack, framed like a manga panel. */
function ArtPortrait({
  src,
  size,
  pose,
  label,
  flip,
  tone,
}: {
  src: string;
  size: number;
  pose: Pose;
  label: string;
  flip?: boolean;
  tone?: string;
}) {
  return (
    <span
      className={`cast-pose cast-${pose} art-portrait inline-block shrink-0`}
      data-tone={tone}
      style={{ width: size, height: size }}
    >
      <img
        src={src}
        alt={label}
        width={size}
        height={size}
        decoding="async"
        loading="lazy"
        style={flip ? { transform: "scaleX(-1)" } : undefined}
      />
    </span>
  );
}

const SKIN = "#ffe6d8";

function Hoshi({ mood }: { mood: Mood }) {
  return (
    <>
      <path d="M26 74 q-2 -40 38 -42 q40 2 38 42 q0 18 -6 28 h-64 q-6 -10 -6 -28z" fill="#d9dde6" />
      <path d="M36 104 q28 16 56 0 l6 24 h-68z" fill="#14264d" />
      <path d="M54 106 l10 10 l10 -10" fill="#f2c14e" />
      <ellipse cx="64" cy="72" rx="33" ry="31" fill={SKIN} />
      <path d="M32 64 q6 -22 32 -22 q26 0 32 22 q-14 -10 -32 -8 q-18 -2 -32 8z" fill="#eef0f5" />
      {/* captain's hat */}
      <path d="M24 46 q40 -30 80 0 l-6 10 q-34 -12 -68 0z" fill="#14264d" />
      <rect x="28" y="50" width="72" height="8" rx="4" fill="#0b1836" />
      <path d="M40 58 q24 10 48 0 l-4 6 q-20 6 -40 0z" fill="#f2c14e" />
      <circle cx="64" cy="40" r="5" fill="#f2c14e" />
      {/* round glasses */}
      <g stroke="#6b5a3a" strokeWidth="2" fill="none">
        <circle cx="50" cy="68" r="10" />
        <circle cx="78" cy="68" r="10" />
        <path d="M60 68 h8" />
      </g>
      <Eyes mood={mood} cy={68} />
      {/* moustache */}
      <path d="M52 82 q12 -8 24 0 q-6 6 -12 2 q-6 4 -12 -2z" fill="#eef0f5" />
      <Mouth mood={mood} cy={88} />
      <Blush cy={80} dx={25} />
      <Extras mood={mood} />
    </>
  );
}

function Kai({ mood }: { mood: Mood }) {
  return (
    <>
      {/* spiky hair */}
      <path
        d="M24 72 l-6 -26 l18 8 l-2 -24 l18 14 l10 -22 l8 22 l18 -14 l-2 24 l18 -8 l-6 26z"
        fill="#ff8a3d"
      />
      <path d="M36 104 q28 16 56 0 l6 24 h-68z" fill="#2b2f45" />
      <path d="M58 106 h12 v18 h-12z" fill="#ff5d5d" />
      <ellipse cx="64" cy="72" rx="33" ry="31" fill={SKIN} />
      <path
        d="M32 62 l10 -14 l6 10 l8 -14 l8 12 l8 -12 l6 12 l8 -8 l6 14 q-30 -10 -60 0z"
        fill="#ff9d57"
      />
      {/* headband */}
      <rect x="30" y="50" width="68" height="9" rx="4" fill="#e23b3b" />
      <path d="M98 54 l14 -6 l-4 10 l8 4 l-16 0z" fill="#e23b3b" />
      <Eyes mood={mood} />
      <path d="M78 86 l6 -3" stroke="#d9a58c" strokeWidth="2" strokeLinecap="round" />
      <Mouth mood={mood === "happy" ? "cheer" : mood} />
      <Blush />
      <Extras mood={mood} />
    </>
  );
}

function Nori({ mood }: { mood: Mood }) {
  return (
    <>
      {/* tail */}
      <path
        d="M96 112 q26 -6 18 -34"
        stroke="#f3a25b"
        strokeWidth="9"
        fill="none"
        strokeLinecap="round"
        className="cast-tail"
      />
      {/* body */}
      <ellipse cx="64" cy="108" rx="34" ry="18" fill="#fff8f0" />
      {/* ears */}
      <path d="M28 52 l4 -30 l22 20z" fill="#f3a25b" />
      <path d="M100 52 l-4 -30 l-22 20z" fill="#fff8f0" />
      <path d="M33 46 l2 -16 l12 11z" fill="#ffc2d1" />
      <path d="M95 46 l-2 -16 l-12 11z" fill="#ffc2d1" />
      {/* head */}
      <ellipse cx="64" cy="70" rx="38" ry="32" fill="#fff8f0" />
      <path d="M30 60 q8 -26 30 -28 q-6 14 -2 30 q-14 -8 -28 -2z" fill="#f3a25b" />
      {/* sailor scarf */}
      <path d="M36 96 q28 12 56 0 l-6 12 q-22 8 -44 0z" fill="#2f6fd6" />
      <path d="M58 102 l6 12 l6 -12z" fill="#ffffff" />
      <Eyes mood={mood} cy={68} dx={15} />
      <path d="M61 76 l3 3 l3 -3z" fill="#ff8fa3" />
      <Mouth mood={mood} cy={82} cat />
      <g stroke="#c9b8a8" strokeWidth="1.5" strokeLinecap="round">
        <path d="M30 78 h-14 M30 84 l-13 4 M98 78 h14 M98 84 l13 4" />
      </g>
      <Blush cy={80} dx={24} />
      <Extras mood={mood} />
    </>
  );
}

function Sena({ mood }: { mood: Mood }) {
  return (
    <>
      <path d="M22 76 q-2 -36 42 -38 q44 2 42 38 q2 24 -6 36 h-72 q-8 -12 -6 -36z" fill="#3fb6a8" />
      <path d="M36 104 q28 16 56 0 l6 24 h-68z" fill="#4b2a8a" />
      <path d="M60 108 l4 8 l4 -8z" fill="#ffd166" />
      <ellipse cx="64" cy="72" rx="33" ry="31" fill={SKIN} />
      <path
        d="M32 64 q6 -20 32 -22 q26 2 32 22 q-10 -8 -18 -8 q-6 6 -14 4 q-8 4 -14 -2 q-10 0 -18 6z"
        fill="#52c7b8"
      />
      {/* witch-style star hat */}
      <path d="M22 50 q42 -16 84 0 q-6 8 -42 8 q-36 0 -42 -8z" fill="#4b2a8a" />
      <path d="M40 46 l30 -40 q4 18 20 38z" fill="#5d36a8" />
      <path d="M70 6 l3 6 l6 1 l-5 4 l1 6 l-5 -3 l-5 3 l1 -6 l-5 -4 l6 -1z" fill="#ffd166" />
      {/* wand */}
      <path d="M104 118 l14 -34" stroke="#8d5a2b" strokeWidth="4" strokeLinecap="round" />
      <path
        d="M118 78 l2.5 5 l5.5 1 l-4 4 l1 5.5 l-5 -2.5 l-5 2.5 l1 -5.5 l-4 -4 l5.5 -1z"
        fill="#ffd166"
        className="scene-twinkle"
      />
      <Eyes mood={mood} color="#2b3a7a" />
      <Mouth mood={mood} />
      <Blush />
      <Extras mood={mood} />
    </>
  );
}

function Ren({ mood }: { mood: Mood }) {
  return (
    <>
      <path d="M24 72 q-2 -40 40 -42 q42 2 40 42 l-4 30 h-72z" fill="#2c2f48" />
      <path d="M36 104 q28 16 56 0 l6 24 h-68z" fill="#1c1e30" />
      {/* long scarf tail */}
      <path d="M90 100 q24 4 34 -10 q-10 20 -30 24z" fill="#d6304b" className="cast-tail" />
      <ellipse cx="64" cy="70" rx="33" ry="31" fill={SKIN} />
      <path
        d="M32 60 l8 -18 l10 12 l10 -16 l8 14 l10 -14 l6 16 l8 -6 l2 14 q-30 -12 -62 -2z"
        fill="#3a3e60"
      />
      {/* forehead band with a plate */}
      <rect x="30" y="50" width="68" height="9" rx="4" fill="#3a3e60" />
      <rect x="54" y="49" width="20" height="11" rx="2" fill="#c9d1e0" />
      <path d="M58 54 h12" stroke="#7a8296" strokeWidth="2" />
      {/* face mask */}
      <path d="M31 78 q33 18 66 0 v14 q-33 14 -66 0z" fill="#d6304b" />
      <Eyes mood={mood} cy={66} />
      <Extras mood={mood} />
    </>
  );
}

/** One of the study partners in a mood and pose. */
export function Character({
  id,
  mood,
  size = 128,
  pose = "idle",
  flip,
}: {
  id: CastId;
  mood: Mood;
  size?: number;
  pose?: Pose;
  flip?: boolean;
}) {
  if (id === "mira")
    return (
      <span
        className={`cast-pose cast-${pose} inline-block shrink-0`}
        style={flip ? { transform: "scaleX(-1)" } : undefined}
      >
        <Mira mood={mood} size={size} still />
      </span>
    );
  const label = `${CAST[id].name}, looking ${mood}`;
  const art = getWorld() === "scout" ? portraitFor(id, mood) : null;
  if (art) return <ArtPortrait src={art} size={size} pose={pose} label={label} flip={flip} />;
  if (id in SCOUT_CAST)
    return (
      <Frame size={size} label={label} pose={pose} flip={flip}>
        <g className="sc-figure">{scoutArt(id as ScoutId, mood)}</g>
      </Frame>
    );
  return (
    <Frame size={size} label={label} pose={pose} flip={flip}>
      {id === "hoshi" ? (
        <Hoshi mood={mood} />
      ) : id === "kai" ? (
        <Kai mood={mood} />
      ) : id === "sena" ? (
        <Sena mood={mood} />
      ) : id === "ren" ? (
        <Ren mood={mood} />
      ) : (
        <Nori mood={mood} />
      )}
    </Frame>
  );
}

export type BossMood = "idle" | "hurt" | "attack" | "defeated" | "laugh";

/** A cute boss. Eyes become x x when defeated. */
export function Boss({
  id,
  mood,
  size = 128,
  pose = "idle",
}: {
  id: BossId;
  mood: BossMood;
  size?: number;
  pose?: Pose;
}) {
  const eyes =
    mood === "defeated" ? (
      <g stroke="#2a1838" strokeWidth="3" strokeLinecap="round">
        <path d="M44 58 l10 10 M54 58 l-10 10 M74 58 l10 10 M84 58 l-10 10" />
      </g>
    ) : mood === "hurt" ? (
      <Eyes mood="hurt" cy={63} />
    ) : mood === "laugh" ? (
      <Eyes mood="happy" cy={63} />
    ) : (
      <Eyes mood="fight" cy={63} color="#2a1838" />
    );
  const mouth =
    mood === "attack" || mood === "laugh" ? (
      <path d="M54 78 q10 12 20 0z" fill="#7a1f4a" />
    ) : mood === "defeated" || mood === "hurt" ? (
      <path
        d="M56 82 q8 -6 16 0"
        stroke="#7a1f4a"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
    ) : (
      <path
        d="M56 78 q8 6 16 0"
        stroke="#7a1f4a"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
    );
  const giantArt_ = getWorld() === "scout" ? ART_GIANTS[id] : undefined;
  if (giantArt_)
    return (
      <ArtPortrait
        src={artUrl(giantArt_)}
        size={size}
        pose={pose}
        label={`${BOSSES[id].name}, ${mood}`}
        tone={mood}
      />
    );
  if (id in GIANTS)
    return (
      <Frame size={size} label={`${BOSSES[id].name}, ${mood}`} pose={pose}>
        <g className="sc-figure">{giantArt(id as GiantId, mood)}</g>
      </Frame>
    );
  let body: ReactNode;
  if (id === "inko")
    body = (
      <>
        {[18, 38, 58, 78, 98].map((x, i) => (
          <path
            key={x}
            d={`M${x + 6} 92 q${i % 2 ? 8 : -8} 18 ${i % 2 ? -4 : 4} 30`}
            stroke="#9b6be0"
            strokeWidth="12"
            fill="none"
            strokeLinecap="round"
            className="cast-tentacle"
            style={{ animationDelay: `${i * 0.2}s` }}
          />
        ))}
        <ellipse cx="64" cy="62" rx="44" ry="40" fill="#b388ff" />
        <ellipse cx="50" cy="38" rx="10" ry="6" fill="#d7c2ff" />
        {[30, 98].map((x) => (
          <circle key={x} cx={x} cy={72} r="5" fill="#9b6be0" />
        ))}
      </>
    );
  else if (id === "fogmo")
    body = (
      <>
        <path d="M14 100 q-6 -30 18 -36 q0 -30 32 -32 q30 2 32 30 q26 4 20 38 z" fill="#cfd8e3" />
        <path d="M14 100 q50 14 100 0 v8 q-50 14 -100 0z" fill="#b6c2d1" />
        <circle cx="34" cy="50" r="8" fill="#e8eef5" />
      </>
    );
  else
    body = (
      <>
        {/* claws */}
        <path d="M8 46 q-6 -22 14 -26 l4 14 l-10 2 l8 10z" fill="#e0663d" className="cast-claw" />
        <path
          d="M120 46 q6 -22 -14 -26 l-4 14 l10 2 l-8 10z"
          fill="#e0663d"
          className="cast-claw"
        />
        <path
          d="M22 54 l12 18 M106 54 l-12 18"
          stroke="#c4502c"
          strokeWidth="6"
          strokeLinecap="round"
        />
        {[30, 44, 84, 98].map((x) => (
          <path
            key={x}
            d={`M${x} 98 l-6 16`}
            stroke="#c4502c"
            strokeWidth="5"
            strokeLinecap="round"
          />
        ))}
        <ellipse cx="64" cy="76" rx="42" ry="28" fill="#f27b4f" />
        <circle cx="48" cy="86" r="4" fill="#c4502c" />
        <circle cx="82" cy="90" r="3" fill="#c4502c" />
      </>
    );
  return (
    <Frame size={size} label={`${BOSSES[id].name}, ${mood}`} pose={pose}>
      {body}
      <g transform={id === "rustle" ? "translate(0 10)" : undefined}>
        {eyes}
        <Blush cy={74} dx={24} />
        {mouth}
      </g>
    </Frame>
  );
}
