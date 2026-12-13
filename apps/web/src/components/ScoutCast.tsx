/**
 * The Scout Regiment cast: original characters drawn here in SVG for the
 * Scout world, in a sharper anime style (thick ink outlines, hatched
 * shading, almond eyes). Their gear is our own design: a hooded field cloak
 * with the regiment's star-and-blades emblem, a chest harness and a
 * wrist-mounted grapple launcher. Bosses are stone-masked giants.
 *
 * All parts that move carry classes animated in index.css (blink, breathe,
 * cloak sway, hair flutter); effects Off and reduced motion keep them still.
 */
import type { ReactNode } from "react";
import type { Mood } from "./face";

const INK = "#141210";
const SKIN = "#f1d3b8";
const SKIN_SH = "#d9ae8f";

/** Hatching used for shadows inside one character (ids are unique per use). */
function Hatch({ id }: { id: string }) {
  return (
    <defs>
      <pattern
        id={id}
        width="5"
        height="5"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(40)"
      >
        <line x1="0" y1="0" x2="0" y2="5" stroke={INK} strokeWidth="1.3" />
      </pattern>
    </defs>
  );
}

export function ScoutEyes({
  mood,
  cx = 64,
  cy = 62,
  dx = 13,
  iris = "#3f6b5a",
}: {
  mood: Mood;
  cx?: number;
  cy?: number;
  dx?: number;
  iris?: string;
}) {
  const sides = [cx - dx, cx + dx];
  if (mood === "happy" || mood === "cheer" || mood === "victory")
    return (
      <g stroke={INK} strokeWidth="3.4" fill="none" strokeLinecap="round">
        {sides.map((x, i) => (
          <path key={i} d={`M${x - 8} ${cy + 1} q8 -9 16 0`} />
        ))}
        {/* confident brows */}
        {sides.map((x, i) => (
          <path
            key={`b${i}`}
            d={i ? `M${x - 8} ${cy - 11} l16 -2` : `M${x - 8} ${cy - 13} l16 2`}
            strokeWidth="2.6"
          />
        ))}
      </g>
    );
  if (mood === "hurt")
    return (
      <g stroke={INK} strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={`M${sides[0]! - 7} ${cy - 5} l11 5 l-11 5`} />
        <path d={`M${sides[1]! + 7} ${cy - 5} l-11 5 l11 5`} />
        <path
          d={`M${sides[0]! - 8} ${cy - 13} l14 4 M${sides[1]! + 8} ${cy - 13} l-14 4`}
          strokeWidth="2.6"
        />
      </g>
    );
  if (mood === "sleepy")
    return (
      <g stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none">
        {sides.map((x, i) => (
          <path key={i} d={`M${x - 8} ${cy} q8 4 16 0`} />
        ))}
      </g>
    );
  const fight = mood === "fight";
  const sad = mood === "sad";
  const h = fight ? 4.2 : sad ? 5.4 : 6.2;
  return (
    <g>
      <g className="sc-blink">
        {sides.map((x, i) => (
          <g key={i}>
            <path
              d={`M${x - 9} ${cy} q9 ${-h * 1.4} 18 0 q-9 ${h} -18 0z`}
              fill="#fff"
              stroke={INK}
              strokeWidth="1.6"
            />
            <circle cx={x + (i ? -1 : 1)} cy={cy - 0.5} r={fight ? 3.6 : 4.6} fill={iris} />
            <circle cx={x + (i ? -1 : 1)} cy={cy - 0.5} r={fight ? 1.6 : 2.1} fill={INK} />
            <circle cx={x + (i ? 0.6 : 2.6)} cy={cy - 2.6} r="1.3" fill="#fff" />
            {/* heavy upper lash */}
            <path
              d={`M${x - 10} ${cy + 0.5} q10 ${-h * 1.7} 20 -1`}
              stroke={INK}
              strokeWidth="3.4"
              fill="none"
              strokeLinecap="round"
            />
          </g>
        ))}
      </g>
      <g stroke={INK} strokeWidth="2.8" strokeLinecap="round">
        {fight ? (
          <path d={`M${sides[0]! - 10} ${cy - 13} l17 6 M${sides[1]! + 10} ${cy - 13} l-17 6`} />
        ) : sad ? (
          <path d={`M${sides[0]! - 9} ${cy - 9} l15 -5 M${sides[1]! + 9} ${cy - 9} l-15 -5`} />
        ) : (
          <path
            d={`M${sides[0]! - 9} ${cy - 12} q8 -4 16 0 M${sides[1]! - 7} ${cy - 12} q8 -4 16 0`}
            fill="none"
          />
        )}
      </g>
      {sad && (
        <path
          d={`M${sides[1]! + 6} ${cy + 6} q3 6 0 9 q-3 -3 0 -9z`}
          fill="#8ab6d6"
          stroke={INK}
          strokeWidth="1"
        />
      )}
    </g>
  );
}

