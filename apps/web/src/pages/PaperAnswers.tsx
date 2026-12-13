import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { mediaUrl } from "../lib/server";
import { useEffect, useState } from "react";
import {
  Card,
  ErrorNote,
  Loading,
  PageTitle,
  QuestionText,
  btnPrimary,
  btnSecondary,
} from "../components/ui";
import { api, type KeyPreview, type PyqQuestion } from "../lib/api";
import { paperRoute } from "../router";

/** Paste or upload an answer key, preview the matches, then apply. */
function AnswerKey({ id, onDone }: { id: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const [origin, setOrigin] = useState<"official_key" | "uploaded_key">("official_key");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<KeyPreview | null>(null);
  const fromText = useMutation({
    mutationFn: () => api.keyPreview(id, text),
    onSuccess: setPreview,
  });
  const fromFile = useMutation({
    mutationFn: (f: File) => api.keyFile(id, f),
    onSuccess: setPreview,
  });
  const apply = useMutation({
    mutationFn: () =>
      api.keyApply(id, {
        origin,
        note: note.trim() || undefined,
        entries: preview!.rows
          .filter((r) => r.valid)
          .map((r) => ({ acqId: r.acqId, key: r.proposed })),
      }),
    onSuccess: () => {
      setPreview(null);
      setText("");
      onDone();
    },
  });
  const err = fromText.error ?? fromFile.error ?? apply.error;
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">Answer key</h2>
      <p className="mt-1 text-sm text-muted">
        Paste the key (“1-B 2-C 3-A…”, one per line or in rows) or upload it as a PDF, photo or text
        file. You see every match before anything changes.
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <label className="text-sm">
          <span className="block text-xs text-muted">Paste the key</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            placeholder={"1-B 2-C 3-A 4-D\n5-B …"}
            className="mt-1 w-full rounded-md border border-line bg-surface p-2 font-mono text-sm"
          />
          <button
            type="button"
            className={`${btnSecondary} mt-2`}
            disabled={text.trim().length < 3 || fromText.isPending}
            onClick={() => fromText.mutate()}
          >
            Check the key
          </button>
        </label>
        <div className="text-sm">
          <span className="block text-xs text-muted">Or upload it</span>
          <input
            type="file"
            accept=".pdf,.txt,.png,.jpg,.jpeg,.webp"
            className="mt-1 block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-line file:bg-surface file:px-3"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) fromFile.mutate(f);
              e.target.value = "";
            }}
          />
          {fromFile.isPending && (
            <p className="mt-2 text-xs text-muted">
              Reading the file (photos take a little while)…
            </p>
          )}
        </div>
      </div>
      {err && <ErrorNote error={err} />}
      {preview && (
        <div className="mt-4">
          <p className="text-sm">
            Read {preview.entriesRead} answers; {preview.matched} match questions of this paper
            {preview.unmatched ? `, ${preview.unmatched} do not` : ""}.
            {preview.rows.some((r) => r.conflict) &&
              " Rows marked “changes” replace an answer this paper already has."}
          </p>
          {preview.rows.length > 0 && (
            <>
              <div className="relative mt-2 max-h-72 overflow-auto rounded-md border border-line">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-surface">
                    <tr className="border-b border-line text-xs text-muted">
                      <th className="px-2 py-1 font-medium">Q</th>
                      <th className="px-2 font-medium">Question</th>
                      <th className="px-2 font-medium">Now</th>
                      <th className="px-2 font-medium">Key</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.acqId} className="border-b border-line last:border-0">
                        <td className="px-2 py-1 tabular-nums">{r.number}</td>
                        <td className="px-2 text-xs text-muted">{r.stem}</td>
                        <td className="px-2">{r.current ?? "–"}</td>
                        <td
                          className={`px-2 font-medium ${!r.valid ? "text-bad" : r.conflict ? "text-amber-700" : ""}`}
                        >
                          {r.proposed}
                          {!r.valid ? " (not an option)" : r.conflict ? " (changes)" : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <label className="text-sm">
                  <span className="block text-xs text-muted">Where is this key from?</span>
                  <select
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value as typeof origin)}
                    className="mt-1 min-h-11 rounded-md border border-line bg-surface px-2"
                  >
                    <option value="official_key">Official IMU answer key</option>
                    <option value="uploaded_key">A key from somewhere else</option>
                  </select>
                </label>
                <label className="min-w-48 flex-1 text-sm">
                  <span className="block text-xs text-muted">Note (optional)</span>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. imu.edu.in, released 2 June"
                    className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2"
                  />
                </label>
                <button
                  className={btnPrimary}
                  disabled={apply.isPending}
                  onClick={() => apply.mutate()}
                >
                  Apply {preview.rows.filter((r) => r.valid).length} answers
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {apply.data && (
        <p className="mt-2 text-sm">
          {apply.data.applied} answers saved; {apply.data.inPractice} questions are now in practice.
        </p>
      )}
    </Card>
  );
}

