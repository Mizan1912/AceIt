import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Card, ErrorNote, Loading, PageTitle, btnPrimary } from "../components/ui";
import { api, type PyqPaper } from "../lib/api";

/** Year and session guessed from a file name ("IMU-CET-2026-S1.pdf" → 2026, Session 1). */
export function guessPaper(name: string): { year: string; session: string } {
  const y = /(20\d\d)/.exec(name)?.[1] ?? "";
  const s = /(?:^|[-_ .])(?:s|session|shift)\s*[-_ ]?(\d)(?=\D|$)/i.exec(
    name.replace(/20\d\d/, ""),
  );
  return { year: y, session: s ? `Session ${s[1]}` : "" };
}

const KEY_TEXT: Record<PyqPaper["keyStatus"], string> = {
  complete: "All answers",
  partial: "Some answers",
  none: "No answers yet",
};

function UploadPaper() {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [year, setYear] = useState("");
  const [session, setSession] = useState("");
  const up = useMutation({
    mutationFn: () =>
      api.content.importFile(file!, { year: Number(year), session: session.trim() || null }),
    onSuccess: () => {
      setFile(null);
      setYear("");
      setSession("");
      qc.invalidateQueries({ queryKey: ["pyq-papers"] });
      qc.invalidateQueries({ queryKey: ["intel-summary"] });
    },
  });
  const ok = !!file && /^20\d\d$/.test(year);
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Upload a past paper</h2>
      <p className="mt-1 text-sm text-muted">
        An actual IMU-CET paper you have (PDF, scans too). Check the year and session: everything in
        Exam intelligence and your plan is counted per paper.
      </p>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-[1fr_8rem_10rem_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) up.mutate();
        }}
      >
        <label className="text-sm">
          <span className="block text-xs text-muted">File</span>
          <input
            type="file"
            accept=".pdf,.html,.htm,.txt"
            className="mt-1 block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-line file:bg-surface file:px-3"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f) {
                const g = guessPaper(f.name);
                setYear((y) => y || g.year);
                setSession((s) => s || g.session);
              }
            }}
          />
        </label>
        <label className="text-sm">
          <span className="block text-xs text-muted">Exam year</span>
          <input
            value={year}
            onChange={(e) => setYear(e.target.value.trim())}
            inputMode="numeric"
            placeholder="2025"
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2"
          />
        </label>
        <label className="text-sm">
          <span className="block text-xs text-muted">Session / shift (if any)</span>
          <input
            value={session}
            onChange={(e) => setSession(e.target.value)}
            placeholder="Session 1"
            className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2"
          />
        </label>
        <button className={btnPrimary} disabled={!ok || up.isPending}>
          {up.isPending ? "Reading the paper…" : "Upload"}
        </button>
      </form>
      {file && !year && (
        <p className="mt-2 text-xs text-muted">
          The year could not be read from the file name: type it in.
        </p>
      )}
      {up.error && <ErrorNote error={up.error} />}
      {up.data?.queued && <p className="mt-2 text-sm">{up.data.note}</p>}
      {up.data && !up.data.queued && (
        <p className="mt-2 text-sm">
          Read {up.data.found} questions from “{up.data.title}”: {up.data.added} ready to practise,{" "}
          {up.data.toReview} need an answer or a check.{" "}
          {up.data.declared && (
            <Link
              to="/papers/$id"
              params={{ id: up.data.declared.paperId }}
              className="text-brand underline"
            >
              Add its answers
            </Link>
          )}
          {up.data.note ? ` ${up.data.note}` : ""}
        </p>
      )}
    </Card>
  );
}

