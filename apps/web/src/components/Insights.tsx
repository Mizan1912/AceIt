import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "../lib/api";
import { Card, ErrorNote } from "./ui";

const PART_NAME: Record<string, string> = {
  F: "past-paper frequency",
  W: "marks weight",
  D: "difficulty",
  M: "your weakness",
  R: "time left / not started",
};

/** What to study next by the PRD 10.5 score, with each part shown, and past-paper evidence. */
export function InsightsCard() {
  const q = useQuery({ queryKey: ["insights"], queryFn: api.insights });
  const [all, setAll] = useState(false);
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return null;
  const d = q.data;
  const ranked = d.topics
    .filter((t) => t.state !== "done")
    .sort((a, b) => b.priority.score - a.priority.score);
  const shown = all ? ranked : ranked.slice(0, 8);
  const bank = d.topics.reduce(
    (n, t) => ({
      thirdParty: n.thirdParty + t.bank.thirdParty,
      officialSample: n.officialSample + t.bank.officialSample,
      aiGenerated: n.aiGenerated + t.bank.aiGenerated,
    }),
    { thirdParty: 0, officialSample: 0, aiGenerated: 0 },
  );
  const missing = ranked[0]?.priority.missing ?? [];

  return (
    <Card className="mb-4">
      <h2 className="font-semibold">What to focus on next</h2>
      <p className="mt-1 text-sm text-muted">
        Ranked by a simple score: past-paper frequency 30%, marks weight 25%, difficulty 20%, your
        weakness 15%, not started yet 10%. Parts without data are left out
        {missing.length ? ` (now: ${missing.map((m) => PART_NAME[m]).join(", ")})` : ""}. Tap a
        topic to see its score.
      </p>
      <ol className="mt-3 divide-y divide-line">
        {shown.map((t, i) => (
          <li key={t.id}>
            <details>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 py-1">
                <span className="w-6 shrink-0 text-right text-xs text-muted tabular-nums">
                  {i + 1}.
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">
                  {t.name} <span className="text-xs text-muted">· {t.subject}</span>
                </span>
                <span className="shrink-0 text-sm tabular-nums">
                  {t.priority.parts.length <= 2 ? (
                    <span className="text-muted" title="Based on only two inputs">
                      rough {t.priority.score}
                    </span>
                  ) : (
                    t.priority.score
                  )}
                </span>
              </summary>
              <div className="mb-2 ml-9 text-xs text-muted">
                <ul className="space-y-0.5">
                  {t.priority.parts.map((p) => (
                    <li key={p.part}>
                      {PART_NAME[p.part]}: {p.label} ({Math.round(p.value * 100)}/100, weight{" "}
                      {Math.round(d.weights[p.part as keyof typeof d.weights] * 100)}%)
                    </li>
                  ))}
                </ul>
                <Link
                  to="/topic/$id"
                  params={{ id: t.id }}
                  className="mt-1 inline-flex min-h-11 items-center text-brand underline"
                >
                  Open topic
                </Link>
              </div>
            </details>
          </li>
        ))}
      </ol>
      {ranked.length > 8 && (
        <button
          className="mt-1 min-h-11 text-sm text-brand underline"
          onClick={() => setAll((a) => !a)}
        >
          {all ? "Show top 8" : `Show all ${ranked.length}`}
        </button>
      )}

      <h3 className="mt-4 text-sm font-semibold">Past-paper evidence</h3>
      <p className="mt-1 text-sm">
        {d.pyq.sufficiency === "none"
          ? "No verified past-year questions are in the bank yet, so past-paper frequency is not used."
          : d.pyq.sufficiency === "low"
            ? `Only ${d.pyq.total} verified past-year questions (${d.pyq.years.join(", ") || "no year"}): too few to compare topics, so frequency is not used yet.`
            : `${d.pyq.total} verified past-year questions from ${d.pyq.years.join(", ")}.`}
      </p>
      <p className="mt-1 text-xs text-muted">
        Not counted as past papers: {bank.thirdParty} third-party practice, {bank.officialSample}{" "}
        official sample and {bank.aiGenerated} AI-written questions. {d.note}
      </p>
    </Card>
  );
}
