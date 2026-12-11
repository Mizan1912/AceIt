import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { TOPIC_STATUS_LABELS } from "@studyos/shared";
import { Card, ErrorNote, Loading, PageTitle, Pill, SourceLine } from "../components/ui";
import { api } from "../lib/api";

export function SyllabusPage() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const examId = profile.data?.profile?.examId;
  const exam = useQuery({
    queryKey: ["exam", examId],
    queryFn: () => api.exam(examId!),
    enabled: !!examId,
  });
  const [year, setYear] = useState<number | undefined>();
  const syl = useQuery({
    queryKey: ["syllabus", examId, year],
    queryFn: () => api.syllabus(examId!, year),
    enabled: !!examId,
  });
  const [open, setOpen] = useState<string | null>(null);

  if (syl.error) return <ErrorNote error={syl.error} />;
  if (!syl.data || !exam.data) return <Loading />;
  const s = syl.data;
  const subject = s.subjects.find((x) => x.id === (open ?? s.subjects[0]?.id)) ?? s.subjects[0];

  return (
    <>
      <PageTitle
        title={`${exam.data.shortName} syllabus ${s.year}`}
        sub="Chapter names follow the published syllabus. Topic breakdowns and summaries were written for StudyOS and are not official text."
      />
      <Card className="mb-4">
        {exam.data.syllabusVersions.length > 1 && (
          <div className="mb-2 flex gap-2" role="group" aria-label="Syllabus year">
            {exam.data.syllabusVersions.map((v) => (
              <button
                key={v.id}
                aria-pressed={v.year === s.year}
                onClick={() => setYear(v.year)}
                className={`rounded-md border px-3 py-1 text-sm ${v.year === s.year ? "border-brand bg-blue-50 text-brand" : "border-line"}`}
              >
                {v.year}
              </button>
            ))}
          </div>
        )}
        <SourceLine
          sourceIds={s.sourceIds}
          sources={exam.data.sources}
          status={s.verificationStatus}
          checked={s.lastCheckedAt}
        />
        {s.notes && <p className="mt-2 text-xs text-muted">{s.notes}</p>}
      </Card>

      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Subjects">
        {s.subjects.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={x.id === subject?.id}
            onClick={() => setOpen(x.id)}
            className={`rounded-md border px-3 py-1.5 text-sm ${x.id === subject?.id ? "border-brand bg-brand text-white" : "border-line bg-surface"}`}
          >
            {x.name}
          </button>
        ))}
      </div>

      {subject && (
        <div className="space-y-4">
          {subject.chapters.map((c) => (
            <Card key={c.id}>
              <h2 className="font-semibold">{c.name}</h2>
              <ul className="mt-2 divide-y divide-line">
                {c.topics.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <Link to="/topic/$id" params={{ id: t.id }} className="text-brand underline">
                        {t.name}
                      </Link>
                      <div className="text-xs text-muted">
                        {t.questionCount} practice question{t.questionCount === 1 ? "" : "s"}
                        {t.openMistakes > 0 && ` · ${t.openMistakes} to review`}
                      </div>
                    </div>
                    <Pill
                      tone={
                        t.status === "mastered"
                          ? "ok"
                          : t.status === "revision_due"
                            ? "warn"
                            : t.status === "not_started"
                              ? "neutral"
                              : "info"
                      }
                    >
                      {TOPIC_STATUS_LABELS[t.status]}
                    </Pill>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
