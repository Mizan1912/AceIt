import { useEffect, useState } from "react";
import { fx } from "./Effects";
import { useFx } from "./Scene";
import { Avatar, BossAvatar, useFighterName, useSlot, useCustomCharacters } from "./Avatar";
import { BOSSES, bossFor, type BossMood, type Pose } from "./Cast";
import type { Mood } from "./face";

export type BattleEvent = { kind: "hit" | "hurt" | "start"; n: number };

function HpBar({
  label,
  value,
  max,
  tone,
}: {
  label: string;
  value: number;
  max: number;
  tone: "you" | "boss";
}) {
  const pct = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex justify-between gap-2 text-xs font-semibold">
        <span className="truncate">{label}</span>
        <span className="tabular-nums">
          {value}/{max}
        </span>
      </div>
      <div
        className="mt-1 h-3 overflow-hidden rounded-full border border-line bg-canvas"
        role="progressbar"
        aria-label={`${label} health`}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <div
          className={`hp-fill hp-${tone} h-full rounded-full transition-[width] duration-500 ${tone === "you" ? "bg-gradient-to-r from-emerald-400 to-teal-500" : "bg-gradient-to-r from-rose-500 to-fuchsia-500"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/**
 * The fight strip above a boss test or (in Battle mode) a mock: your fighter
 * against a cute boss. It sits above the question, never over it.
 * Boss tests: each right answer hits the boss, each wrong one hits you.
 * Mocks: no answers are revealed, so each answered question is a hit and the
 * clock is your health.
 */
export function BattleStage({
  chapterKey,
  bossHp,
  bossMax,
  youHp,
  youMax,
  event,
  youLabel,
}: {
  chapterKey: string;
  bossHp: number;
  bossMax: number;
  youHp: number;
  youMax: number;
  event: BattleEvent;
  youLabel?: string;
}) {
  const { level } = useFx();
  const name = useFighterName("fighter");
  const bossSlot = useSlot("boss");
  const custom = useCustomCharacters();
  const bossName = bossSlot.startsWith("custom:")
    ? (custom.data?.characters.find((x) => `custom:${x.id}` === bossSlot)?.name ?? "Boss")
    : BOSSES[bossSlot in BOSSES ? (bossSlot as keyof typeof BOSSES) : bossFor(chapterKey)].name;
  const [shown, setShown] = useState(event);
  useEffect(() => {
    setShown(event);
    const t = setTimeout(() => setShown((s) => ({ ...s, kind: "start" })), 900);
    return () => clearTimeout(t);
  }, [event]);
  const bossDown = bossHp <= 0;
  const youDown = youHp <= 0;
  const youMood: Mood = bossDown
    ? "victory"
    : youDown
      ? "sad"
      : shown.kind === "hurt"
        ? "hurt"
        : "fight";
  const youPose: Pose = bossDown
    ? "jump"
    : youDown
      ? "slump"
      : shown.kind === "hit"
        ? "lunge"
        : shown.kind === "hurt"
          ? "shake"
          : "idle";
  const bossMood: BossMood = bossDown
    ? "defeated"
    : youDown
      ? "laugh"
      : shown.kind === "hit"
        ? "hurt"
        : shown.kind === "hurt"
          ? "attack"
          : "idle";
  const bossPose: Pose = bossDown
    ? "slump"
    : shown.kind === "hit"
      ? "shake"
      : shown.kind === "hurt"
        ? "lunge"
        : "idle";
  const size = level === "off" ? 64 : 112;
  return (
    <div
      className={`card mb-3 overflow-hidden rounded-2xl border border-line bg-surface p-3 ${level === "off" ? "" : "action-bg"}`}
    >
      <div className="flex items-center gap-3">
        <HpBar label={youLabel ?? name} value={youHp} max={youMax} tone="you" />
        <span className="font-display text-sm text-brand" aria-hidden>
          VS
        </span>
        <HpBar label={bossName} value={bossHp} max={bossMax} tone="boss" />
      </div>
      <div className="relative mt-2 flex items-end justify-between px-2" aria-hidden>
        <span className="aura relative" key={`y${shown.n}`}>
          <Avatar slot="fighter" mood={youMood} size={size} pose={youPose} />
        </span>
        {shown.kind === "hit" && level !== "off" && (
          <span key={`h${shown.n}`} className="hit-burst left-1/2 top-2 -translate-x-1/2 text-3xl">
            💥
          </span>
        )}
        {shown.kind === "hurt" && level !== "off" && (
          <span key={`w${shown.n}`} className="hit-burst left-[20%] top-2 text-3xl">
            💦
          </span>
        )}
        <span key={`b${shown.n}`}>
          <BossAvatar chapterKey={chapterKey} mood={bossMood} size={size} pose={bossPose} />
        </span>
      </div>
      <p className="sr-only" role="status">
        {bossDown ? `${bossName} is defeated.` : youDown ? `${bossName} wins this round.` : ""}
      </p>
    </div>
  );
}

const CHEERS = ["Nice hit!", "That's right!", "Bullseye!", "Keep it coming!", "Sharp!"];
const COMFORT = [
  "Close one. Read the answer, it'll stick now.",
  "Don't worry, this one goes to your mistake notebook.",
  "Shake it off. Next question!",
  "Mistakes now are marks saved later.",
];

/** A little reaction from your companion after a practice answer. */
export function Reaction({ correct, n }: { correct: boolean; n: number }) {
  const { level } = useFx();
  const name = useFighterName("companion");
  if (level === "off") return null;
  const line = correct ? CHEERS[n % CHEERS.length] : COMFORT[n % COMFORT.length];
  return (
    <div key={n} className="pop-in mt-3 flex items-center gap-3" aria-hidden>
      <Avatar
        slot="companion"
        mood={correct ? "cheer" : "sad"}
        size={56}
        pose={correct ? "jump" : "shake"}
      />
      <span className="glass rounded-2xl border border-line px-3 py-2 text-sm">
        <span className="block text-xs font-semibold text-brand">{name}</span>
        {line}
      </span>
    </div>
  );
}

/** Victory or defeat after a boss test or a Battle-mode mock. */
export function BattleResult({
  won,
  chapterKey,
  detail,
}: {
  won: boolean;
  chapterKey: string;
  detail: string;
}) {
  const { level } = useFx();
  const name = useFighterName("fighter");
  return (
    <div
      className={`card mb-4 rounded-2xl border border-line bg-surface p-4 ${level === "off" ? "" : "action-bg"}`}
    >
      <div className="flex flex-wrap items-center justify-center gap-6">
        <span className="aura">
          <Avatar
            slot="fighter"
            mood={won ? "victory" : "sad"}
            size={110}
            pose={won ? "jump" : "slump"}
          />
        </span>
        <div className="text-center">
          <p className="font-display text-2xl text-brand">{won ? "Victory!" : "Not this time"}</p>
          <p className="mt-1 text-sm">{detail}</p>
          <p className="mt-1 text-xs text-muted">
            {won
              ? `${name} beat the boss with your real answers.`
              : `${name} will be ready for a rematch.`}
          </p>
        </div>
        <BossAvatar
          chapterKey={chapterKey}
          mood={won ? "defeated" : "laugh"}
          size={96}
          pose={won ? "slump" : "jump"}
        />
      </div>
    </div>
  );
}

/** A practice fight with no questions, to preview your characters and the animation (Setup). */
export function BattleDemo() {
  const [boss, setBoss] = useState(5);
  const [you, setYou] = useState(4);
  const [event, setEvent] = useState<BattleEvent>({ kind: "start", n: 0 });
  const hit = (kind: "hit" | "hurt") => {
    if (kind === "hit") {
      fx({ type: "impact", strong: boss <= 2 });
      if (boss === 1)
        fx({ type: "cutin", tone: "hit", text: "Giant down!", sub: "Preview: nothing saved." });
      setBoss((b) => Math.max(0, b - 1));
    } else {
      fx({ type: "hurt" });
      setYou((y) => Math.max(0, y - 1));
    }
    setEvent((e) => ({ kind, n: e.n + 1 }));
  };
  return (
    <div className="mt-3">
      <BattleStage
        chapterKey="Preview"
        bossHp={boss}
        bossMax={5}
        youHp={you}
        youMax={4}
        event={event}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-fx min-h-11 rounded-md border border-line bg-surface px-3 text-sm"
          onClick={() => hit("hit")}
        >
          Right answer (hit)
        </button>
        <button
          type="button"
          className="btn-fx min-h-11 rounded-md border border-line bg-surface px-3 text-sm"
          onClick={() => hit("hurt")}
        >
          Wrong answer (get hit)
        </button>
        <button
          type="button"
          className="min-h-11 px-2 text-sm underline"
          onClick={() => {
            setBoss(5);
            setYou(4);
            setEvent((e) => ({ kind: "start", n: e.n + 1 }));
          }}
        >
          Reset
        </button>
      </div>
      <p className="mt-1 text-xs text-muted">
        A preview only: nothing is saved and no score changes.
      </p>
    </div>
  );
}
