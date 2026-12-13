import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type MappingReviewItem } from "../lib/api";
import { useTopicOptions } from "../pages/Library";
import { AiTag } from "./AiExplain";
import { SortQuestions } from "./SortQuestions";
import { Card, btnPrimary, btnSecondary, QuestionText } from "./ui";

const BAND_TONE: Record<string, string> = {
  high: "text-ok",
  medium: "text-warn",
  low: "text-bad",
};

function Item({
  item,
  topics,
}: {
  item: MappingReviewItem;
  topics: { id: string; label: string }[];
}) {
  const qc = useQueryClient();
  const current = item.history.find((m) => m.status === "accepted");
  const [topicId, setTopicId] = useState(
    item.proposed?.primaryTopicId ?? current?.primaryTopicId ?? "",
  );
  const [showRaw, setShowRaw] = useState(false);
  const decide = useMutation({
    mutationFn: (b: { decision: "accept" | "correct" | "reject"; topicId?: string }) =>
      api.intelReview(item.id, b),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["intel-review"] });
      void qc.invalidateQueries({ queryKey: ["intel"] });
    },
  });
  const label = (id: string | undefined) =>
    id ? (topics.find((t) => t.id === id)?.label ?? id) : "none";
  const q = item.question;
  const sel = `map-${item.id}`;
  return (
    <li className="py-4">
      <p className="text-xs text-muted">
        {q?.id} · {item.reason}
      </p>
      <QuestionText stem={q?.stem ?? ""} className="mt-1 text-sm" />
      {q && q.options.length > 0 && (
        <ul className="mt-1 text-xs text-muted">
          {q.options.map((o) => (
            <li key={o.key}>
              {o.key}) {o.text}
            </li>
          ))}
        </ul>
      )}
      <dl className="mt-2 grid grid-cols-1 gap-1 text-sm md:grid-cols-[9rem_minmax(0,1fr)]">
        <dt className="text-muted">Mapped now</dt>
        <dd>
          {label(current?.primaryTopicId)}
          {current && <span className="text-xs text-muted"> ({current.method})</span>}
        </dd>
        <dt className="flex items-center gap-1 text-muted">
          <AiTag /> suggests
        </dt>
        <dd>
          {item.proposed ? (
            <>
              {label(item.proposed.primaryTopicId)}{" "}
              <span className={`text-xs ${BAND_TONE[item.proposed.band ?? "low"]}`}>
                confidence {item.proposed.confidence?.toFixed(2)} ({item.proposed.band})
              </span>
              {item.proposed.secondaryTopicIds.length > 0 && (
                <span className="block text-xs text-muted">
                  Also tests: {item.proposed.secondaryTopicIds.map(label).join(", ")}
                </span>
              )}
              {item.proposed.rationale && (
                <span className="block text-xs text-muted">{item.proposed.rationale}</span>
              )}
            </>
          ) : (
            <span className="text-bad">No usable suggestion (output failed the checks)</span>
          )}
        </dd>
      </dl>
      {item.run && (
        <p className="mt-1 text-xs text-muted">
          {item.run.provider} · {item.run.model} · prompt {item.run.promptVersion}{" "}
          <button className="min-h-11 underline" onClick={() => setShowRaw((s) => !s)}>
            {showRaw ? "Hide" : "Show"} raw AI output
          </button>
        </p>
      )}
      {showRaw && item.run && (
        <pre className="mt-1 max-h-48 overflow-auto rounded bg-canvas p-2 text-xs whitespace-pre-wrap">
          {item.run.rawOutput ?? "(no reply)"}
          {item.run.errors.length > 0 && `\n\nChecks failed:\n- ${item.run.errors.join("\n- ")}`}
        </pre>
      )}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        {item.proposed && (
          <button
            className={btnPrimary}
            disabled={decide.isPending}
            onClick={() => decide.mutate({ decision: "accept" })}
          >
            Accept suggestion
          </button>
        )}
        <div className="min-w-0 flex-1 basis-60">
          <label htmlFor={sel} className="block text-xs text-muted">
            Or set the correct topic
          </label>
          <select
            id={sel}
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            className="min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-sm"
          >
            <option value="">Choose a topic</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <button
          className={btnSecondary}
          disabled={decide.isPending || !topicId}
          onClick={() => decide.mutate({ decision: "correct", topicId })}
        >
          Save topic
        </button>
        <button
          className="min-h-11 px-2 text-sm text-muted underline"
          disabled={decide.isPending}
          onClick={() => decide.mutate({ decision: "reject" })}
        >
          {item.proposed ? "Reject suggestion" : "Keep current mapping"}
        </button>
      </div>
      {decide.error && <p className="mt-1 text-sm text-bad">{(decide.error as Error).message}</p>}
    </li>
  );
}

/** Content → Topic mapping: AI-suggested syllabus mappings waiting for a person (PRD V1.2-3). */
export function MappingReview() {
  const qc = useQueryClient();
  const topics = useTopicOptions();
  const q = useQuery({ queryKey: ["intel-review"], queryFn: api.intelReviewQueue });
  const history = useQuery({
    queryKey: ["intel-review", "history"],
    queryFn: api.intelReviewHistory,
  });
  const run = useMutation({
    mutationFn: () => api.intelClassify({ sample: 6 }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["intel-review"] }),
  });
  return (
    <>
      <SortQuestions />
      <Card className="mb-4">
        <h2 className="font-semibold">Topic mapping review</h2>
        <p className="mt-1 text-sm text-muted">
          The AI suggests which syllabus topic each question tests. A suggestion is checked against
          the syllabus first (unknown topics or wrong chapter/subject are thrown out) and changes
          nothing until you accept it. Low-confidence questions stay unclassified until you decide.
          Every decision is kept with who made it and what it replaced, so the topic statistics can
          be recalculated.
        </p>
        <button
          className={`${btnSecondary} mt-3`}
          disabled={run.isPending}
          onClick={() => run.mutate()}
        >
          {run.isPending ? "Asking the AI…" : "Classify 6 more questions"}
        </button>
        {run.error && <p className="mt-1 text-sm text-bad">{(run.error as Error).message}</p>}
      </Card>
      <Card className="mb-4">
        <h3 className="font-semibold">Waiting for you ({q.data?.items.length ?? 0})</h3>
        {q.data && q.data.items.length === 0 && (
          <p className="mt-2 text-sm text-muted">Nothing waiting.</p>
        )}
        <ul className="divide-y divide-line">
          {q.data?.items.map((i) => (
            <Item key={i.id} item={i} topics={topics} />
          ))}
        </ul>
      </Card>
      {history.data && history.data.items.length > 0 && (
        <Card className="mb-4">
          <h3 className="font-semibold">Recent decisions</h3>
          <ul className="mt-2 divide-y divide-line text-sm">
            {history.data.items.map((i) => {
              const acc = i.history.find((m) => m.status === "accepted");
              return (
                <li key={i.id} className="py-2">
                  <span className="text-xs text-muted">
                    {i.question?.id} · {i.decision} by {i.reviewer}
                  </span>
                  <span className="block truncate">{i.question?.stem}</span>
                  <span className="block text-xs">
                    Now:{" "}
                    {topics.find((t) => t.id === acc?.primaryTopicId)?.label ?? acc?.primaryTopicId}
                    {i.note ? ` · "${i.note}"` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}
