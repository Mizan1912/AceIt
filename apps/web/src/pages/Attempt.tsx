import { AiExplain } from "../components/AiExplain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnswerDto, AttemptDetailDto } from "@studyos/shared";
import {
  Card,
  ErrorNote,
  Loading,
  PageTitle,
  Pill,
  ProvenanceBadge,
  btnPrimary,
  btnSecondary,
  QuestionText,
} from "../components/ui";
import { api } from "../lib/api";
import { clock, marks, pct } from "../lib/format";
import { attemptRoute } from "../router";
import { BattleResult, BattleStage, Reaction, type BattleEvent } from "../components/Battle";
import { battleOn, effectLevel } from "../lib/appearance";
import { play } from "../lib/sound";
import { fx } from "../components/Effects";

const BOSS_PREFIX = "Boss test: ";

type Q = AttemptDetailDto["questions"][number];

export function AttemptPage() {
  const { id } = attemptRoute.useParams();
  const attempt = useQuery({ queryKey: ["attempt", id], queryFn: () => api.attempt(id) });
  if (attempt.error) return <ErrorNote error={attempt.error} />;
  if (!attempt.data) return <Loading />;
  const a = attempt.data;
  if (a.status === "submitted") return <Review a={a} />;
  return <Runner key={a.id} a={a} />;
}

/* ------------------------------------------------------------------ */
/* Taking a test (practice or mock)                                    */
/* ------------------------------------------------------------------ */

