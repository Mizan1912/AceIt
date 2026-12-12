import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, useEffect, useRef, useState } from "react";
import { AiTag, useAiStatus } from "../components/AiExplain";
import { Card, ErrorNote, PageTitle, btnPrimary, btnSecondary } from "../components/ui";
import { api, type ChatTurn, type TutorMode } from "../lib/api";

const MODES: { id: TutorMode; label: string; hint: string }[] = [
  { id: "teacher", label: "Concept teacher", hint: "Explains from the basics with an example" },
  { id: "coach", label: "Exam coach", hint: "Methods, traps and timing for the exam" },
  { id: "practice", label: "Practice partner", hint: "Asks you questions one at a time" },
  { id: "revision", label: "Revision mentor", hint: "Key points and recall prompts" },
];

const param = (k: string) => new URLSearchParams(window.location.search).get(k);

/** Show "[exam data]" as a small tag so the learner sees which sentences came from StudyOS. */
function Reply({ text }: { text: string }) {
  const parts = text.split(/\[exam data\]/gi);
  return (
    <p className="whitespace-pre-line">
      {parts.map((p, i) => (
        <Fragment key={i}>
          {p}
          {i < parts.length - 1 && (
            <span className="ml-1 rounded bg-blue-50 px-1 text-xs font-medium text-brand">
              exam data
            </span>
          )}
        </Fragment>
      ))}
    </p>
  );
}