/** Attach the diagram a question needs (QST-05): a photo, a screenshot crop, or paste. */
function Figure({ q, onDone }: { q: PyqQuestion; onDone: () => void }) {
  // Kept here too, because the one-by-one list is fixed when it opens.
  const [figure, setFigure] = useState<string | null>(q.figure ?? null);
  const up = useMutation({
    mutationFn: (f: Blob) => api.uploadFigure(q.id, f),
    onSuccess: (r) => {
      setFigure(r.figure);
      onDone();
    },
  });
  const rm = useMutation({
    mutationFn: () => api.removeFigure(q.id),
    onSuccess: () => {
      setFigure(null);
      onDone();
    },
  });
  return (
    <div
      className="mt-2 text-sm"
      onPaste={(e) => {
        const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
        if (f) up.mutate(f);
      }}
    >
      {figure && (
        <img
          src={mediaUrl(`/api/figures/${figure}`)}
          alt={`Figure for question ${q.number ?? ""}`}
          className="mb-1 max-h-60 max-w-full rounded-md border border-line bg-white object-contain"
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className={`${btnSecondary} cursor-pointer`} tabIndex={0}>
          {figure ? "Replace figure" : "Add the figure"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) up.mutate(f);
              e.target.value = "";
            }}
          />
        </label>
        {figure && (
          <button className="min-h-11 px-2 text-xs underline" onClick={() => rm.mutate()}>
            Remove figure
          </button>
        )}
        <span className="text-xs text-muted">
          {up.isPending
            ? "Saving…"
            : "Photo or screenshot of the diagram; you can also paste it here."}
        </span>
      </div>
      {(up.error || rm.error) && <ErrorNote error={up.error ?? rm.error} />}
    </div>
  );
}

