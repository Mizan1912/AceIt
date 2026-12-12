import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { planMock, scoreAttempt, type ScoringConfig } from "@studyos/scoring";
import { CONFIDENCE_LEVELS, type AnswerFeedbackDto, type AttemptDetailDto } from "@studyos/shared";
import type { Db } from "../db/client";
import {
  answers,
  attemptQuestions,
  attempts,
  chapters,
  patternVersions,
  questions,
  topicProgress,
  topics,
} from "../db/schema";
import { attemptSummaryDto, questionDto, USABLE_STATUSES } from "../lib/dto";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { availableBySubject, setTopicStatus } from "./exams";
import { recordMistakesFromAttempt } from "./mistakes";

/** Answers arriving this long after the deadline are still accepted (network delay). */
const DEADLINE_GRACE_MS = 5_000;

const PRACTICE_SCORING = (topicId: string): ScoringConfig => ({
  patternVersionId: `practice:${topicId}`,
  sections: [
    { id: "practice", name: "Practice", marking: { marksPerCorrect: 1, negativePerWrong: 0 } },
  ],
});

const usable = and(
  eq(questions.active, true),
  inArray(questions.verificationStatus, [...USABLE_STATUSES]),
);

async function loadAttempt(db: Db, userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound("Attempt");
  const [a] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.id, id), eq(attempts.userId, userId)));
  if (!a) throw notFound("Attempt");
  return a;
}

/** Score an attempt from its stored answer keys, save the result and update the mistake notebook. */
async function submitAttempt(db: Db, userId: string, attemptId: string) {
  await db.transaction(async (tx) => {
    const [a] = await tx.select().from(attempts).where(eq(attempts.id, attemptId)).for("update");
    if (!a || a.status === "submitted") return;
    const aqs = await tx
      .select({ aq: attemptQuestions, topicId: questions.topicId })
      .from(attemptQuestions)
      .innerJoin(questions, eq(questions.id, attemptQuestions.questionId))
      .where(eq(attemptQuestions.attemptId, attemptId))
      .orderBy(asc(attemptQuestions.position));
    const ans = await tx.select().from(answers).where(eq(answers.attemptId, attemptId));
    const byQ = new Map(ans.map((x) => [x.questionId, x]));

    const result = scoreAttempt(
      a.config.scoring,
      aqs.map(({ aq }) => ({
        questionId: aq.questionId,
        sectionId: aq.sectionId,
        answerKey: aq.answerKey,
      })),
      Object.fromEntries(ans.map((x) => [x.questionId, x.selected])),
    );
    await tx
      .update(attempts)
      .set({ status: "submitted", submittedAt: new Date(), result })
      .where(eq(attempts.id, attemptId));

    const topicOf = new Map(aqs.map((r) => [r.aq.questionId, r.topicId]));
    await recordMistakesFromAttempt(
      tx,
      userId,
      attemptId,
      result.questions.map((r) => ({
        questionId: r.questionId,
        topicId: topicOf.get(r.questionId)!,
        selected: r.selected,
        answerKey: r.answerKey,
        correct: r.outcome === "correct",
        guessed: byQ.get(r.questionId)?.confidence === "guess",
      })),
    );

    // A wrong answer on a topic marked mastered means it needs revision again.
    const wrongTopics = [
      ...new Set(
        result.questions
          .filter((r) => r.outcome === "wrong")
          .map((r) => topicOf.get(r.questionId)!),
      ),
    ];
    if (wrongTopics.length) {
      await tx
        .update(topicProgress)
        .set({ status: "revision_due", updatedAt: new Date() })
        .where(
          and(
            eq(topicProgress.userId, userId),
            inArray(topicProgress.topicId, wrongTopics),
            eq(topicProgress.status, "mastered"),
          ),
        );
    }
  });
}

/** Server-side timer: a timed attempt past its deadline is submitted automatically. */
async function enforceDeadline(
  db: Db,
  userId: string,
  a: typeof attempts.$inferSelect,
  graceMs = 0,
) {
  if (a.status === "in_progress" && a.deadlineAt && Date.now() > a.deadlineAt.getTime() + graceMs) {
    await submitAttempt(db, userId, a.id);
    return true;
  }
  return false;
}

