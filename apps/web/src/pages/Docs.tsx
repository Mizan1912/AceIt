import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { AiTag, useAiStatus } from "../components/AiExplain";
import { Card, ErrorNote, PageTitle, btnPrimary, btnSecondary } from "../components/ui";
import { api, type StudyDocDto } from "../lib/api";

/** Your tags and a syllabus topic on a document (LIB-04). */
function DocTags({ doc }: { doc: StudyDocDto }) {
  const qc = useQueryClient();
  const topics = useQuery({ queryKey: ["content-topics"], queryFn: api.content.topics });
  const [text, setText] = useState((doc.tags ?? []).join(", "));
  const [shownFor, setShownFor] = useState(doc.id);
  if (shownFor !== doc.id) {
    setShownFor(doc.id);
    setText((doc.tags ?? []).join(", "));
  }
  const save = useMutation({
    mutationFn: (b: { tags?: string[]; topicIds?: string[] }) => api.tagDoc(doc.id, b),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["docs"] }),
  });
  const names = new Map((topics.data?.topics ?? []).map((t) => [t.id, t.name]));
  return (
    <div className="mb-3 flex flex-wrap items-end gap-2 text-sm">
      <label className="min-w-40 flex-1">
        <span className="block text-xs text-muted">Tags (comma between)</span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() =>
            save.mutate({
              tags: [
                ...new Set(
                  text
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                ),
              ],
            })
          }
          placeholder="notes, physics, revision"
          className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2"
        />
      </label>
      <label className="min-w-40 flex-1">
        <span className="block text-xs text-muted">Topic</span>
        <select
          value=""
          onChange={(e) =>
            e.target.value &&
            save.mutate({ topicIds: [...new Set([...(doc.topicIds ?? []), e.target.value])] })
          }
          className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2"
        >
          <option value="">Add a topic…</option>
          {(topics.data?.topics ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {(doc.topicIds ?? []).map((id) => (
        <button
          key={id}
          className="inline-flex min-h-11 items-center rounded-full border border-line px-3 text-xs hover:border-brand"
          onClick={() => save.mutate({ topicIds: (doc.topicIds ?? []).filter((x) => x !== id) })}
          title="Remove this topic"
        >
          {names.get(id) ?? id} ×
        </button>
      ))}
    </div>
  );
}

