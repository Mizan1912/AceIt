import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, Empty, ErrorNote, Loading, PageTitle, Pill } from "../components/ui";
import { api } from "../lib/api";
import { marks, pct, when } from "../lib/format";

export function HistoryPage() {
  const list = useQuery({ queryKey: ["attempts"], queryFn: api.attempts });
  if (list.error) return <ErrorNote error={list.error} />;
  if (!list.data) return <Loading />;
  const rows = list.data.attempts;
  return (
    <>
      <PageTitle title="Attempt history" sub="Every practice set and mock you have started." />
      {rows.length === 0 ? (
        <Empty title="Nothing here yet">
          <Link to="/syllabus" className="text-brand underline">
            Start a practice set from the syllabus
          </Link>
        </Empty>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="px-4 py-3 font-medium">Attempt</th>
                <th className="px-4 py-3 font-medium">Started</th>
                <th className="px-4 py-3 text-right font-medium">Questions</th>
                <th className="px-4 py-3 text-right font-medium">Score</th>
                <th className="px-4 py-3 text-right font-medium">Accuracy</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <Link to="/attempt/$id" params={{ id: a.id }} className="text-brand underline">
                      {a.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted">{when(a.startedAt)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{a.questionCount}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {a.score === null ? "–" : `${marks(a.score)} / ${marks(a.maxScore)}`}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{pct(a.accuracy)}</td>
                  <td className="px-4 py-3">
                    <Pill tone={a.status === "submitted" ? "ok" : "warn"}>
                      {a.status === "submitted" ? "Finished" : "In progress"}
                    </Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
