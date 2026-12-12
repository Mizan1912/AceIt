import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PROVENANCE_INFO, type ProvenanceClass } from "@studyos/shared";
import {
  Card,
  ErrorNote,
  PageTitle,
  Pill,
  ProvenanceBadge,
  btnPrimary,
  btnSecondary,
  QuestionText,
} from "../components/ui";
import { api, type BankFacet, type BankFilters, type BankQuestion } from "../lib/api";

const PAGE = 25;

const ORIGIN_LABELS: Record<string, string> = {
  official: "Official site",
  third_party: "Third-party site",
  yours: "Added by you",
  studyos: "Built into StudyOS",
};
const VERIFIED_LABELS: Record<string, string> = { yes: "Checked", no: "Not checked yet" };

/** Filter dimensions, in panel order. */
const DIMENSIONS: {
  key: keyof BankFilters;
  label: string;
  facet: keyof import("../lib/api").BankList["facets"];
  name?: (f: BankFacet) => string;
}[] = [
  { key: "subject", label: "Subject", facet: "subjects" },
  { key: "chapter", label: "Chapter", facet: "chapters" },
  { key: "topic", label: "Topic", facet: "topics" },
  {
    key: "label",
    label: "Label",
    facet: "labels",
    name: (f) => PROVENANCE_INFO[f.id as ProvenanceClass]?.label ?? f.id,
  },
  {
    key: "origin",
    label: "Where it came from",
    facet: "origins",
    name: (f) => ORIGIN_LABELS[f.id] ?? f.id,
  },
  {
    key: "verified",
    label: "Answer checked",
    facet: "verified",
    name: (f) => VERIFIED_LABELS[f.id] ?? f.id,
  },
  { key: "source", label: "Source", facet: "sources" },
];

