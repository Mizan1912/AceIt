import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, ErrorNote, Loading, PageTitle, Pill } from "../components/ui";
import { api, type PlanTopicState } from "../lib/api";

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

/** Week-by-week plan to exam day. Pattern 1 (List): one row per week. */
export function PlanPage() {
  const plan = useQuery({ queryKey: ["planner"], queryFn: api.planner });
  if (plan.error) return <ErrorNote error={plan.error} />;
  if (!plan.data) return <Loading />;
  const p = plan.data;
  return (
    <div>
      <PageTitle
        title="Study plan"
        sub={
          p.examDate
            ? `Every topic placed in a week before your exam on ${fmt(p.examDate)}${p.examDateEstimated ? " (estimated; set the real date on Today)" : ""}. It updates as you practise: finish a topic and the rest move up.`
            : "Set your exam date on Today to get a plan."
        }
      />
      {p.weeks.length > 0 && (
        <p className="mb-4 text-sm text-muted">
          {p.done} of {p.total} topics done · about {p.perWeek} new topics a week · last{" "}
          {p.weeks.filter((w) => w.kind === "revise").length || "no"} week(s) for revision and
          mocks. A topic counts as done after 8 answers at 75% or more.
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
                <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {w.topics.map((t) => (
                    <li key={t.id} className="flex min-h-11 min-w-0 items-center gap-2 text-sm">
                      <Pill tone={STATE[t.state].tone}>{STATE[t.state].label}</Pill>
                      <Link
                        to="/topic/$id"
                        params={{ id: t.id }}
                        className="min-w-0 truncate underline"
                      >
                        {t.name}
                      </Link>
                      <span className="shrink-0 text-xs text-muted">
                        {t.subject}
                        {t.accuracy !== null && ` · ${t.accuracy}%`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </li>
        ))}
      </ol>
    </div>
  );
}
