import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  PROVENANCE_INFO,
  TOPIC_STATUSES,
  TOPIC_STATUS_LABELS,
  type ProvenanceClass,
  type TopicStatus,
} from "@studyos/shared";
import {
  Card,
  ErrorNote,
  Loading,
  PageTitle,
  Pill,
  VerificationBadge,
  btnPrimary,
} from "../components/ui";
import { useAiStatus } from "../components/AiExplain";
import { LinkRow } from "./Library";
import { api } from "../lib/api";
import { pct } from "../lib/format";
import { topicRoute } from "../router";

export function TopicPage() {
  const { id } = topicRoute.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const topic = useQuery({ queryKey: ["topic", id], queryFn: () => api.topic(id) });
  const [count, setCount] = useState(10);
  const ai = useAiStatus();

  const start = useMutation({
    mutationFn: () => api.startPractice(id, count),
    onSuccess: (a) => navigate({ to: "/attempt/$id", params: { id: a.id } }),
  });
  const setStatus = useMutation({
    mutationFn: (s: TopicStatus) => api.setTopicStatus(id, s),
    onSuccess: () => qc.invalidateQueries(),
  });

  if (topic.error) return <ErrorNote error={topic.error} />;
  if (!topic.data) return <Loading />;
  const t = topic.data;
  const total = Object.values(t.questionCountsByProvenance).reduce((n, x) => n + (x ?? 0), 0);

  return (
    <>
      <p className="mb-2 text-sm text-muted">
        <Link to="/syllabus" className="underline">
          Syllabus
        </Link>{" "}
        / {t.subject.name} / {t.chapter.name}
      </p>
      <PageTitle title={t.name} />
      <Card className="mb-4">
        <p className="text-sm">{t.summary}</p>
        {ai.data?.enabled && (
          <a
            href={`/tutor?topic=${encodeURIComponent(id)}`}
            className="mt-2 inline-flex min-h-11 items-center text-sm text-brand underline"
          >
            Ask the AI tutor about this topic
          </a>
        )}
        <p className="mt-2 text-xs text-muted">
          Summary written for StudyOS (not official text). Chapter from the {t.syllabus.year}{" "}
          syllabus: <VerificationBadge status={t.syllabus.verificationStatus} />
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label htmlFor="status" className="text-sm font-medium">
            Your status
          </label>
          <select
            id="status"
            value={t.status}
            onChange={(e) => setStatus.mutate(e.target.value as TopicStatus)}
            className="rounded-md border border-line px-2 py-1 text-sm"
          >
            {TOPIC_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TOPIC_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
      </Card>

      <Card className="mb-4">
        <h2 className="font-semibold">Practice</h2>
        {total === 0 ? (
          <p className="mt-2 text-sm text-muted">No practice questions for this topic yet.</p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap gap-2">
              {(Object.entries(t.questionCountsByProvenance) as [ProvenanceClass, number][]).map(
                ([cls, n]) => (
                  <span key={cls} title={PROVENANCE_INFO[cls].description}>
                    <Pill tone={cls === "ai_generated" ? "warn" : "info"}>
                      {n} × {PROVENANCE_INFO[cls].label}
                    </Pill>
                  </span>
                ),
              )}
            </div>
            <p className="mt-2 text-xs text-muted">
              Every question shows where it came from. AI-generated questions are practice only and
              are never counted as past-year questions.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="text-sm" htmlFor="count">
                Questions
              </label>
              <select
                id="count"
                value={Math.min(count, total)}
                onChange={(e) => setCount(Number(e.target.value))}
                className="rounded-md border border-line px-2 py-1 text-sm"
              >
                {[...new Set([5, 10, 20].map((n) => Math.min(n, total)))].map((n) => (
                  <option key={n} value={n}>
                    {n === total && total < 20 ? `${n} (all)` : n}
                  </option>
                ))}
              </select>
              <button
                className={btnPrimary}
                disabled={start.isPending}
                onClick={() => start.mutate()}
              >
                Start practice
              </button>
            </div>
            {start.error && (
              <div className="mt-3">
                <ErrorNote error={start.error} />
              </div>
            )}
          </>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">Your record</h2>
        <p className="mt-1 text-sm">
          {t.stats.attempted === 0
            ? "No finished attempts on this topic yet."
            : `${t.stats.correct} of ${t.stats.attempted} correct (${pct(t.stats.correct / t.stats.attempted)}) across finished attempts.`}
        </p>
        {t.mistakes.length > 0 && (
          <p className="mt-2 text-sm">
            {t.mistakes.filter((m) => m.status !== "resolved").length} unresolved mistake(s) on this
            topic.{" "}
            <Link to="/mistakes" className="text-brand underline">
              Review mistakes
            </Link>
          </p>
        )}
      </Card>
      <TopicNotes topicId={id} />
      <TopicLinks topicId={id} />
    </>
  );
}

const SURE = ["", "Lost", "Shaky", "Okay", "Good", "Sure"];

/** The learner's notes and self-rated confidence; saved when they leave the box (PRD SYL-06, SYL-08). */
function TopicNotes({ topicId }: { topicId: string }) {
  const qc = useQueryClient();
  const notes = useQuery({
    queryKey: ["topic-notes", topicId],
    queryFn: () => api.topicNotes(topicId),
  });
  const [text, setText] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (b: { notes?: string; confidence?: number | null }) =>
      api.saveTopicNotes(topicId, b),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["topic-notes", topicId] }),
  });
  if (!notes.data) return null;
  const value = text ?? notes.data.notes;
  return (
    <Card className="mt-4">
      <h2 className="font-semibold">My notes</h2>
      <p className="mt-1 text-xs text-muted">
        Yours only. They never change the official syllabus.
      </p>
      <fieldset className="mt-3 min-w-0">
        <legend className="text-sm font-medium">How sure do you feel about this topic?</legend>
        <div className="mt-1 grid grid-cols-5 gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={notes.data.confidence === n}
              onClick={() => save.mutate({ confidence: notes.data.confidence === n ? null : n })}
              className={`min-h-11 rounded-md border text-sm ${notes.data.confidence === n ? "border-brand bg-blue-50 font-medium text-brand" : "border-line hover:border-brand"}`}
            >
              {SURE[n]}
            </button>
          ))}
        </div>
      </fieldset>
      <label htmlFor="topic-notes" className="mt-3 block text-sm font-medium">
        Notes
      </label>
      <textarea
        id="topic-notes"
        rows={4}
        value={value}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text !== null && text !== notes.data.notes) save.mutate({ notes: text });
        }}
        placeholder="Formulas, tricks, what to remember"
        className="mt-1 w-full rounded-md border border-line px-3 py-2 text-sm"
      />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span role="status">
          {save.isPending
            ? "Saving…"
            : save.error
              ? "Could not save. Try again."
              : text !== null && text !== notes.data.notes
                ? "Saves when you leave the box"
                : notes.data.updatedAt
                  ? "Saved"
                  : ""}
        </span>
        <a
          href={`/cards?topic=${encodeURIComponent(topicId)}`}
          className="inline-flex min-h-11 items-center text-brand underline"
        >
          Make a flashcard
        </a>
      </div>
    </Card>
  );
}

/** Links the learner saved for this topic (PRD SYL-05). */
function TopicLinks({ topicId }: { topicId: string }) {
  const links = useQuery({ queryKey: ["links", topicId], queryFn: () => api.links(topicId) });
  const list = links.data?.links ?? [];
  return (
    <Card className="mt-4">
      <h2 className="font-semibold">Your saved links</h2>
      {list.length === 0 ? (
        <p className="mt-1 text-sm text-muted">
          None for this topic.{" "}
          <Link to="/library" className="text-brand underline">
            Save a link
          </Link>
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-line rounded-md border border-line">
          {list.map((l) => (
            <LinkRow key={l.id} link={l} topicLabel={() => undefined} />
          ))}
        </ul>
      )}
    </Card>
  );
}
