import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Card, ErrorNote, Loading, PageTitle, QuestionText, btnSecondary } from "../components/ui";
import { api } from "../lib/api";

/** Check the AI-written practice questions one by one (PRD AI-12). */
export function AiCheckPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ai-questions"], queryFn: api.aiQuestions });
  const [showAll, setShowAll] = useState(false);
  const act = useMutation({
    mutationFn: (v: { id: string; action: "right" | "answer" | "remove"; key?: string }) =>
      api.reviewAiQuestion(v.id, v.action, v.key),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ai-questions"] }),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data!;
  const list = showAll
    ? d.questions
    : d.questions.filter((x) => x.active && x.status === "pending_review");
  return (
    <div>
      <PageTitle
        title="Check AI-written questions"
        sub="These practice questions were written by AI. They never count in exam statistics. Check each answer: tap the right option to correct it, or take a question out."
      />
      <p className="mb-3 text-sm">
        {d.waiting} waiting · {d.checked} checked · {d.removed} taken out{" "}
        <button
          className="ml-2 inline-flex min-h-11 items-center text-brand underline"
          onClick={() => setShowAll((s) => !s)}
        >
          {showAll ? "Show only waiting" : "Show all"}
        </button>
      </p>
      {!list.length && (
        <Card>
          <p className="text-sm">Nothing waiting. Every AI-written question has been checked.</p>
        </Card>
      )}
      <ol className="space-y-3">
        {list.map((x) => (
          <li key={x.id}>
            <Card>
              <div className="mb-1 text-xs text-muted">
                {x.topic ?? "No topic"} · AI generated ·{" "}
                {x.status === "verified"
                  ? "checked by you"
                  : !x.active
                    ? "taken out"
                    : "not checked yet"}
              </div>
              <QuestionText stem={x.stem} />
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {x.options.map((o) => (
                  <button
                    key={o.key}
                    disabled={act.isPending}
                    onClick={() =>
                      act.mutate(
                        o.key === x.answerKey
                          ? { id: x.id, action: "right" }
                          : { id: x.id, action: "answer", key: o.key },
                      )
                    }
                    title={o.key === x.answerKey ? "Confirm this answer" : "Make this the answer"}
                    className={`min-h-11 rounded-md border px-3 py-2 text-left text-sm hover:border-brand ${o.key === x.answerKey ? "border-ok bg-green-50" : "border-line bg-surface"}`}
                  >
                    <span className="font-semibold">{o.key}.</span> {o.text}
                    {o.key === x.answerKey && (
                      <span className="ml-1 text-xs text-ok">(AI's answer)</span>
                    )}
                  </button>
                ))}
              </div>
              {x.explanation && (
                <p className="mt-2 text-xs text-muted">AI's explanation: {x.explanation}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  className={btnSecondary}
                  disabled={act.isPending}
                  onClick={() => act.mutate({ id: x.id, action: "right" })}
                >
                  Answer {x.answerKey} is right
                </button>
                <button
                  className={btnSecondary}
                  disabled={act.isPending}
                  onClick={() => act.mutate({ id: x.id, action: "remove" })}
                >
                  Take it out
                </button>
              </div>
            </Card>
          </li>
        ))}
      </ol>
      {act.error && <ErrorNote error={act.error} />}
    </div>
  );
}
