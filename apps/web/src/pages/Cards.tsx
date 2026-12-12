import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Card, ErrorNote, PageTitle, btnPrimary, btnSecondary } from "../components/ui";
import { api, type Flashcard } from "../lib/api";
import { useTopicOptions } from "./Library";

const param = (k: string) => new URLSearchParams(window.location.search).get(k);
const BOX_LABEL = ["", "every day", "every 3 days", "weekly", "every 2 weeks", "monthly"];

/** One card at a time: think of the answer, show it, say if you knew it. */
function Review({ due }: { due: Flashcard[] }) {
  const qc = useQueryClient();
  const [shown, setShown] = useState(false);
  const [doneCount, setDoneCount] = useState(0);
  const card = due[0];
  const review = useMutation({
    mutationFn: (knew: boolean) => api.reviewCard(card!.id, knew),
    onSuccess: async () => {
      setShown(false);
      setDoneCount((n) => n + 1);
      await qc.invalidateQueries({ queryKey: ["cards"] });
    },
  });
  if (!card)
    return (
      <Card className="mb-4">
        <p className="font-medium">
          {doneCount
            ? `All done: ${doneCount} card${doneCount === 1 ? "" : "s"} reviewed.`
            : "No cards due right now."}
        </p>
        <p className="text-sm text-muted">Cards come back on their own schedule.</p>
      </Card>
    );
  return (
    <Card className="mb-4 border-brand">
      <p className="mb-2 text-xs text-muted">{due.length} due · try to answer before you look</p>
      <p className="text-lg whitespace-pre-line">{card.front}</p>
      {shown ? (
        <>
          <div className="mt-3 rounded-md bg-canvas p-3 whitespace-pre-line">{card.back}</div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              className={btnSecondary}
              disabled={review.isPending}
              onClick={() => review.mutate(false)}
            >
              I didn't know
            </button>
            <button
              className={btnPrimary}
              disabled={review.isPending}
              onClick={() => review.mutate(true)}
            >
              I knew it
            </button>
          </div>
        </>
      ) : (
        <button className={`${btnPrimary} mt-3 w-full`} onClick={() => setShown(true)}>
          Show answer
        </button>
      )}
      {review.error && <ErrorNote error={review.error} />}
    </Card>
  );
}

/** Flashcards for active recall (PRD REV-05, REV-07). */
export function CardsPage() {
  const qc = useQueryClient();
  const cards = useQuery({ queryKey: ["cards"], queryFn: () => api.cards() });
  const topics = useTopicOptions();
  const label = (id: string | null) => topics.find((t) => t.id === id)?.label;
  const mistakeId = param("mistake");
  const [form, setForm] = useState({
    front: "",
    back: "",
    topicId: param("topic") ?? "",
    questionId: null as string | null,
  });
  const [adding, setAdding] = useState(!!(mistakeId || param("topic")));
  const draft = useQuery({
    queryKey: ["card-draft", mistakeId],
    queryFn: () => api.cardDraft(mistakeId!),
    enabled: !!mistakeId,
  });
  useEffect(() => {
    if (draft.data)
      setForm({
        front: draft.data.front,
        back: draft.data.back,
        topicId: draft.data.topicId,
        questionId: draft.data.questionId,
      });
  }, [draft.data]);
  const add = useMutation({
    mutationFn: () =>
      api.addCard({
        front: form.front.trim(),
        back: form.back.trim(),
        topicId: form.topicId || null,
        questionId: form.questionId,
      }),
    onSuccess: async () => {
      setForm({ front: "", back: "", topicId: form.topicId, questionId: null });
      if (mistakeId) window.history.replaceState(null, "", "/cards");
      setAdding(false);
      await qc.invalidateQueries({ queryKey: ["cards"] });
    },
  });
  const remove = useMutation({
    mutationFn: api.deleteCard,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cards"] }),
  });
  const all = cards.data?.cards ?? [];

  return (
    <div>
      <PageTitle
        title="Flashcards"
        sub="Short question-and-answer cards. Recalling an answer makes it stick better than rereading. Cards you know come back less often."
      />
      {cards.data && <Review due={cards.data.due} />}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">All cards ({all.length})</h2>
        {!adding && (
          <button className={btnPrimary} onClick={() => setAdding(true)}>
            Make a card
          </button>
        )}
      </div>

      {adding && (
        <Card className="mb-4">
          {mistakeId && (
            <p className="mb-2 text-sm text-muted">
              Filled in from your mistake. Shorten it to the key point, then save.
            </p>
          )}
          <form
            className="grid grid-cols-1 gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (form.front.trim() && form.back.trim()) add.mutate();
            }}
          >
            <div>
              <label htmlFor="card-front" className="block text-sm font-medium">
                Front (the question)
              </label>
              <textarea
                id="card-front"
                rows={2}
                value={form.front}
                onChange={(e) => setForm({ ...form, front: e.target.value })}
                className="mt-1 w-full rounded-md border border-line px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="card-back" className="block text-sm font-medium">
                Back (the answer)
              </label>
              <textarea
                id="card-back"
                rows={3}
                value={form.back}
                onChange={(e) => setForm({ ...form, back: e.target.value })}
                className="mt-1 w-full rounded-md border border-line px-3 py-2"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="card-topic" className="block text-sm font-medium">
                Topic (optional)
              </label>
              <select
                id="card-topic"
                value={form.topicId}
                onChange={(e) => setForm({ ...form, topicId: e.target.value })}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2 text-sm"
              >
                <option value="">None</option>
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <button
                className={btnPrimary}
                disabled={add.isPending || !form.front.trim() || !form.back.trim()}
              >
                {add.isPending ? "Saving…" : "Save card"}
              </button>
              <button type="button" className={btnSecondary} onClick={() => setAdding(false)}>
                Cancel
              </button>
            </div>
            {add.error && <ErrorNote error={add.error} />}
          </form>
        </Card>
      )}

      <Card className="p-0">
        {all.length === 0 ? (
          <p className="p-4 text-sm text-muted">
            No cards yet. Make one for a formula or fact you keep forgetting, or use "Make a
            flashcard" on a mistake.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {all.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium break-words">{c.front}</p>
                  <p className="text-muted break-words">{c.back.split("\n")[0]}</p>
                  <p className="mt-1 text-xs text-muted">
                    {c.topicId && (
                      <Link to="/topic/$id" params={{ id: c.topicId }} className="underline">
                        {label(c.topicId) ?? c.topicId}
                      </Link>
                    )}
                    {c.topicId && " · "}
                    {c.reviews ? `reviewed ${c.reviews}×, now ${BOX_LABEL[c.box]}` : "new"}
                    {c.origin === "mistake" && " · from a mistake"}
                  </p>
                </div>
                <button
                  type="button"
                  className="min-h-11 px-2 text-sm text-muted underline hover:text-bad"
                  onClick={() => {
                    if (confirm("Delete this card?")) remove.mutate(c.id);
                  }}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
