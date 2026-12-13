/**
 * "Scout Regiment" world: an original dark-fantasy look drawn here in SVG.
 * Walled cities, sea cliffs, ruined keeps and huge stone-masked giants
 * ("colossi"), with thick ink outlines and hatched shading. Nothing is copied
 * or traced from any existing show.
 *
 * The viewBox is 1600 x 900 and is cropped to the middle on phones (about
 * x 590 to 1010 is visible at 375 px wide), so the key shapes sit there.
 */
import type { ReactNode } from "react";
import type { SceneId } from "./Scene";

const INK = "var(--ink)";

/** Patterns used by the scenes (hatching, cross-hatching, screentone). */
export function ScoutDefs() {
  return (
    <>
      <pattern
        id="hatch"
        width="9"
        height="9"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(38)"
      >
        <line x1="0" y1="0" x2="0" y2="9" stroke={INK} strokeWidth="2.2" />
      </pattern>
      <pattern
        id="xhatch"
        width="10"
        height="10"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(-30)"
      >
        <path d="M0 0V10M0 0H10" stroke={INK} strokeWidth="1.8" />
      </pattern>
      <pattern id="tone" width="12" height="12" patternUnits="userSpaceOnUse">
        <circle cx="6" cy="6" r="2.2" fill={INK} />
      </pattern>
      <radialGradient id="ember-glow" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="var(--glow)" stopOpacity="0.95" />
        <stop offset="1" stopColor="var(--glow)" stopOpacity="0" />
      </radialGradient>
    </>
  );
}

/** A low sun with hatched rays. */
const sun = (x: number, y: number, r: number) => (
  <g>
    <circle cx={x} cy={y} r={r * 3} fill="url(#ember-glow)" className="scene-pulse" />
    <circle cx={x} cy={y} r={r} fill="var(--sun)" stroke={INK} strokeWidth="4" />
    {Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return (
        <line
          key={i}
          x1={x + Math.cos(a) * (r + 18)}
          y1={y + Math.sin(a) * (r + 18)}
          x2={x + Math.cos(a) * (r + 60)}
          y2={y + Math.sin(a) * (r + 60)}
          stroke={INK}
          strokeWidth="3"
          opacity="0.35"
        />
      );
    })}
  </g>
);

/** A shape drawn with ink outline, then hatched for shade. */
const inked = (
  d: string,
  fill: string,
  shade: "hatch" | "xhatch" | "tone" | null = "hatch",
  w = 4,
) => (
  <g>
    <path d={d} fill={fill} stroke={INK} strokeWidth={w} strokeLinejoin="round" />
    {shade && <path d={d} fill={`url(#${shade})`} opacity="0.22" />}
  </g>
);

/** The great wall across the scene, with crenellations and two towers. */
function wall(y: number, gap?: [number, number]) {
  const merlons = [];
  for (let x = 0; x < 1600; x += 60) {
    if (gap && x + 40 > gap[0] && x < gap[1]) continue;
    merlons.push(
      <rect
        key={x}
        x={x + 8}
        y={y - 26}
        width="34"
        height="28"
        fill="var(--wall)"
        stroke={INK}
        strokeWidth="3"
      />,
    );
  }
  const body = gap
    ? `M0 ${y} H${gap[0]} L${gap[0] + 40} ${y + 120} L${gap[0] + 20} ${y + 230} L${gap[1] - 30} ${y + 240} L${gap[1] - 50} ${y + 110} L${gap[1]} ${y} H1600 V900 H0Z`
    : `M0 ${y} H1600 V900 H0Z`;
  return (
    <g>
      {merlons}
      {inked(body, "var(--wall)", "hatch", 4)}
      {/* stone courses */}
      {[50, 110, 170].map((dy) => (
        <path
          key={dy}
          d={`M0 ${y + dy} H1600`}
          stroke={INK}
          strokeWidth="2"
          opacity="0.35"
          strokeDasharray="70 14"
        />
      ))}
      {[260, 1340].map((x) => (
        <g key={x}>
          {inked(
            `M${x - 50} ${y + 10} V${y - 90} L${x} ${y - 150} L${x + 50} ${y - 90} V${y + 10}Z`,
            "var(--wall)",
            "xhatch",
            4,
          )}
          <rect
            x={x - 10}
            y={y - 80}
            width="20"
            height="34"
            rx="10"
            fill="var(--glow)"
            stroke={INK}
            strokeWidth="3"
            className="scene-blink-soft"
          />
        </g>
      ))}
    </g>
  );
}

