/** Shared chibi face parts for the cast (original SVG, drawn for StudyOS). */
export type Mood = "happy" | "cheer" | "focused" | "sleepy" | "sad" | "hurt" | "fight" | "victory";

const INK = "#3b2340";
const MOUTH = "#c2306f";

/** Eyes centred at (cx ± dx, cy); dark ink by default. */
export function Eyes({
  mood,
  cx = 64,
  cy = 66,
  dx = 14,
  color = INK,
}: {
  mood: Mood;
  cx?: number;
  cy?: number;
  dx?: number;
  color?: string;
}) {
  const L = cx - dx;
  const R = cx + dx;
  if (mood === "happy" || mood === "cheer" || mood === "victory")
    return (
      <g stroke={color} strokeWidth="3" fill="none" strokeLinecap="round">
        <path d={`M${L - 6} ${cy} q6 -7 12 0`} />
        <path d={`M${R - 6} ${cy} q6 -7 12 0`} />
      </g>
    );
  if (mood === "sleepy")
    return (
      <g stroke={color} strokeWidth="3" strokeLinecap="round">
        <path d={`M${L - 6} ${cy} h12`} />
        <path d={`M${R - 6} ${cy} h12`} />
      </g>
    );
  if (mood === "hurt")
    return (
      <g stroke={color} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={`M${L - 6} ${cy - 5} l10 5 l-10 5`} />
        <path d={`M${R + 6} ${cy - 5} l-10 5 l10 5`} />
      </g>
    );
  const sad = mood === "sad";
  const fight = mood === "fight";
  return (
    <g>
      <ellipse cx={L} cy={cy} rx="6" ry={sad ? 6 : 7.5} fill={color} />
      <ellipse cx={R} cy={cy} rx="6" ry={sad ? 6 : 7.5} fill={color} />
      <circle cx={L + 2} cy={cy - 3} r="2.2" fill="#fff" />
      <circle cx={R + 2} cy={cy - 3} r="2.2" fill="#fff" />
      <circle cx={L - 2} cy={cy + 3} r="1" fill="#fff" />
      <circle cx={R - 2} cy={cy + 3} r="1" fill="#fff" />
      {(sad || fight) && (
        <g stroke={color} strokeWidth="2.5" strokeLinecap="round">
          {/* Sad brows tilt up in the middle; fighting brows tilt down. */}
          <path d={sad ? `M${L - 7} ${cy - 10} l12 -4` : `M${L - 7} ${cy - 14} l12 5`} />
          <path d={sad ? `M${R + 7} ${cy - 10} l-12 -4` : `M${R + 7} ${cy - 14} l-12 5`} />
        </g>
      )}
      {sad && <path d={`M${R + 6} ${cy + 6} q3 6 0 9 q-3 -3 0 -9z`} fill="#7cc7ff" />}
    </g>
  );
}

export function Mouth({
  mood,
  cx = 64,
  cy = 80,
  cat = false,
}: {
  mood: Mood;
  cx?: number;
  cy?: number;
  cat?: boolean;
}) {
  if (mood === "cheer" || mood === "victory")
    return <path d={`M${cx - 6} ${cy} q6 9 12 0 z`} fill={MOUTH} />;
  if (mood === "sleepy") return <circle cx={cx} cy={cy + 1} r="2.5" fill={MOUTH} />;
  if (mood === "sad" || mood === "hurt")
    return (
      <path
        d={`M${cx - 5} ${cy + 3} q5 -5 10 0`}
        stroke={MOUTH}
        strokeWidth="2.5"
        fill="none"
        strokeLinecap="round"
      />
    );
  if (mood === "fight") return <path d={`M${cx - 6} ${cy} h12 v3 h-12z`} fill={MOUTH} />;
  if (mood === "focused")
    return (
      <path d={`M${cx - 5} ${cy + 1} h10`} stroke={MOUTH} strokeWidth="2.5" strokeLinecap="round" />
    );
  if (cat)
    return (
      <path
        d={`M${cx - 7} ${cy} q3.5 4 7 0 q3.5 4 7 0`}
        stroke={MOUTH}
        strokeWidth="2.2"
        fill="none"
        strokeLinecap="round"
      />
    );
  return (
    <path
      d={`M${cx - 6} ${cy - 1} q6 6 12 0`}
      stroke={MOUTH}
      strokeWidth="2.5"
      fill="none"
      strokeLinecap="round"
    />
  );
}

export function Blush({ cx = 64, cy = 77, dx = 22 }: { cx?: number; cy?: number; dx?: number }) {
  return (
    <>
      <ellipse cx={cx - dx} cy={cy} rx="5" ry="3" fill="#ffb3c8" opacity="0.8" />
      <ellipse cx={cx + dx} cy={cy} rx="5" ry="3" fill="#ffb3c8" opacity="0.8" />
    </>
  );
}

/** Sparkles, sweat drop or "z" around the face, by mood. */
export function Extras({ mood }: { mood: Mood }) {
  if (mood === "cheer" || mood === "victory")
    return (
      <g fill="#ffc94d">
        <path d="M108 30 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3z" />
        <path d="M16 36 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2z" />
        {mood === "victory" && <path d="M110 92 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2z" />}
      </g>
    );
  if (mood === "sleepy")
    return (
      <text x="100" y="40" fontSize="14" fill="#7b5cd6" fontWeight="700">
        z
      </text>
    );
  if (mood === "hurt" || mood === "sad")
    return <path d="M100 44 q5 8 0 12 q-5 -4 0 -12z" fill="#7cc7ff" />;
  if (mood === "fight")
    return (
      <g stroke="#ff6b6b" strokeWidth="2.5" strokeLinecap="round">
        <path d="M104 40 l8 -4 M106 48 l9 0 M104 56 l8 4" />
      </g>
    );
  return null;
}
