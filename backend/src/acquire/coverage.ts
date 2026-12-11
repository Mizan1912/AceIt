/**
 * Coverage report (PRD v1.1 U3): topics with no or few questions, years
 * covered, official versus third-party mix, duplicate rate and gaps.
 * Counts questions in the bank (active) plus candidates waiting for review.
 */
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { acqQuestions, acqSources, chapters, questions, subjects, topics } from "../db/schema";
import { examTopics } from "./exam-topics";
import { UNSORTED_PREFIX } from "./topics";

export async function coverage(db: Db, examId: string) {
  // Only this exam's syllabus topics; "Not sorted yet" buckets are not gaps.
  const mine = new Set(
    (await examTopics(db, examId))
      .filter((t) => !t.id.startsWith(UNSORTED_PREFIX))
      .map((t) => t.id),
  );
  const allTopics = await db
    .select({
      topicId: topics.id,
      topicName: topics.name,
      subjectId: subjects.id,
      subjectName: subjects.name,
      bank: sql<number>`count(${questions.id}) filter (where ${questions.active})::int`,
      pyq: sql<number>`count(${questions.id}) filter (where ${questions.active} and ${questions.provenanceClass} in ('actual_pyq','third_party_pyq_corroborated','third_party_pyq','memory_based'))::int`,
      ai: sql<number>`count(${questions.id}) filter (where ${questions.active} and ${questions.provenanceClass} = 'ai_generated')::int`,
    })
    .from(topics)
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
    .leftJoin(questions, and(eq(questions.topicId, topics.id), eq(questions.examId, examId)))
    .groupBy(topics.id, topics.name, subjects.id, subjects.name);
  const perTopic = allTopics.filter((t) => mine.has(t.topicId));

  const pending = await db
    .select({ topicId: acqQuestions.topicId, n: sql<number>`count(*)::int` })
    .from(acqQuestions)
    .where(
      and(
        eq(acqQuestions.examId, examId),
        sql`${acqQuestions.state} in ('pending_review','disputed')`,
      ),
    )
    .groupBy(acqQuestions.topicId);
  const pendingBy = new Map(pending.map((p) => [p.topicId, p.n]));

  const nonAi = (t: (typeof perTopic)[number]) => t.bank - t.ai;
  const byClass = await db
    .select({ cls: questions.provenanceClass, n: sql<number>`count(*)::int` })
    .from(questions)
    .where(and(eq(questions.examId, examId), eq(questions.active, true)))
    .groupBy(questions.provenanceClass);
  const years = await db
    .select({ year: questions.year, n: sql<number>`count(*)::int` })
    .from(questions)
    .where(
      and(
        eq(questions.examId, examId),
        eq(questions.active, true),
        sql`${questions.provenanceClass} <> 'ai_generated'`,
      ),
    )
    .groupBy(questions.year)
    .orderBy(questions.year);
  const [cand] = await db
    .select({
      total: sql<number>`count(*)::int`,
      duplicates: sql<number>`count(*) filter (where ${acqQuestions.state} = 'duplicate')::int`,
      noAnswer: sql<number>`count(*) filter (where ${acqQuestions.answerKey} is null and ${acqQuestions.state} <> 'duplicate')::int`,
      noTopic: sql<number>`count(*) filter (where ${acqQuestions.topicId} is null and ${acqQuestions.state} <> 'duplicate')::int`,
      disputed: sql<number>`count(*) filter (where ${acqQuestions.state} = 'disputed')::int`,
      pending: sql<number>`count(*) filter (where ${acqQuestions.state} = 'pending_review')::int`,
      needsAnswer: sql<number>`count(*) filter (where ${acqQuestions.state} = 'needs_answer')::int`,
    })
    .from(acqQuestions)
    .where(eq(acqQuestions.examId, examId));
  const srcMix = await db
    .select({ type: acqSources.sourceType, n: sql<number>`count(*)::int` })
    .from(acqSources)
    .where(and(eq(acqSources.examId, examId), sql`coalesce(${acqSources.questionsFound}, 0) > 0`))
    .groupBy(acqSources.sourceType);

  return {
    topicCount: perTopic.length,
    /** Counting only real (non-AI) questions in the bank. */
    topicsWithNone: perTopic.filter((t) => nonAi(t) === 0).length,
    topicsWithFew: perTopic.filter((t) => nonAi(t) > 0 && nonAi(t) < 3).length,
    topics: perTopic
      .map((t) => ({ ...t, real: nonAi(t), pending: pendingBy.get(t.topicId) ?? 0 }))
      .sort((a, b) => a.real - b.real || a.subjectName.localeCompare(b.subjectName)),
    byClass: Object.fromEntries(byClass.map((c) => [c.cls, c.n])),
    years,
    candidates: cand ?? {
      total: 0,
      duplicates: 0,
      noAnswer: 0,
      noTopic: 0,
      disputed: 0,
      pending: 0,
      needsAnswer: 0,
    },
    duplicateRate: cand && cand.total ? Math.round((cand.duplicates / cand.total) * 100) : 0,
    sourcesWithQuestions: Object.fromEntries(srcMix.map((s) => [s.type, s.n])),
  };
}