export function BankPage() {
  const [filters, setFilters] = useState<BankFilters>({});
  const [searchText, setSearchText] = useState("");
  const [offset, setOffset] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Search as you type, without a request per key.
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => ({ ...f, search: searchText.trim() || undefined }));
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  // "/" focuses search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(el.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const q = useQuery({
    queryKey: ["bank", filters, offset],
    queryFn: () => api.bank.list(filters, offset),
    placeholderData: (prev) => prev,
  });

  const setFilter = (key: keyof BankFilters, value: string | undefined) => {
    setFilters((f) => {
      const next = { ...f, [key]: value || undefined };
      // A narrower level only makes sense inside the wider one.
      if (key === "subject") {
        next.chapter = undefined;
        next.topic = undefined;
      }
      if (key === "chapter") next.topic = undefined;
      return next;
    });
    setOffset(0);
  };

  const facets = q.data?.facets;
  const nameOf = (d: (typeof DIMENSIONS)[number], id: string) => {
    const f = facets?.[d.facet].find((x) => x.id === id);
    return f ? (d.name ? d.name(f) : f.name) : id;
  };
  const active = DIMENSIONS.filter((d) => filters[d.key]);
  const total = q.data?.total ?? 0;

  return (
    <>
      <PageTitle
        title="Question bank"
        sub="Every question practice can use, with where it came from. Open one to see its answer, fix the answer or topic, or remove it."
      />
      <p className="-mt-2 mb-3 text-sm">
        <Link to="/check-ai" className="text-brand underline">
          Check the AI-written questions
        </Link>{" "}
        <span className="text-muted">
          · their answers need a person's check before you rely on them
        </span>
      </p>

      <div className="mb-3 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 basis-60 text-sm">
          <span className="mb-1 block font-medium">Search</span>
          <input
            ref={searchRef}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Words in the question, an option or a topic"
            className="min-h-11 w-full rounded-md border border-line bg-surface px-3"
          />
        </label>
        <button
          className={`${btnSecondary} min-h-11`}
          aria-expanded={showFilters}
          aria-controls="bank-filters"
          onClick={() => setShowFilters((v) => !v)}
        >
          Filters{active.length ? ` (${active.length})` : ""}
        </button>
      </div>

      {showFilters && facets && (
        <Card className="mb-3">
          <div id="bank-filters" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {DIMENSIONS.filter(
              (d) =>
                (d.key !== "chapter" || filters.subject) && (d.key !== "topic" || filters.chapter),
            ).map((d) => (
              <label key={d.key} className="text-sm">
                <span className="mb-1 block font-medium">{d.label}</span>
                <select
                  value={filters[d.key] ?? ""}
                  onChange={(e) => setFilter(d.key, e.target.value)}
                  className="min-h-11 w-full rounded-md border border-line bg-surface px-2"
                >
                  <option value="">All</option>
                  {facets[d.facet].map((f) => (
                    <option key={f.id} value={f.id}>
                      {d.name ? d.name(f) : f.name} ({f.n})
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {!filters.subject && (
            <p className="mt-2 text-xs text-muted">
              Pick a subject to filter by chapter and topic.
            </p>
          )}
        </Card>
      )}

      {active.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          {active.map((d) => (
            <span
              key={d.key}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-3"
            >
              <span className="text-muted">{d.label}:</span> {nameOf(d, filters[d.key]!)}
              <button
                className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-full text-muted hover:text-ink"
                aria-label={`Remove filter ${d.label}`}
                onClick={() => setFilter(d.key, undefined)}
              >
                ×
              </button>
            </span>
          ))}
          <button
            className="min-h-8 text-brand underline"
            onClick={() => {
              setFilters({ search: filters.search });
              setOffset(0);
            }}
          >
            Clear all
          </button>
        </div>
      )}

      {q.error && <ErrorNote error={q.error} />}

      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-4 py-2 text-sm text-muted">
          <span>
            {q.isLoading
              ? "Loading…"
              : total
                ? `${offset + 1}–${Math.min(offset + PAGE, total)} of ${total} questions`
                : "0 questions"}
          </span>
          <span className="hidden sm:inline">Sorted by subject, chapter and topic</span>
        </div>
        {q.data && q.data.questions.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="font-medium">No questions match</p>
            <p className="mt-1 text-sm text-muted">
              {active.length || filters.search
                ? "Try fewer filters or other words."
                : "Add papers in Content → Add your own, or approve questions in the review queue."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {q.data?.questions.map((x) => (
              <BankRow
                key={x.id}
                q={x}
                open={open === x.id}
                onToggle={() => setOpen(open === x.id ? null : x.id)}
              />
            ))}
          </ul>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2">
          <button
            className={`${btnSecondary} min-h-11`}
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE))}
          >
            Previous
          </button>
          <span className="text-sm text-muted">
            Page {Math.floor(offset / PAGE) + 1} of {Math.max(1, Math.ceil(total / PAGE))}
          </span>
          <button
            className={`${btnSecondary} min-h-11`}
            disabled={offset + PAGE >= total}
            onClick={() => setOffset(offset + PAGE)}
          >
            Next
          </button>
        </div>
      </div>
    </>
  );
}

function BankRow({ q, open, onToggle }: { q: BankQuestion; open: boolean; onToggle: () => void }) {
  return (
    <li>
      <button
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-canvas"
      >
        <span className="min-w-0 flex-1">
          {open ? (
            <QuestionText stem={q.stem} figureUrl={q.figureUrl} className="text-ink" />
          ) : (
            <QuestionText stem={q.stem} compact className="line-clamp-2 block text-ink" />
          )}
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span>
              {q.subjectName.replace(/\s*\(.*\)$/, "")} › {q.topicName}
            </span>
            <ProvenanceBadge cls={q.provenanceClass} />
            {q.verificationStatus === "verified" ? (
              <Pill tone="ok">Checked</Pill>
            ) : (
              <Pill tone="neutral">Not checked</Pill>
            )}
          </span>
        </span>
        <span
          aria-hidden
          className={`mt-1 text-muted transition-transform ${open ? "rotate-90" : ""}`}
        >
          ›
        </span>
      </button>
      {open && <BankDetail q={q} />}
    </li>
  );
}

function BankDetail({ q }: { q: BankQuestion }) {
  const qc = useQueryClient();
  const editable = q.id.startsWith("acq-");
  const [answer, setAnswer] = useState(q.answerKey);
  const [topicSearch, setTopicSearch] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const topics = useQuery({
    queryKey: ["content", "topics"],
    queryFn: api.content.topics,
    staleTime: Infinity,
    enabled: editable,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["bank"] });
  const update = useMutation({
    mutationFn: (b: { answerKey?: string; topicId?: string; verified?: boolean }) =>
      api.bank.update(q.id, b),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: () => api.bank.remove(q.id), onSuccess: refresh });

  const words = topicSearch.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length
    ? (topics.data?.topics ?? [])
        .filter((t) =>
          words.every((w) => `${t.subject} ${t.chapter} ${t.name}`.toLowerCase().includes(w)),
        )
        .slice(0, 8)
    : [];

  return (
    <div className="space-y-4 border-t border-dashed border-line bg-canvas/50 px-4 py-4">
      <ul className="space-y-1 text-sm">
        {q.options.map((o) => (
          <li key={o.key} className={o.key === q.answerKey ? "font-medium text-ok" : ""}>
            {o.key}. {o.text}
            {o.key === q.answerKey && <span className="ml-2 text-xs">(answer)</span>}
          </li>
        ))}
      </ul>
      {q.explanation && <p className="text-sm text-muted">{q.explanation}</p>}

      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted">Topic</dt>
        <dd>
          {q.subjectName} › {q.chapterName} › {q.topicName}
        </dd>
        <dt className="text-muted">Label</dt>
        <dd>
          {PROVENANCE_INFO[q.provenanceClass]?.label}{" "}
          <span className="text-muted">— {PROVENANCE_INFO[q.provenanceClass]?.description}</span>
        </dd>
        <dt className="text-muted">Source</dt>
        <dd className="break-words">
          {q.sourceUrl && /^https?:/.test(q.sourceUrl) ? (
            <a href={q.sourceUrl} target="_blank" rel="noreferrer" className="text-brand underline">
              {q.sourceTitle}
            </a>
          ) : (
            q.sourceTitle
          )}
          {q.page ? `, page ${q.page}` : ""}
          {q.questionNumber ? `, Q${q.questionNumber}` : ""}
          <span className="text-muted"> · {ORIGIN_LABELS[q.origin]}</span>
        </dd>
        <dt className="text-muted">Answer</dt>
        <dd>{q.verificationStatus === "verified" ? "Checked by you" : "Not checked yet"}</dd>
      </dl>

      {!editable ? (
        <p className="text-xs text-muted">
          Built-in StudyOS question: it is reloaded from the content files on every setup, so it is
          edited there, not here.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">
              <span className="mb-1 block font-medium">Correct answer</span>
              <select
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                className="min-h-11 rounded-md border border-line bg-surface px-2"
              >
                {q.options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.key}
                  </option>
                ))}
              </select>
            </label>
            <button
              className={`${btnPrimary} min-h-11`}
              disabled={update.isPending || answer === q.answerKey}
              onClick={() => update.mutate({ answerKey: answer })}
            >
              Save answer
            </button>
            {q.verificationStatus !== "verified" && (
              <button
                className={`${btnSecondary} min-h-11`}
                disabled={update.isPending}
                onClick={() => update.mutate({ verified: true })}
              >
                Mark answer as checked
              </button>
            )}
          </div>

          <div className="text-sm">
            <label>
              <span className="mb-1 block font-medium">Move to another topic</span>
              <input
                value={topicSearch}
                onChange={(e) => setTopicSearch(e.target.value)}
                placeholder="Type a topic, e.g. capacitor"
                className="min-h-11 w-full max-w-md rounded-md border border-line bg-surface px-3"
              />
            </label>
            {matches.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {matches.map((t) => (
                  <button
                    key={t.id}
                    className="min-h-9 rounded-md border border-line bg-surface px-2 text-left text-xs hover:border-brand"
                    onClick={() => {
                      update.mutate({ topicId: t.id });
                      setTopicSearch("");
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
            {words.length > 0 && topics.data && matches.length === 0 && (
              <p className="mt-1 text-xs text-muted">No topic matches “{topicSearch}”.</p>
            )}
          </div>

          <div className="border-t border-line pt-3">
            {!confirmRemove ? (
              <button
                className="min-h-11 rounded-md px-2 text-sm text-bad underline"
                onClick={() => setConfirmRemove(true)}
              >
                Remove from question bank
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>Remove this question from practice? Past attempts keep it.</span>
                <button
                  className="min-h-11 rounded-md bg-bad px-3 font-medium text-white"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                >
                  Remove question
                </button>
                <button
                  className={`${btnSecondary} min-h-11`}
                  onClick={() => setConfirmRemove(false)}
                >
                  Keep it
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {(update.error || remove.error) && <ErrorNote error={update.error ?? remove.error} />}
    </div>
  );
}