/** Rooftops of the town inside the wall. */
function roofs(y: number) {
  const houses: [number, number, number][] = [
    [520, 120, 90],
    [610, 90, 120],
    [700, 130, 100],
    [820, 100, 140],
    [930, 120, 95],
    [1040, 90, 120],
    [1120, 130, 85],
    [420, 100, 110],
    [1210, 110, 105],
  ];
  return (
    <g>
      {houses.map(([x, w, h], i) => (
        <g key={i}>
          {inked(
            `M${x} ${y} V${y - h} L${x + w / 2} ${y - h - 60} L${x + w} ${y - h} V${y}Z`,
            i % 2 ? "var(--near)" : "var(--mid)",
            i % 3 ? "hatch" : "tone",
            3.5,
          )}
          <rect
            x={x + w / 2 - 12}
            y={y - h + 20}
            width="24"
            height="30"
            fill="var(--glow)"
            stroke={INK}
            strokeWidth="3"
            opacity="0.9"
          />
          {i % 2 === 0 && (
            <rect
              x={x + w - 34}
              y={y - h - 40}
              width="16"
              height="36"
              fill="var(--near)"
              stroke={INK}
              strokeWidth="3"
            />
          )}
        </g>
      ))}
      <rect y={y} width="1600" height={900 - y} fill="var(--near)" stroke={INK} strokeWidth="4" />
      <rect y={y} width="1600" height={900 - y} fill="url(#tone)" opacity="0.18" />
    </g>
  );
}

/**
 * An original giant: a stone mask with a crack, two swept horns, glowing ember
 * eyes and plated shoulders. `scale` 1 is about 520 units tall.
 */
export function Colossus({
  x,
  y,
  scale = 1,
  eyes = true,
}: {
  x: number;
  y: number;
  scale?: number;
  eyes?: boolean;
}) {
  return (
    // The SVG transform places it; the inner group carries the CSS animation
    // (a CSS transform would replace the placement).
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <g className="scene-breathe">
        {/* shoulders and plates */}
        {inked(
          "M-260 520 C-250 360 -170 300 -90 290 L90 290 C170 300 250 360 260 520Z",
          "var(--giant)",
          "xhatch",
          6,
        )}
        {inked("M-210 380 L-120 330 L-90 400 L-180 450Z", "var(--giant2)", "hatch", 5)}
        {inked("M210 380 L120 330 L90 400 L180 450Z", "var(--giant2)", "hatch", 5)}
        {/* neck */}
        {inked("M-60 300 L-50 230 L50 230 L60 300Z", "var(--giant)", "hatch", 5)}
        {/* horns */}
        {inked(
          "M-70 70 C-160 40 -200 -40 -170 -120 C-150 -60 -110 -10 -40 20Z",
          "var(--giant2)",
          "hatch",
          5,
        )}
        {inked(
          "M70 70 C160 40 200 -40 170 -120 C150 -60 110 -10 40 20Z",
          "var(--giant2)",
          "hatch",
          5,
        )}
        {/* head and stone mask */}
        {inked(
          "M-95 120 C-100 20 -50 -10 0 -10 C50 -10 100 20 95 120 C90 200 50 250 0 255 C-50 250 -90 200 -95 120Z",
          "var(--giant)",
          null,
          6,
        )}
        {inked(
          "M-80 90 C-70 40 70 40 80 90 L70 170 C40 200 -40 200 -70 170Z",
          "var(--mask)",
          "tone",
          5,
        )}
        <path d="M10 45 L-5 95 L20 125 L5 170" stroke={INK} strokeWidth="4" fill="none" />
        {/* eyes */}
        {[-38, 38].map((ex) => (
          <g key={ex}>
            <path
              d={`M${ex - 24} 105 L${ex + 24} 105 L${ex + 16} 122 L${ex - 16} 122Z`}
              fill={INK}
            />
            {eyes && (
              <ellipse cx={ex} cy="113" rx="11" ry="6" fill="var(--glow)" className="scene-eye" />
            )}
          </g>
        ))}
        {/* jaw plate */}
        <path d="M-40 205 H40 M-30 222 H30" stroke={INK} strokeWidth="4" />
      </g>
    </g>
  );
}

