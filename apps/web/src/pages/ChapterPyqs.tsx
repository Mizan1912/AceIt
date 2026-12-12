import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Card, ErrorNote, Loading, PageTitle, QuestionText, btnPrimary } from "../components/ui";
import { api } from "../lib/api";
import { chapterPyqRoute } from "../router";

/** The past-paper questions of one chapter, as counted on Exam intelligence. */
export function ChapterPyqsPage() {
  const { id } = chapterPyqRoute.useParams();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["chapter-pyqs", id], queryFn: () => api.chapterPyqs(id) });
  const start = useMutation({
    mutationFn: (ids: string[]) =>
      api.startPracticeQuestions(ids, `Past-paper questions: ${q.data?.chapter ?? ""}`),
    onSuccess: (a) => navigate({ to: "/attempt/$id", params: { id: a.id } }),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data!;
  const practisable = d.questions.filter((x) => x.inPractice).map((x) => x.id);
  return (
    <div>
      <Link to="/intel" className="mb-2 inline-flex min-h-11 items-center text-sm text-brand">
        ← Exam intelligence
      </Link>
      <PageTitle
        title={d.chapter}
        sub={`${d.subject} · ${d.count} question${d.count === 1 ? "" : "s"} from past papers, newest first`}
      />
      <Card className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          {practisable.length === d.count
            ? "All of them are ready to practise."
            : `${practisable.length} are ready to practise. The other ${d.count - practisable.length} still need an answer: add them under Past papers (paste or upload the key, or tap A/B/C/D).`}
        </p>
        <button
          className={btnPrimary}
          disabled={!practisable.length || start.isPending}
          onClick={() => start.mutate(practisable.slice(0, 60))}
        >
          Practise this chapter's past-paper questions ({practisable.length})
        </button>
      </Card>
      {start.error && <ErrorNote error={start.error} />}
      <ol className="space-y-3">
        {d.questions.map((x, i) => (
          <li key={x.id}>
            <Card>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                <span className="font-medium text-ink">{i + 1}.</span>
                <span className="rounded-full border border-line px-2 py-0.5">
                  IMU-CET {x.year ?? "year unknown"}
                  {x.session ? ` · ${x.session}` : ""}
                  {x.number ? ` · Q${x.number}` : ""}
                </span>
                {x.declared && <span>paper you declared</span>}
                {!x.inPractice && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">
                    waiting for answer key
                  </span>
                )}
              </div>
              <QuestionText stem={x.stem} />
              <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                {x.options.map((o) => (
                  <li key={o.key}>
                    <span className="font-medium">{o.key}.</span> {o.text}
                  </li>
                ))}
              </ul>
            </Card>
          </li>
        ))}
      </ol>
    </div>
  );
}
