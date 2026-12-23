import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Card, PageTitle } from "../components/ui";
import { api } from "../lib/api";

/**
 * The quick question from a phone notification: opens it as a one-question
 * practice. With an answer typed in the notification, it is saved and marked
 * straight away and you see the result.
 */
export function QuickPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const s = new URLSearchParams(window.location.search);
    const q = s.get("q");
    const pick = s.get("pick");
    if (!q) {
      setError("This link has no question in it.");
      return;
    }
    void (async () => {
      try {
        const a = await api.startPracticeQuestions([q], "Quick question");
        if (pick) {
          await api.saveAnswer(a.id, q, { selected: pick });
          await api.submit(a.id);
        }
        await navigate({ to: "/attempt/$id", params: { id: a.id }, replace: true });
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [navigate]);
  return (
    <div>
      <PageTitle title="Quick question" />
      <Card>
        <p className="text-sm">{error ?? "Opening your question…"}</p>
      </Card>
    </div>
  );
}
