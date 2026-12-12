import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { ErrorNote } from "./ui";

/** The "AI" tag every AI-written text carries. */
export function AiTag() {
  return (
    <span className="rounded bg-purple-50 px-1.5 py-0.5 text-xs font-semibold text-purple-700">
      AI
    </span>
  );
}

export const useAiStatus = () =>
  useQuery({ queryKey: ["ai-status"], queryFn: api.aiStatus, staleTime: 60_000 });

/** "Explain with AI" for one question. Renders nothing until an AI provider is set up. */
export function AiExplain({ questionId, chosen }: { questionId: string; chosen?: string | null }) {
  const status = useAiStatus();
  const explain = useMutation({ mutationFn: () => api.aiExplain(questionId, chosen ?? null) });
  if (!status.data?.enabled) return null;
  return (
    <div className="mt-3">
      {!explain.data && (
        <button
          type="button"
          className="min-h-11 rounded-md border border-line px-3 text-sm hover:border-brand"
          disabled={explain.isPending}
          onClick={() => explain.mutate()}
        >
          {explain.isPending ? "Asking the AI tutor…" : "Explain with AI"}
        </button>
      )}
      {explain.error && <ErrorNote error={explain.error} />}
      {explain.data && (
        <div className="rounded-md border border-purple-200 bg-surface p-3 text-sm">
          <p className="mb-1 flex items-center gap-2 text-xs text-muted">
            <AiTag /> Written by {explain.data.provider}. It can be wrong; check it against your
            book.
          </p>
          <p className="whitespace-pre-line">{explain.data.text}</p>
          <a
            href={`/tutor?question=${encodeURIComponent(questionId)}`}
            className="mt-1 inline-flex min-h-11 items-center text-brand underline"
          >
            Ask a follow-up
          </a>
        </div>
      )}
    </div>
  );
}
