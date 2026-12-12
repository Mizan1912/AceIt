import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { Card, ErrorNote, Loading, PageTitle } from "../components/ui";
import { api, type ProgressDto } from "../lib/api";
import { InsightsCard } from "../components/Insights";

const pctText = (c: number, n: number) => (n ? `${Math.round((c / n) * 100)}%` : "—");
const shortDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });

function Bar({ value, max, tone = "bg-ok" }: { value: number; max: number; tone?: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-line" aria-hidden>
      <div
        className={`h-full rounded-full ${tone}`}
        style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }}
      />
    </div>
  );
}

/** Questions answered per week (bars) with accuracy written under each. */
function WeeklyChart({ weeks }: { weeks: ProgressDto["weeks"] }) {
  const max = Math.max(1, ...weeks.map((w) => w.attempted));
  return (
    <div>
      <div
        className="flex h-36 items-end gap-2"
        role="img"
        aria-label="Questions answered per week"
      >
        {weeks.map((w) => (
          <div key={w.weekStart} className="flex h-full flex-1 flex-col justify-end">
            <div className="mb-1 text-center text-xs tabular-nums text-muted">
              {w.attempted || ""}
            </div>
            <div
              className="rounded-t bg-brand/80"
              style={{ height: `${(w.attempted / max) * 100}%`, minHeight: w.attempted ? 4 : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-2 border-t border-line pt-1">
        {weeks.map((w) => (
          <div key={w.weekStart} className="flex-1 text-center text-xs text-muted">
            <div>{shortDate(w.weekStart)}</div>
            <div className="tabular-nums text-ink">{pctText(w.correct, w.attempted)}</div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">
        Bars: questions answered each week (from Monday). Under them: accuracy that week.
      </p>
    </div>
  );
}

/** Mock scores as a simple line, oldest to newest. */
function MockChart({ mocks }: { mocks: ProgressDto["mocks"] }) {
  const w = 600;
  const h = 160;
  const pad = 24;
  const pts = mocks.map((m, i) => ({
    x: mocks.length === 1 ? w / 2 : pad + (i * (w - 2 * pad)) / (mocks.length - 1),
    y: h - pad - (Math.max(0, m.score) / Math.max(1, m.maxScore)) * (h - 2 * pad),
    m,
  }));
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-40 w-full" role="img" aria-label="Mock scores">
        {[0, 0.5, 1].map((f) => (
          <line
            key={f}
            x1={pad}
            x2={w - pad}
            y1={h - pad - f * (h - 2 * pad)}
            y2={h - pad - f * (h - 2 * pad)}
            stroke="var(--color-line)"
          />
        ))}
        <polyline
          fill="none"
          stroke="var(--color-brand)"
          strokeWidth={2}
          points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
        />
        {pts.map((p) => (
          <circle key={p.m.id} cx={p.x} cy={p.y} r={4} fill="var(--color-brand)" />
        ))}
      </svg>
      <ol className="mt-2 divide-y divide-line text-sm">
        {[...mocks].reverse().map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <Link to="/attempt/$id" params={{ id: m.id }} className="text-brand underline">
              {m.title}
            </Link>
            <span className="tabular-nums text-muted">
              {shortDate(m.submittedAt)} · {m.score} / {m.maxScore} ·{" "}
              {m.accuracy === null ? "—" : `${Math.round(m.accuracy * 100)}%`} accuracy
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Focused study time per week, with blocks finished (FOC-05, PROG-04). Time is not mastery (FOC-07). */
function StudyTimeWeeks() {
  const f = useQuery({ queryKey: ["focus"], queryFn: api.focus });
  const weeks = f.data?.weeks;
  if (!weeks) return null;
  const max = Math.max(60, ...weeks.map((w) => w.minutes));
  const total = weeks.reduce((n, w) => n + w.minutes, 0);
  const active = weeks.filter((w) => w.minutes > 0).length;
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Study time per week</h2>
      <p className="mt-1 text-xs text-muted">
        Focus-timer minutes, last 8 weeks: {Math.round(total / 60)} h in all, studied in {active} of
        8 weeks. Time shows effort, not what you have learnt: the practice charts above show that.
      </p>
      <div
        className="mt-3 flex h-28 items-end gap-2"
        role="img"
        aria-label="Focus minutes per week"
      >
        {weeks.map((w) => (
          <div key={w.week} className="flex flex-1 flex-col items-center gap-1">
            <span className="text-[11px] tabular-nums text-muted">
              {w.minutes ? Math.round(w.minutes / 6) / 10 : ""}
            </span>
            <div
              title={`Week of ${w.week}: ${w.minutes} min, ${w.completed} of ${w.blocks} blocks finished`}
              className="w-full rounded-t-sm bg-brand/70"
              style={{ height: `${Math.max(2, (w.minutes / max) * 80)}px` }}
            />
            <span className="text-[11px] text-muted">
              {new Date(`${w.week}T00:00:00`).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
              })}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">Hours per week (numbers above the bars).</p>
    </Card>
  );
}

export function ProgressPage() {
  const q = useQuery({ queryKey: ["progress"], queryFn: api.progress });
  const [open, setOpen] = useState<string | null>(null);
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Loading />;
  const d = q.data;
  const total = d.subjects.reduce(
    (a, s) => ({
      topics: a.topics + s.topics,
      started: a.started + s.topicsStarted,
      attempted: a.attempted + s.attempted,
      correct: a.correct + s.correct,
    }),
    { topics: 0, started: 0, attempted: 0, correct: 0 },
  );

  return (
    <>
      <PageTitle
        title="Progress"
        sub={`${total.started} of ${total.topics} topics started · ${total.attempted} questions answered · ${pctText(total.correct, total.attempted)} right overall`}
      />

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">Week by week</h2>
          <WeeklyChart weeks={d.weeks} />
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">Mock scores</h2>
          {d.mocks.length ? (
            <MockChart mocks={d.mocks} />
          ) : (
            <p className="text-sm text-muted">
              No mock taken yet. Your scores will show here as a line, so you can see them rise.{" "}
              <Link to="/exam" className="text-brand underline">
                Take a mock
              </Link>
            </p>
          )}
        </Card>
      </div>

      <StudyTimeWeeks />

      <InsightsCard />

      <Card className="mb-4">
        <h2 className="mb-2 font-semibold">Weak topics</h2>
        {d.weakTopics.length === 0 ? (
          <p className="text-sm text-muted">
            None yet. A topic shows here once you have answered 3 or more of its questions and got
            under 60% right.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {d.weakTopics.map((t) => (
              <li key={t.id}>
                <Link
                  to="/topic/$id"
                  params={{ id: t.id }}
                  className="flex min-h-11 items-center justify-between gap-3 py-2 hover:bg-canvas"
                >
                  <span>
                    <span className="text-brand">{t.name}</span>
                    <span className="text-xs text-muted"> · {t.subject}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-bad">
                    {pctText(t.correct, t.attempted)}{" "}
                    <span className="text-muted">
                      ({t.correct}/{t.attempted})
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="px-4 py-2 font-medium">Subject / chapter</th>
              <th className="w-40 px-4 py-2 font-medium">Topics started</th>
              <th className="px-4 py-2 text-right font-medium">Questions seen</th>
              <th className="px-4 py-2 text-right font-medium">Accuracy</th>
            </tr>
          </thead>
          <tbody>
            {d.subjects.map((s) => (
              <Fragment key={s.id}>
                <tr className="border-b border-line bg-canvas/50">
                  <td className="px-4 py-1">
                    <button
                      className="flex min-h-11 items-center gap-2 font-medium"
                      aria-expanded={open === s.id}
                      onClick={() => setOpen(open === s.id ? null : s.id)}
                    >
                      <span
                        aria-hidden
                        className={`text-muted transition-transform ${open === s.id ? "rotate-90" : ""}`}
                      >
                        ›
                      </span>
                      {s.name}
                    </button>
                  </td>
                  <td className="px-4 py-2">
                    <div className="mb-1 text-xs tabular-nums text-muted">
                      {s.topicsStarted}/{s.topics}
                    </div>
                    <Bar value={s.topicsStarted} max={s.topics} tone="bg-brand" />
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {s.seen} <span className="text-muted">/ {s.bank}</span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {pctText(s.correct, s.attempted)}
                  </td>
                </tr>
                {open === s.id &&
                  s.chapters.map((c) => (
                    <tr key={c.id} className="border-b border-line">
                      <td className="py-2 pl-11 pr-4">{c.name}</td>
                      <td className="px-4 py-2">
                        <div className="mb-1 text-xs tabular-nums text-muted">
                          {c.topicsStarted}/{c.topics}
                          {c.topicsMastered > 0 && ` · ${c.topicsMastered} mastered`}
                        </div>
                        <Bar value={c.topicsStarted} max={c.topics} tone="bg-brand" />
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {c.seen} <span className="text-muted">/ {c.bank}</span>
                      </td>
                      <td
                        className={`px-4 py-2 text-right tabular-nums ${c.attempted >= 3 && c.correct / c.attempted < 0.5 ? "text-bad" : ""}`}
                      >
                        {pctText(c.correct, c.attempted)}
                      </td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        Questions seen counts different questions you have answered, out of what the bank has for
        that subject. Accuracy counts every answer in practice and mocks.
      </p>
    </>
  );
}
