/**
 * Topic notes, self-rated confidence (PRD SYL-06, SYL-08) and flashcards for
 * active recall (REV-05, REV-07). Cards follow a Leitner schedule: a card you
 * knew moves up a box and comes back later; one you missed goes back to box 1.
 * Cards drafted from a mistake are filled in for the learner, who edits and
 * saves them; nothing is saved without their say.
 */
import type { FastifyInstance } from "fastify";
import { and, asc, count, desc, eq, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { flashcards, mistakes, questions, topicNotes, topics } from "../db/schema";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";

/** Days until the next review for each Leitner box. */
export const BOX_DAYS = [0, 1, 3, 7, 14, 30] as const;

export function nextReview(box: number, knew: boolean, now: Date): { box: number; dueAt: Date } {
  const next = knew ? Math.min(5, box + 1) : 1;
  return { box: next, dueAt: new Date(now.getTime() + BOX_DAYS[next]! * 86_400_000) };
}

const cardDto = (c: typeof flashcards.$inferSelect) => ({
  id: c.id,
  topicId: c.topicId,
  front: c.front,
  back: c.back,
  origin: c.origin,
  box: c.box,
  dueAt: c.dueAt.toISOString(),
  reviews: c.reviews,
  lapses: c.lapses,
});

async function checkTopic(db: Db, id: string | null | undefined) {
  if (!id) return;
  const [t] = await db.select({ id: topics.id }).from(topics).where(eq(topics.id, id));
  if (!t) throw new HttpError(400, "unknown_topic", "That topic is not in the syllabus.");
}

export function cardRoutes(app: FastifyInstance, db: Db) {
  // ---- Topic notes and confidence ----
  app.get("/api/topics/:id/notes", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const [n] = await db
      .select()
      .from(topicNotes)
      .where(and(eq(topicNotes.userId, p.id), eq(topicNotes.topicId, id)));
    return {
      notes: n?.notes ?? "",
      confidence: n?.confidence ?? null,
      updatedAt: n?.updatedAt.toISOString() ?? null,
    };
  });

  app.put("/api/topics/:id/notes", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const b = parse(
      z.object({
        notes: z.string().max(20_000).optional(),
        confidence: z.number().int().min(1).max(5).nullable().optional(),
      }),
      req.body,
    );
    await checkTopic(db, id);
    const set = {
      ...(b.notes !== undefined ? { notes: b.notes } : {}),
      ...(b.confidence !== undefined ? { confidence: b.confidence } : {}),
      updatedAt: new Date(),
    };
    await db
      .insert(topicNotes)
      .values({ userId: p.id, topicId: id, notes: b.notes ?? "", confidence: b.confidence ?? null })
      .onConflictDoUpdate({ target: [topicNotes.userId, topicNotes.topicId], set });
    return { ok: true };
  });

  // ---- Flashcards ----
  app.get("/api/cards", async (req) => {
    const p = await requireProfile(db);
    const { topicId } = parse(z.object({ topicId: z.string().min(1).optional() }), req.query);
    const mine = and(
      eq(flashcards.userId, p.id),
      topicId ? eq(flashcards.topicId, topicId) : undefined,
    );
    const [all, due] = await Promise.all([
      db.select().from(flashcards).where(mine).orderBy(desc(flashcards.createdAt)),
      db
        .select()
        .from(flashcards)
        .where(and(mine, lte(flashcards.dueAt, new Date())))
        .orderBy(asc(flashcards.dueAt))
        .limit(50),
    ]);
    return { cards: all.map(cardDto), due: due.map(cardDto) };
  });

  /** A draft card from a mistake, for the learner to edit and save. Not stored. */
  app.get("/api/cards/draft", async (req) => {
    const p = await requireProfile(db);
    const { mistakeId } = parse(z.object({ mistakeId: z.uuid() }), req.query);
    const [m] = await db
      .select({
        topicId: mistakes.topicId,
        note: mistakes.note,
        answer: mistakes.correctAnswer,
        questionId: mistakes.questionId,
        stem: questions.stem,
        options: questions.options,
      })
      .from(mistakes)
      .innerJoin(questions, eq(questions.id, mistakes.questionId))
      .where(and(eq(mistakes.id, mistakeId), eq(mistakes.userId, p.id)));
    if (!m) throw notFound("Mistake");
    const right = m.options.find((o) => o.key === m.answer);
    return {
      topicId: m.topicId,
      questionId: m.questionId,
      front: m.stem,
      back: `${right ? `${right.key}. ${right.text}` : m.answer}${m.note ? `\n\n${m.note}` : ""}`,
    };
  });

  app.post("/api/cards", async (req) => {
    const p = await requireProfile(db);
    const b = parse(
      z.object({
        front: z.string().trim().min(1).max(2000),
        back: z.string().trim().min(1).max(4000),
        topicId: z.string().min(1).nullish(),
        questionId: z.string().min(1).nullish(),
      }),
      req.body,
    );
    await checkTopic(db, b.topicId);
    const [row] = await db
      .insert(flashcards)
      .values({
        userId: p.id,
        front: b.front,
        back: b.back,
        topicId: b.topicId ?? null,
        questionId: b.questionId ?? null,
        origin: b.questionId ? "mistake" : "mine",
      })
      .returning();
    return { card: cardDto(row!) };
  });

  app.patch("/api/cards/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const b = parse(
      z.object({
        front: z.string().trim().min(1).max(2000).optional(),
        back: z.string().trim().min(1).max(4000).optional(),
      }),
      req.body,
    );
    const [row] = await db
      .update(flashcards)
      .set(b)
      .where(and(eq(flashcards.id, id), eq(flashcards.userId, p.id)))
      .returning();
    if (!row) throw notFound("Card");
    return { card: cardDto(row) };
  });

  /** Record one recall: knew it or not. */
  app.post("/api/cards/:id/review", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const { knew } = parse(z.object({ knew: z.boolean() }), req.body);
    const [c] = await db
      .select()
      .from(flashcards)
      .where(and(eq(flashcards.id, id), eq(flashcards.userId, p.id)));
    if (!c) throw notFound("Card");
    const n = nextReview(c.box, knew, new Date());
    const [row] = await db
      .update(flashcards)
      .set({
        box: n.box,
        dueAt: n.dueAt,
        reviews: sql`${flashcards.reviews} + 1`,
        lapses: knew ? c.lapses : sql`${flashcards.lapses} + 1`,
      })
      .where(eq(flashcards.id, id))
      .returning();
    return { card: cardDto(row!) };
  });

  app.delete("/api/cards/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    await db.delete(flashcards).where(and(eq(flashcards.id, id), eq(flashcards.userId, p.id)));
    return { ok: true };
  });

  app.get("/api/cards/summary", async () => {
    const p = await requireProfile(db);
    const [r] = await db
      .select({
        total: count(),
        due: sql<number>`count(*) filter (where ${flashcards.dueAt} <= now())::int`,
      })
      .from(flashcards)
      .where(eq(flashcards.userId, p.id));
    return { total: r?.total ?? 0, due: r?.due ?? 0 };
  });
}