export function ScoutMouth({ mood, cx = 64, cy = 82 }: { mood: Mood; cx?: number; cy?: number }) {
  if (mood === "cheer" || mood === "victory")
    return (
      <g>
        <path
          d={`M${cx - 8} ${cy - 2} L${cx + 8} ${cy - 2} L${cx + 4} ${cy + 7} L${cx - 4} ${cy + 7}Z`}
          fill="#7a2a22"
          stroke={INK}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d={`M${cx - 7} ${cy} H${cx + 7}`} stroke="#fff" strokeWidth="2" />
      </g>
    );
  if (mood === "fight" || mood === "hurt")
    return (
      <g>
        <rect
          x={cx - 7}
          y={cy - 2}
          width="14"
          height="6"
          rx="1"
          fill="#fff"
          stroke={INK}
          strokeWidth="2"
        />
        <path
          d={`M${cx - 2} ${cy - 2} v6 M${cx + 3} ${cy - 2} v6`}
          stroke={INK}
          strokeWidth="1.2"
        />
      </g>
    );
  if (mood === "sad")
    return (
      <path
        d={`M${cx - 5} ${cy + 2} q5 -4 10 0`}
        stroke={INK}
        strokeWidth="2.4"
        fill="none"
        strokeLinecap="round"
      />
    );
  if (mood === "happy")
    return (
      <path
        d={`M${cx - 6} ${cy} q7 5 12 -1`}
        stroke={INK}
        strokeWidth="2.4"
        fill="none"
        strokeLinecap="round"
      />
    );
  if (mood === "sleepy")
    return (
      <ellipse cx={cx} cy={cy + 1} rx="2.4" ry="2" fill="#7a2a22" stroke={INK} strokeWidth="1.2" />
    );
  return <path d={`M${cx - 5} ${cy} h10`} stroke={INK} strokeWidth="2.4" strokeLinecap="round" />;
}

/** The small regiment patch: a shield with a four-point star and crossed blades. */
function Patch({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path
        d="M0 -9 L8 -5 V3 C8 7 4 9 0 10 C-4 9 -8 7 -8 3 V-5Z"
        fill="#3f5a2e"
        stroke={INK}
        strokeWidth="1.6"
      />
      <path d="M-4 5 L4 -5 M4 5 L-4 -5" stroke="#e9e4d4" strokeWidth="1.6" />
      <path
        d="M0 -6 L1.5 -1.5 L6 0 L1.5 1.5 L0 6 L-1.5 1.5 L-6 0 L-1.5 -1.5Z"
        fill="#f2d48a"
        stroke={INK}
        strokeWidth="0.8"
      />
    </g>
  );
}

/** Shoulders in the field cloak with harness straps and the patch. */
function Cloak({
  coat,
  hatch,
  collar = "#e9e4d4",
}: {
  coat: string;
  hatch: string;
  collar?: string;
}) {
  return (
    <g>
      <g className="sc-cloak">
        <path
          d="M14 128 C16 104 30 92 48 90 L80 90 C98 92 112 104 114 128Z"
          fill={coat}
          stroke={INK}
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
        <path d="M14 128 C16 110 24 100 34 95 L40 128Z" fill={`url(#${hatch})`} opacity="0.5" />
      </g>
      {/* shirt collar and harness */}
      <path
        d="M50 90 L64 106 L78 90"
        fill={collar}
        stroke={INK}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path d="M40 96 L58 128 M88 96 L70 128" stroke="#5b4636" strokeWidth="5" />
      <path d="M40 96 L58 128 M88 96 L70 128" stroke={INK} strokeWidth="1.2" opacity="0.6" />
      <rect
        x="57"
        y="114"
        width="14"
        height="9"
        rx="2"
        fill="#b9a27a"
        stroke={INK}
        strokeWidth="2"
      />
      <Patch x={96} y={108} s={1.15} />
    </g>
  );
}

