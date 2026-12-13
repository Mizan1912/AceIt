import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { PROVENANCE_INFO, type ProvenanceClass } from "@studyos/shared";
import { Fragment, useState } from "react";
import { Card, ErrorNote, Loading, PageTitle, btnSecondary, QuestionText } from "../components/ui";
import {
  api,
  type IntelAnalytics,
  type IntelFilters,
  type IntelTopic,
  type SummaryChapter,
  type SummarySubject,
  type SummaryUnit,
  type Strength,
  type Share,
  type UploadedPaper,
  type VerifyMethod,
} from "../lib/api";

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 1000) / 10}%`);
const shareText = (s: Share) =>
  s.denominator ? `${s.numerator}/${s.denominator} (${pct(s.value)})` : "no data";
const classLabel = (c: string) =>
  c === "actual_pyq_unverified"
    ? "Past-year question (not yet verified)"
    : (PROVENANCE_INFO[c as ProvenanceClass]?.label ?? c);
const domainLabel = (d: string) => (d === "local-file" ? "your uploaded files" : d);
const CONF_TEXT: Record<string, string> = {
  insufficient: "Insufficient data",
  limited: "Limited data",
  adequate: "Adequate data",
};
const CONF_TONE: Record<string, string> = {
  insufficient: "border-red-200 bg-red-50",
  limited: "border-amber-200 bg-amber-50",
  adequate: "border-green-200 bg-green-50",
};

function Filters({
  f,
  set,
  subjects,
}: {
  f: IntelFilters;
  set: (f: IntelFilters) => void;
  subjects: { id: string; name: string }[];
}) {
  const yearOpts = Array.from({ length: 12 }, (_, i) => 2016 + i);
  const field = "min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-sm";
  return (
    <Card className="mb-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2 md:col-span-1">
          <label htmlFor="if-view" className="block text-xs text-muted">
            Questions counted
          </label>
          <select
            id="if-view"
            className={field}
            value={f.view ?? "verified"}
            onChange={(e) => set({ ...f, view: e.target.value as IntelFilters["view"] })}
          >
            <option value="verified">Verified past-year only</option>
            <option value="declared">Verified + papers you declared (labelled)</option>
            <option value="comparison">Comparison: + corroborated and memory-based</option>
          </select>
        </div>
        <div>
          <label htmlFor="if-from" className="block text-xs text-muted">
            From year
          </label>
          <select
            id="if-from"
            className={field}
            value={f.yearFrom ?? ""}
            onChange={(e) =>
              set({ ...f, yearFrom: e.target.value ? Number(e.target.value) : undefined })
            }
          >
            <option value="">Earliest</option>
            {yearOpts.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="if-to" className="block text-xs text-muted">
            To year
          </label>
          <select
            id="if-to"
            className={field}
            value={f.yearTo ?? ""}
            onChange={(e) =>
              set({ ...f, yearTo: e.target.value ? Number(e.target.value) : undefined })
            }
          >
            <option value="">Latest</option>
            {yearOpts.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
        <div className="col-span-2 md:col-span-1">
          <label htmlFor="if-subject" className="block text-xs text-muted">
            Subject
          </label>
          <select
            id="if-subject"
            className={field}
            value={f.subjectId ?? ""}
            onChange={(e) => set({ ...f, subjectId: e.target.value || undefined })}
          >
            <option value="">All subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </Card>
  );
}

function Overview({ a }: { a: IntelAnalytics }) {
  const c = a.coverage;
  const k = a.confidence;
  return (
    <>
      <div className={`mb-4 rounded-lg border p-4 ${CONF_TONE[k.label]}`}>
        <p className="font-semibold">
          {CONF_TEXT[k.label]}
          {k.declaredPapers > 0 && " · includes papers you declared"}
        </p>
        {c.pendingCounted > 0 && (
          <p className="mt-1 text-sm">
            {c.pendingCounted} of the counted questions are still waiting in review (no answer key
            yet), so they are not in practice. They still show what the paper asked, so they count
            here.
          </p>
        )}
        {c.papersWithoutQuestions.length > 0 && (
          <p className="mt-1 text-sm">
            On file but nothing countable yet:{" "}
            {c.papersWithoutQuestions
              .map((p) => `${p.year}${p.session ? ` (${p.session})` : ""}`)
              .join(", ")}
            . Their years show as missing until their questions are read and placed in a topic.
          </p>
        )}
        {k.declaredPapers > 0 && (
          <p className="mt-1 text-sm font-medium">
            {pct(k.declaredShare)} of the counted questions come from {k.declaredPapers} paper
            {k.declaredPapers === 1 ? "" : "s"} you declared yourself. That is your statement, not
            an independent check: switch to “Verified past-year only” to see verified evidence
            alone.
          </p>
        )}
        <p className="mt-1 text-sm">
          {k.label === "insufficient" && a.filters.view === "verified"
            ? "There are no verified past-year papers in StudyOS yet. If you uploaded real past papers, declare them below under “Your uploaded papers” and choose the “papers you declared” view.  Until then nothing here says how often a topic was asked. Counts of collected questions are shown separately and are not exam frequency."
            : k.label === "insufficient"
              ? "No counted past-year questions for these filters, so nothing below says how often a topic was asked."
              : k.label === "limited"
                ? `Only ${k.eligibleQuestions} counted questions from ${k.coveredPapers} paper(s). Treat rankings as rough.`
                : `${k.eligibleQuestions} counted questions from ${k.coveredPapers} papers.`}{" "}
          Past patterns describe what was asked; they never predict a question.
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm md:grid-cols-4">
          <dt className="text-muted">Covered papers</dt>
          <dd className="tabular-nums">{k.coveredPapers}</dd>
          <dt className="text-muted">Covered years</dt>
          <dd className="tabular-nums">{k.coveredYears}</dd>
          <dt className="text-muted">
            {a.filters.view === "verified" ? "Verified questions" : "Counted questions"}
          </dt>
          <dd className="tabular-nums">{k.eligibleQuestions}</dd>
          <dt className="text-muted">Reviewed mappings</dt>
          <dd className="tabular-nums">{pct(k.reviewedMappingShare)}</dd>
          <dt className="text-muted">Duplicate copies</dt>
          <dd className="tabular-nums">{pct(k.duplicateRate)}</dd>
          <dt className="text-muted">Distinct sources</dt>
          <dd className="tabular-nums">{k.sourceDiversity}</dd>
          <dt className="text-muted">Top source share</dt>
          <dd className="tabular-nums">{pct(k.topSourceShare)}</dd>
          <dt className="text-muted">Collected questions</dt>
          <dd className="tabular-nums">{c.acquiredQuestions}</dd>
        </dl>
      </div>
      <p className="mb-4 text-xs text-muted">
        Counting:{" "}
        {a.filters.view === "verified"
          ? "verified actual past-year questions only"
          : a.filters.view === "declared"
            ? "verified past papers plus papers you declared (your declaration, labelled)"
            : `comparison view (${a.filters.classes.join(", ")}), labelled`}
        ; years {a.filters.yearFrom ?? "–"}–{a.filters.yearTo ?? "–"}
        {a.filters.subjectId ? `; subject ${a.filters.subjectId}` : ""}; one main topic per question
        (secondary tags never add to counts). Calculated {new Date(a.calculatedAt).toLocaleString()}{" "}
        ({a.calcVersion}).
        {c.qualifyingWithoutPaper > 0 &&
          ` ${c.qualifyingWithoutPaper} qualifying question(s) have no known paper, so they are not in year counts.`}
      </p>
    </>
  );
}

function YearTrend({ a }: { a: IntelAnalytics }) {
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Year by year</h2>
      {a.years.length === 0 ? (
        <p className="mt-2 text-sm text-muted">
          No years to show: no paper or question has a known year.
        </p>
      ) : (
        <ul className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-6">
          {a.years.map((y) => (
            <li
              key={y.year}
              className={`rounded-md border p-2 text-sm ${y.status === "missing" ? "border-dashed border-line text-muted" : "border-line"}`}
            >
              <span className="block font-medium tabular-nums">{y.year}</span>
              {y.status === "missing" ? (
                <span className="text-xs">No verified paper/data</span>
              ) : (
                <span className="text-xs tabular-nums">
                  {y.questions} questions · {y.papers} paper{y.papers === 1 ? "" : "s"}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Provenance({ a }: { a: IntelAnalytics }) {
  const entries = Object.entries(a.coverage.provenance).sort((x, y) => y[1] - x[1]);
  const total = a.coverage.acquiredQuestions || 1;
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Where the collected questions come from</h2>
      <p className="mt-1 text-sm text-muted">
        Collected-question volume, by source label. This is not how often anything was asked in the
        exam.
      </p>
      <ul className="mt-2 space-y-1 text-sm">
        {entries.map(([k, n]) => (
          <li key={k} className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate">{classLabel(k)}</span>
            <span className="w-24 shrink-0 text-right tabular-nums">
              {n} ({Math.round((n / total) * 100)}%)
            </span>
          </li>
        ))}
      </ul>
      <h3 className="mt-3 text-sm font-medium">Sources</h3>
      <ul className="mt-1 space-y-1 text-sm">
        {a.coverage.sources.slice(0, 6).map((s) => (
          <li key={s.domain} className="flex gap-3">
            <span className="min-w-0 flex-1 truncate">{domainLabel(s.domain)}</span>
            <span className="shrink-0 tabular-nums">{pct(s.share)}</span>
          </li>
        ))}
      </ul>
      {(a.confidence.topSourceShare ?? 0) > 0.5 && (
        <p className="mt-2 text-xs text-warn">
          One source gives over half of the records, so any pattern may come from a single
          compilation.
        </p>
      )}
    </Card>
  );
}

const METHOD_TEXT: Record<VerifyMethod, string> = {
  official_key: "Matches the official answer key",
  second_source: "Matches a second independent source",
  manual_check: "I checked it myself",
};

function VerifyQuestion({ id }: { id: string }) {
  const qc = useQueryClient();
  const [method, setMethod] = useState<VerifyMethod>("official_key");
  const [note, setNote] = useState("");
  const run = useMutation({
    mutationFn: () => api.verifyQuestion(id, { method, note: note.trim() || undefined }),
    onSuccess: () =>
      qc
        .invalidateQueries({ queryKey: ["intel"] })
        .then(() => qc.invalidateQueries({ queryKey: ["intel-topic"] })),
  });
  return (
    <details className="mt-1 text-xs">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-brand underline">
        Verify this question
      </summary>
      <div className="mt-1 grid gap-2 md:grid-cols-[auto_1fr_auto]">
        <label className="block">
          <span className="sr-only">How you checked it</span>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as VerifyMethod)}
            className="min-h-11 w-full rounded-md border border-line bg-surface px-2"
          >
            {Object.entries(METHOD_TEXT).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="sr-only">Where (key, link or note)</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              method === "manual_check" ? "Note (optional)" : "Where: e.g. IMU official key 2025"
            }
            className="min-h-11 w-full rounded-md border border-line bg-surface px-2"
          />
        </label>
        <button
          className={btnSecondary}
          disabled={run.isPending || (method !== "manual_check" && note.trim().length < 3)}
          onClick={() => run.mutate()}
        >
          Mark verified
        </button>
      </div>
      {run.isSuccess && (
        <p className="mt-1 text-ok">
          Verified ({METHOD_TEXT[method].toLowerCase()}): now {classLabel(run.data.toClass)}.
        </p>
      )}
      {run.error && <p className="mt-1 text-bad">{(run.error as Error).message}</p>}
    </details>
  );
}

function UploadRow({ u, examName }: { u: UploadedPaper; examName: string }) {
  const qc = useQueryClient();
  const [year, setYear] = useState(() => {
    const m = /(20\d\d)/.exec(u.title ?? "");
    return m ? m[1]! : "";
  });
  const [session, setSession] = useState(() => {
    const m = /[-_ ](S\d|session\s*\d)/i.exec(u.title ?? "");
    return m ? m[1]!.replace(/^s(\d)$/i, "Session $1") : "";
  });
  const [key, setKey] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["uploads"] });
    void qc.invalidateQueries({ queryKey: ["intel"] });
    void qc.invalidateQueries({ queryKey: ["insights"] });
  };
  const declare = useMutation({
    mutationFn: () =>
      api.declarePaper(u.id, { year: Number(year), session: session.trim() || null }),
    onSuccess: refresh,
  });
  const undo = useMutation({ mutationFn: () => api.undeclarePaper(u.id), onSuccess: refresh });
  const verify = useMutation({
    mutationFn: () =>
      api.verifyPaper(u.declared!.paperId, { method: "official_key", note: key.trim() }),
    onSuccess: refresh,
  });
  const field = "min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-sm";
  const err = declare.error ?? undo.error ?? verify.error;
  return (
    <li className="py-3 text-sm">
      <p className="font-medium">{u.title ?? "Untitled file"}</p>
      <p className="text-xs text-muted">
        {u.questionsFound} questions read · {u.inBank} in your question bank · {u.waitingReview}{" "}
        waiting in review
        {u.waitingReview > 0
          ? u.declared
            ? " (they are not in practice yet, but still count in exam statistics)"
            : " (not in practice yet)"
          : ""}
      </p>
      {u.declared ? (
        <div className="mt-1">
          <p>
            <span className="rounded border border-amber-200 bg-amber-50 px-1.5 text-xs">
              {u.declared.paperVerified ? "Verified past paper" : "Declared by you"}
            </span>{" "}
            Actual {examName} paper, {u.declared.year}
            {u.declared.session ? ` (${u.declared.session})` : ""}
          </p>
          {!u.declared.paperVerified && (
            <div className="mt-2 grid gap-2 md:grid-cols-[1fr_auto]">
              <label className="block">
                <span className="block text-xs text-muted">
                  Checked every answer against the official answer key? Say which key, then verify
                  the paper.
                </span>
                <input
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder="e.g. IMU official answer key, imu.edu.in, 2025"
                  className={field}
                />
              </label>
              <button
                className={`${btnSecondary} self-end`}
                disabled={key.trim().length < 3 || verify.isPending}
                onClick={() => verify.mutate()}
              >
                Verify whole paper
              </button>
            </div>
          )}
          <button
            className="mt-1 min-h-11 text-xs text-muted underline"
            disabled={undo.isPending}
            onClick={() => undo.mutate()}
          >
            Not an actual past paper (take back)
          </button>
        </div>
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-[8rem_10rem_auto]">
          <label className="block">
            <span className="block text-xs text-muted">Exam year</span>
            <input
              inputMode="numeric"
              value={year}
              onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className={field}
            />
          </label>
          <label className="block">
            <span className="block text-xs text-muted">Session (optional)</span>
            <input
              value={session}
              onChange={(e) => setSession(e.target.value)}
              placeholder="e.g. Session 1"
              className={field}
            />
          </label>
          <button
            className={`${btnSecondary} col-span-2 self-end md:col-span-1`}
            disabled={!/^20\d\d$/.test(year) || declare.isPending}
            onClick={() => declare.mutate()}
          >
            This is the actual {examName} paper
          </button>
        </div>
      )}
      {err && <p className="mt-1 text-bad">{(err as Error).message}</p>}
    </li>
  );
}

function MyPapers() {
  const q = useQuery({ queryKey: ["uploads"], queryFn: api.uploads });
  const ups = q.data?.uploads ?? [];
  if (!ups.length) return null;
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Your uploaded papers</h2>
      <p className="mt-1 text-sm text-muted">
        Files you upload are labelled “added by you” and are not counted as past papers on their
        own. If a file is a real past paper, declare its year below. Its questions then count in the
        “papers you declared” view, always labelled as your declaration. Verifying against the
        official answer key makes them verified past papers.
      </p>
      <ul className="mt-1 divide-y divide-line">
        {ups.map((u) => (
          <UploadRow key={u.id} u={u} examName="IMU-CET" />
        ))}
      </ul>
    </Card>
  );
}

function TopicDrill({ id, f }: { id: string; f: IntelFilters }) {
  const q = useQuery({ queryKey: ["intel-topic", id, f], queryFn: () => api.intelTopic(id, f) });
  if (q.isLoading) return <p className="py-2 text-sm text-muted">Loading questions…</p>;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data!;
  return (
    <div className="py-2">
      <p className="text-xs text-muted">
        Year by year:{" "}
        {d.topic.years.length
          ? d.topic.years
              .map(
                (y) =>
                  `${y.year}: ${y.status === "missing" ? "no data" : `${y.count}/${y.denominator}`}`,
              )
              .join(" · ")
          : "no years"}
      </p>
      <p className="mt-1 text-xs text-muted">
        Collected: {d.topic.volume.total} (
        {Object.entries(d.topic.volume.byClass)
          .map(([k, n]) => `${n} ${classLabel(k).toLowerCase()}`)
          .join(", ") || "none"}
        )
        {d.topic.secondaryTagged > 0 &&
          ` · also tagged on ${d.topic.secondaryTagged} other question(s)`}
      </p>
      <ul className="mt-2 divide-y divide-line">
        {d.questions.slice(0, 20).map((x) => (
          <li key={x.id} className="py-2 text-sm">
            <span className="block text-xs text-muted">
              {x.countedInFrequency ? "Counted in frequency" : "Not counted"} ·{" "}
              {classLabel(x.provenanceClass)} · {x.verificationStatus}
              {x.year ? ` · ${x.year}` : ""}
              {x.marks !== null ? ` · ${x.marks} marks` : ""}
            </span>
            <QuestionText stem={x.stem} compact className="line-clamp-2 block" />
            {x.verificationStatus !== "verified" && <VerifyQuestion id={x.id} />}
            {x.sources.length > 0 && (
              <span className="block text-xs text-muted">
                Seen at:{" "}
                {x.sources.map((s, i) => (
                  <Fragment key={i}>
                    {i > 0 && ", "}
                    {s.url && /^https?:/.test(s.url) ? (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-brand underline"
                      >
                        {s.domain}
                        {s.page ? ` p.${s.page}` : ""}
                      </a>
                    ) : (
                      <span>
                        {domainLabel(s.domain ?? "unknown")}
                        {s.page ? ` p.${s.page}` : ""}
                      </span>
                    )}
                    {s.corroboration === "conflicts" ? " (answer differs)" : ""}
                  </Fragment>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
      {d.questions.length > 20 && (
        <p className="text-xs text-muted">Showing 20 of {d.questions.length}.</p>
      )}
      <Link
        to="/topic/$id"
        params={{ id }}
        className="inline-flex min-h-11 items-center text-sm text-brand underline"
      >
        Open the topic page
      </Link>
    </div>
  );
}

function Leaderboards({ a, f }: { a: IntelAnalytics; f: IntelFilters }) {
  const [open, setOpen] = useState<string | null>(null);
  const [level, setLevel] = useState<"topic" | "chapter">("topic");
  const [all, setAll] = useState(false);
  const topics = [...a.topics].sort((x, y) => y.count - x.count || y.volume.total - x.volume.total);
  const chapters = [...a.chapters].sort((x, y) => y.count - x.count || y.volume - x.volume);
  const label = CONF_TEXT[a.confidence.label] ?? a.confidence.label;
  const rows = level === "topic" ? topics : chapters;
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Leaderboard</h2>
        <div className="flex gap-2" role="group" aria-label="Level">
          {(["topic", "chapter"] as const).map((l) => (
            <button
              key={l}
              aria-pressed={level === l}
              onClick={() => setLevel(l)}
              className={`min-h-11 rounded-md border px-3 text-sm ${level === l ? "border-brand bg-blue-50 text-brand" : "border-line"}`}
            >
              {l === "topic" ? "Topics" : "Chapters"}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-muted">
        Verified count and share with numerator/denominator, papers it appears in, marks only when
        reliable, and collected-question volume as a separate column. Data: {label.toLowerCase()}.
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-muted">
              <th className="py-2 pr-2 font-medium">{level === "topic" ? "Topic" : "Chapter"}</th>
              <th className="px-2 font-medium">Verified PYQs</th>
              <th className="px-2 font-medium">Share</th>
              <th className="px-2 font-medium">Papers</th>
              <th className="px-2 font-medium">Marks</th>
              <th className="px-2 text-right font-medium">Collected</th>
            </tr>
          </thead>
          <tbody>
            {(all ? rows : rows.slice(0, 15)).map((r) => {
              const id = "topicId" in r ? r.topicId : r.chapterId;
              const isTopic = "topicId" in r;
              const vol = isTopic
                ? (r as IntelTopic).volume.total
                : (r as IntelAnalytics["chapters"][number]).volume;
              return (
                <Fragment key={id}>
                  <tr className="border-b border-line">
                    <td className="py-2 pr-2">
                      {isTopic ? (
                        <button
                          className="min-h-11 text-left text-brand underline"
                          aria-expanded={open === id}
                          onClick={() => setOpen(open === id ? null : id)}
                        >
                          {(r as IntelTopic).topic}
                        </button>
                      ) : (
                        <span>{(r as IntelAnalytics["chapters"][number]).chapter}</span>
                      )}
                      <span className="block text-xs text-muted">
                        {r.subject.replace(/ [(].*$/, "")}
                      </span>
                    </td>
                    <td className="px-2 tabular-nums">{r.count}</td>
                    <td className="px-2 tabular-nums">{shareText(r.share)}</td>
                    <td className="px-2 tabular-nums">
                      {r.recurrence.covered
                        ? `${r.recurrence.papers}/${r.recurrence.covered}`
                        : "–"}
                    </td>
                    <td className="px-2 tabular-nums">
                      {r.marks ? `${r.marks.sum}/${r.marks.total}` : "unavailable"}
                    </td>
                    <td className="px-2 text-right tabular-nums">{vol}</td>
                  </tr>
                  {open === id && (
                    <tr>
                      <td colSpan={6}>
                        <div className="sticky left-0 w-[calc(100vw-5.5rem)] md:w-auto">
                          <TopicDrill id={id} f={f} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 15 && (
        <button
          className="mt-2 min-h-11 text-sm text-brand underline"
          onClick={() => setAll((x) => !x)}
        >
          {all ? "Show top 15" : `Show all ${rows.length}`}
        </button>
      )}
    </Card>
  );
}

function Heatmap({ a }: { a: IntelAnalytics }) {
  const bySubject = new Map<string, IntelTopic[]>();
  for (const t of a.topics) bySubject.set(t.subject, [...(bySubject.get(t.subject) ?? []), t]);
  const tone = (t: IntelTopic) =>
    t.volume.total === 0
      ? "bg-red-50 border-red-200"
      : t.volume.total <= 4
        ? "bg-amber-50 border-amber-200"
        : "bg-green-50 border-green-200";
  const b = a.coverage.volumeBuckets;
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Topic coverage</h2>
      <p className="mt-1 text-sm text-muted">
        Collected questions per syllabus topic: {b.zero} with none, {b.few} with 1–4, {b.adequate}{" "}
        with 5 or more. Topics with a verified past-year question: {a.coverage.topicsWithQualifying}{" "}
        of {a.coverage.syllabusTopics}.
      </p>
      <p className="mt-1 flex flex-wrap gap-3 text-xs">
        <span className="rounded border border-red-200 bg-red-50 px-1.5">No content</span>
        <span className="rounded border border-amber-200 bg-amber-50 px-1.5">Low sample</span>
        <span className="rounded border border-green-200 bg-green-50 px-1.5">Adequate content</span>
      </p>
      {[...bySubject.entries()].map(([s, ts]) => (
        <div key={s} className="mt-3">
          <h3 className="text-sm font-medium">{s.replace(/ [(].*$/, "")}</h3>
          <ul className="mt-1 flex flex-wrap gap-1">
            {ts.map((t) => (
              <li key={t.topicId}>
                <Link
                  to="/topic/$id"
                  params={{ id: t.topicId }}
                  title={`${t.topic}: ${t.volume.total} collected, ${t.count} verified past-year`}
                  className={`inline-flex min-h-11 items-center rounded border px-2 text-xs ${tone(t)}`}
                >
                  {t.topic} · {t.volume.total}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Card>
  );
}

function Gaps() {
  const q = useQuery({ queryKey: ["intel-gaps"], queryFn: api.intelGaps });
  const [picked, setPicked] = useState<string[]>([]);
  const run = useMutation({ mutationFn: () => api.intelDiscover(picked) });
  if (!q.data) return null;
  const gaps = q.data.gaps;
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Coverage gaps ({gaps.length})</h2>
      <p className="mt-1 text-sm text-muted">
        Syllabus topics with no or few collected questions. Pick searches and StudyOS looks for more
        content first; nothing is invented, and new questions still go through review.
      </p>
      <ul className="mt-2 max-h-96 divide-y divide-line overflow-y-auto">
        {gaps.map((g) => (
          <li key={g.topicId} className="py-2 text-sm">
            <span className="font-medium">{g.topic}</span>{" "}
            <span className="text-xs text-muted">
              · {g.subject.replace(/ [(].*$/, "")} · {g.state} ({g.volume})
            </span>
            {g.queries.map((s) => (
              <label key={s} className="flex min-h-11 items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={picked.includes(s)}
                  onChange={(e) =>
                    setPicked((p) => (e.target.checked ? [...p, s] : p.filter((x) => x !== s)))
                  }
                />
                Search: “{s}”
              </label>
            ))}
          </li>
        ))}
      </ul>
      <button
        className={`${btnSecondary} mt-2`}
        disabled={!picked.length || picked.length > 20 || run.isPending}
        onClick={() => run.mutate()}
      >
        {run.isSuccess
          ? "Search started (see Content → Activity)"
          : `Search for ${picked.length || "selected"} gap${picked.length === 1 ? "" : "s"}`}
      </button>
      {picked.length > 20 && (
        <p className="text-xs text-bad">Pick at most 20 searches at a time.</p>
      )}
      {run.error && <p className="mt-1 text-sm text-bad">{(run.error as Error).message}</p>}
    </Card>
  );
}

function Explorer({ subjects }: { subjects: { id: string; name: string }[] }) {
  const [f, setF] = useState<Record<string, string | undefined>>({});
  const q = useQuery({
    queryKey: ["intel-q", f],
    queryFn: () => api.intelQuestions({ ...f, limit: "30" }),
  });
  const field = "min-h-11 w-full min-w-0 rounded-md border border-line bg-surface px-2 text-sm";
  const sel = (key: string, label: string, opts: [string, string][]) => (
    <div>
      <label htmlFor={`qx-${key}`} className="block text-xs text-muted">
        {label}
      </label>
      <select
        id={`qx-${key}`}
        className={field}
        value={f[key] ?? ""}
        onChange={(e) => setF({ ...f, [key]: e.target.value || undefined })}
      >
        <option value="">Any</option>
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Question explorer</h2>
      <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2">
          <label htmlFor="qx-q" className="block text-xs text-muted">
            Search text
          </label>
          <input
            id="qx-q"
            type="search"
            className={field}
            value={f.q ?? ""}
            onChange={(e) => setF({ ...f, q: e.target.value || undefined })}
          />
        </div>
        {sel(
          "subjectId",
          "Subject",
          subjects.map((s) => [s.id, s.name]),
        )}
        {sel(
          "provenanceClass",
          "Source label",
          Object.keys(PROVENANCE_INFO).map((k) => [k, classLabel(k)]),
        )}
        {sel("verificationStatus", "Verification", [
          ["verified", "Verified"],
          ["unverified", "Unverified"],
          ["pending_review", "Pending review"],
        ])}
        {sel("difficulty", "Difficulty", [
          ["easy", "Easy"],
          ["medium", "Medium"],
          ["hard", "Hard"],
        ])}
        {sel("attempted", "Attempted", [
          ["yes", "Attempted"],
          ["no", "Not attempted"],
        ])}
        {sel(
          "year",
          "Year",
          Array.from({ length: 10 }, (_, i) => [String(2017 + i), String(2017 + i)]),
        )}
      </div>
      <p className="mt-2 text-xs text-muted">{q.data ? `${q.data.total} questions` : "…"}</p>
      <ul className="mt-1 divide-y divide-line">
        {q.data?.questions.map((x) => (
          <li key={x.id} className="py-2 text-sm">
            <span className="block text-xs text-muted">
              {x.subject?.replace(/ [(].*$/, "")} › {x.chapter} › {x.topic ?? "no syllabus topic"} ·{" "}
              {classLabel(x.provenanceClass)} · {x.verificationStatus}
              {x.year ? ` · ${x.year}` : ""}
              {x.attempted ? " · attempted" : ""}
              {x.domains.length ? ` · ${x.domains.map(domainLabel).join(", ")}` : ""}
            </span>
            <QuestionText stem={x.stem} compact className="line-clamp-2 block" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Exam intelligence (PRD v1.2 V1.2-7): evidence first, with its limits in plain view. */
const STRENGTH: Record<Strength, { text: string; cls: string }> = {
  strong: { text: "Strong", cls: "bg-green-50 text-green-800 border-green-200" },
  okay: { text: "Okay", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  weak: { text: "Weak", cls: "bg-red-50 text-red-800 border-red-200" },
  not_practised: { text: "Not practised", cls: "bg-canvas text-muted border-line" },
};

function StrengthTag({
  c,
}: {
  c: { strength: Strength; accuracy: number | null; attempted: number };
}) {
  const s = STRENGTH[c.strength];
  return (
    <span
      className={`pill inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[13px] font-semibold ${s.cls}`}
    >
      {s.text}
      {c.accuracy !== null && c.attempted >= 5 ? ` · ${c.accuracy}%` : ""}
    </span>
  );
}

function usePractise() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (c: SummaryChapter) =>
      api.startPracticeQuestions(c.pyqIds.slice(0, 60), `Past-paper questions: ${c.chapter}`),
    onSuccess: (a) => navigate({ to: "/attempt/$id", params: { id: a.id } }),
  });
}

function SimpleView() {
  const q = useQuery({ queryKey: ["intel-summary"], queryFn: api.examSummary });
  const practise = usePractise();
  const [subject, setSubject] = useState<string | null>(null);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  const s = q.data!;
  const subjects = s.subjects ?? [];
  const current = subjects.find((x) => x.subjectId === subject) ?? subjects[0];
  const paperText = s.basis.papers
    .map((p) => `${p.year}${p.session ? ` ${p.session.replace("Session ", "S")}` : ""}`)
    .join(", ");
  const practiseBtn = (c: SummaryChapter) =>
    c.pyqIds.length > 0 ? (
      <button
        className={btnSecondary}
        disabled={practise.isPending}
        onClick={() => practise.mutate(c)}
        aria-label={`Practise the ${c.pyqIds.length} past-paper questions of ${c.chapter}`}
        title="Practise this chapter's past-paper questions that have an answer"
      >
        Practise {c.pyqIds.length}
      </button>
    ) : (
      <span className="text-xs text-muted">Answers needed first</span>
    );
  return (
    <>
      <p className="mb-4 text-sm text-muted">
        {s.basis.questions > 0 ? (
          <>
            Based on <strong className="text-ink">{s.basis.questions} questions</strong> from{" "}
            {s.basis.papers.length} past paper{s.basis.papers.length === 1 ? "" : "s"} ({paperText})
            {s.basis.declared ? ", including papers you declared yourself" : ""}. {s.note}
          </>
        ) : (
          <>
            No past papers counted yet. Upload a past paper under Content and mark it as the actual
            paper in <em>Details</em> below, and this page fills in.
          </>
        )}
      </p>
      {practise.error && <ErrorNote error={practise.error} />}
      {s.studyFirst.length > 0 && (
        <Card className="mb-4">
          <h2 className="font-semibold">Study these first</h2>
          <p className="mt-1 text-sm text-muted">
            One chapter from each subject, the subject that carries most marks for you first. Each
            is asked often in past papers and you are not strong in it yet.
          </p>
          <ol className="mt-3 divide-y divide-line">
            {s.studyFirst.map((c, i) => (
              <li key={c.chapterId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <span className="w-5 text-sm text-muted">{i + 1}.</span>
                <div className="min-w-[12rem] flex-1">
                  {c.pastQuestions > 0 ? (
                    <Link
                      to="/intel/chapter/$id"
                      params={{ id: c.chapterId }}
                      className="font-medium text-brand hover:underline"
                    >
                      {c.chapter} ›
                    </Link>
                  ) : (
                    <div className="font-medium">{c.chapter}</div>
                  )}
                  <div className="text-xs text-muted">
                    {c.subject} · {c.pastQuestions} past questions, in {c.papers} of{" "}
                    {s.basis.papers.length} papers
                  </div>
                </div>
                <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between max-sm:pl-8">
                  <StrengthTag c={c} />
                  {practiseBtn(c)}
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
      <SubjectRanking
        subjects={subjects}
        current={current}
        pick={setSubject}
        papers={s.basis.papers.length}
        practiseBtn={practiseBtn}
      />
    </>
  );
}

/** Subjects ranked first, then the chapter groups inside the chosen one, then its chapters. */
function SubjectRanking({
  subjects,
  current,
  pick,
  papers,
  practiseBtn,
}: {
  subjects: SummarySubject[];
  current: SummarySubject | undefined;
  pick: (id: string) => void;
  papers: number;
  practiseBtn: (c: SummaryChapter) => React.ReactNode;
}) {
  if (!current) return null;
  const max = Math.max(1, ...current.units.map((u) => u.pastQuestions));
  return (
    <>
      <Card className="mb-4">
        <h2 className="font-semibold">1. Subjects, most important first</h2>
        <p className="mt-1 text-sm text-muted">
          Ranked by how many questions each subject has in the paper and how strong you are in it.
          Tap a subject to see its chapters.
        </p>
        <div
          className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
          role="group"
          aria-label="Subject"
        >
          {subjects.map((x, i) => (
            <button
              key={x.subjectId}
              type="button"
              aria-pressed={x.subjectId === current.subjectId}
              onClick={() => pick(x.subjectId)}
              className="subject-card"
            >
              <span className="subject-rank" aria-hidden>
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block font-semibold">{x.subject}</span>
                <span className="block text-sm text-muted">
                  {x.inPaper !== null
                    ? `${x.inPaper} questions in the paper (${x.share}%)`
                    : "Not in the paper pattern"}
                </span>
                <span className="block text-sm text-muted">
                  {x.pastQuestions} asked in past papers
                </span>
              </span>
              <StrengthTag c={x} />
            </button>
          ))}
        </div>
      </Card>
      <Card className="mb-4">
        <h2 className="font-semibold">
          2. {current.subject}: chapters by how often they were asked
        </h2>
        <p className="mt-1 text-sm text-muted">
          Chapters are grouped the way teachers name them (Calculus, Electrostatics…). Open one to
          see the syllabus chapters inside and practise their past-paper questions.
        </p>
        <ol className="mt-3 space-y-2">
          {current.units.map((u, i) => (
            <UnitRow
              key={u.unitId}
              u={u}
              rank={i + 1}
              max={max}
              papers={papers}
              practiseBtn={practiseBtn}
            />
          ))}
        </ol>
        <p className="mt-3 text-sm text-muted">
          Strength comes from your practice answers (at least 5 answered): Strong 75%+, Okay 50–74%,
          Weak below 50%. Change the groups under More → Tools → Chapter groups.
        </p>
      </Card>
    </>
  );
}

function UnitRow({
  u,
  rank,
  max,
  papers,
  practiseBtn,
}: {
  u: SummaryUnit;
  rank: number;
  max: number;
  papers: number;
  practiseBtn: (c: SummaryChapter) => React.ReactNode;
}) {
  return (
    <li>
      <details className="unit-row" open={rank === 1}>
        <summary>
          <span className="subject-rank" aria-hidden>
            {rank}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{u.name}</span>
            <span className="block text-sm text-muted">
              {u.pastQuestions} past questions · in up to {u.papers} of {papers} papers ·{" "}
              {u.chapters.length} chapter{u.chapters.length === 1 ? "" : "s"}
              {u.also.length > 0 && (
                <span className="sr-only">. Also called {u.also.join(", ")}</span>
              )}
            </span>
            <span className="mt-1 block h-2 w-full max-w-xs rounded bg-canvas" aria-hidden>
              <span
                className="block h-2 rounded bg-brand"
                style={{ width: `${(u.pastQuestions / max) * 100}%` }}
              />
            </span>
          </span>
          <StrengthTag c={u} />
        </summary>
        <ul className="mt-2 divide-y divide-line border-t border-line">
          {u.chapters.map((c) => (
            <li
              key={c.chapterId}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 pl-10"
            >
              <div className="min-w-[10rem] flex-1">
                {c.pastQuestions > 0 ? (
                  <Link
                    to="/intel/chapter/$id"
                    params={{ id: c.chapterId }}
                    className="font-medium text-brand hover:underline"
                  >
                    {c.chapter} ›
                  </Link>
                ) : (
                  <span className="font-medium">{c.chapter}</span>
                )}
                <div className="text-sm text-muted">
                  {c.pastQuestions} past questions, in {c.papers} of {papers} papers
                </div>
              </div>
              <StrengthTag c={c} />
              {practiseBtn(c)}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function DetailView() {
  const [f, setF] = useState<IntelFilters>({});
  const q = useQuery({ queryKey: ["intel", f], queryFn: () => api.intel(f) });
  const subjects = [
    ...new Map(
      (q.data?.topics ?? []).map((t) => [t.subjectId, t.subject.replace(/ [(].*$/, "")]),
    ).entries(),
  ].map(([id, name]) => ({ id, name }));
  return (
    <div>
      <MyPapers />
      <Filters f={f} set={setF} subjects={subjects} />
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && (
        <>
          <Overview a={q.data} />
          <YearTrend a={q.data} />
          <Leaderboards a={q.data} f={f} />
          <Heatmap a={q.data} />
          <Provenance a={q.data} />
          <Gaps />
          <Explorer subjects={subjects} />
        </>
      )}
    </div>
  );
}

export function IntelPage() {
  return (
    <div>
      <PageTitle
        title="Exam intelligence"
        sub="Which chapters past IMU-CET papers asked most, and how you are doing in each."
      />
      <SimpleView />
      <details className="group mt-6">
        <summary className="min-h-11 cursor-pointer rounded-md border border-line bg-surface px-4 py-3 text-sm font-medium">
          Details: your papers, filters, topic-level data, sources and gaps
        </summary>
        <div className="mt-4">
          <DetailView />
        </div>
      </details>
    </div>
  );
}