async function attemptDetail(db: Db, userId: string, id: string): Promise<AttemptDetailDto> {
  let a = await loadAttempt(db, userId, id);
  if (await enforceDeadline(db, userId, a)) a = await loadAttempt(db, userId, id);

  const rows = await db
    .select({ aq: attemptQuestions, q: questions, topicName: topics.name })
    .from(attemptQuestions)
    .innerJoin(questions, eq(questions.id, attemptQuestions.questionId))
    .innerJoin(topics, eq(topics.id, questions.topicId))
    .where(eq(attemptQuestions.attemptId, a.id))
    .orderBy(asc(attemptQuestions.position));
  const ans = await db.select().from(answers).where(eq(answers.attemptId, a.id));
  const answered = new Set(ans.filter((x) => x.selected !== null).map((x) => x.questionId));
  const submitted = a.status === "submitted";

  const sections = a.config.scoring.sections
    .map((s) => ({
      id: s.id,
      name: s.name,
      questionIds: rows.filter((r) => r.aq.sectionId === s.id).map((r) => r.aq.questionId),
    }))
    .filter((s) => s.questionIds.length > 0);

  const { questions: _perQuestion, ...result } = a.result ?? ({ questions: [] } as never);
  return {
    ...attemptSummaryDto(a, rows.length),
    durationMinutes: a.durationMinutes,
    deadlineAt: a.deadlineAt?.toISOString() ?? null,
    remainingMs:
      a.deadlineAt && !submitted ? Math.max(0, a.deadlineAt.getTime() - Date.now()) : null,
    sections,
    questions: rows.map(({ aq, q, topicName }) => {
      const reveal = submitted || (a.kind === "practice" && answered.has(q.id));
      return {
        ...questionDto(q),
        sectionId: aq.sectionId,
        topicName,
        ...(reveal ? { answerKey: aq.answerKey, explanation: q.explanation } : {}),
      };
    }),
    answers: ans.map((x) => ({
      questionId: x.questionId,
      selected: x.selected,
      markedForReview: x.markedForReview,
      timeSpentMs: x.timeSpentMs,
      confidence: x.confidence,
    })),
    result: a.result ? (result as AttemptDetailDto["result"]) : null,
    scoringRule: a.config.scoring.sections.map((s) => ({ sectionId: s.id, ...s.marking })),
  };
}

/** Pick n questions spread over as many topics as possible, like a real paper. */
export function topicBalanced<T extends { topicId: string }>(pool: T[], n: number): T[] {
  const byTopic = new Map<string, T[]>();
  for (const q of shuffle(pool)) {
    const list = byTopic.get(q.topicId) ?? [];
    list.push(q);
    byTopic.set(q.topicId, list);
  }
  const lists = shuffle([...byTopic.values()]);
  const out: T[] = [];
  while (out.length < n && lists.some((l) => l.length)) {
    for (const l of lists) {
      if (out.length >= n) break;
      const q = l.pop();
      if (q) out.push(q);
    }
  }
  return out;
}

const shuffle = <T>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