function Neck({ hatch }: { hatch: string }) {
  return (
    <g>
      <path d="M54 80 L54 94 Q64 100 74 94 L74 80Z" fill={SKIN} stroke={INK} strokeWidth="2.6" />
      <path d="M54 86 Q64 92 74 86 V80 H54Z" fill={`url(#${hatch})`} opacity="0.45" />
    </g>
  );
}

function Face({ hatch, jaw = 0 }: { hatch: string; jaw?: number }) {
  return (
    <g>
      <path
        d={`M38 56 C38 36 50 28 64 28 C78 28 90 36 90 56 C90 ${72 + jaw} ${80 + jaw / 2} ${86 + jaw} 64 ${90 + jaw} C${48 - jaw / 2} ${86 + jaw} 38 ${72 + jaw} 38 56Z`}
        fill={SKIN}
        stroke={INK}
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      {/* cheek shadow, nose */}
      <path
        d={`M40 64 C42 76 50 ${84 + jaw} 58 ${88 + jaw} C50 82 44 74 40 64Z`}
        fill={`url(#${hatch})`}
        opacity="0.4"
      />
      <path
        d="M65 68 l-3 7 h4"
        stroke={SKIN_SH}
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
    </g>
  );
}

/** Aya: squad leader. Short black hair, steady green eyes. */
function Aya({ mood }: { mood: Mood }) {
  const h = "sc-h-aya";
  return (
    <>
      <Hatch id={h} />
      <path
        d="M30 52 C28 26 46 14 66 14 C88 14 102 30 98 56 L94 76 L88 56 L40 56 L34 78Z"
        fill="#1d1f24"
        stroke={INK}
        strokeWidth="3"
      />
      <Cloak coat="#4f6b3a" hatch={h} />
      <Neck hatch={h} />
      <Face hatch={h} />
      <ScoutEyes mood={mood} iris="#3f7a5f" />
      <ScoutMouth mood={mood} />
      {/* side-swept fringe, moves in the wind */}
      <g className="sc-hair">
        <path
          d="M36 50 C38 30 52 22 70 24 C84 26 92 36 92 50 C84 40 74 36 66 40 L58 52 L54 42 L46 54 L44 44Z"
          fill="#26292f"
          stroke={INK}
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M58 30 q12 -2 22 6"
          stroke="#4a4f5a"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
        />
      </g>
    </>
  );
}

/** Tobin: engineer cadet. Rust-red mop, goggles up on the forehead. */
function Tobin({ mood }: { mood: Mood }) {
  const h = "sc-h-tobin";
  return (
    <>
      <Hatch id={h} />
      <Cloak coat="#5d6a4a" hatch={h} collar="#d9cfb8" />
      <Neck hatch={h} />
      <Face hatch={h} />
      <ScoutEyes mood={mood} iris="#8a5a2b" />
      <ScoutMouth mood={mood} />
      {/* freckles */}
      {[
        [48, 74],
        [52, 77],
        [78, 74],
        [82, 77],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="1.1" fill="#a86b4a" />
      ))}
      <g className="sc-hair">
        <path
          d="M34 54 L30 36 L40 40 L40 24 L52 32 L60 16 L68 30 L80 18 L84 34 L98 30 L94 46 L100 54 L86 48 L72 50 L58 46 L46 52Z"
          fill="#a4442a"
          stroke={INK}
          strokeWidth="3"
          strokeLinejoin="round"
        />
      </g>
      {/* goggles */}
      <path d="M36 44 Q64 34 92 44" stroke="#5b4636" strokeWidth="5" fill="none" />
      {[52, 76].map((x) => (
        <g key={x}>
          <circle cx={x} cy="40" r="8" fill="#9fc0c8" stroke={INK} strokeWidth="3" />
          <path d={`M${x - 4} 37 l4 -2`} stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        </g>
      ))}
    </>
  );
}