/** A scout banner: an original emblem (a compass star over two crossed blades). */
export function ScoutEmblem({ size = 60, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="-50 -50 100 100" width={size} height={size} className={className} aria-hidden>
      <path
        d="M0 -46 L40 -24 V18 C40 36 20 46 0 50 C-20 46 -40 36 -40 18 V-24Z"
        fill="var(--emblem-bg)"
        stroke="var(--ink)"
        strokeWidth="5"
      />
      <path
        d="M-24 26 L22 -26 M24 26 L-22 -26"
        stroke="var(--emblem-fg)"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M-24 26 L22 -26 M24 26 L-22 -26"
        stroke="var(--ink)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M0 -30 L7 -7 L30 0 L7 7 L0 30 L-7 7 L-30 0 L-7 -7Z"
        fill="var(--sun)"
        stroke="var(--ink)"
        strokeWidth="3.5"
      />
    </svg>
  );
}

function banner(x: number, y: number, h = 220) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <line x1="0" y1="0" x2="0" y2={h} stroke={INK} strokeWidth="7" />
      <g className="scene-flag">
        {inked(
          "M0 6 C40 0 80 16 120 8 L110 50 L120 92 C80 100 40 84 0 90Z",
          "var(--accent)",
          "hatch",
          4,
        )}
        <path
          d="M44 32 L76 66 M76 32 L44 66"
          stroke="var(--sun)"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </g>
    </g>
  );
}

function sea(y: number) {
  return (
    <g>
      <rect y={y} width="1600" height={900 - y} fill="var(--far)" stroke={INK} strokeWidth="4" />
      {[0, 1, 2, 3, 4].map((i) => (
        <path
          key={i}
          d={`M0 ${y + 30 + i * 46} Q 200 ${y + 14 + i * 46} 400 ${y + 30 + i * 46} T 800 ${y + 30 + i * 46} T 1200 ${y + 30 + i * 46} T 1600 ${y + 30 + i * 46}`}
          stroke={INK}
          strokeWidth="2.5"
          fill="none"
          opacity="0.35"
          className="scene-wave"
        />
      ))}
    </g>
  );
}

function moonAndStars() {
  return (
    <g>
      {Array.from({ length: 26 }, (_, i) => (
        <path
          key={i}
          d={`M${(i * 197) % 1600} ${(i * 89) % 380} l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 l8 -3z`}
          fill="var(--star)"
          className="scene-twinkle"
          style={{ animationDelay: `${(i % 7) * 0.6}s` }}
        />
      ))}
      <circle cx="1000" cy="170" r="70" fill="var(--sun)" stroke={INK} strokeWidth="4" />
      <circle cx="1028" cy="150" r="64" fill="var(--sky1)" />
    </g>
  );
}

function dust(y: number) {
  return (
    <g className="scene-drift">
      {[560, 700, 860, 1010].map((x, i) => (
        <path
          key={x}
          d={`M${x} ${y} c-40 -60 40 -90 70 -50 c30 -50 110 -20 90 40 c50 10 40 70 -20 70 h-130 c-60 0 -60 -60 -10 -60z`}
          fill="var(--dust)"
          stroke={INK}
          strokeWidth="3"
          opacity={0.85 - i * 0.1}
        />
      ))}
    </g>
  );
}

