import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, ErrorNote, Loading, PageTitle, Pill, btnSecondary } from "../components/ui";
import {
  api,
  type PlanTopicDto,
  type PlanTopicState,
  type PlannerDto,
  type StudySettings,
} from "../lib/api";

const STATE: Record<PlanTopicState, { label: string; tone: "bad" | "info" | "neutral" | "ok" }> = {
  weak: { label: "Weak", tone: "bad" },
  started: { label: "Started", tone: "info" },
  new: { label: "New", tone: "neutral" },
  done: { label: "Done", tone: "ok" },
};
const fmt = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const plus = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function TopicRow({
  t,
  weekStart,
  learnWeeks,
}: {
  t: PlanTopicDto;
  weekStart: string;
  learnWeeks: string[];
}) {
  const qc = useQueryClient();
  const done = { onSuccess: () => qc.invalidateQueries({ queryKey: ["planner"] }) };
  const move = useMutation({ mutationFn: (w: string) => api.planMove(t.id, w), ...done });
  const skip = useMutation({ mutationFn: () => api.planSkip(t.id), ...done });
  const restore = useMutation({ mutationFn: () => api.planRestore(t.id), ...done });
  const busy = move.isPending || skip.isPending || restore.isPending;
  return (
    <li className="min-w-0 text-sm">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2">
          <Pill tone={STATE[t.state].tone}>{STATE[t.state].label}</Pill>
          <span className="min-w-0 truncate">{t.name}</span>
          <span className="shrink-0 text-xs text-muted">
            {t.subject}
            {t.accuracy !== null && ` · ${t.accuracy}%`}
            {t.pinned && " · moved by you"}
          </span>
          <span className="ml-auto shrink-0 text-xs text-brand group-open:hidden" aria-hidden>
            Change
          </span>
        </summary>
        <div className="mb-2 ml-1 space-y-2 border-l-2 border-line pl-3">
          <p className="text-xs text-muted">Why here: {t.reason ?? "Placed by StudyOS"}.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/topic/$id"
              params={{ id: t.id }}
              className="inline-flex min-h-11 items-center underline"
            >
              Open topic
            </Link>
            <label htmlFor={`mv-${t.id}`} className="sr-only">
              Move {t.name} to week
            </label>
            <select
              id={`mv-${t.id}`}
              value={weekStart}
              disabled={busy}
              onChange={(e) => move.mutate(e.target.value)}
              className="min-h-11 rounded-md border border-line bg-surface px-2 text-sm"
            >
              {learnWeeks.map((w, i) => (
                <option key={w} value={w}>
                  Week {i + 1}: {fmt(w)}
                </option>
              ))}
            </select>
            <button className={btnSecondary} disabled={busy} onClick={() => skip.mutate()}>
              Take out of plan
            </button>
            {t.pinned && (
              <button className={btnSecondary} disabled={busy} onClick={() => restore.mutate()}>
                Let StudyOS place it
              </button>
            )}
          </div>
        </div>
      </details>
    </li>
  );
}

/** Week-by-week plan to exam day, editable. Pattern 1 (List): one row per week. */
const MIN_OPTIONS = [30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];
const hm = (m: number) =>
  m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;

