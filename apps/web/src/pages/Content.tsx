import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ACQ_SOURCE_TYPE_LABELS,
  PROVENANCE_INFO,
  type AcqSourceType,
  type ProvenanceClass,
} from "@studyos/shared";
import {
  Card,
  Empty,
  ErrorNote,
  Loading,
  PageTitle,
  Pill,
  ProvenanceBadge,
  Stat,
  btnPrimary,
  btnSecondary,
  QuestionText,
} from "../components/ui";
import {
  api,
  type Candidate,
  type ContentOverview,
  type ImportResult,
  type TopicOption,
  type TriageCounts,
} from "../lib/api";
import { when } from "../lib/format";
import { MappingReview } from "../components/MappingReview";

const TABS = [
  { id: "overview", label: "Coverage" },
  { id: "review", label: "Review queue" },
  { id: "mapping", label: "Topic mapping" },
  { id: "add", label: "Add your own" },
  { id: "sources", label: "Sources" },
  { id: "radar", label: "Exam Radar" },
  { id: "log", label: "Activity" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function ContentPage() {
  const [tab, setTab] = useState<Tab>("overview");
  const qc = useQueryClient();
  const ov = useQuery({
    queryKey: ["content", "overview"],
    queryFn: api.content.overview,
    refetchInterval: (q) => (q.state.data?.running ? 3000 : false),
  });
  const run = useMutation({
    mutationFn: (kind: "acquire" | "radar") => api.content.run(kind),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content"] }),
  });

  if (ov.error) return <ErrorNote error={ov.error} />;
  if (!ov.data) return <Loading />;
  const o = ov.data;
  const busy = !!o.running || run.isPending;

  return (
    <>
      <PageTitle
        title="Content engine"
        sub="Finds past papers, model papers, notices and study material on the web, extracts the questions, and keeps track of where each one came from."
        actions={
          <div className="flex flex-wrap gap-2">
            <button className={btnSecondary} disabled={busy} onClick={() => run.mutate("radar")}>
              Check official pages
            </button>
            <button className={btnPrimary} disabled={busy} onClick={() => run.mutate("acquire")}>
              {o.running ? "Running…" : "Find more content"}
            </button>
          </div>
        }
      />
      {o.profileError && (
        <Card className="mb-4">
          <p className="text-sm text-bad">{o.profileError}</p>
        </Card>
      )}
      {run.error && (
        <div className="mb-4">
          <ErrorNote error={run.error} />
        </div>
      )}
      {o.running && (
        <Card className="mb-4">
          <p className="text-sm font-medium">
            {o.running.kind === "radar" ? "Checking official pages" : "Finding content"} since{" "}
            {when(o.running.startedAt)}
          </p>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs text-muted">
            {o.running.log.join("\n") || "Starting…"}
          </pre>
        </Card>
      )}

      <div role="tablist" className="mb-4 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-md border px-3 py-1.5 text-sm ${
              tab === t.id ? "border-brand bg-blue-50 text-brand" : "border-line bg-surface"
            }`}
          >
            {t.label}
            {t.id === "review" &&
              o.coverage.candidates.pending + o.coverage.candidates.disputed > 0 && (
                <span className="ml-1 text-muted">
                  ({o.coverage.candidates.pending + o.coverage.candidates.disputed})
                </span>
              )}
            {t.id === "radar" && o.newChanges > 0 && (
              <span className="ml-1 text-bad">({o.newChanges} new)</span>
            )}
          </button>
        ))}
      </div>

      {tab === "overview" && <Overview o={o} />}
      {tab === "review" && <Review />}
      {tab === "mapping" && <MappingReview />}
      {tab === "add" && <AddOwn onReview={() => setTab("review")} />}
      {tab === "sources" && <Sources />}
      {tab === "radar" && <Radar />}
      {tab === "log" && <Log />}
    </>
  );
}

function Overview({ o }: { o: ContentOverview }) {
  const c = o.coverage;
  const real = Object.entries(c.byClass)
    .filter(([k]) => k !== "ai_generated")
    .reduce((n, [, v]) => n + (v ?? 0), 0);
  const [showAll, setShowAll] = useState(false);
  const topics = showAll ? c.topics : c.topics.slice(0, 15);
  return (
    <>
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat
            label="Real questions in bank"
            value={real}
            note={`plus ${c.byClass.ai_generated ?? 0} AI-written`}
          />
          <Stat
            label="Waiting for review"
            value={c.candidates.pending + c.candidates.disputed}
            note={`${c.candidates.disputed} disputed, ${c.candidates.needsAnswer} kept without an answer`}
          />
          <Stat
            label="Topics with none"
            value={`${c.topicsWithNone} / ${c.topicCount}`}
            note={`${c.topicsWithFew} with only 1–2`}
          />
          <Stat
            label="Duplicates caught"
            value={c.candidates.duplicates}
            note={`${c.duplicateRate}% of extracted`}
          />
        </div>
      </Card>
      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="font-semibold">Questions by label</h2>
          <ul className="mt-3 space-y-1 text-sm">
            {(Object.keys(PROVENANCE_INFO) as ProvenanceClass[]).map((k) => (
              <li key={k} className="flex justify-between gap-2">
                <span>
                  <ProvenanceBadge cls={k} />
                </span>
                <span className="tabular-nums">{c.byClass[k] ?? 0}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            Only Official PYQs and corroborated third-party PYQs count towards past-year topic
            frequency.
          </p>
        </Card>
        <Card>
          <h2 className="font-semibold">Years covered</h2>
          {c.years.length === 0 ? (
            <p className="mt-2 text-sm text-muted">
              No real questions yet. Press “Find more content”.
            </p>
          ) : (
            <ul className="mt-3 space-y-1 text-sm">
              {c.years.map((y) => (
                <li key={String(y.year)} className="flex justify-between">
                  <span>{y.year ?? "Year unknown"}</span>
                  <span className="tabular-nums">{y.n}</span>
                </li>
              ))}
            </ul>
          )}
          <h2 className="mt-5 font-semibold">Sources that gave questions</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {Object.entries(c.sourcesWithQuestions).map(([k, v]) => (
              <li key={k} className="flex justify-between">
                <span>{ACQ_SOURCE_TYPE_LABELS[k as AcqSourceType] ?? k}</span>
                <span className="tabular-nums">{v}</span>
              </li>
            ))}
            {Object.keys(c.sourcesWithQuestions).length === 0 && (
              <li className="text-muted">None yet.</li>
            )}
          </ul>
          <p className="mt-3 text-xs text-muted">
            Web search: {o.searchProviders.join(", ") || "none (start it with pnpm run setup)"}. The
            local search engine needs no account or key.
          </p>
        </Card>
      </div>
      <Card>
        <h2 className="font-semibold">Topic coverage (fewest first)</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-2 pr-4 font-medium">Topic</th>
                <th className="py-2 pr-4 font-medium">Subject</th>
                <th className="py-2 pr-4 text-right font-medium">Real</th>
                <th className="py-2 pr-4 text-right font-medium">PYQ</th>
                <th className="py-2 pr-4 text-right font-medium">AI</th>
                <th className="py-2 text-right font-medium">To review</th>
              </tr>
            </thead>
            <tbody>
              {topics.map((t) => (
                <tr key={t.topicId} className="border-b border-line last:border-0">
                  <td className="py-1.5 pr-4">{t.topicName}</td>
                  <td className="py-1.5 pr-4 text-muted">{t.subjectName}</td>
                  <td
                    className={`py-1.5 pr-4 text-right tabular-nums ${t.real === 0 ? "text-bad" : ""}`}
                  >
                    {t.real}
                  </td>
                  <td className="py-1.5 pr-4 text-right tabular-nums">{t.pyq}</td>
                  <td className="py-1.5 pr-4 text-right tabular-nums text-muted">{t.ai}</td>
                  <td className="py-1.5 text-right tabular-nums">{t.pending}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {c.topics.length > 15 && (
          <button
            className="mt-3 text-sm text-brand underline"
            onClick={() => setShowAll(!showAll)}
          >
            {showAll ? "Show fewer" : `Show all ${c.topics.length} topics`}
          </button>
        )}
      </Card>
      {o.runs.length > 0 && (
        <Card className="mt-4">
          <h2 className="font-semibold">Recent runs</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {o.runs.map((r) => (
              <li key={r.id}>
                <span className="text-muted">{when(r.startedAt)}</span> · {r.kind} ·{" "}
                <Pill tone={r.status === "failed" ? "bad" : r.status === "running" ? "info" : "ok"}>
                  {r.status}
                </Pill>{" "}
                {r.stats &&
                  Object.entries(r.stats)
                    .filter(([, v]) => v)
                    .map(([k, v]) => `${k} ${v}`)
                    .join(", ")}
                {r.message && <span className="text-bad"> {r.message}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

type ImportRow = {
  key: string;
  label: string;
  status: "working" | "done" | "failed";
  result?: ImportResult;
  error?: string;
};

/** Add papers the person already has: drop PDFs, or paste links. */
function AddOwn({ onReview }: { onReview: () => void }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [dragging, setDragging] = useState(false);
  const busy = rows.some((r) => r.status === "working");

  const track = async (label: string, job: () => Promise<ImportResult>) => {
    const key = `${Date.now()}-${Math.random()}`;
    setRows((r) => [{ key, label, status: "working" }, ...r]);
    const set = (patch: Partial<ImportRow>) =>
      setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
    try {
      set({ status: "done", result: await job() });
    } catch (e) {
      set({ status: "failed", error: (e as Error).message });
    }
    qc.invalidateQueries({ queryKey: ["content"] });
  };

  const addFiles = async (files: FileList | File[]) => {
    // One at a time: each file is read and parsed on this computer.
    for (const f of Array.from(files)) await track(f.name, () => api.content.importFile(f));
  };

  const addLink = async () => {
    const u = url.trim();
    if (!u) return;
    setUrl("");
    setTitle("");
    await track(u, () => api.content.importLink(u, title.trim()));
  };

  return (
    <div className="space-y-4">
      <Card>
        <h2 className="font-medium">Add files</h2>
        <p className="mt-1 text-sm text-muted">
          Past papers, model papers or question sets you already have: PDF (scans too), saved web
          pages (.html) or text. The questions are read out and labelled as added by you.
        </p>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
          }}
          className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed px-4 py-8 text-sm ${
            dragging ? "border-brand bg-blue-50 text-brand" : "border-line text-muted"
          }`}
        >
          <span className="font-medium text-ink">Drop files here, or click to choose</span>
          <span className="mt-1 text-xs">PDF, HTML or TXT, up to 50 MB each</span>
          <input
            type="file"
            multiple
            accept=".pdf,.html,.htm,.txt"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </Card>

      <Card>
        <h2 className="font-medium">Add a link</h2>
        <p className="mt-1 text-sm text-muted">
          A page or PDF on the web. It is opened now; links on it are queued for the next “Find more
          content” run. Pages behind a login can't be read: download those yourself and add the file
          instead.
        </p>
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void addLink();
          }}
        >
          <label className="min-w-64 flex-1 text-sm">
            <span className="block text-xs text-muted">Web address</span>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…"
              type="url"
              required
              className="mt-1 w-full rounded-md border border-line px-2 py-1"
            />
          </label>
          <label className="min-w-48 text-sm">
            <span className="block text-xs text-muted">Title (optional)</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. IMU CET 2024 paper"
              className="mt-1 w-full rounded-md border border-line px-2 py-1"
            />
          </label>
          <button className={btnPrimary} type="submit" disabled={!url.trim()}>
            Add link
          </button>
        </form>
      </Card>

      {rows.length > 0 && (
        <Card>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-medium">Added this session</h2>
            {!busy && rows.some((r) => (r.result?.toReview ?? 0) > 0) && (
              <button className={btnSecondary} onClick={onReview}>
                Open review queue
              </button>
            )}
          </div>
          <ul className="mt-2 divide-y divide-line text-sm">
            {rows.map((r) => (
              <li key={r.key} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-all font-medium">{r.result?.title ?? r.label}</span>
                  {r.status === "working" && <Pill tone="info">Reading…</Pill>}
                  {r.status === "failed" && <Pill tone="bad">Not added</Pill>}
                  {r.status === "done" && r.result?.queued && (
                    <Pill tone="info">Saved, reading in the cloud</Pill>
                  )}
                  {r.status === "done" && !r.result?.queued && (
                    <Pill tone={r.result!.found ? "ok" : "warn"}>
                      {r.result!.found} question{r.result!.found === 1 ? "" : "s"} found
                    </Pill>
                  )}
                </div>
                {r.result && r.result.found > 0 && (
                  <p className="mt-1 text-muted">
                    {r.result.added} added to practice, {r.result.toReview} waiting for review
                    {r.result.duplicates ? `, ${r.result.duplicates} already known` : ""}.
                  </p>
                )}
                {r.result?.note && (
                  <p className={`mt-1 ${r.result.queued ? "text-muted" : "text-warn"}`}>
                    {r.result.note}
                  </p>
                )}
                {r.error && <p className="mt-1 text-bad">{r.error}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

const REVIEW_STATES = [
  { id: "pending_review", label: "To review" },
  { id: "needs_answer", label: "Answer needed" },
  { id: "disputed", label: "Sources disagree" },
  { id: "approved", label: "In question bank" },
  { id: "rejected", label: "Rejected" },
  { id: "duplicate", label: "Duplicates" },
  { id: "on_hold", label: "Damaged copies" },
] as const;
type ReviewState = (typeof REVIEW_STATES)[number]["id"];

function Review() {
  const [state, setState] = useState<ReviewState>("pending_review");
  const [offset, setOffset] = useState(0);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["content", "candidates", state, offset],
    queryFn: () => api.content.candidates(state, offset),
  });
  const topics = useQuery({
    queryKey: ["content", "topics"],
    queryFn: api.content.topics,
    staleTime: Infinity,
  });
  const keepReady = useMutation({
    mutationFn: api.content.approveReady,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content"] }),
  });
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2 text-sm" role="tablist" aria-label="Question state">
        {REVIEW_STATES.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={state === s.id}
            onClick={() => {
              setState(s.id);
              setOffset(0);
            }}
            className={`rounded-md border px-3 py-1 ${state === s.id ? "border-brand text-brand" : "border-line"}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="mb-3 text-sm text-muted">
        {state === "needs_answer"
          ? "Questions you kept whose answer is not known yet. They join practice as soon as you pick an answer."
          : "Questions the engine found that are not in your practice bank yet. Pick a suggested topic or leave it: a question without a topic goes to “Not sorted yet”, and one without an answer waits under “Answer needed”. The source label always stays."}
      </p>
      {state === "pending_review" && <AutoTriage />}
      {state === "needs_answer" && <FindAnswers />}
      {state === "on_hold" && (
        <p className="mb-3 text-sm text-muted">
          These copies lost maths symbols, options or words when they were read. They stay out of
          practice and out of your queue. A cleaner copy of the same paper replaces them; you can
          also fix one here and keep it.
        </p>
      )}
      {state === "pending_review" && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <button
            className={btnSecondary}
            disabled={keepReady.isPending}
            onClick={() => keepReady.mutate()}
          >
            {keepReady.isPending ? "Keeping…" : "Keep every question that has an answer"}
          </button>
          {keepReady.data && (
            <span className="text-sm text-muted">
              Added {keepReady.data.added} to the bank, each under its best topic (marked
              unverified).
            </span>
          )}
          {keepReady.error && <ErrorNote error={keepReady.error} />}
        </div>
      )}
      {q.error && <ErrorNote error={q.error} />}
      {!q.data ? (
        <Loading />
      ) : q.data.candidates.length === 0 ? (
        <Empty title="Nothing here">Run “Find more content” to look for questions.</Empty>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted">
            {offset + 1}–{offset + q.data.candidates.length} of {q.data.total}
          </p>
          <div className="space-y-3">
            {q.data.candidates.map((c) => (
              <CandidateCard
                key={c.id}
                c={c}
                topics={topics.data?.topics ?? []}
                readOnly={state === "approved" || state === "duplicate"}
              />
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button
              className={btnSecondary}
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - 30))}
            >
              Previous
            </button>
            <button
              className={btnSecondary}
              disabled={offset + 30 >= q.data.total}
              onClick={() => setOffset(offset + 30)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </>
  );
}

/** Pick a topic: the best matches as one-tap choices, or search the whole syllabus. */
function TopicPicker({
  c,
  topics,
  value,
  onChange,
}: {
  c: Candidate;
  topics: TopicOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const chosen = topics.find((t) => t.id === value);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length
    ? topics
        .filter((t) => {
          const s = `${t.subject} ${t.chapter} ${t.name}`.toLowerCase();
          return words.every((w) => s.includes(w));
        })
        .slice(0, 8)
    : [];
  const chip = (active: boolean) =>
    `rounded-md border px-2 py-1 text-left text-xs ${active ? "border-brand bg-blue-50 text-brand" : "border-line bg-surface hover:border-brand"}`;
  return (
    <fieldset className="text-sm">
      <legend className="text-xs text-muted">
        Topic{" "}
        {chosen ? (
          <span className="text-ink">
            : {chosen.subject} › {chosen.chapter} › {chosen.name}
          </span>
        ) : (
          "(optional: unpicked goes to “Not sorted yet”)"
        )}
      </legend>
      {c.suggestions.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1.5">
          {c.suggestions.map((s) => (
            <button
              type="button"
              key={s.topicId}
              aria-pressed={value === s.topicId}
              className={chip(value === s.topicId)}
              onClick={() => onChange(value === s.topicId ? "" : s.topicId)}
              title={`${s.subject} › ${s.chapter} · match ${s.score}%`}
            >
              {s.name} <span className="text-muted">· {s.subject}</span>
            </button>
          ))}
        </div>
      )}
      <label className="mt-1.5 block">
        <span className="sr-only">Search all topics</span>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search all topics, e.g. capacitor"
          className="w-full max-w-sm rounded-md border border-line px-2 py-1 text-sm"
        />
      </label>
      {matches.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1.5">
          {matches.map((t) => (
            <button
              type="button"
              key={t.id}
              aria-pressed={value === t.id}
              className={chip(value === t.id)}
              onClick={() => {
                onChange(t.id);
                setSearch("");
              }}
            >
              {t.name}{" "}
              <span className="text-muted">
                · {t.subject} › {t.chapter}
              </span>
            </button>
          ))}
        </div>
      )}
      {words.length > 0 && matches.length === 0 && (
        <p className="mt-1 text-xs text-muted">No topic matches “{search}”.</p>
      )}
    </fieldset>
  );
}

function CandidateCard({
  c,
  topics,
  readOnly,
}: {
  c: Candidate;
  topics: TopicOption[];
  readOnly: boolean;
}) {
  const qc = useQueryClient();
  const [answer, setAnswer] = useState(c.answerKey ?? "");
  // Pre-select a confident match; otherwise leave it to the reviewer.
  const [topicId, setTopicId] = useState(
    c.topicId && (c.state === "needs_answer" || (c.topicScore ?? 0) >= 30) ? c.topicId : "",
  );
  const [stem, setStem] = useState(c.stem);
  const [opts, setOpts] = useState(c.options);
  const [editing, setEditing] = useState(false);
  const optsChanged = opts.some((o, i) => o.text.trim() !== c.options[i]?.text);
  const needsMark = c.parseWarnings.some((w) => /underlined|blank|cut off|Page text/.test(w));
  const refresh = () => qc.invalidateQueries({ queryKey: ["content"] });
  const approve = useMutation({
    mutationFn: () =>
      api.content.approve(c.id, {
        answerKey: answer || undefined,
        topicId: topicId || undefined,
        stem: stem.trim() !== c.stem ? stem.trim() : undefined,
        options: optsChanged ? opts.map((o) => ({ key: o.key, text: o.text.trim() })) : undefined,
      }),
    onSuccess: refresh,
  });
  const reject = useMutation({ mutationFn: () => api.content.reject(c.id), onSuccess: refresh });
  const answers = new Set([c.answerKey, ...c.variants.map((v) => v.answerKey)].filter(Boolean));
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <ProvenanceBadge cls={c.provenanceClass} />
        {c.year && <span>{c.year}</span>}
        <span>
          {c.publisher ?? "Unknown"}
          {c.page ? `, page ${c.page}` : ""}
          {c.questionNumber ? `, Q${c.questionNumber}` : ""}
        </span>
        <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="underline">
          source
        </a>
        {c.corroborations > 1 && <Pill tone="ok">found on {c.corroborations} sites</Pill>}
        {answers.size > 1 && <Pill tone="bad">sources disagree: {[...answers].join(" vs ")}</Pill>}
        {readOnly && c.topicName && <span>· {c.topicName}</span>}
      </div>
      {editing ? (
        <div className="mt-2">
          <label htmlFor={`stem-${c.id}`} className="block text-xs text-muted">
            Question text. First line: the directions (optional). Mark the underlined word as
            __word__ and a blank as ____.
          </label>
          <textarea
            id={`stem-${c.id}`}
            value={stem}
            onChange={(e) => setStem(e.target.value)}
            rows={4}
            className="mt-1 w-full rounded-md border border-line bg-surface px-2 py-1 text-sm"
          />
          <p className="text-xs text-muted">Preview:</p>
          <QuestionText stem={stem} className="mt-1" />
        </div>
      ) : (
        <QuestionText stem={stem} className="mt-2" />
      )}
      {editing ? (
        <div className="mt-2 space-y-1">
          {opts.map((o, i) => (
            <label key={o.key} className="flex items-center gap-2 text-sm">
              <span className="w-5 shrink-0">{o.key}.</span>
              <input
                value={o.text}
                aria-label={`Choice ${o.key}`}
                onChange={(e) =>
                  setOpts(opts.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))
                }
                className="min-h-[44px] w-full rounded-md border border-line bg-surface px-2 py-1"
              />
            </label>
          ))}
        </div>
      ) : (
        <ul className="mt-2 space-y-1 text-sm">
          {opts.map((o) => (
            <li key={o.key} className={o.key === answer ? "font-medium text-ok" : ""}>
              {o.key}. {o.text}
            </li>
          ))}
        </ul>
      )}
      {c.explanation && <p className="mt-2 text-sm text-muted">{c.explanation}</p>}
      {c.parseWarnings.length > 0 && (
        <p className="mt-2 text-xs text-warn">{c.parseWarnings.join(" ")}</p>
      )}
      {!readOnly && (
        <div className="mt-3 space-y-3">
          {(needsMark || editing || c.parseWarnings.length > 0 || c.state === "needs_answer") && (
            <button className={btnSecondary} onClick={() => setEditing((x) => !x)}>
              {editing ? "Done editing" : "Fix the question and choices"}
            </button>
          )}
          <TopicPicker c={c} topics={topics} value={topicId} onChange={setTopicId} />
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="block text-xs text-muted">
                Answer {c.answerEvidence ? `(source: ${c.answerEvidence})` : "(none in source)"}
              </span>
              <select
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                className="mt-1 rounded-md border border-line px-2 py-1"
              >
                <option value="">Not known yet</option>
                {c.options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.key}
                  </option>
                ))}
              </select>
            </label>
            <button
              className={btnPrimary}
              disabled={approve.isPending}
              onClick={() => approve.mutate()}
            >
              {answer ? "Add to question bank" : "Keep, answer later"}
            </button>
            <button
              className={btnSecondary}
              disabled={reject.isPending}
              onClick={() => reject.mutate()}
            >
              Reject
            </button>
          </div>
        </div>
      )}
      {(approve.error || reject.error) && (
        <div className="mt-2">
          <ErrorNote error={approve.error ?? reject.error} />
        </div>
      )}
    </Card>
  );
}

const STATE_TONE: Record<string, "ok" | "warn" | "bad" | "info" | "neutral"> = {
  parsed: "ok",
  extracted: "info",
  discovered: "neutral",
  fetch_failed: "bad",
  blocked: "warn",
  duplicate: "neutral",
  irrelevant: "neutral",
};

function Sources() {
  const [state, setState] = useState("");
  const [search, setSearch] = useState("");
  const q = useQuery({
    queryKey: ["content", "sources", state, search],
    queryFn: () => api.content.sources(state, search),
  });
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <select
          value={state}
          onChange={(e) => setState(e.target.value)}
          className="rounded-md border border-line px-2 py-1 text-sm"
          aria-label="State"
        >
          <option value="">All states</option>
          {[
            "discovered",
            "parsed",
            "extracted",
            "fetch_failed",
            "blocked",
            "duplicate",
            "irrelevant",
          ].map((s) => (
            <option key={s} value={s}>
              {s.replace("_", " ")}
            </option>
          ))}
        </select>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by URL or title"
          aria-label="Filter sources"
          className="rounded-md border border-line px-2 py-1 text-sm"
        />
      </div>
      {!q.data ? (
        <Loading />
      ) : q.data.sources.length === 0 ? (
        <Empty title="No sources yet">Run “Find more content”.</Empty>
      ) : (
        <Card>
          <ul className="divide-y divide-line text-sm">
            {q.data.sources.map((s) => (
              <li key={s.id} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={STATE_TONE[s.state] ?? "neutral"}>{s.state.replace("_", " ")}</Pill>
                  <Pill tone={s.sourceType === "official" ? "ok" : "neutral"}>
                    {ACQ_SOURCE_TYPE_LABELS[s.sourceType as AcqSourceType] ?? s.sourceType}
                  </Pill>
                  {s.monitor && <Pill tone="info">watched</Pill>}
                  {s.questionsFound ? (
                    <span className="font-medium">{s.questionsFound} questions</span>
                  ) : null}
                  {s.year && <span className="text-muted">{s.year}</span>}
                </div>
                <a
                  href={s.canonicalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block break-all text-brand underline"
                >
                  {s.title || s.canonicalUrl}
                </a>
                <p className="text-xs text-muted">
                  {s.publisher} · {s.contentKind ?? "unknown kind"}
                  {s.extractionMethod && ` · ${s.extractionMethod}`}
                  {s.pageCount ? ` · ${s.pageCount} page(s)` : ""}
                  {s.lastCheckedAt && ` · checked ${when(s.lastCheckedAt)}`}
                  {s.discoveryQuery && ` · found by search “${s.discoveryQuery}”`}
                </p>
                {s.lastError && <p className="text-xs text-bad">{s.lastError}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Radar() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["content", "changes"], queryFn: api.content.changes });
  const seen = useMutation({
    mutationFn: (id: string) => api.content.seen(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content"] }),
  });
  if (!q.data) return <Loading />;
  if (!q.data.changes.length)
    return (
      <Empty title="No changes recorded yet">
        Press “Check official pages”. The first check records each page; later checks report what
        changed.
      </Empty>
    );
  return (
    <div className="space-y-3">
      {q.data.changes.map((c) => (
        <Card key={c.id}>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {c.status === "new" && <Pill tone="bad">new</Pill>}
            <span className="text-muted">{when(c.detectedAt)}</span>
            <a
              href={c.url}
              target="_blank"
              rel="noreferrer"
              className="break-all text-brand underline"
            >
              {c.title || c.url}
            </a>
          </div>
          <p className="mt-2 text-sm">{c.summary}</p>
          {c.addedLinks.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm">
              {c.addedLinks.slice(0, 12).map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noreferrer" className="underline">
                    {l.text || l.url}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {c.status === "new" && (
            <button className={`${btnSecondary} mt-3`} onClick={() => seen.mutate(c.id)}>
              Mark as seen
            </button>
          )}
        </Card>
      ))}
    </div>
  );
}

function Log() {
  const [failed, setFailed] = useState(true);
  const q = useQuery({
    queryKey: ["content", "events", failed],
    queryFn: () => api.content.events(failed),
  });
  return (
    <>
      <label className="mb-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={failed} onChange={(e) => setFailed(e.target.checked)} />
        Show only failures
      </label>
      {!q.data ? (
        <Loading />
      ) : q.data.events.length === 0 ? (
        <Empty title={failed ? "No failures" : "No activity yet"} />
      ) : (
        <Card>
          <ul className="divide-y divide-line text-xs">
            {q.data.events.map((e) => (
              <li key={e.id} className="py-1.5">
                <span className={e.ok ? "text-ok" : "text-bad"}>{e.ok ? "ok" : "failed"}</span> ·{" "}
                {e.stage} · <span className="text-muted">{when(e.at)}</span>
                {e.httpStatus ? ` · HTTP ${e.httpStatus}` : ""}
                <div className="break-all">{e.target}</div>
                {e.message && <div className="text-muted">{e.message}</div>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

/** The triage script: files the queue by rules, leaves only unclear questions for you. */
function AutoTriage() {
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ["content", "triage"], queryFn: api.content.triage });
  const run = useMutation({
    mutationFn: (dry: boolean) => api.content.runTriage(dry),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content"] }),
  });
  const undo = useMutation({
    mutationFn: (runId: string) => api.content.undoTriage(runId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content"] }),
  });
  const last = info.data?.runs.find((r) => !r.dry && r.undone < r.total - r.unsure);
  const a = info.data?.accuracy;
  const shown = run.data;
  const line = (c: TriageCounts) =>
    [
      [c.sorted, "added to your bank (marked unverified)"],
      [c.noAnswer, "moved to “Answer needed” (no answer in the source)"],
      [c.damaged, "moved to “Damaged copies”"],
      [c.duplicate, "duplicates of questions you have"],
      [c.junk, "not questions (rejected)"],
      [c.unsure, "left here for you"],
    ] as const;
  return (
    <Card className="mb-4">
      <h3 className="font-semibold">Clear the queue by script</h3>
      <p className="mt-1 text-sm text-muted">
        Rules check every waiting question: duplicates, junk, damaged copies, missing answers, and
        the topic (clue words for every topic plus your own sorted questions). Only questions the
        script is unsure about stay here. No AI is used. Every move can be undone.
      </p>
      {a && a.tested > 0 && (
        <p className="mt-2 text-sm">
          Tested on {a.tested} questions already sorted: when the script is sure ({a.sureShare}% of
          them), it picks the right chapter {a.sureChapter}% and the exact topic {a.sureTopic}% of
          the time.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={btnSecondary} disabled={run.isPending} onClick={() => run.mutate(true)}>
          {run.isPending && run.variables ? "Checking…" : "Preview"}
        </button>
        <button className={btnPrimary} disabled={run.isPending} onClick={() => run.mutate(false)}>
          {run.isPending && !run.variables ? "Clearing…" : "Clear the queue"}
        </button>
        {last && (
          <button
            className={btnSecondary}
            disabled={undo.isPending}
            onClick={() => undo.mutate(last.runId)}
          >
            {undo.isPending ? "Undoing…" : "Undo the last clear-up"}
          </button>
        )}
      </div>
      {shown && (
        <div className="mt-3 text-sm">
          <p className="font-medium">
            {shown.dry ? "Preview: nothing changed yet." : "Done."} {shown.total} questions checked:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {line(shown)
              .filter(([n]) => n > 0)
              .map(([n, what]) => (
                <li key={what}>
                  {n} {what}
                </li>
              ))}
          </ul>
        </div>
      )}
      {undo.data && <p className="mt-2 text-sm">Put {undo.data.undone} questions back.</p>}
      {(run.error || undo.error) && <ErrorNote error={run.error ?? undo.error} />}
    </Card>
  );
}

/** Answers for questions whose paper printed none: your bank first, then two AIs that must agree. */
function FindAnswers() {
  const qc = useQueryClient();
  const info = useQuery({
    queryKey: ["content", "answers"],
    queryFn: api.content.answers,
    refetchInterval: 30_000,
  });
  const start = useMutation({
    mutationFn: api.content.fillAnswers,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content"] }),
  });
  const undo = useMutation({
    mutationFn: (id: string) => api.content.undoAnswers(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["content"] }),
  });
  const d = info.data;
  return (
    <Card className="mb-4">
      <h3 className="font-semibold">Find the missing answers</h3>
      <p className="mt-1 text-sm text-muted">
        First the script looks for the same question already answered in your bank. If there is
        none, two different free AI services solve it separately, and the answer is kept only when
        both agree. These questions then join practice, labelled “answer worked out by AI, not from
        the paper” and unverified. When they disagree, the question stays here. This runs by itself
        every 30 minutes within the free AI limits.
      </p>
      {d && (
        <p className="mt-2 text-sm">
          So far: {d.fromBank} answered from your bank, {d.byAi} answered by two AIs that agreed,{" "}
          {d.byClaude ?? 0} worked out by Claude, {d.unsure} left here because the AIs disagreed or
          could not tell.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={btnPrimary} disabled={start.isPending} onClick={() => start.mutate()}>
          {start.data ? "Working in the background…" : "Find answers now"}
        </button>
        {d?.lastRunId && (
          <button
            className={btnSecondary}
            disabled={undo.isPending}
            onClick={() => undo.mutate(d.lastRunId!)}
          >
            Undo the last batch
          </button>
        )}
      </div>
      {undo.data && (
        <p className="mt-2 text-sm">Took the answer off {undo.data.undone} questions.</p>
      )}
      {(start.error || undo.error) && <ErrorNote error={start.error ?? undo.error} />}
    </Card>
  );
}
