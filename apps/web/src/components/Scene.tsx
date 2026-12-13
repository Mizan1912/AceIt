import { useEffect, useState, type ReactNode } from "react";
import { effectLevel, getWorld, type Intensity, type World } from "../lib/appearance";
import { SCOUT_SCENES, ScoutDefs } from "./ScoutScenes";
import { IllustratedBackdrop, useBackgroundFor } from "./Illustrated";

/** Re-render when Setup changes the world, effects or plain mode. */
export function useFx(): { level: Intensity; world: World } {
  const read = () => ({ level: effectLevel(), world: getWorld() });
  const [fx, setFx] = useState(read);
  useEffect(() => {
    const f = () => setFx(read());
    window.addEventListener("studyos-style", f);
    window.addEventListener("studyos-plain", f);
    return () => {
      window.removeEventListener("studyos-style", f);
      window.removeEventListener("studyos-plain", f);
    };
  }, []);
  return fx;
}

export type SceneId = "garden" | "deck" | "arena" | "lair" | "stars" | "archive" | "harbor";

/** Which scene each part of the app sits in. */
export function sceneFor(path: string): SceneId {
  if (path === "/") return "garden";
  if (/^\/(mistakes)/.test(path)) return "lair";
  if (/^\/(exam|attempt)/.test(path)) return "arena";
  if (/^\/(progress|skills|history)/.test(path)) return "stars";
  if (/^\/(library|docs|papers|intel|news|content|chapter)/.test(path)) return "archive";
  if (/^\/(syllabus|topic|bank|cards|check-ai|offline)/.test(path)) return "deck";
  return "harbor";
}

const PARTICLES = 12;

/**
 * The animated anime backdrop behind every screen. Original SVG drawn here,
 * coloured by the world's palette (CSS variables). Only transforms and opacity
 * animate; "light" effects show it still, "off" hides it, and the
 * reduced-motion setting stops all movement. `calm` freezes it (mocks without
 * Battle mode, so nothing moves near the questions).
 */
