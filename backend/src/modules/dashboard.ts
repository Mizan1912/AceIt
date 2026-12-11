import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { TOPIC_STATUSES, type DashboardDto, type TopicStatus } from "@studyos/shared";
import type { Db } from "../db/client";
import {
  answers,
  attemptQuestions,
  attempts,
  chapters,
  mistakes,
  questions,
  subjects,
  syllabusEntries,
  syllabusVersions,
  topicProgress,
  topics,
} from "../db/schema";
import { attemptSummaryDto } from "../lib/dto";
import { requireProfile } from "../lib/user";

export function dashboardRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/dashboard", async (): Promise<DashboardDto> => {
    const profile = await requireProfile(db);
    const uid = profile.id;

    const countQ = sql<number>`(select count(*)::int from ${attemptQuestions} where ${attemptQuestions.attemptId} = ${attempts.id})`;
    const allAttempts = await db
      .select({ a: attempts, n: countQ })
      .from(attempts)
      .where(eq(attempts.userId, uid))
      .orderBy(desc(attempts.startedAt));
    const summaries = allAttempts.map((r) => attemptSummaryDto(r.a, r.n));
    const submitted = summaries.filter((s) => s.status === "submitted");

    const bySubjectRows = await db
      .select({
        subjectId: subjects.id,
        name: subjects.name,
        attempted: sql<number>`count(*) filter (where ${answers.selected} is not null)::int`,
        correct: sql<number>`count(*) filter (where ${answers.selected} = ${attemptQuestions.answerKey})::int`,
      })
      .from(answers)
      .innerJoin(attempts, eq(attempts.id, answers.attemptId))
      .innerJoin(
        attemptQuestions,
        and(
          eq(attemptQuestions.attemptId, answers.attemptId),
          eq(attemptQuestions.questionId, answers.questionId),
        ),
      )
      .innerJoin(questions, eq(questions.id, answers.questionId))
      .innerJoin(topics, eq(topics.id, questions.topicId))
      .innerJoin(chapters, eq(chapters.id, topics.chapterId))
      .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
      .where(and(eq(answers.userId, uid), eq(attempts.status, "submitted")))
      .groupBy(subjects.id, subjects.name);

    const mistakeRows = await db
      .select({
        subjectId: chapters.subjectId,
        status: mistakes.status,
        n: sql<number>`count(*)::int`,
      })
      .from(mistakes)
      .innerJoin(topics, eq(topics.id, mistakes.topicId))
      .innerJoin(chapters, eq(chapters.id, topics.chapterId))
      .where(eq(mistakes.userId, uid))
      .groupBy(chapters.subjectId, mistakes.status);
    const openBySubject = new Map<string, number>();
    let openMistakes = 0;
    let resolvedMistakes = 0;
    for (const r of mistakeRows) {
      if (r.status === "resolved") resolvedMistakes += r.n;
      else {
        openMistakes += r.n;
        openBySubject.set(r.subjectId, (openBySubject.get(r.subjectId) ?? 0) + r.n);
      }
    }

    // Topic status counts over the latest syllabus of the learner's exam.
    const [latest] = await db
      .select({ id: syllabusVersions.id })
      .from(syllabusVersions)
      .where(eq(syllabusVersions.examId, profile.examId))
      .orderBy(desc(syllabusVersions.year))
      .limit(1);
    const topicStatusCounts = Object.fromEntries(TOPIC_STATUSES.map((s) => [s, 0])) as Record<
      TopicStatus,
      number
    >;
    if (latest) {
      const topicIds = (
        await db
          .select({ id: syllabusEntries.topicId })
          .from(syllabusEntries)
          .where(eq(syllabusEntries.syllabusVersionId, latest.id))
      ).map((r) => r.id);
      const progress = topicIds.length
        ? await db
            .select({ status: topicProgress.status, n: sql<number>`count(*)::int` })
            .from(topicProgress)
            .where(and(eq(topicProgress.userId, uid), inArray(topicProgress.topicId, topicIds)))
            .groupBy(topicProgress.status)
        : [];
      let tracked = 0;
      for (const p of progress) {
        topicStatusCounts[p.status] = p.n;
        tracked += p.n;
      }
      topicStatusCounts.not_started += topicIds.length - tracked;
    }

    const attempted = bySubjectRows.reduce((n, r) => n + r.attempted, 0);
    const correct = bySubjectRows.reduce((n, r) => n + r.correct, 0);
    const subjectIds = new Set([...bySubjectRows.map((r) => r.subjectId), ...openBySubject.keys()]);
    const subjectNames = subjectIds.size
      ? new Map(
          (
            await db
              .select()
              .from(subjects)
              .where(inArray(subjects.id, [...subjectIds]))
          ).map((s) => [s.id, s.name]),
        )
      : new Map<string, string>();

    return {
      profile,
      totals: {
        questionsAttempted: attempted,
        correct,
        accuracy: attempted ? correct / attempted : null,
        practiceSessions: submitted.filter((s) => s.kind === "practice").length,
        mocksTaken: submitted.filter((s) => s.kind === "mock").length,
        openMistakes,
        resolvedMistakes,
      },
      lastMock: submitted.find((s) => s.kind === "mock") ?? null,
      inProgress: summaries.filter((s) => s.status === "in_progress"),
      bySubject: [...subjectIds].map((id) => {
        const r = bySubjectRows.find((x) => x.subjectId === id);
        return {
          subjectId: id,
          name: subjectNames.get(id) ?? id,
          attempted: r?.attempted ?? 0,
          correct: r?.correct ?? 0,
          accuracy: r && r.attempted ? r.correct / r.attempted : null,
          openMistakes: openBySubject.get(id) ?? 0,
        };
      }),
      topicStatusCounts,
      recentAttempts: summaries.slice(0, 8),
    };
  });
}