export function attemptRoutes(app: FastifyInstance, db: Db) {
  app.post("/api/attempts/practice", async (req, reply) => {
    const profile = await requireProfile(db);
    const body = parse(
      z
        .object({
          topicId: z.string().optional(),
          /** Several topics in one set, such as today's plan. */
          topicIds: z.array(z.string()).min(1).max(10).optional(),
          /** Exact questions, in order: used to save answers given offline. */
          questionIds: z.array(z.string()).min(1).max(60).optional(),
          count: z.number().int().min(1).max(60).default(10),
          title: z.string().max(80).optional(),
        })
        .refine(
          (b) => b.topicId || b.topicIds || b.questionIds,
          "Give topicId, topicIds or questionIds.",
        ),
      req.body,
    );
    const exact = body.questionIds
      ? await db
          .select({ id: questions.id, answerKey: questions.answerKey, topicId: questions.topicId })
          .from(questions)
          .where(
            and(
              usable,
              inArray(questions.id, body.questionIds),
              eq(questions.examId, profile.examId),
            ),
          )
      : null;
    const ids = exact
      ? [...new Set(exact.map((q) => q.topicId))]
      : (body.topicIds ?? [body.topicId!]);
    const found = await db.select().from(topics).where(inArray(topics.id, ids));
    if (found.length === 0) throw notFound("Topic");
    const topic = found.length === 1 ? found[0]! : null;
    const pool =
      exact ??
      (await db
        .select({ id: questions.id, answerKey: questions.answerKey, topicId: questions.topicId })
        .from(questions)
        .where(
          and(
            usable,
            inArray(
              questions.topicId,
              found.map((t) => t.id),
            ),
            eq(questions.examId, profile.examId),
          ),
        ));
    if (pool.length === 0)
      throw new HttpError(
        400,
        "no_questions",
        topic ? "This topic has no practice questions yet." : "These topics have no questions yet.",
      );
    const picked = exact
      ? body.questionIds!.map((id) => exact.find((q) => q.id === id)).filter((q) => q !== undefined)
      : topicBalanced(pool, body.count);

    const id = await db.transaction(async (tx) => {
      const [a] = await tx
        .insert(attempts)
        .values({
          userId: profile.id,
          kind: "practice",
          examId: profile.examId,
          topicId: topic?.id ?? null,
          title: body.title ?? (topic ? `Practice: ${topic.name}` : "Practice set"),
          config: { scoring: PRACTICE_SCORING(topic?.id ?? "mixed") },
        })
        .returning({ id: attempts.id });
      await tx.insert(attemptQuestions).values(
        picked.map((q, i) => ({
          attemptId: a!.id,
          questionId: q.id,
          position: i,
          sectionId: "practice",
          answerKey: q.answerKey,
        })),
      );
      return a!.id;
    });

    for (const t of found) {
      if (!picked.some((q) => q.topicId === t.id)) continue;
      const [progress] = await db
        .select()
        .from(topicProgress)
        .where(and(eq(topicProgress.userId, profile.id), eq(topicProgress.topicId, t.id)));
      if (!progress || progress.status === "not_started" || progress.status === "learning") {
        await setTopicStatus(db, profile.id, t.id, "practising");
      }
    }
    reply.code(201);
    return attemptDetail(db, profile.id, id);
  });

  app.post("/api/attempts/mock", async (req, reply) => {
    const profile = await requireProfile(db);
    const body = parse(
      z.object({
        patternVersionId: z.string(),
        maxPerSection: z.number().int().min(1).max(200).optional(),
      }),
      req.body,
    );
    const [pattern] = await db
      .select()
      .from(patternVersions)
      .where(
        and(
          eq(patternVersions.id, body.patternVersionId),
          eq(patternVersions.examId, profile.examId),
        ),
      );
    if (!pattern) throw notFound("Exam pattern version");
    if (pattern.status !== "announced" || !pattern.durationMinutes) {
      throw new HttpError(
        400,
        "pattern_not_announced",
        `The ${pattern.year} pattern has not been announced. Choose an announced pattern version.`,
      );
    }
    const available = await availableBySubject(db, profile.examId);
    const plan = planMock(
      pattern.sections,
      pattern.durationMinutes,
      Object.fromEntries(pattern.sections.map((s) => [s.id, available[s.subjectId] ?? 0])),
      { maxPerSection: body.maxPerSection },
    );
    if (plan.totalQuestions === 0)
      throw new HttpError(
        400,
        "no_questions",
        "The question bank has no questions for this pattern yet.",
      );

    const picks: { questionId: string; sectionId: string; answerKey: string }[] = [];
    for (const s of plan.sections) {
      if (s.plannedCount === 0) continue;
      const section = pattern.sections.find((x) => x.id === s.id)!;
      const pool = await db
        .select({ id: questions.id, answerKey: questions.answerKey, topicId: questions.topicId })
        .from(questions)
        .innerJoin(topics, eq(topics.id, questions.topicId))
        .innerJoin(chapters, eq(chapters.id, topics.chapterId))
        .where(
          and(
            usable,
            eq(questions.examId, profile.examId),
            eq(chapters.subjectId, section.subjectId),
          ),
        );
      for (const q of topicBalanced(pool, s.plannedCount)) {
        picks.push({ questionId: q.id, sectionId: s.id, answerKey: q.answerKey });
      }
    }

    const now = new Date();
    const id = await db.transaction(async (tx) => {
      const [a] = await tx
        .insert(attempts)
        .values({
          userId: profile.id,
          kind: "mock",
          examId: profile.examId,
          patternVersionId: pattern.id,
          title: `${plan.isFullLength ? "Full mock" : "Scaled mock"} · ${pattern.year} pattern`,
          isFullLength: plan.isFullLength,
          durationMinutes: plan.durationMinutes,
          config: {
            scoring: {
              patternVersionId: pattern.id,
              sections: pattern.sections.map((s) => ({
                id: s.id,
                name: s.name,
                marking: s.marking,
              })),
            },
            plan,
          },
          startedAt: now,
          deadlineAt: new Date(now.getTime() + plan.durationMinutes * 60_000),
        })
        .returning({ id: attempts.id });
      await tx
        .insert(attemptQuestions)
        .values(picks.map((p, i) => ({ attemptId: a!.id, position: i, ...p })));
      return a!.id;
    });
    reply.code(201);
    return attemptDetail(db, profile.id, id);
  });

  app.get("/api/attempts", async () => {
    const profile = await requireProfile(db);
    const rows = await db
      .select({
        a: attempts,
        n: sql<number>`(select count(*)::int from ${attemptQuestions} where ${attemptQuestions.attemptId} = ${attempts.id})`,
      })
      .from(attempts)
      .where(eq(attempts.userId, profile.id))
      .orderBy(desc(attempts.startedAt));
    return { attempts: rows.map((r) => attemptSummaryDto(r.a, r.n)) };
  });

  app.get<{ Params: { id: string } }>("/api/attempts/:id", async (req) => {
    const profile = await requireProfile(db);
    return attemptDetail(db, profile.id, req.params.id);
  });

  /** Autosave one answer. Practice attempts get immediate feedback. */
  app.put<{ Params: { id: string; questionId: string } }>(
    "/api/attempts/:id/answers/:questionId",
    async (req): Promise<AnswerFeedbackDto> => {
      const profile = await requireProfile(db);
      const body = parse(
        z.object({
          selected: z
            .string()
            .regex(/^[A-F]$/)
            .nullable()
            .optional(),
          markedForReview: z.boolean().optional(),
          timeSpentMs: z
            .number()
            .int()
            .min(0)
            .max(24 * 3600_000)
            .optional(),
          confidence: z.enum(CONFIDENCE_LEVELS).nullable().optional(),
        }),
        req.body,
      );
      const a = await loadAttempt(db, profile.id, req.params.id);
      if (await enforceDeadline(db, profile.id, a, DEADLINE_GRACE_MS)) {
        throw new HttpError(409, "time_up", "Time is up. The test was submitted automatically.");
      }
      if (a.status !== "in_progress")
        throw new HttpError(409, "already_submitted", "This attempt is already submitted.");

      const [aq] = await db
        .select({ aq: attemptQuestions, q: questions })
        .from(attemptQuestions)
        .innerJoin(questions, eq(questions.id, attemptQuestions.questionId))
        .where(
          and(
            eq(attemptQuestions.attemptId, a.id),
            eq(attemptQuestions.questionId, req.params.questionId),
          ),
        );
      if (!aq) throw notFound("Question in this attempt");
      if (body.selected && !aq.q.options.some((o) => o.key === body.selected)) {
        throw new HttpError(
          400,
          "invalid_option",
          `Option ${body.selected} does not exist for this question.`,
        );
      }

      const [existing] = await db
        .select()
        .from(answers)
        .where(and(eq(answers.attemptId, a.id), eq(answers.questionId, aq.q.id)));
      if (
        a.kind === "practice" &&
        existing?.selected &&
        body.selected !== undefined &&
        body.selected !== existing.selected
      ) {
        throw new HttpError(
          409,
          "answer_locked",
          "Practice answers are locked once the solution is shown.",
        );
      }

      const values = {
        selected: body.selected !== undefined ? body.selected : (existing?.selected ?? null),
        markedForReview: body.markedForReview ?? existing?.markedForReview ?? false,
        timeSpentMs: body.timeSpentMs ?? existing?.timeSpentMs ?? 0,
        confidence:
          body.confidence !== undefined ? body.confidence : (existing?.confidence ?? null),
        updatedAt: new Date(),
      };
      await db
        .insert(answers)
        .values({ attemptId: a.id, questionId: aq.q.id, userId: profile.id, ...values })
        .onConflictDoUpdate({ target: [answers.attemptId, answers.questionId], set: values });

      if (a.kind === "practice" && values.selected) {
        return {
          saved: true,
          feedback: {
            correct: values.selected === aq.aq.answerKey,
            answerKey: aq.aq.answerKey,
            explanation: aq.q.explanation,
          },
        };
      }
      return { saved: true };
    },
  );

  app.post<{ Params: { id: string } }>("/api/attempts/:id/submit", async (req) => {
    const profile = await requireProfile(db);
    const a = await loadAttempt(db, profile.id, req.params.id);
    if (a.status !== "submitted") await submitAttempt(db, profile.id, a.id);
    return attemptDetail(db, profile.id, a.id);
  });
}