/** Captain Vera: veteran mentor. Silver hair tied back, scar over one brow. */
function Vera({ mood }: { mood: Mood }) {
  const h = "sc-h-vera";
  return (
    <>
      <Hatch id={h} />
      <g className="sc-hair">
        <path
          d="M86 40 C104 44 108 62 100 80 C98 66 94 56 86 52Z"
          fill="#c9ccd1"
          stroke={INK}
          strokeWidth="3"
        />
      </g>
      <Cloak coat="#3f5566" hatch={h} collar="#e9e4d4" />
      {/* captain's shoulder cord */}
      <path d="M86 96 q6 10 0 18 q-6 -4 -2 -14" stroke="#e2b04a" strokeWidth="3" fill="none" />
      <Neck hatch={h} />
      <Face hatch={h} jaw={-2} />
      <ScoutEyes mood={mood} iris="#4a6a8a" />
      <ScoutMouth mood={mood} />
      <path d="M44 46 l6 20" stroke="#b5544a" strokeWidth="2.4" strokeLinecap="round" />
      <path
        d="M36 54 C34 30 50 22 66 22 C82 22 94 32 92 52 C84 38 72 34 60 36 C50 38 42 44 36 54Z"
        fill="#d7dade"
        stroke={INK}
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M48 32 q14 -6 30 0" stroke="#9ea3aa" strokeWidth="2.5" fill="none" />
    </>
  );
}

/** Pip: the regiment's messenger falcon. */
function Pip({ mood }: { mood: Mood }) {
  const shut = mood === "happy" || mood === "cheer" || mood === "victory";
  return (
    <>
      <g className="sc-wing">
        <path
          d="M30 70 C10 60 6 88 18 104 C28 100 36 92 42 84Z"
          fill="#7a5a40"
          stroke={INK}
          strokeWidth="3"
        />
        <path
          d="M98 70 C118 60 122 88 110 104 C100 100 92 92 86 84Z"
          fill="#7a5a40"
          stroke={INK}
          strokeWidth="3"
        />
      </g>
      <path
        d="M36 70 C36 40 52 26 64 26 C76 26 92 40 92 70 C92 100 80 116 64 116 C48 116 36 100 36 70Z"
        fill="#9a7452"
        stroke={INK}
        strokeWidth="3.2"
      />
      <path
        d="M48 80 C50 104 58 110 64 110 C70 110 78 104 80 80 C74 88 54 88 48 80Z"
        fill="#efe3c8"
        stroke={INK}
        strokeWidth="2.4"
      />
      {[56, 64, 72].map((x) => (
        <path
          key={x}
          d={`M${x - 3} 92 l3 4 l3 -4`}
          stroke="#7a5a40"
          strokeWidth="1.8"
          fill="none"
        />
      ))}
      {[50, 78].map((x) => (
        <g key={x}>
          {shut ? (
            <path
              d={`M${x - 7} 58 q7 -7 14 0`}
              stroke={INK}
              strokeWidth="3.2"
              fill="none"
              strokeLinecap="round"
            />
          ) : (
            <g className="sc-blink">
              <circle cx={x} cy="58" r="7.5" fill="#f2b632" stroke={INK} strokeWidth="2.4" />
              <circle cx={x} cy="58" r="3.4" fill={INK} />
              <circle cx={x + 1.6} cy="56" r="1.2" fill="#fff" />
            </g>
          )}
        </g>
      ))}
      <path
        d="M58 66 L70 66 L64 80Z"
        fill="#f2b632"
        stroke={INK}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* tiny regiment scarf */}
      <path
        d="M46 88 Q64 96 82 88 L84 94 Q64 102 44 94Z"
        fill="#4f6b3a"
        stroke={INK}
        strokeWidth="2"
      />
    </>
  );
}

export const SCOUT_CAST = {
  aya: {
    name: "Aya",
    role: "Squad leader",
    bio: "Steady under pressure. Plans the climb, then makes it.",
  },
  tobin: {
    name: "Tobin",
    role: "Engineer cadet",
    bio: "Tinkers with grapple rigs. Loves a tidy formula.",
  },
  vera: {
    name: "Captain Vera",
    role: "Mentor",
    bio: "Has seen every trick a question can play. Never scolds.",
  },
  pip: {
    name: "Pip",
    role: "Messenger falcon",
    bio: "Carries your streaks home. Screeches at lucky guesses.",
  },
} as const;
export type ScoutId = keyof typeof SCOUT_CAST;

export function scoutArt(id: ScoutId, mood: Mood): ReactNode {
  if (id === "aya") return <Aya mood={mood} />;
  if (id === "tobin") return <Tobin mood={mood} />;
  if (id === "vera") return <Vera mood={mood} />;
  return <Pip mood={mood} />;
}

/* ------------------------------------------------------------------ */
/* Giants (bosses for the Scout world). Original stone-masked designs. */
/* ------------------------------------------------------------------ */

