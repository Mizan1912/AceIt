import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { getStyle, isPlain } from "../lib/appearance";
import { btnPrimary, btnSecondary } from "./ui";

export type Mood = "happy" | "cheer" | "focused" | "sleepy";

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

/** Re-render when Setup changes the style or plain mode. */
export function useCompanionOn() {
  const read = () => getStyle() === "anime" && !isPlain();
  const [on, setOn] = useState(read);
  useEffect(() => {
    const f = () => setOn(read());
    window.addEventListener("studyos-style", f);
    window.addEventListener("studyos-plain", f);
    return () => {
      window.removeEventListener("studyos-style", f);
      window.removeEventListener("studyos-plain", f);
    };
  }, []);
  return on;
}

/**
 * Mira, StudyOS's study companion: an original chibi sailing cadet drawn here in
 * SVG (no outside artwork). Her face follows your real progress.
 */
export function Mira({ mood, size = 128 }: { mood: Mood; size?: number }) {
  const [outfitId, setOutfitId] = useState<OutfitId>(getOutfit);
  useEffect(() => {
    const f = () => setOutfitId(getOutfit());
    window.addEventListener("studyos-outfit", f);
    return () => window.removeEventListener("studyos-outfit", f);
  }, []);
  const o = OUTFITS[outfitId];
  const eyes =
    mood === "happy" || mood === "cheer" ? (
      <>
        <path
          d="M44 66 q6 -7 12 0"
          stroke="#3b2340"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M72 66 q6 -7 12 0"
          stroke="#3b2340"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
        />
      </>
    ) : mood === "sleepy" ? (
      <>
        <path d="M44 66 h12" stroke="#3b2340" strokeWidth="3" strokeLinecap="round" />
        <path d="M72 66 h12" stroke="#3b2340" strokeWidth="3" strokeLinecap="round" />
      </>
    ) : (
      <>
        <ellipse cx="50" cy="66" rx="6" ry="7.5" fill="#3b2340" />
        <ellipse cx="78" cy="66" rx="6" ry="7.5" fill="#3b2340" />
        <circle cx="52" cy="63" r="2.2" fill="#fff" />
        <circle cx="80" cy="63" r="2.2" fill="#fff" />
        <circle cx="48" cy="69" r="1" fill="#fff" />
        <circle cx="76" cy="69" r="1" fill="#fff" />
      </>
    );
  const mouth =
    mood === "cheer" ? (
      <path d="M58 80 q6 9 12 0 z" fill="#c2306f" />
    ) : mood === "sleepy" ? (
      <circle cx="64" cy="81" r="2.5" fill="#c2306f" />
    ) : mood === "focused" ? (
      <path d="M59 81 h10" stroke="#c2306f" strokeWidth="2.5" strokeLinecap="round" />
    ) : (
      <path
        d="M58 79 q6 6 12 0"
        stroke="#c2306f"
        strokeWidth="2.5"
        fill="none"
        strokeLinecap="round"
      />
    );
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      role="img"
      aria-label={`Mira, your study companion, looking ${mood}`}
      className="companion-bob shrink-0"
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
      {eyes}
      {/* blush */}
      <ellipse cx="42" cy="77" rx="5" ry="3" fill="#ffb3c8" opacity="0.8" />
      <ellipse cx="86" cy="77" rx="5" ry="3" fill="#ffb3c8" opacity="0.8" />
      {mouth}
      {mood === "cheer" && (
        <g fill="#ffc94d">
          <path d="M108 30 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3z" />
          <path d="M16 36 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2z" />
        </g>
      )}
      {mood === "sleepy" && (
        <text x="100" y="40" fontSize="14" fill="#7b5cd6" fontWeight="700">
          z
        </text>
      )}
    </svg>
  );
}

const LEVEL_KEY = "studyos.companion.level";

