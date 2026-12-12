import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { isPlain } from "../lib/appearance";
import { Card } from "./ui";

export function usePlain() {
  const [plain, setPlainState] = useState(isPlain());
  useEffect(() => {
    const on = () => setPlainState(isPlain());
    window.addEventListener("studyos-plain", on);
    return () => window.removeEventListener("studyos-plain", on);
  }, []);
  return plain;
}

/** Level, XP and this week's quests. Hidden in plain mode (PRD GAME-06). */
export function XpCard() {
  const plain = usePlain();
  const xp = useQuery({ queryKey: ["xp"], queryFn: api.xp, enabled: !plain });
  if (plain || !xp.data) return null;
  const d = xp.data;
  const span = Math.max(1, d.next - d.floor);
  const pctToNext = Math.round(((d.xp - d.floor) / span) * 100);
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Level {d.level}</h2>
        <span className="text-sm text-muted tabular-nums">
          {d.xp} XP · {d.next - d.xp} to level {d.level + 1}
        </span>
      </div>
      <div
        className="mt-2 h-2 rounded-full bg-canvas"
        role="progressbar"
        aria-label="XP to next level"
        aria-valuenow={pctToNext}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-2 rounded-full bg-brand" style={{ width: `${pctToNext}%` }} />
      </div>
      <h3 className="mt-3 text-sm font-medium">This week's quests</h3>
      <ul className="mt-1 space-y-1 text-sm">
        {d.quests.map((q) => (
          <li key={q.id} className="flex items-center justify-between gap-2">
            <span className={q.progress >= q.goal ? "text-ok" : ""}>
              {q.progress >= q.goal ? "✓ " : ""}
              {q.title}
            </span>
            <span className="shrink-0 text-xs text-muted tabular-nums">
              {q.progress}/{q.goal}
            </span>
          </li>
        ))}
      </ul>
      <details className="mt-2 text-xs text-muted">
        <summary className="inline-flex min-h-11 cursor-pointer items-center">
          How XP is earned
        </summary>
        <ul className="space-y-0.5">
          {d.breakdown.map((b) => (
            <li key={b.kind}>
              {b.label}: {b.count} → {b.xp} XP
            </li>
          ))}
        </ul>
        <p className="mt-1">Time spent in the app earns nothing. Turn XP off in Setup.</p>
      </details>
    </Card>
  );
}