export const GIANTS = {
  grimhorn: {
    name: "Grimhorn the Colossus",
    line: "The wall cracks. Your formulas won't hold me.",
  },
  hollowjaw: { name: "Hollowjaw", line: "Heh. Every wrong option is a door for me." },
  ashwarden: { name: "Ashwarden", line: "I burn through careless working. Show every step." },
} as const;
export type GiantId = keyof typeof GIANTS;

type GiantMood = "idle" | "hurt" | "attack" | "defeated" | "laugh";

export function giantArt(id: GiantId, mood: GiantMood): ReactNode {
  const h = `sc-g-${id}`;
  const skin = id === "ashwarden" ? "#4a2a22" : id === "hollowjaw" ? "#7c6a5a" : "#8a6656";
  const mask = id === "ashwarden" ? "#2d2522" : "#dcd1b6";
  const glow = mood === "defeated" ? "#5a5550" : id === "hollowjaw" ? "#9ff0ff" : "#ff8a2a";
  const eyes =
    mood === "defeated" ? (
      <path
        d="M40 60 l12 10 M52 60 l-12 10 M76 60 l12 10 M88 60 l-12 10"
        stroke={INK}
        strokeWidth="3.4"
        strokeLinecap="round"
      />
    ) : mood === "hurt" ? (
      <path
        d="M38 60 l12 6 l-12 6 M90 60 l-12 6 l12 6"
        stroke={glow}
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
    ) : (
      <g className="sc-eye-glow">
        <path d="M36 60 L56 62 L52 70 L38 68Z" fill={INK} />
        <path d="M92 60 L72 62 L76 70 L90 68Z" fill={INK} />
        <ellipse cx="47" cy="65" rx="5" ry="3" fill={glow} />
        <ellipse cx="81" cy="65" rx="5" ry="3" fill={glow} />
      </g>
    );
  const open = mood === "attack" || mood === "laugh";
  return (
    <>
      <Hatch id={h} />
      {/* shoulders */}
      <path
        d="M4 128 C6 102 26 90 44 88 L84 88 C102 90 122 102 124 128Z"
        fill={skin}
        stroke={INK}
        strokeWidth="4"
      />
      <path
        d="M4 128 C6 102 26 90 44 88 L84 88 C102 90 122 102 124 128Z"
        fill={`url(#${h})`}
        opacity="0.35"
      />
      {id === "grimhorn" && (
        <g fill="#614d43" stroke={INK} strokeWidth="3.4">
          <path d="M34 34 C14 28 8 10 16 -2 C20 12 30 20 42 24Z" />
          <path d="M94 34 C114 28 120 10 112 -2 C108 12 98 20 86 24Z" />
        </g>
      )}
      {id === "ashwarden" && (
        <g stroke="#ff8a2a" strokeWidth="2.4" fill="none" className="sc-eye-glow">
          <path d="M20 112 l10 -8 l-2 -10 M100 104 l8 8 l10 -2 M60 120 l4 -10 l8 -4" />
        </g>
      )}
      {/* head */}
      <path
        d="M30 60 C30 30 46 20 64 20 C82 20 98 30 98 60 C98 82 84 96 64 98 C44 96 30 82 30 60Z"
        fill={skin}
        stroke={INK}
        strokeWidth="4"
      />
      {/* stone mask */}
      <path
        d="M34 52 C38 38 90 38 94 52 L90 80 C80 90 48 90 38 80Z"
        fill={mask}
        stroke={INK}
        strokeWidth="3.4"
      />
      <path
        d="M34 52 C38 38 90 38 94 52 L90 80 C80 90 48 90 38 80Z"
        fill={`url(#${h})`}
        opacity="0.18"
      />
      <path d="M66 42 L60 56 L68 66 L62 84" stroke={INK} strokeWidth="2.6" fill="none" />
      {eyes}
      {/* jaw */}
      {id === "hollowjaw" || open ? (
        <g>
          <path
            d="M42 82 Q64 104 86 82 L82 92 Q64 110 46 92Z"
            fill="#2a1a16"
            stroke={INK}
            strokeWidth="3"
          />
          {[48, 56, 64, 72, 80].map((x) => (
            <path key={x} d={`M${x} 86 l3 6 l3 -6`} fill="#efe3c8" stroke={INK} strokeWidth="1.2" />
          ))}
        </g>
      ) : (
        <path d="M48 86 H80 M52 92 H76" stroke={INK} strokeWidth="3" />
      )}
    </>
  );
}