/** AI tutor: chat in one of four modes about a syllabus topic or a question (PRD 8.9). */
export function TutorPage() {
  const qc = useQueryClient();
  const ai = useAiStatus();
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const examId = profile.data?.profile?.examId;
  const syllabus = useQuery({
    queryKey: ["syllabus", examId],
    queryFn: () => api.syllabus(examId!),
    enabled: !!examId,
  });
  const usage = useQuery({
    queryKey: ["ai-usage"],
    queryFn: api.aiUsage,
    enabled: !!ai.data?.enabled,
  });
  const [mode, setMode] = useState<TutorMode>("teacher");
  const [topicId, setTopicId] = useState<string>(param("topic") ?? "");
  const [questionId] = useState<string | null>(param("question"));
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [grounding, setGrounding] = useState<{ label: string; detail: string }[]>([]);
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const prefs = useMutation({
    mutationFn: api.setPreferences,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ai-status"] }),
  });
  const send = useMutation({
    mutationFn: (next: ChatTurn[]) =>
      api.aiTutor({ mode, topicId: topicId || null, questionId, messages: next }),
    onSuccess: (r) => {
      setTurns((t) => [...t, { role: "assistant", content: r.text }]);
      setGrounding(r.grounding);
      void qc.invalidateQueries({ queryKey: ["ai-usage"] });
    },
    onError: () => void qc.invalidateQueries({ queryKey: ["ai-usage"] }),
  });
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns.length]);

  const submit = (text: string) => {
    const t = text.trim();
    if (!t || send.isPending) return;
    const next = [...turns, { role: "user" as const, content: t }];
    setTurns(next);
    setDraft("");
    send.mutate(next);
  };

  const topicOptions =
    syllabus.data?.subjects.flatMap((s) =>
      s.chapters.flatMap((c) =>
        c.topics.map((t) => ({ id: t.id, label: `${s.name} · ${t.name}` })),
      ),
    ) ?? [];
  const topicName = topicOptions.find((t) => t.id === topicId)?.label;

  if (ai.isLoading) return null;
  if (!ai.data?.enabled)
    return (
      <div>
        <PageTitle
          title="AI tutor"
          sub="Explanations and practice with an AI, using your exam's own data."
        />
        <Card>
          <p className="mb-2 flex items-center gap-2 font-medium">
            <AiTag /> The AI tutor is off
          </p>
          <p className="mb-3 text-sm text-muted">
            The AI tutor needs at least one free AI key (Groq, OpenRouter or Gemini) in the .env
            file on this PC. Setup → AI providers shows which are set up. Until then, these work
            without AI:
          </p>
          <div className="flex flex-wrap gap-2">
            <Link to="/syllabus" className={btnSecondary}>
              Read the syllabus
            </Link>
            <Link to="/" className={btnSecondary}>
              Today's practice
            </Link>
            <Link to="/mistakes" className={btnSecondary}>
              Revise mistakes
            </Link>
            <Link to="/docs" className={btnSecondary}>
              Search my PDFs
            </Link>
          </div>
        </Card>
      </div>
    );

  return (
    <div>
      <PageTitle
        title="AI tutor"
        sub="Ask about a topic or a question. Facts about your exam come from StudyOS; the rest is the AI's general knowledge."
      />

      {!ai.data.noticeSeen && (
        <Card className="mb-4 border-purple-200">
          <p className="mb-1 flex items-center gap-2 font-medium">
            <AiTag /> Before your first question
          </p>
          <p className="mb-2 text-sm text-muted">
            Your messages, the chosen topic, the exam pattern and your score on that topic are sent
            to the AI provider that answers. Your name and your PDFs are not. AI answers can be
            wrong. StudyOS tries the providers in this order and moves on when one hits its free
            limit:
          </p>
          <ul className="mb-3 space-y-1 text-sm">
            {ai.data.pendingNotices.map((n) => (
              <li key={n.id}>
                <span className="font-medium">{n.label}:</span>{" "}
                <span className="text-muted">{n.dataNote}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <button
              className={btnPrimary}
              disabled={prefs.isPending}
              onClick={() => {
                const now = new Date().toISOString();
                prefs.mutate({
                  aiProviders: Object.fromEntries(
                    ai.data.pendingNotices.map((n) => [n.id, { acceptedAt: now }]),
                  ),
                });
              }}
            >
              Allow {ai.data.pendingNotices.length === 1 ? "it" : "all of them"}
            </button>
            <Link
              to="/setup"
              className="inline-flex min-h-11 items-center text-sm text-brand underline"
            >
              Choose one by one in Setup
            </Link>
          </div>
        </Card>
      )}

      <Card className="mb-4">
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-medium">Mode</legend>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={mode === m.id}
                onClick={() => setMode(m.id)}
                className={`min-h-11 rounded-md border px-3 py-2 text-left text-sm ${mode === m.id ? "border-brand bg-blue-50 text-brand" : "border-line hover:border-brand"}`}
              >
                <span className="block font-medium">{m.label}</span>
                <span className="block text-xs text-muted">{m.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_12rem]">
          <div className="min-w-0">
            <label htmlFor="tutor-topic" className="block text-sm font-medium">
              Topic
            </label>
            <select
              id="tutor-topic"
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2 text-sm"
            >
              <option value="">Any topic</option>
              {topicOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tutor-lang" className="block text-sm font-medium">
              Reply in
            </label>
            <select
              id="tutor-lang"
              value={ai.data.language}
              onChange={(e) => prefs.mutate({ aiLanguage: e.target.value as "en" | "hinglish" })}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2 text-sm"
            >
              <option value="en">English</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </div>
        </div>
        {questionId && (
          <p className="mt-2 text-xs text-muted">Asking about the question you opened.</p>
        )}
      </Card>

      <Card>
        {turns.length === 0 ? (
          <div className="text-sm text-muted">
            <p className="mb-2">
              {topicName ? `Ask anything about ${topicName}.` : "Pick a topic, or just ask."} For
              example:
            </p>
            <div className="flex flex-wrap gap-2">
              {[
                mode === "practice" ? "Quiz me" : "Explain this simply",
                "What mistakes do students make here?",
                "Give me a 5-minute revision",
              ].map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`${btnSecondary} min-h-11`}
                  onClick={() => submit(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="space-y-3" aria-live="polite">
            {turns.map((t, i) => (
              <li
                key={i}
                className={
                  t.role === "user"
                    ? "ml-auto max-w-[85%] rounded-md bg-blue-50 p-3 text-sm"
                    : "max-w-[95%] rounded-md border border-purple-200 p-3 text-sm"
                }
              >
                {t.role === "assistant" ? (
                  <>
                    <p className="mb-1 flex items-center gap-2 text-xs text-muted">
                      <AiTag /> {ai.data.provider}
                    </p>
                    <Reply text={t.content} />
                  </>
                ) : (
                  <p className="whitespace-pre-line">{t.content}</p>
                )}
              </li>
            ))}
            {send.isPending && <li className="text-sm text-muted">The tutor is writing…</li>}
          </ol>
        )}
        <div ref={endRef} />
        {send.error && (
          <div className="mt-3">
            <ErrorNote error={send.error} />
            <p className="mt-1 text-xs text-muted">
              Meanwhile you can still{" "}
              <Link to="/syllabus" className="underline">
                read the syllabus
              </Link>{" "}
              or{" "}
              <Link to="/" className="underline">
                practise
              </Link>
              .
            </p>
          </div>
        )}
        {grounding.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-1 text-xs text-muted">
            Used from StudyOS:
            {grounding.map((g) => (
              <span key={g.label} className="rounded border border-line px-1.5" title={g.detail}>
                {g.label} ({g.detail})
              </span>
            ))}
          </p>
        )}
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit(draft);
          }}
        >
          <label htmlFor="tutor-msg" className="sr-only">
            Your message
          </label>
          <input
            id="tutor-msg"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={!ai.data.noticeSeen}
            className="min-h-11 min-w-0 flex-1 rounded-md border border-line px-3"
            placeholder={ai.data.noticeSeen ? "Type your question" : "Read the note above first"}
          />
          <button
            className={btnPrimary}
            disabled={!draft.trim() || send.isPending || !ai.data.noticeSeen}
          >
            Send
          </button>
        </form>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>
            {usage.data
              ? `Today: ${usage.data.today.requests} AI requests${usage.data.today.limitHits ? `, free limit reached ${usage.data.today.limitHits}×` : ""}.`
              : ""}
          </span>
          {turns.length > 0 && (
            <button
              type="button"
              className="min-h-11 underline"
              onClick={() => {
                setTurns([]);
                setGrounding([]);
                send.reset();
              }}
            >
              Start a new chat
            </button>
          )}
        </div>
      </Card>
    </div>
  );
}