export const SCOUT_SCENES: Record<SceneId, { far: ReactNode; mid: ReactNode; near: ReactNode }> = {
  /* Today: the walled town at dawn, a colossus watching over the wall. */
  garden: {
    far: (
      <>
        {sun(1180, 250, 60)}
        <Colossus x={800} y={150} scale={0.7} />
      </>
    ),
    mid: wall(500),
    near: (
      <>
        {roofs(780)}
        {banner(560, 520)}
      </>
    ),
  },
  /* Practice: training cliffs over the sea. */
  deck: {
    far: (
      <>
        {sun(820, 330, 70)}
        {sea(560)}
      </>
    ),
    mid: inked(
      "M0 900 V470 C140 450 260 500 380 480 C470 470 560 520 640 560 L700 900Z",
      "var(--mid)",
      "hatch",
      5,
    ),
    near: (
      <>
        {inked(
          "M1600 900 V520 C1450 500 1300 560 1180 600 C1080 640 1000 700 960 900Z",
          "var(--near)",
          "xhatch",
          5,
        )}
        {banner(1040, 470, 260)}
      </>
    ),
  },
  /* Tests: the breach in the wall, a colossus stepping through. */
  arena: {
    far: <>{sun(400, 220, 50)}</>,
    mid: (
      <>
        <Colossus x={800} y={230} scale={0.85} />
        {wall(520, [640, 980])}
      </>
    ),
    near: dust(860),
  },
  /* Mistakes: the colossus up close under a burning sky. */
  lair: {
    far: (
      <>
        <circle cx="800" cy="300" r="260" fill="url(#ember-glow)" className="scene-pulse" />
        <circle
          cx="800"
          cy="300"
          r="150"
          fill="var(--accent2)"
          stroke={INK}
          strokeWidth="5"
          opacity="0.85"
        />
        <Colossus x={800} y={230} scale={1.1} />
      </>
    ),
    mid: <></>,
    near: (
      <>
        {inked(
          "M0 900 V760 C300 720 500 780 800 750 C1100 720 1300 780 1600 740 V900Z",
          "var(--near)",
          "xhatch",
          5,
        )}
        {dust(880)}
      </>
    ),
  },
  /* Progress: a watchtower at night. */
  stars: {
    far: moonAndStars(),
    mid: wall(640),
    near: (
      <>
        {inked(
          "M740 900 V460 L700 440 L800 360 L900 440 L860 460 V900Z",
          "var(--near)",
          "xhatch",
          5,
        )}
        <rect
          x="775"
          y="480"
          width="50"
          height="60"
          fill="var(--glow)"
          stroke={INK}
          strokeWidth="4"
          className="scene-blink-soft"
        />
        {banner(800, 250, 120)}
      </>
    ),
  },
  /* Library and papers: the ruined keep. */
  archive: {
    far: <>{sun(560, 260, 50)}</>,
    mid: (
      <>
        {inked(
          "M560 900 V420 H600 V380 H640 V420 H680 V380 H720 V420 H760 V300 L820 230 L880 300 V420 H920 V380 H960 V420 H1000 V380 H1040 V900Z",
          "var(--wall)",
          "hatch",
          5,
        )}
        <path
          d="M780 520 a40 40 0 0 1 80 0 v80 h-80z"
          fill="var(--glow)"
          stroke={INK}
          strokeWidth="4"
        />
        <path d="M940 420 L990 480 L960 520 L1000 560" stroke={INK} strokeWidth="4" fill="none" />
      </>
    ),
    near: (
      <>
        {inked("M0 900 V800 C400 770 1200 820 1600 790 V900Z", "var(--near)", "tone", 5)}
        {banner(620, 560, 220)}
      </>
    ),
  },
  /* Everything else: the lighthouse cliff. */
  harbor: {
    far: (
      <>
        {moonAndStars()}
        {sea(600)}
      </>
    ),
    mid: (
      <>
        {inked(
          "M560 900 V640 C640 600 760 590 860 620 C940 640 1000 660 1060 700 V900Z",
          "var(--mid)",
          "hatch",
          5,
        )}
        {inked("M760 620 V430 L790 400 H830 L860 430 V620Z", "var(--wall)", "xhatch", 5)}
        <rect
          x="785"
          y="410"
          width="50"
          height="36"
          fill="var(--glow)"
          stroke={INK}
          strokeWidth="4"
          className="scene-blink-soft"
        />
        <path
          d="M810 428 L560 360 L560 500Z"
          fill="var(--glow)"
          opacity="0.18"
          className="scene-beam"
        />
      </>
    ),
    near: inked(
      "M0 900 V780 C300 760 700 800 1000 790 C1250 780 1450 760 1600 770 V900Z",
      "var(--near)",
      "tone",
      5,
    ),
  },
};