/** How the papers changed year to year (EXAM-06). */
function PatternDiffCard() {
  const q = useQuery({ queryKey: ["pattern-diff"], queryFn: api.patternDiff });
  const d = q.data;
  if (!d || d.papers.length < 2) return null;
  const label = (id: string) => {
    const p = d.papers.find((x) => x.id === id)!;
    return `${p.year}${p.session ? ` ${p.session}` : ""}`;
  };
  const last = d.changes[d.changes.length - 1];
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">How the papers changed</h2>
      <p className="mt-1 text-xs text-muted">
        Questions per subject in each paper you added. "Not matched yet" are questions still waiting
        for a topic, so a subject may be higher than it looks. A paper with very few questions read
        (for example a 1-question paper) is not a real change.
      </p>
      {last && (
        <p className="mt-2 text-sm">
          From {label(last.from)} to {label(last.to)}:{" "}
          {last.subjects.filter((s) => s.subject !== "Not matched yet").length
            ? last.subjects
                .filter((s) => s.subject !== "Not matched yet")
                .map((s) => `${s.subject} ${s.after > s.before ? "+" : ""}${s.after - s.before}`)
                .join(", ")
            : "no subject changed."}
        </p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[32rem] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-1 pr-2 font-medium">Subject</th>
              {d.papers.map((p) => (
                <th key={p.id} className="py-1 pr-2 text-right font-medium">
                  {label(p.id)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.subjects.map((s) => (
              <tr key={s} className="border-b border-line last:border-0">
                <td className={`py-1.5 pr-2 ${s === "Not matched yet" ? "text-muted" : ""}`}>
                  {s}
                </td>
                {d.papers.map((p, i) => {
                  const n = p.bySubject[s] ?? 0;
                  const prev = i ? (d.papers[i - 1]!.bySubject[s] ?? 0) : n;
                  return (
                    <td key={p.id} className="py-1.5 pr-2 text-right tabular-nums">
                      {n}
                      {i > 0 && n !== prev && s !== "Not matched yet" && (
                        <span className={`ml-1 text-xs ${n > prev ? "text-ok" : "text-bad"}`}>
                          {n > prev ? "▲" : "▼"}
                          {Math.abs(n - prev)}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="font-medium">
              <td className="py-1.5 pr-2">Questions read</td>
              {d.papers.map((p) => (
                <td key={p.id} className="py-1.5 pr-2 text-right tabular-nums">
                  {p.total}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function PapersPage() {
  const q = useQuery({ queryKey: ["pyq-papers"], queryFn: api.pyqPapers });
  return (
    <div>
      <PageTitle
        title="Past papers"
        sub="The actual IMU-CET papers StudyOS counts. Only these drive Exam intelligence, your priorities and your plan."
      />
      <UploadPaper />
      {q.isLoading && <Loading />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && (
        <>
          <Card className="mb-4">
            <h2 className="font-semibold">Years covered</h2>
            <p className="mt-1 text-xs text-muted">A year without a paper is missing, not zero.</p>
            <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {q.data.coverage.map((y) => (
                <li
                  key={y.year}
                  className={`rounded-md border p-2 text-sm ${y.papers.length ? "border-line bg-surface" : "border-dashed border-line text-muted"}`}
                >
                  <div className="font-medium">{y.year}</div>
                  <div className="text-xs">
                    {y.papers.length
                      ? y.papers.map((p) => p.session ?? "paper").join(", ")
                      : "missing"}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="font-semibold">Your papers</h2>
            {!q.data.papers.length ? (
              <p className="mt-2 text-sm text-muted">No past papers yet. Upload one above.</p>
            ) : (
              <div className="relative mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm sm:min-w-[40rem]">
                  <thead>
                    <tr className="border-b border-line text-xs text-muted">
                      <th className="py-2 pr-2 font-medium">Paper</th>
                      <th className="px-2 font-medium">Questions</th>
                      <th className="px-2 font-medium">Answers</th>
                      <th className="px-2 font-medium max-sm:hidden">In practice</th>
                      <th className="px-2 font-medium">
                        <span className="sr-only">Open</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.papers.map((p) => (
                      <tr key={p.id} className="border-b border-line last:border-0">
                        <td className="py-2 pr-2">
                          <div className="font-medium">
                            IMU-CET {p.year}
                            {p.session ? ` · ${p.session}` : ""}
                          </div>
                          <div className="text-xs text-muted">
                            {p.verified ? "verified" : p.declared ? "declared by you" : ""}
                            {p.file ? ` · ${p.file}` : ""}
                          </div>
                        </td>
                        <td className="px-2 tabular-nums">
                          {p.questions}
                          {p.printedTotal ? ` of ${p.printedTotal}` : ""}
                        </td>
                        <td className="px-2">
                          <div>{KEY_TEXT[p.keyStatus]}</div>
                          <div className="text-xs text-muted">
                            {p.withAnswer} have one, {p.missingAnswer} missing
                          </div>
                        </td>
                        <td className="px-2 tabular-nums max-sm:hidden">{p.inPractice}</td>
                        <td className="px-2 py-2 text-right">
                          <Link
                            to="/papers/$id"
                            params={{ id: p.id }}
                            className="inline-flex min-h-11 items-center rounded-md border border-line px-3 text-sm hover:bg-canvas"
                          >
                            Answers
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <PatternDiffCard />
        </>
      )}
    </div>
  );
}