/** One missing answer at a time: tap A/B/C/D (or press 1–4), next. */
function QuickAnswer({ items, onSaved }: { items: PyqQuestion[]; onSaved: () => void }) {
  const [i, setI] = useState(0);
  const [textOk, setTextOk] = useState(true);
  const q = items[i];
  const save = useMutation({
    mutationFn: (key: string) => api.setPyqAnswer(q!.id, key, textOk),
    onSuccess: () => {
      onSaved();
      setI((x) => x + 1);
    },
  });
  const ai = useMutation({ mutationFn: () => api.aiSuggest(q!.id) });
  useEffect(() => {
    ai.reset();
    setTextOk(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!q || save.isPending || (e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.key.toUpperCase();
      const map: Record<string, string> = { "1": "A", "2": "B", "3": "C", "4": "D" };
      const key = map[k] ?? k;
      if (q.options.some((o) => o.key === key)) save.mutate(key);
      else if (k === "ARROWRIGHT" || k === "S") setI((x) => x + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [q, save]);
  if (!items.length) return null;
  if (!q)
    return (
      <Card className="mb-4">
        <h2 className="font-semibold">Answer the missing ones</h2>
        <p className="mt-2 text-sm">That was the last one. </p>
        <button className={`${btnSecondary} mt-2`} onClick={() => setI(0)}>
          Start again
        </button>
      </Card>
    );
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Answer or confirm, one by one</h2>
        <span className="text-xs text-muted">
          {i + 1} of {items.length} · keys 1–4 or A–D, S to skip
        </span>
      </div>
      <div className="mt-3 text-xs text-muted">
        Q{q.number}
        {q.section ? ` · ${q.section}` : ""}
        {q.answerKey &&
          ` · answer ${q.answerKey} (${q.originText}): tap it to confirm, or pick another`}
        {q.textNeedsCheck && " · the text may have reading errors: compare with your paper"}
      </div>
      <QuestionText stem={q.stem} className="mt-1" />
      <Figure q={q} onDone={onSaved} />
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {q.options.map((o) => (
          <button
            key={o.key}
            disabled={save.isPending}
            onClick={() => save.mutate(o.key)}
            className={`min-h-11 rounded-md border px-3 py-2 text-left text-sm hover:border-brand hover:bg-blue-50 ${q.answerKey === o.key ? "border-brand bg-blue-50" : "border-line bg-surface"}`}
          >
            <span className="font-semibold">{o.key}.</span>{" "}
            {o.text || <em className="text-muted">(empty)</em>}
          </button>
        ))}
      </div>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={textOk}
          onChange={(e) => setTextOk(e.target.checked)}
          className="size-4"
        />
        The question and options read right (then it goes into practice)
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button className={btnSecondary} onClick={() => setI((x) => x + 1)}>
          Skip
        </button>
        <button className={btnSecondary} disabled={ai.isPending} onClick={() => ai.mutate()}>
          {ai.isPending ? "Asking…" : "Ask AI"}
        </button>
        <Link
          to="/content"
          className="inline-flex min-h-11 items-center px-2 text-sm text-brand underline"
        >
          Fix the text in Content → Review
        </Link>
      </div>
      {ai.error && <ErrorNote error={ai.error} />}
      {ai.data && (
        <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
          <strong>{ai.data.label}:</strong> {ai.data.key ? `option ${ai.data.key}` : "no answer"}.{" "}
          {ai.data.why} <span className="text-xs">({ai.data.provider})</span> It is not saved unless
          you tap that option.
        </p>
      )}
      {save.error && <ErrorNote error={save.error} />}
    </Card>
  );
}

export function PaperAnswersPage() {
  const { id } = paperRoute.useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["pyq-paper", id], queryFn: () => api.pyqPaper(id) });
  const [missing, setMissing] = useState<PyqQuestion[] | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["pyq-paper", id] });
    qc.invalidateQueries({ queryKey: ["pyq-papers"] });
    qc.invalidateQueries({ queryKey: ["intel-summary"] });
  };
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  const { paper, questions } = q.data!;
  // The quick list is fixed when it opens, so answering one does not shuffle the rest.
  const todo = missing ?? [
    ...questions.filter((x) => !x.answerKey),
    // Has an answer but is not in practice because its text may have reading errors.
    ...questions.filter((x) => x.answerKey && !x.inPractice),
  ];
  return (
    <div>
      <Link to="/papers" className="mb-2 inline-flex min-h-11 items-center text-sm text-brand">
        ← Past papers
      </Link>
      <PageTitle
        title={`IMU-CET ${paper.year}${paper.session ? ` · ${paper.session}` : ""}`}
        sub={`${paper.questions} questions read${paper.file ? ` from ${paper.file}` : ""} · ${paper.withAnswer} with an answer · ${paper.inPractice} in practice${paper.verified ? " · verified" : paper.declared ? " · declared by you" : ""}`}
      />
      <AnswerKey id={id} onDone={refresh} />
      {todo.length > 0 && (
        <QuickAnswer
          items={todo}
          onSaved={() => {
            if (!missing) setMissing(todo);
            refresh();
          }}
        />
      )}
      <Card>
        <h2 className="font-semibold">All questions</h2>
        <ol className="mt-2 divide-y divide-line">
          {questions.map((x) => (
            <li key={x.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm">
              <span className="w-10 tabular-nums text-muted">Q{x.number}</span>
              <span className="min-w-0 flex-1">
                {x.stem.replace(/\n/g, " ").slice(0, 140)}
                {(x.figure || x.warnings.some((w) => /figure/i.test(w))) && (
                  <Figure q={x} onDone={refresh} />
                )}
              </span>
              <span className="text-xs">
                {x.answerKey ? (
                  <>
                    <strong>{x.answerKey}</strong>{" "}
                    <span className="text-muted">({x.originText})</span>
                  </>
                ) : (
                  <span className="text-amber-700">no answer</span>
                )}
                {x.inPractice ? " · in practice" : x.textNeedsCheck ? " · text needs a check" : ""}
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