/** Today's companion panel: Mira, what to do next from real data, level and quests. */
export function CompanionCard() {
  const navigate = useNavigate();
  const xp = useQuery({ queryKey: ["xp"], queryFn: api.xp });
  const today = useQuery({ queryKey: ["today"], queryFn: api.today });
  const intel = useQuery({ queryKey: ["intel-summary"], queryFn: api.examSummary });
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const practise = useMutation({
    mutationFn: (c: { pyqIds: string[]; chapter: string }) =>
      api.startPracticeQuestions(c.pyqIds.slice(0, 10), `Past-paper questions: ${c.chapter}`),
    onSuccess: (a) => navigate({ to: "/attempt/$id", params: { id: a.id } }),
  });
  useEffect(() => {
    if (!xp.data) return;
    const seen = Number(localStorage.getItem(LEVEL_KEY) ?? "0");
    if (seen && xp.data.level > seen) setLevelUp(xp.data.level);
    localStorage.setItem(LEVEL_KEY, String(xp.data.level));
  }, [xp.data]);
  if (!xp.data || !today.data) return null;
  const x = xp.data;
  const t = today.data;
  const top = intel.data?.studyFirst.find((c) => c.pyqIds.length > 0);

  let mood: Mood;
  let line: string;
  let action: "revise" | "practise" | null = null;
  if (levelUp) {
    mood = "cheer";
    line = `Level ${levelUp}! That came from real answers, cleared mistakes and focus time. Let's keep the wind in our sails.`;
  } else if (t.answeredToday >= t.dailyTarget && t.dailyTarget > 0) {
    mood = "cheer";
    line = `Today's target is done: ${t.answeredToday} questions answered. Anything more is a bonus. Rest counts too!`;
  } else if (t.revision.due > 0) {
    mood = "focused";
    line = `${t.revision.due} mistake${t.revision.due === 1 ? " is" : "s are"} due for revision. Clearing them is the quickest way to stop losing the same marks.`;
    action = "revise";
  } else if (t.answeredToday > 0) {
    mood = "happy";
    line = `${t.answeredToday} of ${t.dailyTarget} done today. ${t.dailyTarget - t.answeredToday} more and today's target is yours.`;
    action = top ? "practise" : null;
  } else if (top) {
    mood = "focused";
    line = `No practice yet today. Past papers asked "${top.chapter}" ${top.pastQuestions} times. Shall we try ${Math.min(10, top.pyqIds.length)} of those?`;
    action = "practise";
  } else {
    mood = "sleepy";
    line =
      "Nothing started today yet. Pick a topic from the syllabus and I'll keep count with you.";
  }
  const span = Math.max(1, x.next - x.floor);
  const pctToNext = Math.round(((x.xp - x.floor) / span) * 100);
  const doneQuests = x.quests.filter((q) => q.progress >= q.goal).length;

  return (
    <section
      aria-label="Study companion"
      className="mb-4 overflow-hidden rounded-2xl border border-line companion-card p-4 shadow-sm"
    >
      {levelUp && (
        <div className="pop-in mb-3 flex items-center justify-between gap-2 rounded-xl bg-brand px-3 py-2 text-sm font-medium text-white">
          <span>Level up! You reached level {levelUp}.</span>
          <button className="min-h-11 px-2 underline" onClick={() => setLevelUp(null)}>
            Close
          </button>
        </div>
      )}
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <Mira mood={mood} />
        <div className="w-full min-w-0 flex-1">
          <div className="relative rounded-2xl border border-line bg-surface p-3 text-sm shadow-sm">
            <span className="mb-1 block text-xs font-semibold text-brand">Mira</span>
            {line}
            {t.streak >= 2 && (
              <span className="mt-1 block text-xs text-muted">
                Practice streak: {t.streak} days.
              </span>
            )}
            {t.daysLeft !== null && (
              <span className="mt-1 block text-xs text-muted">
                {t.daysLeft} days to IMU-CET{t.examDateEstimated ? " (estimated date)" : ""}.
              </span>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {action === "revise" && (
              <Link to="/mistakes" className={btnPrimary}>
                Revise mistakes
              </Link>
            )}
            {action === "practise" && top && (
              <button
                className={btnPrimary}
                disabled={practise.isPending}
                onClick={() => practise.mutate(top)}
              >
                Practise {top.chapter}
              </button>
            )}
            <Link to="/intel" className={btnSecondary}>
              What past papers ask
            </Link>
          </div>
          <div className="mt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">Level {x.level}</span>
              <span className="text-xs text-muted tabular-nums">
                {x.xp} XP · {x.next - x.xp} to level {x.level + 1} · quests {doneQuests}/
                {x.quests.length}
              </span>
            </div>
            <div
              className="mt-1 h-2.5 rounded-full bg-canvas"
              role="progressbar"
              aria-label="XP to next level"
              aria-valuenow={pctToNext}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-2.5 rounded-full bg-gradient-to-r from-pink-400 to-violet-500"
                style={{ width: `${pctToNext}%` }}
              />
            </div>
            <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
              {x.quests.map((q) => (
                <li
                  key={q.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface/70 px-2 py-1"
                >
                  <span className={q.progress >= q.goal ? "text-ok" : ""}>
                    {q.progress >= q.goal ? "✓ " : ""}
                    {q.title}
                  </span>
                  <span className="shrink-0 text-muted tabular-nums">
                    {q.progress}/{q.goal}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              XP comes only from right answers, finished mocks, cleared mistakes, recalled cards and
              focus blocks. Change the look or turn this off in Setup → Appearance.
            </p>
          </div>
        </div>
      </div>
      {practise.error && (
        <p className="mt-2 text-sm text-bad">{(practise.error as Error).message}</p>
      )}
    </section>
  );
}
