import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  MISTAKE_CAUSES,
  MISTAKE_CAUSE_LABELS,
  type MistakeCause,
  type MistakeDto,
  type MistakeStatus,
} from "@studyos/shared";
import {
  Card,
  Empty,
  ErrorNote,
  Loading,
  PageTitle,
  Pill,
  ProvenanceBadge,
  btnSecondary,
} from "../components/ui";
import { api } from "../lib/api";

const FILTERS: { id: MistakeStatus | "active" | "all"; label: string }[] = [
  { id: "active", label: "To review" },
  { id: "resolved", label: "Resolved" },
  { id: "all", label: "All" },
];

export function MistakesPage() {
  const [filter, setFilter] = useState<MistakeStatus | "active" | "all">("active");
  const list = useQuery({ queryKey: ["mistakes", filter], queryFn: () => api.mistakes(filter) });
  if (list.error) return <ErrorNote error={list.error} />;
  return (
    <>
      <PageTitle
        title="Mistake notebook"
        sub="Wrong answers and lucky guesses are saved here. Retry a question; get it right to resolve it."
      />
      <div className="mb-4 flex gap-2" role="group" aria-label="Filter">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-md border px-3 py-1.5 text-sm ${filter === f.id ? "border-brand bg-blue-50 text-brand" : "border-line bg-surface"}`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.mistakes.length === 0 ? (
        <Empty title={filter === "active" ? "Nothing to review" : "No mistakes here"}>
          Mistakes appear after you finish a practice set or mock.{" "}
          <Link to="/syllabus" className="text-brand underline">
            Practise a topic
          </Link>
        </Empty>
      ) : (
        <ul className="space-y-4">
          {list.data.mistakes.map((m) => (
            <MistakeCard key={m.id} m={m} />
          ))}
        </ul>
      )}
    </>
  );
}

function MistakeCard({ m }: { m: MistakeDto }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState(m.note ?? "");
  const refresh = () => qc.invalidateQueries({ queryKey: ["mistakes"] });
  const retry = useMutation({
    mutationFn: (k: string) => api.retryMistake(m.id, k),
    onSuccess: refresh,
  });
  const patch = useMutation({
    mutationFn: (b: Parameters<typeof api.patchMistake>[1]) => api.patchMistake(m.id, b),
    onSuccess: refresh,
  });
  const result = retry.data;

  return (
    <li>
      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <Pill tone={m.status === "resolved" ? "ok" : m.status === "recurring" ? "bad" : "warn"}>
            {m.status === "recurring" ? "Recurring" : m.status === "resolved" ? "Resolved" : "Open"}
          </Pill>
          <span className="text-muted">
            {m.subject.name} · {m.topic.name} ·{" "}
            <Link to="/topic/$id" params={{ id: m.topic.id }} className="underline">
              topic
            </Link>
          </span>
          <ProvenanceBadge cls={m.question.provenanceClass} />
          {m.timesWrong > 0 && <span className="text-muted">wrong {m.timesWrong}×</span>}
        </div>
        <p className="font-medium">{m.question.stem}</p>
        <ul className="mt-3 space-y-2">
          {m.question.options.map((o) => {
            const isCorrect = result && o.key === result.answerKey;
            const isWrongPick = result && !result.correct && o.key === picked;
            return (
              <li key={o.key}>
                <button
                  disabled={!!result || retry.isPending}
                  onClick={() => {
                    setPicked(o.key);
                    retry.mutate(o.key);
                  }}
                  className={`w-full rounded-md border px-3 py-2 text-left text-sm ${
                    isCorrect
                      ? "border-ok bg-green-50"
                      : isWrongPick
                        ? "border-bad bg-red-50"
                        : "border-line hover:bg-canvas"
                  }`}
                >
                  <span className="mr-2 font-semibold">{o.key}.</span>
                  {o.text}
                  {m.lastSelected === o.key && !result && (
                    <span className="ml-2 text-xs text-muted">(your last answer)</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {result && (
          <div
            className={`mt-3 rounded-md p-3 text-sm ${result.correct ? "bg-green-50" : "bg-red-50"}`}
            role="status"
          >
            <strong>
              {result.correct
                ? "Correct. Marked resolved."
                : `Not yet. The answer is ${result.answerKey}.`}
            </strong>
            {result.explanation && <p className="mt-1">{result.explanation}</p>}
          </div>
        )}
        {!result && m.status !== "resolved" && m.question.explanation === null ? null : null}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`cause-${m.id}`} className="block text-xs font-medium text-muted">
              Why did it go wrong?
            </label>
            <select
              id={`cause-${m.id}`}
              value={m.cause ?? ""}
              onChange={(e) =>
                patch.mutate({ cause: (e.target.value || null) as MistakeCause | null })
              }
              className="mt-1 w-full rounded-md border border-line px-2 py-1.5 text-sm"
            >
              <option value="">Not set</option>
              {MISTAKE_CAUSES.map((c) => (
                <option key={c} value={c}>
                  {MISTAKE_CAUSE_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`note-${m.id}`} className="block text-xs font-medium text-muted">
              Note to self
            </label>
            <input
              id={`note-${m.id}`}
              value={note}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== (m.note ?? "") && patch.mutate({ note: note || null })}
              className="mt-1 w-full rounded-md border border-line px-2 py-1.5 text-sm"
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {m.status !== "resolved" ? (
            <button className={btnSecondary} onClick={() => patch.mutate({ status: "resolved" })}>
              Mark resolved
            </button>
          ) : (
            <button className={btnSecondary} onClick={() => patch.mutate({ status: "open" })}>
              Reopen
            </button>
          )}
        </div>
        {(retry.error || patch.error) && (
          <div className="mt-3">
            <ErrorNote error={retry.error ?? patch.error} />
          </div>
        )}
      </Card>
    </li>
  );
}
