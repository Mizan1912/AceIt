import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ErrorNote, btnPrimary, btnSecondary } from "../components/ui";
import { api, type TodayItem } from "../lib/api";

const KIND_LABEL: Record<TodayItem["kind"], string> = {
  revise: "Revise",
  cards: "Flashcards",
  weak: "Weak topic",
  new: "New topic",
  mock: "Mock test",
};
const KIND_TONE: Record<TodayItem["kind"], string> = {
  revise: "bg-amber-50 text-warn",
  cards: "bg-purple-50 text-purple-700",
  weak: "bg-red-50 text-bad",
  new: "bg-blue-50 text-brand",
  mock: "bg-green-50 text-ok",
};

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Today's plan, shown at the top of Home. */
export function TodayPlan() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const today = useQuery({ queryKey: ["today"], queryFn: api.today });
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const [editDate, setEditDate] = useState(false);
  const [date, setDate] = useState("");

  const saveDate = useMutation({
    mutationFn: (examDate: string | null) => {
      const p = profile.data!.profile!;
      return api.saveProfile({
        displayName: p.displayName,
        examId: p.examId!,
        targetYear: examDate ? Number(examDate.slice(0, 4)) : p.targetYear,
        examDate,
      });
    },
    onSuccess: () => {
      setEditDate(false);
      void qc.invalidateQueries({ queryKey: ["today"] });
      void qc.invalidateQueries({ queryKey: ["profile"] });
    },
  });
  const start = useMutation({
    mutationFn: () =>
      api.startPracticeSet(t!.practiceSet!.topicIds, t!.practiceSet!.count, "Today's practice"),
    onSuccess: (a) => navigate({ to: "/attempt/$id", params: { id: a.id } }),
  });

  if (today.error) return <ErrorNote error={today.error} />;
  const t = today.data;
  if (!t)
    return <div className="mb-6 h-48 animate-pulse rounded-lg border border-line bg-surface" />;
  const progress = Math.min(1, t.answeredToday / t.dailyTarget);

  return (
    <section aria-labelledby="today-heading" className="mb-6">
      <div className="rounded-lg border border-line bg-surface">
        {/* Countdown, streak and today's count */}
        <div className="grid grid-cols-3 divide-x divide-line border-b border-line">
          <div className="px-4 py-3">
            <div className="text-xs text-muted">Exam in</div>
            <div className="text-2xl font-semibold tabular-nums">
              {t.daysLeft === null ? "—" : t.daysLeft}
              <span className="ml-1 text-sm font-normal text-muted">days</span>
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-xs text-muted">Streak</div>
            <div className="text-2xl font-semibold tabular-nums">
              {t.streak}
              <span className="ml-1 text-sm font-normal text-muted">
                day{t.streak === 1 ? "" : "s"}
              </span>
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-xs text-muted">Today</div>
            <div className="text-2xl font-semibold tabular-nums">
              {t.answeredToday}
              <span className="ml-1 text-sm font-normal text-muted">/ {t.dailyTarget}</span>
            </div>
          </div>
        </div>
        <div className="px-4 pt-3">
          <div
            role="progressbar"
            aria-label="Questions answered today"
            aria-valuenow={t.answeredToday}
            aria-valuemin={0}
            aria-valuemax={t.dailyTarget}
            className="h-2 overflow-hidden rounded-full bg-line"
          >
            <div className="h-full rounded-full bg-ok" style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted">
            {t.answeredToday >= t.dailyTarget
              ? "Today's target is done. Anything more is a bonus."
              : t.practisedToday
                ? `${t.dailyTarget - t.answeredToday} more questions to reach today's target.`
                : t.streak > 0
                  ? `Answer one question today to keep your ${t.streak}-day streak.`
                  : "Answer a question today to start a streak."}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <h2 id="today-heading" className="text-lg font-semibold">
              Today's plan
            </h2>
            <p className="text-sm text-muted">
              {t.coverage.started} of {t.coverage.total} syllabus topics started
            </p>
            <p className="text-sm text-muted">
              Revision queue:{" "}
              {t.revision.open === 0
                ? "empty"
                : `${t.revision.due} due today of ${t.revision.open} open${
                    t.revision.due === 0 && t.revision.nextDueAt
                      ? `, next on ${new Date(t.revision.nextDueAt).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}`
                      : ""
                  }`}
            </p>
          </div>
          {t.practiceSet && (
            <button
              className={`${btnPrimary} min-h-11`}
              disabled={start.isPending}
              onClick={() => start.mutate()}
            >
              {start.isPending
                ? "Preparing…"
                : `Start today's practice · ${t.practiceSet.count} questions`}
            </button>
          )}
        </div>
        {start.error && (
          <div className="px-4 pb-3">
            <ErrorNote error={start.error} />
          </div>
        )}

        <ol className="border-t border-line">
          {t.items.map((i, n) => (
            <li key={n} className="border-b border-line last:border-b-0">
              <Link
                to={i.link.to as never}
                params={i.link.params as never}
                className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-canvas"
              >
                <span
                  className={`w-24 shrink-0 rounded-md px-2 py-1 text-center text-xs font-medium ${KIND_TONE[i.kind]}`}
                >
                  {KIND_LABEL[i.kind]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{i.title}</span>
                  <span className="block text-xs text-muted">{i.detail}</span>
                </span>
                <span aria-hidden className="text-muted">
                  ›
                </span>
              </Link>
            </li>
          ))}
          {t.items.length === 0 && (
            <li className="px-4 py-6 text-center text-sm text-muted">
              Nothing planned: add questions in Content so there is something to practise.
            </li>
          )}
        </ol>

        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 text-sm">
          {!editDate ? (
            <>
              <span className="text-muted">
                Exam date:{" "}
                {t.examDate ? <span className="text-ink">{longDate(t.examDate)}</span> : "not set"}
                {t.examDateEstimated && t.examDate && " (a guess from your target year)"}
              </span>
              <button
                className="min-h-11 px-1 text-brand underline"
                onClick={() => {
                  setDate(t.examDate ?? "");
                  setEditDate(true);
                }}
              >
                {t.examDateEstimated ? "Set the real date" : "Change"}
              </button>
            </>
          ) : (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (date) saveDate.mutate(date);
              }}
            >
              <label>
                <span className="mb-1 block font-medium">Exam date</span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="min-h-11 rounded-md border border-line px-2"
                  required
                />
              </label>
              <button className={`${btnPrimary} min-h-11`} disabled={saveDate.isPending}>
                Save date
              </button>
              <button
                type="button"
                className={`${btnSecondary} min-h-11`}
                onClick={() => setEditDate(false)}
              >
                Cancel
              </button>
              {saveDate.error && <ErrorNote error={saveDate.error} />}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
