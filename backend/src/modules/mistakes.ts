import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  MISTAKE_CAUSES,
  MISTAKE_STATUSES,
  type MistakeDto,
  type MistakeStatus,
} from "@studyos/shared";
import type { Db } from "../db/client";
import { chapters, mistakes, questions, subjects, topics } from "../db/schema";
import { questionWithAnswerDto } from "../lib/dto";
import { notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";

/** Days until the next revision after 0, 1 and 2 right answers in a row; the third resolves it. */
export const REVIEW_DAYS = [1, 3, 7] as const;
const DAY = 86_400_000;
const inDays = (from: Date, days: number) => new Date(from.getTime() + days * DAY);

/** What a right or wrong answer does to a mistake's revision schedule. */
export function nextReview(
  m: { reviewStep: number; dueAt: Date },
  correct: boolean,
  now: Date,
): { reviewStep: number; dueAt: Date; resolved: boolean; counted: boolean } {
  if (!correct)
    return { reviewStep: 0, dueAt: inDays(now, REVIEW_DAYS[0]), resolved: false, counted: true };
  // Right before it is due: fine, but it does not move the schedule on.
  if (m.dueAt.getTime() > now.getTime())
    return { reviewStep: m.reviewStep, dueAt: m.dueAt, resolved: false, counted: false };
  const step = m.reviewStep + 1;
  if (step >= REVIEW_DAYS.length)
    return { reviewStep: step, dueAt: now, resolved: true, counted: true };
  return {
    reviewStep: step,
    dueAt: inDays(now, REVIEW_DAYS[step]!),
    resolved: false,
    counted: true,
  };
}

type Filter = {
  status?: MistakeStatus | "active" | "all" | "due";
  topicId?: string;
  subjectId?: string;
};

export async function listMistakes(db: Db, userId: string, f: Filter = {}): Promise<MistakeDto[]> {
  const status = f.status ?? "active";
  const conds = [eq(mistakes.userId, userId)];
  if (status === "active") conds.push(inArray(mistakes.status, ["open", "recurring"]));
  else if (status === "due")
    conds.push(inArray(mistakes.status, ["open", "recurring"]), sql`${mistakes.dueAt} <= now()`);
  else if (status !== "all") conds.push(eq(mistakes.status, status));
  if (f.topicId) conds.push(eq(mistakes.topicId, f.topicId));
  if (f.subjectId) conds.push(eq(chapters.subjectId, f.subjectId));
  const rows = await db
    .select({ m: mistakes, q: questions, t: topics, s: subjects })
    .from(mistakes)
    .innerJoin(questions, eq(questions.id, mistakes.questionId))
    .innerJoin(topics, eq(topics.id, mistakes.topicId))
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
    .where(and(...conds))
    .orderBy(status === "due" ? mistakes.dueAt : desc(mistakes.updatedAt));
  const now = Date.now();
  return rows.map(({ m, q, t, s }) => ({
    id: m.id,
    question: questionWithAnswerDto(q),
    topic: { id: t.id, name: t.name },
    subject: { id: s.id, name: s.name },
    lastSelected: m.lastSelected,
    cause: m.cause,
    status: m.status,
    timesWrong: m.timesWrong,
    reviewCount: m.reviewCount,
    reviewStep: m.reviewStep,
    dueAt: m.dueAt.toISOString(),
    due: m.status !== "resolved" && m.dueAt.getTime() <= now,
    note: m.note,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  }));
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Turn an attempt's outcomes into mistake-notebook entries (PRD TEST-10, REV-06):
 * - a wrong answer opens a mistake; a repeat of a known mistake marks it recurring;
 * - a correct answer given as a guess is saved as a mistake with cause "guess";
 * - a correct answer to a question with an unresolved mistake counts as a review.
 */
export async function recordMistakesFromAttempt(
  tx: Tx,
  userId: string,
  attemptId: string,
  outcomes: {
    questionId: string;
    topicId: string;
    selected: string | null;
    answerKey: string;
    correct: boolean;
    guessed: boolean;
  }[],
) {
  const now = new Date();
  for (const o of outcomes) {
    if (o.selected === null) continue;
    if (!o.correct) {
      await tx
        .insert(mistakes)
        .values({
          userId,
          questionId: o.questionId,
          topicId: o.topicId,
          firstAttemptId: attemptId,
          lastAttemptId: attemptId,
          lastSelected: o.selected,
          correctAnswer: o.answerKey,
          status: "open",
          timesWrong: 1,
        })
        .onConflictDoUpdate({
          target: [mistakes.userId, mistakes.questionId],
          set: {
            status: "recurring",
            timesWrong: sql`${mistakes.timesWrong} + 1`,
            reviewStep: 0,
            dueAt: inDays(now, REVIEW_DAYS[0]),
            lastSelected: o.selected,
            lastAttemptId: attemptId,
            correctAnswer: o.answerKey,
            resolvedAt: null,
            updatedAt: now,
          },
        });
    } else if (o.guessed) {
      await tx
        .insert(mistakes)
        .values({
          userId,
          questionId: o.questionId,
          topicId: o.topicId,
          firstAttemptId: attemptId,
          lastAttemptId: attemptId,
          lastSelected: o.selected,
          correctAnswer: o.answerKey,
          cause: "guess",
          status: "open",
          timesWrong: 0,
        })
        .onConflictDoNothing();
    } else {
      // Right in a test counts as a revision when the mistake is due.
      const [m] = await tx
        .select()
        .from(mistakes)
        .where(
          and(
            eq(mistakes.userId, userId),
            eq(mistakes.questionId, o.questionId),
            inArray(mistakes.status, ["open", "recurring"]),
          ),
        );
      if (!m) continue;
      const r = nextReview(m, true, now);
      await tx
        .update(mistakes)
        .set({
          reviewCount: sql`${mistakes.reviewCount} + 1`,
          reviewStep: r.reviewStep,
          dueAt: r.dueAt,
          ...(r.resolved ? { status: "resolved" as const, resolvedAt: now } : {}),
          lastAttemptId: attemptId,
          updatedAt: now,
        })
        .where(eq(mistakes.id, m.id));
    }
  }
}

export function mistakeRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/mistakes", async (req) => {
    const profile = await requireProfile(db);
    const q = parse(
      z.object({
        status: z.enum([...MISTAKE_STATUSES, "active", "all", "due"]).optional(),
        topicId: z.string().optional(),
        subjectId: z.string().optional(),
      }),
      req.query,
    );
    return { mistakes: await listMistakes(db, profile.id, q) };
  });

  app.patch<{ Params: { id: string } }>("/api/mistakes/:id", async (req) => {
    const profile = await requireProfile(db);
    const body = parse(
      z.object({
        cause: z.enum(MISTAKE_CAUSES).nullable().optional(),
        note: z.string().max(2000).nullable().optional(),
        status: z.enum(MISTAKE_STATUSES).optional(),
      }),
      req.body,
    );
    const set: Partial<typeof mistakes.$inferInsert> = { updatedAt: new Date() };
    if (body.cause !== undefined) set.cause = body.cause;
    if (body.note !== undefined) set.note = body.note;
    if (body.status !== undefined) {
      set.status = body.status;
      set.resolvedAt = body.status === "resolved" ? new Date() : null;
    }
    const updated = await db
      .update(mistakes)
      .set(set)
      .where(and(eq(mistakes.id, req.params.id), eq(mistakes.userId, profile.id)))
      .returning({ id: mistakes.id });
    if (updated.length === 0) throw notFound("Mistake");
    const [m] = (await listMistakes(db, profile.id, { status: "all" })).filter(
      (x) => x.id === req.params.id,
    );
    return { mistake: m };
  });

  /**
   * Re-answer a saved mistake. Right on a due day moves it to the next revision
   * (1, 3, then 7 days later) and the third resolves it; wrong starts it again.
   */
  app.post<{ Params: { id: string } }>("/api/mistakes/:id/retry", async (req) => {
    const profile = await requireProfile(db);
    const { selected } = parse(z.object({ selected: z.string().regex(/^[A-F]$/) }), req.body);
    const [row] = await db
      .select({ m: mistakes, q: questions })
      .from(mistakes)
      .innerJoin(questions, eq(questions.id, mistakes.questionId))
      .where(and(eq(mistakes.id, req.params.id), eq(mistakes.userId, profile.id)));
    if (!row) throw notFound("Mistake");
    const correct = selected === row.q.answerKey;
    const now = new Date();
    const r = nextReview(row.m, correct, now);
    await db
      .update(mistakes)
      .set(
        correct
          ? {
              reviewStep: r.reviewStep,
              dueAt: r.dueAt,
              ...(r.resolved ? { status: "resolved" as const, resolvedAt: now } : {}),
              reviewCount: sql`${mistakes.reviewCount} + 1`,
              updatedAt: now,
            }
          : {
              status: "recurring",
              resolvedAt: null,
              reviewStep: r.reviewStep,
              dueAt: r.dueAt,
              lastSelected: selected,
              timesWrong: sql`${mistakes.timesWrong} + 1`,
              reviewCount: sql`${mistakes.reviewCount} + 1`,
              updatedAt: now,
            },
      )
      .where(eq(mistakes.id, row.m.id));
    const [m] = (await listMistakes(db, profile.id, { status: "all" })).filter(
      (x) => x.id === row.m.id,
    );
    return {
      correct,
      /** False when it was answered before its due day, so the schedule did not move. */
      counted: r.counted,
      answerKey: row.q.answerKey,
      explanation: row.q.explanation,
      mistake: m,
    };
  });
}