export function SceneBackground({ scene, calm }: { scene: SceneId; calm?: boolean }) {
  const { level, world } = useFx();
  const set = world === "scout" ? SCOUT_SCENES : SCENES;
  const picture = useBackgroundFor(scene, level !== "off", world);
  const moving = level === "full" && !calm;
  useEffect(() => {
    if (!moving || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() =>
        document.documentElement.style.setProperty("--sy", String(Math.min(window.scrollY, 2000))),
      );
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
      document.documentElement.style.setProperty("--sy", "0");
    };
  }, [moving]);
  if (level === "off") return null;
  return (
    <div
      aria-hidden
      className={`scene ${moving ? "scene-moving" : "scene-still"}`}
      data-scene={scene}
    >
      {picture ? (
        <IllustratedBackdrop bg={picture} moving={moving} />
      ) : (
        <svg className="scene-svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
          <defs>
            <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--sky1)" />
              <stop offset="1" stopColor="var(--sky2)" />
            </linearGradient>
            <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="var(--glow)" stopOpacity="0.9" />
              <stop offset="1" stopColor="var(--glow)" stopOpacity="0" />
            </radialGradient>
            {world === "scout" && <ScoutDefs />}
          </defs>
          <rect width="1600" height="900" fill="url(#sky)" />
          <g className="layer layer-far">{set[scene].far}</g>
          <g className="layer layer-mid">{set[scene].mid}</g>
          <g className="layer layer-near">{set[scene].near}</g>
        </svg>
      )}
      {moving && (
        <div className="particles">
          {Array.from({ length: PARTICLES }, (_, i) => (
            <span
              key={i}
              className="particle"
              style={{
                left: `${(i * 83) % 100}%`,
                animationDelay: `${-(i * 1.7) % 14}s`,
                animationDuration: `${10 + ((i * 7) % 9)}s`,
                ["--drift" as string]: `${((i % 5) - 2) * 40}px`,
                ["--size" as string]: `${8 + (i % 4) * 3}px`,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const sun = (x: number, y: number, r: number) => (
  <>
    <circle cx={x} cy={y} r={r * 2.6} fill="url(#glow)" className="scene-pulse" />
    <circle cx={x} cy={y} r={r} fill="var(--sun)" />
  </>
);
const hills = (y: number, fill: string, amp = 60) => (
  <path
    d={`M0 ${y} Q 200 ${y - amp} 400 ${y} T 800 ${y} T 1200 ${y} T 1600 ${y} V900 H0Z`}
    fill={fill}
  />
);
const stars = (n: number, maxY: number) =>
  Array.from({ length: n }, (_, i) => (
    <circle
      key={i}
      cx={(i * 197) % 1600}
      cy={(i * 89) % maxY}
      r={1 + (i % 3) * 0.8}
      fill="var(--star)"
      className="scene-twinkle"
      style={{ animationDelay: `${(i % 7) * 0.6}s` }}
    />
  ));

const SCENES: Record<SceneId, { far: ReactNode; mid: ReactNode; near: ReactNode }> = {
  /* Today: a garden with a gate and a blossom tree. */
  garden: {
    far: (
      <>
        {stars(18, 380)}
        {sun(1240, 230, 70)}
        <path
          d="M0 640 L260 420 L420 560 L640 360 L900 600 L1100 450 L1380 620 L1600 500 V900H0Z"
          fill="var(--far)"
        />
      </>
    ),
    mid: (
      <>
        {hills(700, "var(--mid)")}
        <g transform="translate(980 520)" fill="var(--accent)">
          <rect x="0" y="40" width="22" height="170" rx="4" />
          <rect x="170" y="40" width="22" height="170" rx="4" />
          <rect x="-30" y="20" width="252" height="22" rx="10" />
          <rect x="-12" y="58" width="216" height="14" rx="6" />
        </g>
      </>
    ),
    near: (
      <>
        {hills(800, "var(--near)", 40)}
        <g transform="translate(180 470)">
          <path
            d="M60 330 C 70 230 40 160 90 90"
            stroke="var(--trunk)"
            strokeWidth="26"
            fill="none"
            strokeLinecap="round"
          />
          {[
            [90, 70, 90],
            [10, 110, 70],
            [170, 120, 72],
            [70, 150, 60],
            [140, 40, 58],
          ].map(([x, y, r], i) => (
            <circle key={i} cx={x} cy={y} r={r} fill="var(--bloom)" opacity={0.92 - i * 0.06} />
          ))}
        </g>
      </>
    ),
  },
  /* Practice: a ship's deck at sea. */
  deck: {
    far: (
      <>
        {stars(14, 300)}
        {sun(300, 260, 60)}
        <rect y="560" width="1600" height="340" fill="var(--far)" />
        <path
          d="M0 580 Q 400 560 800 580 T 1600 580"
          stroke="var(--glow)"
          strokeWidth="3"
          fill="none"
          opacity="0.5"
          className="scene-wave"
        />
      </>
    ),
    mid: (
      <>
        <path
          d="M0 640 Q 400 610 800 640 T 1600 640 V900 H0Z"
          fill="var(--mid)"
          className="scene-wave"
        />
        <g transform="translate(1180 160)" fill="var(--accent)">
          <rect x="0" y="0" width="16" height="560" rx="6" />
          <path d="M20 40 Q 210 150 20 360 Z" opacity="0.85" />
          <path d="M-10 70 Q -170 170 -10 330 Z" opacity="0.6" />
        </g>
      </>
    ),
    near: (
      <>
        <rect y="740" width="1600" height="160" fill="var(--near)" />
        {Array.from({ length: 17 }, (_, i) => (
          <rect key={i} x={i * 100} y="700" width="14" height="60" rx="5" fill="var(--trunk)" />
        ))}
        <rect y="694" width="1600" height="14" rx="6" fill="var(--trunk)" />
      </>
    ),
  },
  /* Mocks and My exam: a battle arena with spotlights. */
  arena: {
    far: (
      <>
        {stars(20, 360)}
        <path
          d="M300 0 L520 900 L640 900 Z"
          fill="var(--glow)"
          opacity="0.18"
          className="scene-sweep"
        />
        <path
          d="M1300 0 L1080 900 L960 900 Z"
          fill="var(--glow)"
          opacity="0.18"
          className="scene-sweep scene-sweep-b"
        />
        <ellipse cx="800" cy="600" rx="900" ry="200" fill="var(--far)" />
      </>
    ),
    mid: (
      <>
        {Array.from({ length: 13 }, (_, i) => (
          <rect
            key={i}
            x={i * 130 - 20}
            y={470 - Math.abs(6 - i) * 14}
            width="90"
            height="260"
            rx="12"
            fill="var(--mid)"
          />
        ))}
        <rect y="640" width="1600" height="40" fill="var(--accent)" opacity="0.7" />
      </>
    ),
    near: (
      <>
        <ellipse cx="800" cy="900" rx="1000" ry="180" fill="var(--near)" />
        <ellipse
          cx="800"
          cy="860"
          rx="420"
          ry="60"
          fill="none"
          stroke="var(--glow)"
          strokeWidth="4"
          opacity="0.6"
          className="scene-pulse"
        />
      </>
    ),
  },
  /* Mistakes: the boss's cave, cute glowing eyes in the dark. */
  lair: {
    far: (
      <>
        <rect width="1600" height="900" fill="var(--far)" opacity="0.55" />
        {[
          [260, 300],
          [1320, 260],
          [820, 200],
        ].map(([x, y], i) => (
          <g key={i} className="scene-blink" style={{ animationDelay: `${i * 1.3}s` }}>
            <ellipse cx={x} cy={y} rx="14" ry="18" fill="var(--glow)" />
            <ellipse cx={x! + 46} cy={y} rx="14" ry="18" fill="var(--glow)" />
          </g>
        ))}
      </>
    ),
    mid: (
      <path
        d="M0 0 H1600 V160 Q 1500 280 1420 170 Q 1330 320 1220 160 Q 1100 260 980 150 Q 860 300 760 150 Q 640 260 520 160 Q 400 330 300 170 Q 180 280 80 160 L0 220Z"
        fill="var(--mid)"
      />
    ),
    near: (
      <>
        {hills(780, "var(--near)", 50)}
        {[
          [200, 770],
          [700, 800],
          [1350, 760],
        ].map(([x, y], i) => (
          <path
            key={i}
            d={`M${x} ${y} l30 -110 l30 110z`}
            fill="var(--accent)"
            opacity="0.8"
            className="scene-pulse"
          />
        ))}
      </>
    ),
  },
  /* Progress and Skill tree: a constellation sky. */
  stars: {
    far: <>{stars(60, 900)}</>,
    mid: (
      <g stroke="var(--glow)" strokeWidth="2" fill="none" opacity="0.7">
        <path d="M200 300 L380 220 L520 330 L700 260 L860 380" />
        <path d="M980 180 L1120 300 L1300 240 L1440 360" />
        <path d="M600 600 L760 520 L900 640 L1080 560" />
        {[
          [200, 300],
          [380, 220],
          [520, 330],
          [700, 260],
          [860, 380],
          [980, 180],
          [1120, 300],
          [1300, 240],
          [1440, 360],
          [600, 600],
          [760, 520],
          [900, 640],
          [1080, 560],
        ].map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={y}
            r="7"
            fill="var(--sun)"
            className="scene-twinkle"
            style={{ animationDelay: `${i * 0.3}s` }}
          />
        ))}
      </g>
    ),
    near: hills(860, "var(--near)", 30),
  },
  /* Library, papers, news: a scroll archive. */
  archive: {
    far: (
      <>
        {sun(800, 160, 50)}
        <rect y="200" width="1600" height="700" fill="var(--far)" opacity="0.6" />
      </>
    ),
    mid: (
      <>
        {Array.from({ length: 6 }, (_, s) => (
          <g key={s} transform={`translate(${s * 280 + 20} 260)`}>
            <rect width="230" height="560" rx="10" fill="var(--mid)" />
            {Array.from({ length: 5 }, (_, r) => (
              <g key={r}>
                <rect x="10" y={30 + r * 104} width="210" height="8" fill="var(--trunk)" />
                {Array.from({ length: 6 }, (_, b) => (
                  <rect
                    key={b}
                    x={16 + b * 34}
                    y={-44 + 30 + r * 104}
                    width={24}
                    height={44}
                    rx="4"
                    fill={b % 2 ? "var(--accent)" : "var(--bloom)"}
                    opacity={0.75}
                  />
                ))}
              </g>
            ))}
          </g>
        ))}
      </>
    ),
    near: <rect y="820" width="1600" height="80" fill="var(--near)" />,
  },
  /* Plan, tutor, setup: a harbor with a lighthouse. */
  harbor: {
    far: (
      <>
        {stars(30, 420)}
        {sun(420, 220, 46)}
        <rect y="600" width="1600" height="300" fill="var(--far)" />
      </>
    ),
    mid: (
      <>
        <g transform="translate(1250 300)">
          <path d="M20 0 H80 L100 330 H0Z" fill="var(--mid)" />
          <rect x="10" y="-40" width="80" height="44" rx="8" fill="var(--accent)" />
          <path
            d="M50 -20 L-700 -120 L-700 80 Z"
            fill="var(--glow)"
            opacity="0.16"
            className="scene-beam"
          />
        </g>
        {[200, 520, 860].map((x, i) => (
          <g
            key={x}
            transform={`translate(${x} 600)`}
            className="scene-bob"
            style={{ animationDelay: `${i * 0.8}s` }}
          >
            <path d="M0 0 H140 L120 34 H20Z" fill="var(--mid)" />
            <path
              d="M70 -90 V0 M70 -90 Q 120 -40 72 -6"
              stroke="var(--accent)"
              strokeWidth="5"
              fill="var(--accent)"
            />
          </g>
        ))}
      </>
    ),
    near: (
      <>
        <path
          d="M0 700 Q 400 670 800 700 T 1600 700 V900 H0Z"
          fill="var(--near)"
          className="scene-wave"
        />
        {[100, 300, 500, 700].map((x) => (
          <rect key={x} x={x} y="660" width="16" height="120" fill="var(--trunk)" />
        ))}
        <rect x="80" y="660" width="660" height="16" fill="var(--trunk)" />
      </>
    ),
  },
};