/** Ask my PDF: search your own PDFs; with AI on, get an answer from the matching pages. */
export function DocsPage() {
  const qc = useQueryClient();
  const ai = useAiStatus();
  const docs = useQuery({ queryKey: ["docs"], queryFn: api.docs });
  const [picked, setPicked] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: (f: File) => api.uploadDoc(f, f.name.replace(/\.[a-z0-9]+$/i, "")),
    onSuccess: async (d) => {
      await qc.invalidateQueries({ queryKey: ["docs"] });
      if (d.id) setPicked(d.id);
      if (fileRef.current) fileRef.current.value = "";
    },
  });
  const remove = useMutation({
    mutationFn: api.deleteDoc,
    onSuccess: () => {
      setPicked(null);
      return qc.invalidateQueries({ queryKey: ["docs"] });
    },
  });
  const ask = useMutation({ mutationFn: (q: string) => api.askDoc(current!.id, q) });
  const consent = useMutation({
    mutationFn: () => api.setPreferences({ aiDocsConsentAt: new Date().toISOString() }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["ai-status"] });
      if (question.trim().length >= 2) ask.mutate(question.trim());
    },
  });
  const revoke = useMutation({
    mutationFn: () => api.setPreferences({ aiDocsConsentAt: null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ai-status"] }),
  });

  const list = docs.data?.docs ?? [];
  const current = list.find((d) => d.id === picked) ?? list[0];

  return (
    <div>
      <PageTitle
        title="Notes & files"
        sub="Add your notes, a book chapter, the exam bulletin or a photo of a page (PDF, Word, text or image), then ask it questions. Finding the right pages works without AI."
      />
      <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
        <AiTag />
        {ai.data?.enabled
          ? `AI answers are on (${ai.data.provider}). They come only from your PDF's pages and can still be wrong.${ai.data.docsConsent ? " You agreed to send matching passages." : " Nothing is sent until you agree."}`
          : "AI answers are off, so you get the matching pages only. To turn them on, add a free AI key to the .env file (see README)."}
        {ai.data?.docsConsent && (
          <button
            className="min-h-11 underline"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate()}
          >
            Stop sending passages
          </button>
        )}
      </p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
        <Card className="h-fit">
          <h2 className="mb-2 font-semibold">Your files</h2>
          {list.length === 0 && <p className="text-sm text-muted">None yet.</p>}
          <ul className="mb-3 space-y-1">
            {list.map((d) => (
              <li key={d.id}>
                <button
                  className={`min-h-11 w-full rounded-md px-2 text-left text-sm ${d.id === current?.id ? "bg-blue-50 font-medium text-brand" : "hover:bg-canvas"}`}
                  onClick={() => {
                    setPicked(d.id);
                    ask.reset();
                  }}
                >
                  {d.title}
                  <span className="block text-xs text-muted">
                    {d.type ?? "PDF"} · {d.pageCount}{" "}
                    {d.type === "Photo" ? "page" : d.type === "PDF" || !d.type ? "pages" : "parts"}
                    {d.tags?.length ? ` · ${d.tags.join(", ")}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <label htmlFor="doc-file" className="block text-sm font-medium">
            Add a file
          </label>
          <input
            id="doc-file"
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
            className="mt-1 block w-full text-sm"
            disabled={upload.isPending}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload.mutate(f);
            }}
          />
          <p className="mt-1 text-xs text-muted">
            {upload.isPending
              ? "Reading the file (photos take a little longer)…"
              : docs.data?.storedIn
                ? `PDF, Word, text or photo. A copy stays on this computer (${docs.data.storedIn}). Up to 40 MB.`
                : "PDF, Word, text or photo. A copy is kept with your data. Up to 40 MB."}
          </p>
          {upload.error && <ErrorNote error={upload.error} />}
          {upload.data?.queued && (
            <p className="mt-2 text-sm">
              Saved. The cloud worker reads “{upload.data.title}” and adds it here in about 5
              minutes.
            </p>
          )}
        </Card>

        <Card>
          {!current ? (
            <p className="text-sm text-muted">Add a PDF on the left to start.</p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{current.title}</h2>
                <button
                  className={`${btnSecondary} min-h-11`}
                  disabled={remove.isPending}
                  onClick={() => {
                    if (
                      confirm(
                        `Remove "${current.title}" from StudyOS? StudyOS's copy and its text are deleted; your own file stays where it is.`,
                      )
                    )
                      remove.mutate(current.id);
                  }}
                >
                  Remove this file
                </button>
              </div>
              <DocTags doc={current} />
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (question.trim().length >= 2) ask.mutate(question.trim());
                }}
              >
                <label htmlFor="doc-q" className="sr-only">
                  Your question
                </label>
                <input
                  id="doc-q"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g. What is the age limit?"
                  className="min-h-11 min-w-0 flex-1 rounded-md border border-line px-3"
                />
                <button
                  className={btnPrimary}
                  disabled={ask.isPending || question.trim().length < 2}
                >
                  {ask.isPending ? "Looking…" : "Ask"}
                </button>
              </form>
              {ask.error && <ErrorNote error={ask.error} />}
              {ask.data && (
                <div className="mt-4 space-y-3">
                  {ask.data.answer && (
                    <div className="rounded-md border border-purple-200 p-3 text-sm">
                      <p className="mb-1 flex items-center gap-2 text-xs text-muted">
                        <AiTag /> Answer by {ask.data.answer.provider}, from the pages below
                      </p>
                      <p className="whitespace-pre-line">{ask.data.answer.text}</p>
                    </div>
                  )}
                  {ask.data.needsConsent && (
                    <div className="rounded-md border border-purple-200 p-3 text-sm">
                      <p className="mb-1 flex items-center gap-2 font-medium">
                        <AiTag /> Get an AI answer from these pages?
                      </p>
                      <p className="mb-2 text-muted">
                        Only the matching passages below (not the whole PDF) would be sent to{" "}
                        {ai.data?.provider}. Free AI services may keep what you send to improve
                        their products. You can turn this off again here.
                      </p>
                      <button
                        className={btnPrimary}
                        disabled={consent.isPending}
                        onClick={() => consent.mutate()}
                      >
                        Yes, send the passages
                      </button>
                    </div>
                  )}
                  {ask.data.aiError && (
                    <p className="text-sm text-warn">No AI answer this time: {ask.data.aiError}</p>
                  )}
                  {ask.data.passages.length === 0 ? (
                    <p className="text-sm text-muted">
                      No page matches those words. Try other words from the topic.
                    </p>
                  ) : (
                    <>
                      <h3 className="text-sm font-medium">Matching pages</h3>
                      <ul className="divide-y divide-line rounded-md border border-line">
                        {ask.data.passages.map((p, i) => (
                          <li key={i} className="p-3 text-sm">
                            <p className="mb-1 text-xs font-medium text-muted">Page {p.page}</p>
                            <p className="whitespace-pre-line">{p.text}</p>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
