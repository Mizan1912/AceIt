/**
 * Checking the AI-written practice questions (PRD AI-12). They stay labelled
 * "AI generated" and never count in exam statistics. You read each one and
 * say "answer is right", pick the right answer, or take it out of practice.
 * Every decision is recorded with the date.
 */
import type { FastifyInstance } from "fastify";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { questionVerifications, questions, topics } from "../db/schema";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";

export async function aiQuestionList(db: Db, examId: string) {
  const rows = await db
    .select({
      id: questions.id,
      stem: questions.stem,
      options: questions.options,
      answerKey: questions.answerKey,
      explanation: questions.explanation,
      status: questions.verificationStatus,
      active: questions.active,
      topic: topics.name,
    })
    .from(questions)
    .leftJoin(topics, eq(topics.id, questions.topicId))
    .where(and(eq(questions.examId, examId), eq(questions.provenanceClass, "ai_generated")))
    .orderBy(asc(topics.name), asc(questions.id));
  return {
    questions: rows,
    waiting: rows.filter((r) => r.active && r.status === "pending_review").length,
    checked: rows.filter((r) => r.status === "verified").length,
    removed: rows.filter((r) => !r.active).length,
  };
}

export async function reviewAiQuestion(
  db: Db,
  id: string,
  b: { action: "right" | "answer" | "remove"; key?: string },
) {
  const [q] = await db.select().from(questions).where(eq(questions.id, id));
  if (!q) throw notFound("Question");
  if (q.provenanceClass !== "ai_generated")
    throw new HttpError(400, "not_ai", "Only AI-written questions are checked here.");
  if (b.action === "answer" && !q.options.some((o) => o.key === b.key))
    throw new HttpError(400, "bad_answer", "That is not one of the options.");
  const toStatus = b.action === "remove" ? "disputed" : "verified";
  await db
    .update(questions)
    .set({
      verificationStatus: toStatus,
      active: b.action !== "remove",
      ...(b.action === "answer" ? { answerKey: b.key! } : {}),
    })
    .where(eq(questions.id, id));
  await db.insert(questionVerifications).values({
    questionId: id,
    method: "manual_check",
    note:
      b.action === "right"
        ? "You checked the AI's answer: right"
        : b.action === "answer"
          ? `You corrected the answer from ${q.answerKey} to ${b.key}`
          : "You took it out of practice (wrong or unclear)",
    fromClass: q.provenanceClass,
    toClass: q.provenanceClass,
    fromStatus: q.verificationStatus,
    toStatus,
  });
  return { status: toStatus };
}

export function aiReviewRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/ai-questions", async () => {
    const p = await requireProfile(db);
    return aiQuestionList(db, p.examId);
  });
  app.post("/api/ai-questions/:id", async (req) => {
    await requireProfile(db);
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const b = parse(
      z
        .object({
          action: z.enum(["right", "answer", "remove"]),
          key: z.string().max(2).optional(),
        })
        .strict(),
      req.body,
    );
    return reviewAiQuestion(db, id, b);
  });
}
