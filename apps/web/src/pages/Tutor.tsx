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
  // A photo of a question (AI-09): read on this PC by default; sending it needs Gemini.
  const [photo, setPhoto] = useState<{
    name: string;
    mime: "image/png" | "image/jpeg" | "image/webp";
    data: string;
    mode: "ocr" | "ai";
  } | null>(null);
  // Voice (AI-10): speaking uses the browser's speech service; reading aloud stays on this device.
  const [speak, setSpeak] = useState(() => localStorage.getItem("studyos.speak") === "1");
  const [listening, setListening] = useState(false);
  const SpeechRec =
    typeof window !== "undefined"
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ??
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition)
      : undefined;
  const endRef = useRef<HTMLDivElement>(null);

  const prefs = useMutation({
    mutationFn: api.setPreferences,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ai-status"] }),
  });
  const send = useMutation({
    mutationFn: (v: { next: ChatTurn[]; image?: NonNullable<typeof photo> }) =>
      api.aiTutor({
        mode,
        topicId: topicId || null,
        questionId,
        messages: v.next,
        ...(v.image
          ? { image: { mime: v.image.mime, data: v.image.data, mode: v.image.mode } }
          : {}),
      }),
    onSuccess: (r) => {
      setTurns((t) => [...t, { role: "assistant", content: r.text }]);
      if (speak && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(r.text.replace(/\[exam data\]/g, "").slice(0, 1500));
        u.lang = "en-IN";
        window.speechSynthesis.speak(u);
      }
      setGrounding(r.grounding);
      void qc.invalidateQueries({ queryKey: ["ai-usage"] });
    },
    onError: () => void qc.invalidateQueries({ queryKey: ["ai-usage"] }),
  });
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns.length]);

  const submit = (text: string) => {
    const t = text.trim() || (photo ? "Solve the question in my photo, step by step." : "");
    if (!t || send.isPending) return;
    const next = [
      ...turns,
      { role: "user" as const, content: photo ? `${t}\n(photo: ${photo.name})` : t },
    ];
    setTurns(next);
    setDraft("");
    send.mutate({ next, ...(photo ? { image: photo } : {}) });
    setPhoto(null);
  };
  // Shared to AceIt from another app (Android): put it in the message box.
  useEffect(() => {
    if (!param("shared")) return;
    const raw = sessionStorage.getItem("aceit.shared");
    sessionStorage.removeItem("aceit.shared");
    if (!raw) return;
    try {
      const sh = JSON.parse(raw) as { text?: string; image?: string };
      if (sh.text) setDraft(sh.text.slice(0, 2000));
      const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(sh.image ?? "");
      if (m)
        setPhoto({
          name: "shared picture",
          mime: m[1] as "image/png" | "image/jpeg" | "image/webp",
          data: m[2]!,
          mode: "ocr",
        });
    } catch {
      /* ignore a broken share */
    }
  }, []);
  const pickPhoto = (f: File) => {
    const mime = (["image/png", "image/jpeg", "image/webp"] as const).find((m) => m === f.type);
    if (!mime || f.size > 6 * 1024 * 1024) return;
    const r = new FileReader();
    r.onload = () =>
      setPhoto({ name: f.name, mime, data: String(r.result).split(",")[1] ?? "", mode: "ocr" });
    r.readAsDataURL(f);
  };
  const listen = () => {
    if (!SpeechRec || listening) return;
    const rec = new (
      SpeechRec as new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: { 0: { transcript: string } }[] }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      }
    )();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => setDraft((d) => `${d} ${e.results[0]![0].transcript}`.trim());
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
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
            disabled={(!draft.trim() && !photo) || send.isPending || !ai.data.noticeSeen}
          >
            Send
          </button>
        </form>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <label className={`${btnSecondary} cursor-pointer`}>
            📷 Photo of a question
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              capture="environment"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) pickPhoto(f);
                e.target.value = "";
              }}
            />
          </label>
          {SpeechRec ? (
            <button type="button" className={btnSecondary} onClick={listen} disabled={listening}>
              {listening ? "Listening…" : "🎤 Speak"}
            </button>
          ) : null}
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={speak}
              onChange={(e) => {
                setSpeak(e.target.checked);
                localStorage.setItem("studyos.speak", e.target.checked ? "1" : "0");
                if (!e.target.checked) window.speechSynthesis?.cancel();
              }}
            />
            Read replies aloud
          </label>
        </div>
        {photo && (
          <div className="mt-2 rounded-md border border-line p-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Photo: {photo.name}</span>
              <button type="button" className="min-h-11 underline" onClick={() => setPhoto(null)}>
                Remove
              </button>
            </div>
            <fieldset className="mt-1 space-y-1">
              <legend className="sr-only">How to use the photo</legend>
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  checked={photo.mode === "ocr"}
                  onChange={() => setPhoto({ ...photo, mode: "ocr" })}
                />
                Read it on this PC and send only the text (diagrams are lost)
              </label>
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  checked={photo.mode === "ai"}
                  onChange={() => setPhoto({ ...photo, mode: "ai" })}
                />
                Send the photo itself to Google Gemini (reads diagrams; Google may keep it)
              </label>
            </fieldset>
          </div>
        )}
        {SpeechRec ? (
          <p className="mt-1 text-xs text-muted">
            Speak uses your browser's speech service: in Chrome and Edge your voice goes to Google
            or Microsoft to be turned into text. Reading aloud stays on this device.
          </p>
        ) : null}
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
