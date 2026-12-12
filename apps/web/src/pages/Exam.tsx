import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  Card,
  ErrorNote,
  Loading,
  PageTitle,
  Pill,
  SourceLine,
  VerificationBadge,
  btnPrimary,
} from "../components/ui";
import { api } from "../lib/api";
import { MilestonesCard } from "../components/Milestones";
import { marks } from "../lib/format";

export function ExamPage() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const examId = profile.data?.profile?.examId;
  const exam = useQuery({
    queryKey: ["exam", examId],
    queryFn: () => api.exam(examId!),
    enabled: !!examId,
  });
  const navigate = useNavigate();
  const [year, setYear] = useState<number | null>(null);
  const start = useMutation({
    mutationFn: (patternId: string) => api.startMock(patternId),
    onSuccess: (a) => navigate({ to: "/attempt/$id", params: { id: a.id } }),
  });

  if (!exam.data) return exam.error ? <ErrorNote error={exam.error} /> : <Loading />;
  const e = exam.data;
  const shownYear =
    year ?? e.patterns.find((p) => p.status === "announced")?.year ?? e.patterns[0]?.year;
  const pattern = e.patterns.find((p) => p.year === shownYear);
  const facts = e.eligibility.filter((f) => f.year === shownYear);
  const totalQ = pattern?.sections.reduce((n, s) => n + s.questionCount, 0) ?? 0;
  const progName = (id: string) => e.programmes.find((p) => p.id === id)?.name ?? id;

  return (
    <>
      <PageTitle title={e.name} sub={`Run by ${e.authorityName}`} />
      <Card className="mb-4">
        <p className="text-sm">{e.description}</p>
        <SourceLine
          sourceIds={e.sourceIds}
          sources={e.sources}
          status={e.verificationStatus}
          checked={e.lastCheckedAt}
        />
        {e.notes && <p className="mt-2 text-xs text-muted">{e.notes}</p>}
      </Card>

      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Exam year">
        <span className="text-sm text-muted">Exam year</span>
        {e.patterns.map((p) => (
          <button
            key={p.id}
            onClick={() => setYear(p.year)}
            aria-pressed={p.year === shownYear}
            className={`rounded-md border px-3 py-1 text-sm ${p.year === shownYear ? "border-brand bg-blue-50 text-brand" : "border-line bg-surface"}`}
          >
            {p.year}
            {p.status === "not_yet_announced" && " (not announced)"}
          </button>
        ))}
      </div>

      {pattern && (
        <Card className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Exam pattern {pattern.year}</h2>
            <VerificationBadge status={pattern.verificationStatus} />
          </div>
          {pattern.status === "not_yet_announced" ? (
            <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
              <strong>Not announced yet.</strong> No official pattern for {pattern.year} was found.
              StudyOS does not assume it matches an earlier year. Check the official notices before
              you plan around any numbers.
              {pattern.notes && <p className="mt-1 text-muted">{pattern.notes}</p>}
            </div>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted">
                {pattern.mode} · {pattern.language} · {pattern.durationMinutes} minutes · {totalQ}{" "}
                questions
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-muted">
                      <th className="py-2 pr-4 font-medium">Section</th>
                      <th className="py-2 pr-4 text-right font-medium">Questions</th>
                      <th className="py-2 pr-4 text-right font-medium">Correct</th>
                      <th className="py-2 pr-4 text-right font-medium">Wrong</th>
                      <th className="py-2 text-right font-medium">In question bank</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pattern.sections.map((s) => (
                      <tr key={s.id} className="border-b border-line last:border-0">
                        <td className="py-2 pr-4">{s.name}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{s.questionCount}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          +{marks(s.marking.marksPerCorrect)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {s.marking.negativePerWrong
                            ? `−${marks(s.marking.negativePerWrong)}`
                            : "0"}
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {pattern.availableBySection[s.id] ?? 0}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">
                Unanswered questions score 0. “In question bank” is how many practice questions
                StudyOS has for that section today; mocks use fewer questions, and a shorter time
                limit, where the bank is short.
              </p>
              <SourceLine
                sourceIds={pattern.sourceIds}
                sources={e.sources}
                status={pattern.verificationStatus}
                checked={pattern.lastCheckedAt}
              />
              {pattern.notes && <p className="mt-2 text-xs text-muted">{pattern.notes}</p>}
              <div className="mt-4">
                {start.error && (
                  <div className="mb-2">
                    <ErrorNote error={start.error} />
                  </div>
                )}
                <MockPreview pattern={pattern} />
                <button
                  className={`${btnPrimary} min-h-11`}
                  disabled={start.isPending}
                  onClick={() => start.mutate(pattern.id)}
                >
                  {start.isPending ? "Preparing…" : "Start the mock test"}
                </button>
              </div>
            </>
          )}
        </Card>
      )}

      <Card className="mb-4">
        <h2 className="text-lg font-semibold">Eligibility {shownYear}</h2>
        {facts.length === 0 ? (
          <p className="mt-2 text-sm text-muted">
            No eligibility facts recorded for this year yet.
          </p>
        ) : (
          <ul className="mt-3 space-y-4">
            {facts.map((f) => (
              <li key={f.id}>
                <p className="text-sm">{f.statement}</p>
                <p className="mt-0.5 text-xs text-muted">
                  Applies to: {f.programmeIds.map(progName).join(", ")}
                </p>
                <SourceLine
                  sourceIds={f.sourceIds}
                  sources={e.sources}
                  status={f.verificationStatus}
                  checked={f.lastCheckedAt}
                />
                {f.notes && <p className="mt-1 text-xs text-warn">{f.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <MilestonesCard />

      <Card>
        <h2 className="text-lg font-semibold">Sources</h2>
        <p className="mt-1 text-sm text-muted">
          Every fact above points to one of these. Prefer the official source and confirm important
          details there.
        </p>
        <ul className="mt-3 space-y-3 text-sm">
          {e.sources.map((s) => (
            <li key={s.id}>
              <a className="text-brand underline" href={s.url} target="_blank" rel="noreferrer">
                {s.title}
              </a>{" "}
              <Pill
                tone={s.kind === "official" ? "ok" : s.kind === "secondary" ? "warn" : "neutral"}
              >
                {s.kind === "app_authored" ? "written for StudyOS" : s.kind}
              </Pill>
              <div className="text-xs text-muted">
                {s.publisher}
                {s.publishedOn
                  ? ` · published ${s.publishedOn}`
                  : " · publication date not stated"}{" "}
                · checked {s.accessedAt}
                {s.maintainer ? ` · kept up to date by ${s.maintainer}` : ""}
              </div>
              {s.notes && <div className="text-xs text-muted">{s.notes}</div>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

/** What the mock will contain, said before it starts, including where the bank is short. */
function MockPreview({
  pattern,
}: {
  pattern: {
    durationMinutes: number | null;
    sections: { id: string; name: string; questionCount: number }[];
    availableBySection: Record<string, number>;
  };
}) {
  const rows = pattern.sections.map((s) => ({
    ...s,
    planned: Math.min(s.questionCount, pattern.availableBySection[s.id] ?? 0),
  }));
  const full = rows.reduce((n, s) => n + s.questionCount, 0);
  const planned = rows.reduce((n, s) => n + s.planned, 0);
  const short = rows.filter((s) => s.planned < s.questionCount);
  const minutes =
    planned === full
      ? (pattern.durationMinutes ?? 0)
      : Math.max(1, Math.ceil(((pattern.durationMinutes ?? 0) * planned) / Math.max(1, full)));
  return (
    <div
      className={`mb-3 rounded-md border px-3 py-2 text-sm ${short.length ? "border-amber-200 bg-amber-50" : "border-line bg-canvas"}`}
    >
      <p className="font-medium">
        {planned} questions · {Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} h ` : ""}
        {minutes % 60 ? `${minutes % 60} min` : ""}
        {short.length === 0 ? " · full length" : ` (full paper: ${full})`}
      </p>
      {short.length > 0 && (
        <p className="mt-1">
          The question bank is short in{" "}
          {short.map((s) => `${s.name} (${s.planned} of ${s.questionCount})`).join(", ")}, so those
          sections have fewer questions and the time is cut to match. Add papers in Content to fill
          them. No question repeats within a mock; picks are spread across topics.
        </p>
      )}
      <p className="mt-1 text-xs text-muted">
        Questions are spread across topics. One sitting, timer runs on the server; the test is
        submitted when time is up.
      </p>
    </div>
  );
}
