import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, type SortDecision, type SortRunSummary, type SortScope } from "../lib/api";
import { useTopicOptions } from "../pages/Library";
import { Card, btnPrimary, btnSecondary } from "./ui";

const ACTIVE = new Set(["queued", "running", "paused"]);
const STATE_LABEL: Record<SortRunSummary["state"], string> = {
  queued: "Starting",
  running: "Sorting",
  paused: "Paused",
  done: "Finished",
  failed: "Stopped",
  applied: "Applied",
};
const TRIGGER_LABEL: Record<string, string> = {
  you: "Started by you",
  upload: "After an upload",
  collection: "After a collection run",
  schedule: "On schedule",
};
const DECISION_LABEL: Record<SortDecision["decision"], string> = {
  move: "Moves",
  review: "To review",
  stay: "Stays",
  failed: "AI failed",
};

function useChapters() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const examId = profile.data?.profile?.examId;
  const syllabus = useQuery({
    queryKey: ["syllabus", examId],
    queryFn: () => api.syllabus(examId!),
    enabled: !!examId,
  });
  return syllabus.data?.subjects ?? [];
}

/** "Sort questions": the app checks which topic each past question belongs to. */
export function SortQuestions() {
  const qc = useQueryClient();
  const subjects = useChapters();
  const topics = useTopicOptions();
  const label = (id: string | null) =>
    id ? (topics.find((t) => t.id === id)?.label ?? id) : "None of the offered topics";
  const [which, setWhich] = useState("all");
  const [into, setInto] = useState("any");
  const [preview, setPreview] = useState(true);

  const class11 = useMemo(
    () =>
      subjects.flatMap((s) => s.chapters.filter((c) => /class 11/i.test(c.name)).map((c) => c.id)),
    [subjects],
  );

  const overview = useQuery({
    queryKey: ["sort-runs"],
    queryFn: api.sortRuns,
    refetchInterval: (q) => (q.state.data?.runs.some((r) => ACTIVE.has(r.state)) ? 3000 : false),
  });
  const latest = overview.data?.runs[0];
  const detail = useQuery({
    queryKey: ["sort-run", latest?.id, latest?.done, latest?.state],
    queryFn: () => api.sortRun(latest!.id),
    enabled: !!latest && latest.total > 0,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["sort-runs"] });
    void qc.invalidateQueries({ queryKey: ["intel-review"] });
    void qc.invalidateQueries({ queryKey: ["intel"] });
  };

  const start = useMutation({
    mutationFn: () => {
      const scope: SortScope = {};
      if (which.startsWith("s:")) scope.subjectIds = [which.slice(2)];
      if (which.startsWith("c:")) scope.chapterIds = [which.slice(2)];
      if (into === "class11") scope.intoChapterIds = class11;
      return api.startSort({ scope, dry: preview });
    },
    onSuccess: refresh,
  });
  const act = useMutation({
    mutationFn: ({ kind, id }: { kind: "apply" | "stop" | "resume"; id: string }) =>
      kind === "apply"
        ? api.applySort(id)
        : kind === "stop"
          ? api.stopSort(id)
          : api.resumeSort(id),
    onSuccess: refresh,
  });

  const busy = !!latest && ACTIVE.has(latest.state);
  const acc = overview.data?.accuracy;
  const shown = (detail.data?.items ?? [])
    .filter((d) => d.decision !== "stay")
    .slice(-40)
    .reverse();

  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Sort questions</h2>
      <p className="mt-1 text-sm text-muted">
        The app checks which topic each past question really belongs to. Keywords pick the questions
        that may sit in the wrong place, then the AI decides. Only confident answers move; unsure
        ones wait for you below. It also runs by itself after every upload and collection.
      </p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block text-muted">Questions to check</span>
          <select
            className="w-full rounded-lg border border-line bg-surface px-3 py-2"
            value={which}
            onChange={(e) => setWhich(e.target.value)}
          >
            <option value="all">All subjects</option>
            {subjects.map((s) => (
              <optgroup key={s.id} label={s.name}>
                <option value={`s:${s.id}`}>All of {s.name}</option>
                {s.chapters.map((c) => (
                  <option key={c.id} value={`c:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted">Move them into</span>
          <select
            className="w-full rounded-lg border border-line bg-surface px-3 py-2"
            value={into}
            onChange={(e) => setInto(e.target.value)}
          >
            <option value="any">Any better topic</option>
            {class11.length > 0 && (
              <option value="class11">Class 11 chapters only ({class11.length})</option>
            )}
          </select>
        </label>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
        Preview first: show what would change, change nothing until I apply it
      </label>
      <button
        className={`${btnPrimary} mt-3`}
        disabled={busy || start.isPending}
        onClick={() => start.mutate()}
      >
        {start.isPending ? "Finding questions…" : preview ? "Preview sorting" : "Sort now"}
      </button>
      {start.error && <p className="mt-1 text-sm text-bad">{(start.error as Error).message}</p>}

      {latest && (
        <div className="mt-4 rounded-lg border border-line p-3">
          <p className="text-sm">
            <span className="font-medium">
              {STATE_LABEL[latest.state]}
              {latest.dry ? " (preview)" : ""}
            </span>{" "}
            <span className="text-muted">
              · {TRIGGER_LABEL[latest.trigger] ?? latest.trigger} ·{" "}
              {new Date(latest.createdAt).toLocaleString()}
            </span>
          </p>
          {latest.total > 0 && (
            <>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-line"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={latest.total}
                aria-valuenow={latest.done}
                aria-label="Sorting progress"
              >
                <div
                  className="h-full bg-brand transition-[width] duration-300"
                  style={{ width: `${Math.round((latest.done / latest.total) * 100)}%` }}
                />
              </div>
              <p className="mt-1 text-sm">
                {latest.done} of {latest.total} checked ·{" "}
                <span className="text-ok">
                  {latest.moved} {latest.dry && latest.state !== "applied" ? "would move" : "moved"}
                </span>{" "}
                · <span className="text-warn">{latest.toReview} to review</span> · {latest.stayed}{" "}
                stay
                {latest.failed > 0 && <> · {latest.failed} AI failed</>}
              </p>
            </>
          )}
          {latest.message && <p className="mt-1 text-sm text-muted">{latest.message}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            {latest.state === "paused" && (
              <button
                className={btnSecondary}
                onClick={() => act.mutate({ kind: "resume", id: latest.id })}
              >
                Continue now
              </button>
            )}
            {busy && (
              <button
                className={btnSecondary}
                onClick={() => act.mutate({ kind: "stop", id: latest.id })}
              >
                Stop sorting
              </button>
            )}
            {latest.dry && latest.state === "done" && latest.moved + latest.toReview > 0 && (
              <button
                className={btnPrimary}
                disabled={act.isPending}
                onClick={() => act.mutate({ kind: "apply", id: latest.id })}
              >
                Apply {latest.moved} moves and {latest.toReview} reviews
              </button>
            )}
          </div>
          {act.error && <p className="mt-1 text-sm text-bad">{(act.error as Error).message}</p>}
          {shown.length > 0 && (
            <ul className="mt-3 divide-y divide-line text-sm">
              {shown.map((d) => (
                <li key={d.id} className="py-2">
                  <span className="block truncate">{d.stem}</span>
                  <span className="block text-xs text-muted">
                    <span className={d.decision === "move" ? "text-ok" : "text-warn"}>
                      {DECISION_LABEL[d.decision]}
                    </span>{" "}
                    · {label(d.from)} → {label(d.to)} · AI {d.confidence.toFixed(2)}
                    {d.note ? ` · ${d.note}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="mt-3 text-sm text-muted">
        {acc && acc.checked > 0 ? (
          <>
            AI accuracy on suggestions you checked: {acc.right} of {acc.checked} right (
            {Math.round((acc.share ?? 0) * 100)}%)
            {acc.bands
              .filter((b) => b.checked > 0)
              .map((b) => ` · ${b.band}: ${b.right}/${b.checked}`)
              .join("")}
            . Your corrections are shown to the AI as examples next time.
          </>
        ) : (
          <>
            AI accuracy: not measured yet. Accept or correct a few suggestions below and it fills
            in; your corrections are also shown to the AI as examples.
          </>
        )}
      </p>
    </Card>
  );
}
