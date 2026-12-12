import { AiExplain } from "../components/AiExplain";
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
  QuestionText,
} from "../components/ui";
import { api } from "../lib/api";

type View = MistakeStatus | "active" | "all" | "due";
const FILTERS: { id: View; label: string }[] = [
  { id: "due", label: "Due today" },
  { id: "active", label: "All open" },
  { id: "resolved", label: "Resolved" },
  { id: "all", label: "All" },
];

export function MistakesPage() {
  const [filter, setFilter] = useState<View>("due");
  const list = useQuery({ queryKey: ["mistakes", filter], queryFn: () => api.mistakes(filter) });
  // When nothing is due, say how many are waiting and when the next comes back.
  const open = useQuery({
    queryKey: ["mistakes", "active"],
    queryFn: () => api.mistakes("active"),
    enabled: filter === "due" && list.data?.mistakes.length === 0,
  });
  const waiting = open.data?.mistakes ?? [];
  const nextDue = waiting.map((m) => m.dueAt).sort()[0];
  if (list.error) return <ErrorNote error={list.error} />;
  return (
    <>
      <PageTitle
        title="Mistake notebook"
        sub="Wrong answers and lucky guesses come back for revision 1, 3 and 7 days later. Get one right on each of those days and it is cleared."
      />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`min-h-11 rounded-md border px-3 text-sm ${filter === f.id ? "border-brand bg-blue-50 text-brand" : "border-line bg-surface"}`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.mistakes.length === 0 ? (
        <Empty
          title={
            filter === "due"
              ? "Nothing due today"
              : filter === "active"
                ? "Nothing to review"
                : "No mistakes here"
          }
        >
          {filter === "due" && waiting.length > 0 ? (
            <>
              {waiting.length} mistake{waiting.length === 1 ? " is" : "s are"} waiting for a later
              revision day
              {nextDue &&
                `; the next comes back on ${new Date(nextDue).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}`}
              .{" "}
              <button className="text-brand underline" onClick={() => setFilter("active")}>
                See all {waiting.length} open
              </button>
            </>
          ) : (
            <>
              {filter === "due"
                ? "Mistakes come back on their revision day. "
                : "Mistakes appear after you finish a practice set or mock. "}
              <Link to="/syllabus" className="text-brand underline">
                Practise a topic
              </Link>
            </>
          )}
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

const dayName = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

/** What the retry did to the revision schedule, in words. */
function scheduleNote(r: { correct: boolean; counted: boolean; mistake: MistakeDto }) {
  if (!r.correct) return "It comes back tomorrow.";
  if (r.mistake.status === "resolved") return "Right on all three revision days: cleared.";
  if (!r.counted)
    return `Not due until ${dayName(r.mistake.dueAt)}; answering early does not count.`;
  return `Next revision on ${dayName(r.mistake.dueAt)}.`;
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
          {m.status !== "resolved" && (
            <span className={m.due ? "font-medium text-warn" : "text-muted"}>
              Revision {Math.min(m.reviewStep + 1, 3)} of 3 ·{" "}
              {m.due ? "due today" : `next on ${dayName(m.dueAt)}`}
            </span>
          )}
        </div>
        <QuestionText stem={m.question.stem} className="font-medium" />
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
              {result.correct ? "Correct." : `Not yet. The answer is ${result.answerKey}.`}
            </strong>{" "}
            {scheduleNote(result)}
            {result.explanation && <p className="mt-1">{result.explanation}</p>}
          </div>
        )}
        {result && !result.correct && (
          <AiExplain questionId={m.question.id} chosen={m.lastSelected} />
        )}
        {result && (
          <a
            href={`/cards?mistake=${m.id}`}
            className="mt-2 inline-flex min-h-11 items-center text-sm text-brand underline"
          >
            Make a flashcard from this
          </a>
        )}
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
