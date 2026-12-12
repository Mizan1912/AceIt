import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Card, ErrorNote, Loading, PageTitle, btnPrimary, btnSecondary } from "../components/ui";
import { OUTFITS, getOutfit, setOutfit, type OutfitId } from "../components/Companion";
import { api, type SkillTreeDto } from "../lib/api";

const LEVEL = [
  { label: "Not started", cls: "border-dashed border-line text-muted" },
  { label: "Started", cls: "border-amber-200 bg-amber-50" },
  { label: "Practising", cls: "border-blue-200 bg-blue-50" },
  { label: "Mastered", cls: "border-green-200 bg-green-50 text-ok" },
] as const;

function Bar({ pct }: { pct: number }) {
  return (
    <div
      className="h-2 w-full rounded-full bg-canvas"
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-2 rounded-full bg-brand" style={{ width: `${pct}%` }} />
    </div>
  );
}

function Chapter({ c }: { c: SkillTreeDto["subjects"][number]["chapters"][number] }) {
  const navigate = useNavigate();
  const boss = useMutation({
    mutationFn: async () => {
      const b = await api.bossTest(c.id);
      return api.startPracticeQuestions(b.questionIds, b.title);
    },
    onSuccess: (a) => navigate({ to: "/attempt/$id", params: { id: a.id } }),
  });
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {c.name}
          {c.boss.beaten && <span className="ml-2 text-xs text-ok">★ boss beaten</span>}
        </span>
        <span className="text-xs text-muted tabular-nums">{c.mastery}% mastered</span>
      </div>
      <div className="mt-1">
        <Bar pct={c.mastery} />
      </div>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {c.topics.map((t) => (
          <li key={t.id}>
            <Link
              to="/topic/$id"
              params={{ id: t.id }}
              title={`${LEVEL[t.level].label}${t.attempted ? ` · ${t.attempted} answered, ${t.accuracy}% right` : ""}${t.needs.length ? ` · start ${t.needs.join(", ")} first` : ""}`}
              className={`inline-flex min-h-11 items-center rounded-full border px-3 text-xs ${LEVEL[t.level].cls}`}
            >
              {"★".repeat(t.level)}
              {t.level ? " " : ""}
              {t.name}
              {t.needs.length > 0 && <span className="ml-1 text-muted">🔒</span>}
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        {c.boss.unlocked ? (
          <button
            className={c.boss.beaten ? btnSecondary : btnPrimary}
            disabled={boss.isPending}
            onClick={() => boss.mutate()}
          >
            {c.boss.beaten ? "Fight the boss again" : "Boss test (15 questions)"}
          </button>
        ) : (
          <span className="text-muted">
            Boss test unlocks when you have started 60% of these topics.
          </span>
        )}
        {c.boss.tries > 0 && (
          <span className="text-muted">
            Best {c.boss.best}% in {c.boss.tries} tr{c.boss.tries === 1 ? "y" : "ies"} · 70% beats
            it
          </span>
        )}
      </div>
      {boss.error && <ErrorNote error={boss.error} />}
    </li>
  );
}

function Achievements() {
  const q = useQuery({ queryKey: ["achievements"], queryFn: api.achievements });
  const [outfit, setO] = useState<OutfitId>(getOutfit());
  if (!q.data) return null;
  const earned = q.data.achievements.filter((a) => a.earned);
  const unlocked = new Set(["cadet", ...earned.map((a) => a.unlocks).filter(Boolean)]);
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Achievements</h2>
      <p className="mt-1 text-xs text-muted">
        {earned.length} of {q.data.achievements.length} earned. Only real study counts: answers,
        mocks, cleared mistakes, focus blocks and boss tests.
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {q.data.achievements.map((a) => (
          <li
            key={a.id}
            className={`rounded-md border p-2 text-sm ${a.earned ? "border-green-200 bg-green-50" : "border-line"}`}
          >
            <div className="flex justify-between gap-2">
              <span className={a.earned ? "font-medium text-ok" : "font-medium"}>
                {a.earned ? "🏅 " : ""}
                {a.title}
              </span>
              <span className="text-xs text-muted tabular-nums">
                {a.progress}/{a.goal}
              </span>
            </div>
            <div className="text-xs text-muted">
              {a.detail}
              {a.unlocks &&
                ` · unlocks Mira's ${OUTFITS[a.unlocks as OutfitId]?.label ?? a.unlocks} look`}
            </div>
          </li>
        ))}
      </ul>
      <h3 className="mt-4 text-sm font-medium">Mira's look</h3>
      <div className="mt-1 flex flex-wrap gap-2">
        {(Object.keys(OUTFITS) as OutfitId[]).map((id) => (
          <button
            key={id}
            disabled={!unlocked.has(id)}
            aria-pressed={outfit === id}
            onClick={() => {
              setOutfit(id);
              setO(id);
            }}
            className={`min-h-11 rounded-md border px-3 text-sm disabled:opacity-50 ${outfit === id ? "border-brand bg-blue-50 font-medium text-brand" : "border-line"}`}
          >
            {OUTFITS[id].label}
            {!unlocked.has(id) && " 🔒"}
          </button>
        ))}
      </div>
    </Card>
  );
}

/** Skill tree (GAME-07), boss tests (GAME-04) and achievements (GAME-08). */
export function SkillsPage() {
  const q = useQuery({ queryKey: ["skills"], queryFn: api.skills });
  const [open, setOpen] = useState<string | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data!;
  return (
    <div>
      <PageTitle
        title="Skill tree"
        sub={`Every topic is a skill: ★ started, ★★ practising (60%+ right), ★★★ mastered (8+ answers at 75%+). ${d.totals.mastered} mastered, ${d.totals.practising} practising, ${d.totals.started} started, of ${d.totals.topics}.`}
      />
      <Achievements />
      <ul className="space-y-3">
        {d.subjects.map((s) => (
          <li key={s.id}>
            <Card>
              <button
                className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 text-left"
                aria-expanded={open === s.id}
                onClick={() => setOpen(open === s.id ? null : s.id)}
              >
                <span className="font-semibold">{s.name}</span>
                <span className="text-sm text-muted tabular-nums">
                  {s.mastery}% · {s.chapters.filter((c) => c.boss.beaten).length}/
                  {s.chapters.length} bosses · {open === s.id ? "hide" : "show"}
                </span>
              </button>
              <Bar pct={s.mastery} />
              {open === s.id && (
                <ul className="mt-2 divide-y divide-line">
                  {s.chapters.map((c) => (
                    <Chapter key={c.id} c={c} />
                  ))}
                </ul>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