function Runner({ a }: { a: AttemptDetailDto }) {
  const qc = useQueryClient();
  const isMock = a.kind === "mock";
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Map<string, AnswerDto>>(
    () => new Map(a.answers.map((x) => [x.questionId, x])),
  );
  const [feedback, setFeedback] = useState<
    Map<string, { correct: boolean; answerKey: string; explanation: string | null }>
  >(
    () =>
      new Map(
        a.questions
          .filter((q) => q.answerKey)
          .map((q) => [
            q.id,
            {
              correct: a.answers.find((x) => x.questionId === q.id)?.selected === q.answerKey,
              answerKey: q.answerKey!,
              explanation: q.explanation ?? null,
            },
          ]),
      ),
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [event, setEvent] = useState<BattleEvent>({ kind: "start", n: 0 });
  const [confirming, setConfirming] = useState(false);
  const [section, setSection] = useState(a.sections[0]?.id);
  const shownAt = useRef(Date.now());
  /** Right answers in a row, for the anime cut-ins at 3, 5, 10 and 15. */
  const streak = useRef(0);
  const questions = a.questions;
  const q = questions[index]!;
  const deadline = useMemo(
    () => (a.remainingMs === null ? null : Date.now() + a.remainingMs),
    [a.remainingMs],
  );
  const [left, setLeft] = useState<number | null>(a.remainingMs);
  // Exam-hall mode (TEST-11): full screen, and a count of times you left it or switched tabs.
  const rootRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [leftHall, setLeftHall] = useState(0);
  useEffect(() => {
    const onFs = () => {
      const on = document.fullscreenElement === rootRef.current;
      setFull((was) => {
        if (was && !on) setLeftHall((n) => n + 1);
        return on;
      });
    };
    const onHide = () => {
      if (document.hidden && document.fullscreenElement) setLeftHall((n) => n + 1);
    };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("visibilitychange", onHide);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);

  const submit = useMutation({
    mutationFn: () => api.submit(a.id),
    onSuccess: (done) => {
      qc.setQueryData(["attempt", a.id], done);
      void qc.invalidateQueries();
    },
  });

  // Countdown. The server also enforces the deadline, so this only drives the display and auto-submit.
  useEffect(() => {
    if (deadline === null) return;
    const t = setInterval(() => {
      const ms = deadline - Date.now();
      setLeft(Math.max(0, ms));
      if (ms <= 0) {
        clearInterval(t);
        submit.mutate();
      }
    }, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline]);

  const save = useCallback(
    async (questionId: string, patch: Parameters<typeof api.saveAnswer>[2]) => {
      setAnswers((m) => {
        const cur = m.get(questionId) ?? {
          questionId,
          selected: null,
          markedForReview: false,
          timeSpentMs: 0,
          confidence: null,
        };
        return new Map(m).set(questionId, {
          ...cur,
          ...patch,
          selected: patch.selected !== undefined ? patch.selected : cur.selected,
          confidence: patch.confidence !== undefined ? patch.confidence : cur.confidence,
        } as AnswerDto);
      });
      try {
        const res = await api.saveAnswer(a.id, questionId, patch);
        setSaveError(null);
        if (res.feedback) {
          setFeedback((f) => new Map(f).set(questionId, res.feedback!));
          setEvent((e) => ({ kind: res.feedback!.correct ? "hit" : "hurt", n: e.n + 1 }));
          play(res.feedback.correct ? "correct" : "wrong");
          if (battleOn()) {
            const boss = a.title.startsWith(BOSS_PREFIX);
            streak.current = res.feedback.correct ? streak.current + 1 : 0;
            if (res.feedback.correct && boss) fx({ type: "impact", strong: streak.current >= 3 });
            if (!res.feedback.correct && boss) fx({ type: "hurt" });
            if ([3, 5, 10, 15].includes(streak.current))
              fx({
                type: "cutin",
                tone: boss ? "hit" : "win",
                text: boss ? "Critical hit!" : `${streak.current} in a row!`,
                sub: boss ? `${streak.current} right in a row` : "Keep the rhythm.",
              });
          }
        } else if (isMock && patch.selected) {
          setEvent((e) => ({ kind: "hit", n: e.n + 1 }));
          play("hit");
        }
      } catch (e) {
        const err = e as { code?: string; message: string };
        if (err.code === "time_up") {
          void qc.invalidateQueries({ queryKey: ["attempt", a.id] });
          return;
        }
        setSaveError(err.message);
      }
    },
    [a.id, a.title, qc, isMock],
  );

  const flushTime = useCallback(() => {
    const spent = Date.now() - shownAt.current;
    shownAt.current = Date.now();
    const cur = answers.get(q.id);
    if (isMock && spent > 500) void save(q.id, { timeSpentMs: (cur?.timeSpentMs ?? 0) + spent });
  }, [answers, isMock, q.id, save]);

  const go = (i: number) => {
    flushTime();
    setIndex(Math.min(Math.max(i, 0), questions.length - 1));
    const target = questions[Math.min(Math.max(i, 0), questions.length - 1)];
    if (target) setSection(target.sectionId);
  };

  const cur = answers.get(q.id);
  const fb = feedback.get(q.id);
  const answeredCount = [...answers.values()].filter((x) => x.selected).length;
  const markedCount = [...answers.values()].filter((x) => x.markedForReview).length;
  const unanswered = questions.length - answeredCount;
  // Boss tests always fight; mocks fight only in Battle mode, so a mock stays still by default.
  const isBoss = a.title.startsWith(BOSS_PREFIX);
  const showBattle = (isBoss || (isMock && battleOn())) && effectLevel() !== "off";
  const fbs = [...feedback.values()];
  const rightCount = fbs.filter((f) => f.correct).length;
  const wrongCount = fbs.length - rightCount;
  const toBeat = Math.ceil(questions.length * 0.7);
  const totalMs = (a.durationMinutes ?? 0) * 60_000;
  const sectionQs = a.sections.find((s) => s.id === section)?.questionIds ?? [];

  const choose = (key: string) => {
    if (!isMock && fb) return;
    void save(q.id, {
      selected: key,
      ...(isMock ? {} : { timeSpentMs: Date.now() - shownAt.current }),
    });
  };

  return (
    <div
      ref={rootRef}
      className={`grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_16rem] ${full ? "overflow-y-auto bg-canvas p-4" : ""}`}
    >
      <div>
        {/* Stays on screen while scrolling, so the time left is always visible. */}
        <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas py-2">
          <div>
            <h1 className="text-lg font-semibold">{a.title}</h1>
            <p className="text-xs text-muted">
              Question {index + 1} of {questions.length}
              {isMock && !a.isFullLength && " · scaled-down mock, not a full-length paper"}
              {leftHall > 0 && ` · left exam-hall mode ${leftHall}×`}
            </p>
          </div>
          {isMock && document.fullscreenEnabled && (
            <button
              type="button"
              className={btnSecondary}
              onClick={() =>
                full
                  ? void document.exitFullscreen()
                  : void rootRef.current?.requestFullscreen().catch(() => {})
              }
            >
              {full ? "Leave exam-hall mode" : "Exam-hall mode (full screen)"}
            </button>
          )}
          {left !== null && (
            <div
              className={`rounded-md border px-3 py-1.5 text-lg font-semibold tabular-nums ${left < 5 * 60_000 ? "border-bad text-bad" : "border-line"}`}
              role="timer"
              aria-label="Time left"
            >
              {clock(left)}
            </div>
          )}
        </div>

        {isMock && a.sections.length > 1 && (
          <div
            className="mb-3 flex gap-2 overflow-x-auto pb-1 md:flex-wrap"
            role="tablist"
            aria-label="Sections"
          >
            {a.sections.map((s) => (
              <button
                key={s.id}
                role="tab"
                aria-selected={s.id === section}
                onClick={() => go(questions.findIndex((x) => x.id === s.questionIds[0]))}
                className={`min-h-11 shrink-0 rounded-md border px-3 text-sm md:min-h-9 ${s.id === section ? "border-brand bg-blue-50 text-brand" : "border-line bg-surface"}`}
              >
                {s.name}
              </button>
            ))}
          </div>
        )}

        {showBattle &&
          (isBoss ? (
            <BattleStage
              chapterKey={a.title.slice(BOSS_PREFIX.length)}
              bossHp={Math.max(0, toBeat - rightCount)}
              bossMax={toBeat}
              youHp={Math.max(0, questions.length - toBeat + 1 - wrongCount)}
              youMax={questions.length - toBeat + 1}
              event={event}
            />
          ) : (
            <BattleStage
              chapterKey={a.title}
              bossHp={unanswered}
              bossMax={questions.length}
              youHp={left !== null && totalMs ? Math.ceil(left / 60_000) : questions.length}
              youMax={totalMs ? Math.ceil(totalMs / 60_000) : questions.length}
              youLabel={left !== null && totalMs ? "Minutes left" : undefined}
              event={event}
            />
          ))}
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <ProvenanceBadge cls={q.provenanceClass} />
            {q.year && <Pill>{q.year}</Pill>}
          </div>
          <QuestionText stem={q.stem} figureUrl={q.figureUrl} className="text-base font-medium" />
          <ul className="mt-4 space-y-2" role="radiogroup" aria-label="Options">
            {q.options.map((o) => {
              const picked = cur?.selected === o.key;
              const reveal = !isMock && fb;
              const isAnswer = reveal && o.key === fb.answerKey;
              const isWrong = reveal && picked && !fb.correct;
              return (
                <li key={o.key}>
                  <button
                    role="radio"
                    aria-checked={picked}
                    disabled={!isMock && !!fb}
                    onClick={() => choose(o.key)}
                    className={`w-full rounded-md border px-3 py-2.5 text-left text-sm ${
                      isAnswer
                        ? "border-ok bg-green-50"
                        : isWrong
                          ? "border-bad bg-red-50"
                          : picked
                            ? "border-brand bg-blue-50"
                            : "border-line hover:bg-canvas"
                    }`}
                  >
                    <span className="mr-2 font-semibold">{o.key}.</span>
                    {o.text}
                  </button>
                </li>
              );
            })}
          </ul>

          {!isMock && fb && (
            <div
              className={`mt-4 rounded-md p-3 text-sm ${fb.correct ? "bg-green-50" : "bg-red-50"}`}
              role="status"
            >
              <strong>
                {fb.correct ? "Correct." : `Not quite. The answer is ${fb.answerKey}.`}
              </strong>
              {fb.explanation && <p className="mt-1">{fb.explanation}</p>}
              {!fb.correct && <AiExplain questionId={q.id} chosen={cur?.selected} />}
              {!isBoss && <Reaction correct={fb.correct} n={event.n} />}
              {cur?.selected && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>How sure were you?</span>
                  {(["sure", "unsure", "guess"] as const).map((c) => (
                    <button
                      key={c}
                      aria-pressed={cur.confidence === c}
                      className={`min-h-11 rounded border px-3 ${cur.confidence === c ? "border-brand bg-blue-50 text-brand" : "border-line bg-white"}`}
                      onClick={() =>
                        void save(q.id, { confidence: cur.confidence === c ? null : c })
                      }
                    >
                      {c === "sure" ? "Sure" : c === "unsure" ? "Unsure" : "Guessed"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {isMock && (
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                className={btnSecondary}
                disabled={!cur?.selected}
                onClick={() => void save(q.id, { selected: null })}
              >
                Clear answer
              </button>
              <button
                className={btnSecondary}
                aria-pressed={!!cur?.markedForReview}
                onClick={() => void save(q.id, { markedForReview: !cur?.markedForReview })}
              >
                {cur?.markedForReview ? "Remove review mark" : "Mark for review"}
              </button>
            </div>
          )}
          {saveError && (
            <div className="mt-3" role="alert">
              <ErrorNote error={new Error(`Your last answer may not be saved. ${saveError}`)} />
            </div>
          )}
        </Card>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button className={btnSecondary} disabled={index === 0} onClick={() => go(index - 1)}>
            Previous
          </button>
          <div className="flex gap-2">
            {index < questions.length - 1 && (
              <button
                className={isMock || fb ? btnPrimary : btnSecondary}
                onClick={() => go(index + 1)}
              >
                Next
              </button>
            )}
            <button
              className={index === questions.length - 1 ? btnPrimary : btnSecondary}
              onClick={() => {
                flushTime();
                setConfirming(true);
              }}
            >
              {isMock ? "Submit test" : "Finish practice"}
            </button>
          </div>
        </div>
      </div>

      <aside aria-label="Question palette">
        <Card>
          <h2 className="mb-2 text-sm font-semibold">{isMock ? "Questions" : "Progress"}</h2>
          <div className="grid grid-cols-6 gap-1.5">
            {(isMock ? sectionQs : questions.map((x) => x.id)).map((qid) => {
              const i = questions.findIndex((x) => x.id === qid);
              const ans = answers.get(qid);
              const state = ans?.markedForReview ? "marked" : ans?.selected ? "answered" : "blank";
              // Practice shows right and wrong straight away, so the grid can too.
              const right = !isMock ? feedback.get(qid)?.correct : undefined;
              return (
                <button
                  key={qid}
                  onClick={() => go(i)}
                  aria-label={`Question ${i + 1}, ${state === "marked" ? "marked for review" : right === true ? "right" : right === false ? "wrong" : state === "answered" ? "answered" : "not answered"}`}
                  aria-current={i === index}
                  className={`h-11 rounded text-xs font-medium tabular-nums md:h-8 ${
                    state === "marked"
                      ? "bg-amber-100 text-warn"
                      : right === true
                        ? "bg-ok text-white"
                        : right === false
                          ? "bg-bad text-white"
                          : state === "answered"
                            ? "bg-brand text-white"
                            : "bg-canvas text-muted"
                  } ${i === index ? "ring-2 ring-ink" : ""}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <dl className="mt-3 space-y-1 text-xs text-muted">
            <div className="flex justify-between">
              <dt>Answered</dt>
              <dd className="tabular-nums">{answeredCount}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Not answered</dt>
              <dd className="tabular-nums">{unanswered}</dd>
            </div>
            {isMock && (
              <div className="flex justify-between">
                <dt>Marked for review</dt>
                <dd className="tabular-nums">{markedCount}</dd>
              </div>
            )}
          </dl>
          {isMock && (
            <p className="mt-3 text-xs text-muted">
              Marking:{" "}
              {a.scoringRule[0]
                ? `+${marks(a.scoringRule[0].marksPerCorrect)} correct, ${a.scoringRule[0].negativePerWrong ? `−${marks(a.scoringRule[0].negativePerWrong)} wrong` : "no penalty"}, 0 unanswered`
                : ""}
              . Your answers save as you go.
            </p>
          )}
        </Card>
      </aside>

      {confirming && (
        <div
          className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
        >
          <div className="w-full max-w-sm rounded-lg bg-surface p-5">
            <h2 id="confirm-title" className="text-lg font-semibold">
              {isMock ? "Submit this test?" : "Finish this practice set?"}
            </h2>
            <p className="mt-2 text-sm">
              You answered {answeredCount} of {questions.length}.{" "}
              {unanswered > 0 && (
                <strong>
                  {unanswered} unanswered question{unanswered === 1 ? "" : "s"} will score 0.
                </strong>
              )}
              {markedCount > 0 && ` ${markedCount} marked for review.`} You can't change answers
              after this.
            </p>
            {submit.error && (
              <div className="mt-3">
                <ErrorNote error={submit.error} />
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button className={btnSecondary} onClick={() => setConfirming(false)}>
                Keep working
              </button>
              <button
                autoFocus
                className={btnPrimary}
                disabled={submit.isPending}
                onClick={() => submit.mutate()}
              >
                {isMock ? "Submit test" : "Finish"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Result and review                                                   */
/* ------------------------------------------------------------------ */

/** Accuracy and time per topic, weakest first, plus the slowest questions. */
function TopicBreakdown({ a }: { a: AttemptDetailDto }) {
  const answerOf = (id: string) => a.answers.find((x) => x.questionId === id);
  const byTopic = new Map<
    string,
    { name: string; total: number; correct: number; wrong: number; ms: number; timed: number }
  >();
  for (const q of a.questions) {
    const key = q.topicName ?? q.topicId;
    const row = byTopic.get(key) ?? { name: key, total: 0, correct: 0, wrong: 0, ms: 0, timed: 0 };
    const ans = answerOf(q.id);
    row.total++;
    if (ans?.selected) {
      if (ans.selected === q.answerKey) row.correct++;
      else row.wrong++;
    }
    if (ans && ans.timeSpentMs > 0) {
      row.ms += ans.timeSpentMs;
      row.timed++;
    }
    byTopic.set(key, row);
  }
  // Topics you answered come first, weakest at the top; untouched ones go last.
  const tried = (r: { correct: number; wrong: number }) => r.correct + r.wrong;
  const rows = [...byTopic.values()].sort(
    (x, y) =>
      Number(tried(y) > 0) - Number(tried(x) > 0) ||
      x.correct / Math.max(1, tried(x)) - y.correct / Math.max(1, tried(y)) ||
      y.total - x.total,
  );
  const timed = a.answers.filter((x) => x.timeSpentMs > 0);
  const totalMs = timed.reduce((n, x) => n + x.timeSpentMs, 0);
  const slowest = [...timed].sort((x, y) => y.timeSpentMs - x.timeSpentMs).slice(0, 5);
  const secs = (ms: number) => `${Math.round(ms / 1000)} s`;
  if (rows.length < 2 && timed.length === 0) return null;

  return (
    <div className="mb-4 grid gap-4 lg:grid-cols-3">
      {rows.length > 1 && (
        <Card className="overflow-x-auto lg:col-span-2">
          <h2 className="mb-2 font-semibold">By topic</h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-2 pr-4 font-medium">Topic</th>
                <th className="py-2 pr-4 text-right font-medium">Right</th>
                <th className="py-2 pr-4 text-right font-medium">Wrong</th>
                <th className="py-2 pr-4 text-right font-medium">Blank</th>
                <th className="py-2 pr-4 text-right font-medium">Accuracy</th>
                <th className="py-2 text-right font-medium">Avg time</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const done = tried(r);
                return (
                  <tr key={r.name} className="border-b border-line last:border-0">
                    <td className="py-2 pr-4">{r.name}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{r.correct}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{r.wrong}</td>
                    <td className="py-2 pr-4 text-right tabular-nums text-muted">
                      {r.total - done}
                    </td>
                    <td
                      className={`py-2 pr-4 text-right tabular-nums ${done && r.correct / done < 0.5 ? "text-bad" : ""}`}
                    >
                      {done ? pct(r.correct / done) : "—"}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {r.timed ? secs(r.ms / r.timed) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
      {timed.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Time</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-muted">Total</dt>
              <dd className="text-lg font-semibold tabular-nums">
                {totalMs < 60000
                  ? `${Math.round(totalMs / 1000)} s`
                  : `${Math.floor(totalMs / 60000)} min`}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Per question</dt>
              <dd className="text-lg font-semibold tabular-nums">{secs(totalMs / timed.length)}</dd>
            </div>
          </dl>
          <h3 className="mt-4 text-sm font-medium">Slowest questions</h3>
          <ol className="mt-1 space-y-1 text-sm">
            {slowest.map((x) => {
              const q = a.questions.find((y) => y.id === x.questionId);
              const n = q ? a.questions.indexOf(q) + 1 : 0;
              return (
                <li key={x.questionId} className="flex justify-between gap-2">
                  <span className="truncate">
                    #{n} {q?.topicName}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted">{secs(x.timeSpentMs)}</span>
                </li>
              );
            })}
          </ol>
        </Card>
      )}
    </div>
  );
}

function Review({ a }: { a: AttemptDetailDto }) {
  const r = a.result!;
  const [filter, setFilter] = useState<"all" | "wrong" | "unanswered">("all");
  const answerOf = (id: string) => a.answers.find((x) => x.questionId === id);
  const outcome = (q: Q) => {
    const sel = answerOf(q.id)?.selected ?? null;
    return sel === null ? "unanswered" : sel === q.answerKey ? "correct" : "wrong";
  };
  const shown = a.questions.filter((q) => filter === "all" || outcome(q) === filter);
  const secName = (id: string) => a.sections.find((s) => s.id === id)?.name ?? id;
  const isBoss = a.title.startsWith(BOSS_PREFIX);
  const battled = (isBoss || (a.kind === "mock" && battleOn())) && effectLevel() !== "off";
  const won = isBoss
    ? r.correct >= Math.ceil(a.questions.length * 0.7)
    : r.correct > 0 && r.correct >= r.wrong;
  useEffect(() => {
    if (battled) play(won ? "win" : "lose");
  }, [battled, won]);

  return (
    <>
      {battled && (
        <BattleResult
          won={won}
          chapterKey={isBoss ? a.title.slice(BOSS_PREFIX.length) : a.title}
          detail={
            isBoss
              ? `${r.correct} of ${a.questions.length} right; ${Math.ceil(a.questions.length * 0.7)} beats the boss.`
              : `${r.correct} right, ${r.wrong} wrong. More right than wrong wins the battle.`
          }
        />
      )}
      <PageTitle
        title={a.title}
        sub={`${a.kind === "mock" ? "Mock test" : "Practice set"} finished${a.isFullLength || a.kind === "practice" ? "" : " · scaled-down mock, not a full-length paper"}`}
        actions={
          <Link to="/mistakes" className={btnSecondary}>
            Open mistake notebook
          </Link>
        }
      />
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">Score</div>
            <div className="text-3xl font-semibold tabular-nums">
              {marks(r.score)} <span className="text-lg text-muted">/ {marks(r.maxScore)}</span>
            </div>
          </div>
          <dl className="grid grid-cols-4 gap-6 text-sm">
            <div>
              <dt className="text-muted">Correct</dt>
              <dd className="text-lg font-semibold text-ok tabular-nums">{r.correct}</dd>
            </div>
            <div>
              <dt className="text-muted">Wrong</dt>
              <dd className="text-lg font-semibold text-bad tabular-nums">{r.wrong}</dd>
            </div>
            <div>
              <dt className="text-muted">Unanswered</dt>
              <dd className="text-lg font-semibold tabular-nums">{r.unanswered}</dd>
            </div>
            <div>
              <dt className="text-muted">Accuracy</dt>
              <dd className="text-lg font-semibold tabular-nums">{pct(r.accuracy)}</dd>
            </div>
          </dl>
        </div>
        <p className="mt-3 text-xs text-muted">
          Scored with {r.engineVersion} using the rules of pattern <code>{r.patternVersionId}</code>
          :{" "}
          {a.scoringRule[0] &&
            `+${marks(a.scoringRule[0].marksPerCorrect)} per correct, ${a.scoringRule[0].negativePerWrong ? `−${marks(a.scoringRule[0].negativePerWrong)} per wrong` : "no penalty"}`}
          . The same answers always give the same score.
        </p>
      </Card>

      {r.sections.length > 1 && (
        <Card className="mb-4 overflow-x-auto">
          <h2 className="mb-2 font-semibold">By section</h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-2 pr-4 font-medium">Section</th>
                <th className="py-2 pr-4 text-right font-medium">Score</th>
                <th className="py-2 pr-4 text-right font-medium">Correct</th>
                <th className="py-2 pr-4 text-right font-medium">Wrong</th>
                <th className="py-2 pr-4 text-right font-medium">Blank</th>
                <th className="py-2 text-right font-medium">Accuracy</th>
              </tr>
            </thead>
            <tbody>
              {r.sections
                .filter((s) => s.questionCount > 0)
                .map((s) => (
                  <tr key={s.sectionId} className="border-b border-line last:border-0">
                    <td className="py-2 pr-4">{s.name}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {marks(s.score)} / {marks(s.maxScore)}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">{s.correct}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{s.wrong}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{s.unanswered}</td>
                    <td className="py-2 text-right tabular-nums">{pct(s.accuracy)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </Card>
      )}

      <TopicBreakdown a={a} />

      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Show">
        {(["all", "wrong", "unanswered"] as const).map((f) => (
          <button
            key={f}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`rounded-md border px-3 py-1 text-sm ${filter === f ? "border-brand bg-blue-50 text-brand" : "border-line bg-surface"}`}
          >
            {f === "all" ? "All questions" : f === "wrong" ? "Wrong" : "Unanswered"}
          </button>
        ))}
      </div>

      <ol className="space-y-4">
        {shown.map((q) => {
          const ans = answerOf(q.id);
          const o = outcome(q);
          return (
            <li key={q.id}>
              <Card>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                  <Pill tone={o === "correct" ? "ok" : o === "wrong" ? "bad" : "neutral"}>
                    {o === "correct" ? "Correct" : o === "wrong" ? "Wrong" : "Unanswered"}
                  </Pill>
                  <ProvenanceBadge cls={q.provenanceClass} />
                  <span className="text-muted">
                    #{a.questions.indexOf(q) + 1}
                    {a.sections.length > 1 && ` · ${secName(q.sectionId)}`}
                    {ans && ans.timeSpentMs > 0 && ` · ${Math.round(ans.timeSpentMs / 1000)} s`}
                  </span>
                </div>
                <QuestionText stem={q.stem} figureUrl={q.figureUrl} className="font-medium" />
                <ul className="mt-3 space-y-1.5 text-sm">
                  {q.options.map((opt) => (
                    <li
                      key={opt.key}
                      className={`rounded-md border px-3 py-1.5 ${
                        opt.key === q.answerKey
                          ? "border-ok bg-green-50"
                          : ans?.selected === opt.key
                            ? "border-bad bg-red-50"
                            : "border-line"
                      }`}
                    >
                      <span className="mr-2 font-semibold">{opt.key}.</span>
                      {opt.text}
                      {opt.key === ans?.selected && (
                        <span className="ml-2 text-xs text-muted">(your answer)</span>
                      )}
                      {opt.key === q.answerKey && (
                        <span className="ml-2 text-xs text-ok">(correct answer)</span>
                      )}
                    </li>
                  ))}
                </ul>
                {q.explanation && <p className="mt-3 text-sm text-muted">{q.explanation}</p>}
                {ans?.selected !== q.answerKey && (
                  <AiExplain questionId={q.id} chosen={ans?.selected} />
                )}
              </Card>
            </li>
          );
        })}
      </ol>
      {shown.length === 0 && <p className="text-sm text-muted">Nothing in this view.</p>}
    </>
  );
}
