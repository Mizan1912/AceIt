import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { TOPIC_STATUS_LABELS, TOPIC_STATUSES } from "@studyos/shared";
import {
  Card,
  Empty,
  ErrorNote,
  Loading,
  PageTitle,
  Stat,
  btnPrimary,
  btnSecondary,
} from "../components/ui";
import { api } from "../lib/api";
import { marks, pct, when } from "../lib/format";
import { XpCard } from "../components/Xp";
import { CompanionCard, useCompanionOn } from "../components/Companion";
import { PrayerStrip } from "../components/Prayer";
import { MilestonesStrip } from "../components/Milestones";
import { FocusCard } from "./Focus";
import { RadarCard } from "./Radar";
import { TodayPlan } from "./Today";

export function HomePage() {
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  const companion = useCompanionOn();
  const [allResume, setAllResume] = useState(false);
  if (dash.isLoading) return <Loading />;
  if (dash.error) return <ErrorNote error={dash.error} />;
  const d = dash.data!;
  const fresh = d.totals.questionsAttempted === 0 && d.inProgress.length === 0;

  return (
    <>
      <PageTitle
        title={`Hello, ${d.profile.displayName}`}
        sub="Your plan for today, then your progress. Scores come only from tests you took in this app."
      />

      {companion && <CompanionCard />}

      {d.inProgress.length > 0 && (
        <Card className="mb-4 border-brand">
          <h2 className="font-semibold">Pick up where you left off</h2>
          <ul className="mt-2 space-y-2">
            {(allResume ? d.inProgress : d.inProgress.slice(0, 2)).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">
                  {a.title} <span className="text-muted">· started {when(a.startedAt)}</span>
                </span>
                <Link to="/attempt/$id" params={{ id: a.id }} className={btnPrimary}>
                  Resume
                </Link>
              </li>
            ))}
          </ul>
          {d.inProgress.length > 2 && !allResume && (
            <button
              type="button"
              className="mt-2 min-h-11 text-sm text-brand underline"
              onClick={() => setAllResume(true)}
            >
              Show {d.inProgress.length - 2} more
            </button>
          )}
        </Card>
      )}

      <PrayerStrip />
      <MilestonesStrip />
      <TodayPlan />
      {!companion && <XpCard />}
      <FocusCard />
      <RadarCard />

      {fresh ? (
        <Card>
          <h2 className="text-lg font-semibold">Start with one topic</h2>
          <p className="mt-1 text-sm text-muted">
            Open the syllabus, choose a topic, and try a short practice set. It takes a few minutes,
            and it needs nothing uploaded.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/syllabus" className={btnPrimary}>
              Browse the syllabus
            </Link>
            <Link to="/exam" className={btnSecondary}>
              See the exam pattern
            </Link>
          </div>
        </Card>
      ) : (
        <details className="disclosure mb-4">
          <summary>My numbers so far</summary>
          <Card className="mb-4 mt-3">
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              <Stat label="Questions answered" value={d.totals.questionsAttempted} />
              <Stat label="Accuracy" value={pct(d.totals.accuracy)} />
              <Stat
                label="Mocks taken"
                value={d.totals.mocksTaken}
                note={`${d.totals.practiceSessions} practice sets`}
              />
              <Stat
                label="Open mistakes"
                value={d.totals.openMistakes}
                note={`${d.totals.resolvedMistakes} resolved`}
              />
            </div>
          </Card>

          <div className="mb-4 grid gap-4 md:grid-cols-2">
            <Card>
              <h2 className="font-semibold">By subject</h2>
              {d.bySubject.length === 0 ? (
                <p className="mt-2 text-sm text-muted">
                  Finish a practice set or a mock to see subject accuracy.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {d.bySubject.map((s) => (
                    <li key={s.subjectId}>
                      <div className="flex justify-between text-sm">
                        <span>{s.name}</span>
                        <span className="tabular-nums text-muted">
                          {pct(s.accuracy)} of {s.attempted}
                          {s.openMistakes > 0 && ` · ${s.openMistakes} to review`}
                        </span>
                      </div>
                      <div
                        className="mt-1 h-2 rounded bg-canvas"
                        role="img"
                        aria-label={`${s.name} accuracy ${pct(s.accuracy)}`}
                      >
                        <div
                          className="h-2 rounded bg-brand"
                          style={{ width: `${Math.round((s.accuracy ?? 0) * 100)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <h2 className="font-semibold">Topics</h2>
              <ul className="mt-3 space-y-1 text-sm">
                {TOPIC_STATUSES.map((s) => (
                  <li key={s} className="flex justify-between">
                    <span>{TOPIC_STATUS_LABELS[s]}</span>
                    <span className="tabular-nums text-muted">{d.topicStatusCounts[s]}</span>
                  </li>
                ))}
              </ul>
              <Link to="/syllabus" className="mt-3 inline-block text-sm text-brand underline">
                Open the syllabus
              </Link>
            </Card>
          </div>

          {d.lastMock && (
            <Card className="mb-4">
              <h2 className="font-semibold">Last mock</h2>
              <p className="mt-1 text-sm">
                {d.lastMock.title}: <strong>{marks(d.lastMock.score)}</strong> out of{" "}
                {marks(d.lastMock.maxScore)} ({pct(d.lastMock.accuracy)} accuracy on attempted)
                {!d.lastMock.isFullLength && (
                  <span className="text-muted"> · scaled-down mock, not a full-length paper</span>
                )}
              </p>
              <Link
                to="/attempt/$id"
                params={{ id: d.lastMock.id }}
                className="mt-2 inline-block text-sm text-brand underline"
              >
                Review
              </Link>
            </Card>
          )}
        </details>
      )}

      {d.totals.openMistakes > 0 && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              You have <strong>{d.totals.openMistakes}</strong> mistake
              {d.totals.openMistakes === 1 ? "" : "s"} waiting for review.
            </p>
            <Link to="/mistakes" className={btnSecondary}>
              Review mistakes
            </Link>
          </div>
        </Card>
      )}
      {!fresh && d.recentAttempts.length === 0 && <Empty title="No attempts yet" />}
    </>
  );
}
