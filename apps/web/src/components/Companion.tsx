import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { getStyle, isPlain } from "../lib/appearance";
import { btnPrimary, btnSecondary } from "./ui";

import type { Mood } from "./face";
import { Avatar, useFighterName } from "./Avatar";
import { fx } from "./Effects";
import { Mira, OUTFITS, getOutfit, setOutfit, type OutfitId } from "./Mira";
export { Mira, OUTFITS, getOutfit, setOutfit, type OutfitId };
export type { Mood };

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

const LEVEL_KEY = "studyos.companion.level";
/** What your partner says when you tap them. */
const POKES = [
  "Ready when you are. One question at a time.",
  "Hands steady, eyes on the next question!",
  "Blades out! Let's take a chunk out of that syllabus.",
  "You've got this. The wall holds because we train.",
  "Ha! Again? Fine. Ten more questions and we rest.",
];

/** Today's companion panel: Mira, what to do next from real data, level and quests. */
export function CompanionCard() {
  const navigate = useNavigate();
  const xp = useQuery({ queryKey: ["xp"], queryFn: api.xp });
  const today = useQuery({ queryKey: ["today"], queryFn: api.today });
  const intel = useQuery({ queryKey: ["intel-summary"], queryFn: api.examSummary });
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const [poke, setPoke] = useState(0);
  useEffect(() => {
    if (!poke) return;
    const t = window.setTimeout(() => setPoke(0), 1600);
    return () => window.clearTimeout(t);
  }, [poke]);
  const name = useFighterName("companion");
  const practise = useMutation({
    mutationFn: (c: { pyqIds: string[]; chapter: string }) =>
      api.startPracticeQuestions(c.pyqIds.slice(0, 10), `Past-paper questions: ${c.chapter}`),
    onSuccess: (a) => navigate({ to: "/attempt/$id", params: { id: a.id } }),
  });
  useEffect(() => {
    if (!xp.data) return;
    const seen = Number(localStorage.getItem(LEVEL_KEY) ?? "0");
    if (seen && xp.data.level > seen) {
      setLevelUp(xp.data.level);
      fx({
        type: "cutin",
        tone: "level",
        text: "Level up!",
        sub: `You reached level ${xp.data.level}.`,
      });
    }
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
  if (poke) {
    mood = poke % 3 === 0 ? "fight" : "cheer";
    line = POKES[(poke - 1) % POKES.length]!;
  }
  const span = Math.max(1, x.next - x.floor);
  const pctToNext = Math.round(((x.xp - x.floor) / span) * 100);
  const doneQuests = x.quests.filter((q) => q.progress >= q.goal).length;

  return (
    <section
      aria-label="Study companion"
      className="card glass mb-4 overflow-hidden rounded-2xl border border-line companion-card p-4 shadow-sm"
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
        <button
          type="button"
          className={`aura companion-tap ${poke ? "poked" : ""}`}
          aria-label={`Cheer with ${name}`}
          onClick={() => setPoke((p) => p + 1)}
          key={poke ? `p${poke}` : "rest"}
        >
          <Avatar slot="companion" mood={mood} pose={levelUp ? "jump" : poke ? "jump" : "idle"} />
        </button>
        <div className="w-full min-w-0 flex-1">
          <div className="relative rounded-2xl border border-line bg-surface p-3 text-sm shadow-sm">
            <span className="mb-1 block text-xs font-semibold text-brand">{name}</span>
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
                className="xp-fill h-2.5 rounded-full bg-gradient-to-r from-pink-400 to-violet-500"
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