/** How much time you have (PLAN-01), how the plan orders topics (PLAN-10), and whether it fits (PLAN-11). */
function StudyTimeCard({ p }: { p: PlannerDto }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (s: Partial<StudySettings>) => api.setPreferences({ study: s }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["planner"] }),
  });
  if (!p.study || !p.budget) return null;
  const s = p.study;
  const sel = "mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2 text-sm";
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Your study time</h2>
      {!p.studySet && (
        <p className="mt-1 text-sm text-warn">
          Set how long you can study a day: the plan below assumes 2 hours on weekdays and 3 at
          weekends.
        </p>
      )}
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          <span className="block text-xs text-muted">Monday to Friday</span>
          <select
            value={s.weekdayMinutes}
            onChange={(e) =>
              save.mutate({
                weekdayMinutes: Number(e.target.value),
                weekendMinutes: s.weekendMinutes,
              })
            }
            className={sel}
          >
            {[...new Set([...MIN_OPTIONS, s.weekdayMinutes])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {hm(m)} a day
                </option>
              ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs text-muted">Saturday and Sunday</span>
          <select
            value={s.weekendMinutes}
            onChange={(e) =>
              save.mutate({
                weekendMinutes: Number(e.target.value),
                weekdayMinutes: s.weekdayMinutes,
              })
            }
            className={sel}
          >
            {[...new Set([...MIN_OPTIONS, s.weekendMinutes])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {hm(m)} a day
                </option>
              ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs text-muted">Plan style</span>
          <select
            value={s.strategy}
            onChange={(e) => save.mutate({ strategy: e.target.value as StudySettings["strategy"] })}
            className={sel}
          >
            <option value="balanced">Balanced: weak topics first</option>
            <option value="pyq">Past papers first: most-asked topics first</option>
          </select>
        </label>
      </div>
      <p
        className={`mt-3 rounded-md p-2 text-sm ${p.budget.fits ? "bg-green-50 text-ok" : "bg-amber-50 text-warn"}`}
        role="status"
      >
        {p.budget.message}
      </p>
      {p.todaySplit && p.todaySplit.parts.length > 0 && (
        <>
          <h3 className="mt-3 text-sm font-medium">Today ({hm(p.todaySplit.minutes)})</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {p.todaySplit.parts.map((x) => (
              <li key={x.subject} className="flex flex-wrap justify-between gap-2">
                <span>
                  {x.subject}
                  {x.topics.length > 0 && (
                    <span className="text-muted"> · {x.topics.join(", ")}</span>
                  )}
                </span>
                <span className="tabular-nums text-muted">{hm(x.minutes)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-2 text-xs text-muted">
        Hours are estimates: about 3 h for a new topic, 2–2.5 h for one started or weak, a fifth
        more for revision, and one full mock with review a week in the last month.
      </p>
      {save.error && <ErrorNote error={save.error} />}
    </Card>
  );
}

export function PlanPage() {
  const qc = useQueryClient();
  const plan = useQuery({ queryKey: ["planner"], queryFn: api.planner });
  const restore = useMutation({
    mutationFn: api.planRestore,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["planner"] }),
  });
  if (plan.error) return <ErrorNote error={plan.error} />;
  if (!plan.data) return <Loading />;
  const p = plan.data;
  const learnWeeks = p.weeks.filter((w) => w.kind === "learn").map((w) => w.start);
  return (
    <div>
      <PageTitle
        title="Study plan"
        sub={
          p.examDate
            ? `Every topic placed in a week before your exam on ${fmt(p.examDate)}${p.examDateEstimated ? " (estimated; set the real date on Today)" : ""}. It updates as you practise. Tap a topic to see why it is there, move it or take it out.`
            : "Set your exam date on Today to get a plan."
        }
      />
      {p.weeks.length > 0 && <StudyTimeCard p={p} />}
      {p.weeks.length > 0 && (
        <p className="mb-4 text-sm text-muted">
          {p.done} of {p.total} topics done · about {p.perWeek} topics a week · last{" "}
          {p.weeks.filter((w) => w.kind === "revise").length || "no"} week(s) for revision and
          mocks. A topic counts as done after 8 answers at 75% or more. The plan is a guide, not a
          promise of any score.
        </p>
      )}
      <ol className="space-y-3">
        {p.weeks.map((w, i) => (
          <li key={w.start}>
            <Card className={w.current ? "border-brand" : ""}>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold">
                  Week {i + 1}: {fmt(w.start)} – {fmt(plus(w.start, 6))}
                  {w.current && (
                    <span className="ml-2 text-sm font-normal text-brand">This week</span>
                  )}
                </h2>
                <span className="text-xs text-muted">
                  {w.kind === "revise"
                    ? "Revision and full mock tests"
                    : `${w.topics.length} topic${w.topics.length === 1 ? "" : "s"}`}
                </span>
              </div>
              {w.kind === "revise" ? (
                <p className="text-sm text-muted">
                  Revise your mistakes and weak topics, and sit at least two full mock tests.
                </p>
              ) : (
                <ul className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                  {w.topics.map((t) => (
                    <TopicRow key={t.id} t={t} weekStart={w.start} learnWeeks={learnWeeks} />
                  ))}
                </ul>
              )}
            </Card>
          </li>
        ))}
      </ol>

      {p.skipped.length > 0 && (
        <Card className="mt-4">
          <h2 className="font-semibold">Taken out of the plan</h2>
          <ul className="mt-2 divide-y divide-line">
            {p.skipped.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm"
              >
                <span>
                  {t.name} <span className="text-xs text-muted">{t.subject}</span>
                </span>
                <button
                  className={btnSecondary}
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(t.id)}
                >
                  Put back
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {p.history.length > 0 && (
        <Card className="mt-4">
          <h2 className="font-semibold">How the plan changed</h2>
          <ol className="mt-2 space-y-1 text-sm">
            {p.history.map((h) => (
              <li key={h.id} className="flex gap-2">
                <span className="w-28 shrink-0 text-xs text-muted">
                  {new Date(h.at).toLocaleString("en-IN", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span className="min-w-0">
                  {h.detail}
                  {h.kind === "week" && <span className="text-xs text-muted"> (StudyOS)</span>}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
