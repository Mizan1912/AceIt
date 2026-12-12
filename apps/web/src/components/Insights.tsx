import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api, type PriorityTopic } from "../lib/api";
import { Card, ErrorNote } from "./ui";

const PART_NAME: Record<string, string> = {
  F: "Past-paper frequency",
  W: "Marks / weight",
  D: "Foundation for other topics",
  M: "Your weakness",
  R: "Time and revision",
};
const GROUPS = [
  { id: "study_first", title: "Study first", hint: "Not started yet, ranked by priority." },
  { id: "revise_next", title: "Revise next", hint: "Started, or with mistakes due." },
  { id: "practice_more", title: "Practice more", hint: "Under 60% right after 3+ answers." },
  {
    id: "currently_strong",
    title: "Currently strong",
    hint: "75%+ right over 8+ answers, or marked mastered.",
  },
] as const;

function Row({
  t,
  rank,
  weights,
}: {
  t: PriorityTopic;
  rank: number;
  weights: Record<string, number>;
}) {
  const qc = useQueryClient();
  const dismiss = useMutation({
    mutationFn: () => api.dismissTopic(t.topicId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["insights"] }),
  });
  const score = (s: PriorityTopic["personal"]) =>
    s.score === null ? "insufficient data" : `${s.score}${s.partial ? " (partial)" : ""}`;
  return (
    <li>
      <details>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 py-1">
          <span className="w-6 shrink-0 text-right text-xs text-muted tabular-nums">{rank}.</span>
          <span className="min-w-0 flex-1 truncate text-sm">
            {t.topic}{" "}
            <span className="text-xs text-muted">· {t.subject.replace(/ [(].*$/, "")}</span>
            {t.blockedBy.length > 0 && (
              <span className="text-xs text-warn"> · needs a prerequisite first</span>
            )}
          </span>
          <span className="shrink-0 text-sm tabular-nums">{t.personal.score ?? "–"}</span>
        </summary>
        <div className="mb-3 ml-9 text-sm">
          <p className="font-medium">Why this topic?</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
            {t.why.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs">
            Exam priority: {score(t.exam)} · Your priority: {score(t.personal)}
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-muted">
            {t.personal.parts.map((p) => (
              <li key={p.part}>
                {PART_NAME[p.part]} ({Math.round((weights[p.part] ?? 0) * 100)}%):{" "}
                {Math.round(p.value * 100)}/100 · {p.label}
              </li>
            ))}
            {t.personal.missing.map((m) => (
              <li key={m.part}>
                {PART_NAME[m.part]}: insufficient data, left out ({m.why})
              </li>
            ))}
          </ul>
          <div className="mt-1 flex flex-wrap gap-3">
            <Link
              to="/topic/$id"
              params={{ id: t.topicId }}
              className="inline-flex min-h-11 items-center text-brand underline"
            >
              Open topic
            </Link>
            <button
              className="min-h-11 text-muted underline hover:text-bad"
              disabled={dismiss.isPending}
              onClick={() => dismiss.mutate()}
            >
              Not now (hide)
            </button>
          </div>
        </div>
      </details>
    </li>
  );
}

/** Personal study strategy (PRD V1.2-6, V1.2-7): four groups, each topic with its evidence. */
export function InsightsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["insights"], queryFn: api.insights });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const undo = useMutation({
    mutationFn: (id: string) => api.dismissTopic(id, true),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["insights"] }),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return null;
  const d = q.data;
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Your study strategy</h2>
      <p className="mt-1 text-sm text-muted">
        Priority = past-paper frequency 30% + marks/weight 25% + foundation 20% + your weakness 15%
        + time 10%. Parts without evidence are left out and the score is marked partial.{" "}
        {d.analytics.confidence.label === "insufficient"
          ? "There are no verified past-year papers yet, so frequency is not used for any topic. "
          : ""}
        Tap a topic for “Why this topic?”.{" "}
        <Link to="/intel" className="text-brand underline">
          See the exam evidence
        </Link>
      </p>
      {GROUPS.map((g) => {
        const list = d.groups[g.id];
        const shown = open[g.id] ? list : list.slice(0, 5);
        return (
          <section key={g.id} className="mt-4">
            <h3 className="text-sm font-semibold">
              {g.title} <span className="font-normal text-muted">({list.length})</span>
            </h3>
            <p className="text-xs text-muted">{g.hint}</p>
            {list.length === 0 ? (
              <p className="mt-1 text-sm text-muted">None right now.</p>
            ) : (
              <ol className="mt-1 divide-y divide-line">
                {shown.map((t, i) => (
                  <Row key={t.topicId} t={t} rank={i + 1} weights={d.weights} />
                ))}
              </ol>
            )}
            {list.length > 5 && (
              <button
                className="min-h-11 text-sm text-brand underline"
                onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}
              >
                {open[g.id] ? "Show top 5" : `Show all ${list.length}`}
              </button>
            )}
          </section>
        );
      })}
      {d.dismissed.length > 0 && (
        <p className="mt-3 text-xs text-muted">
          Hidden by you:{" "}
          {d.dismissed.map((x, i) => (
            <span key={x.topicId}>
              {i > 0 && ", "}
              {x.topic}{" "}
              <button className="min-h-11 underline" onClick={() => undo.mutate(x.topicId)}>
                show again
              </button>
            </span>
          ))}
        </p>
      )}
      <p className="mt-3 text-xs text-muted">
        {d.note} Calculated {new Date(d.calculatedAt).toLocaleString()} ({d.algorithmVersion}).
      </p>
    </Card>
  );
}
