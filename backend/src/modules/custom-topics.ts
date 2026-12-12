/**
 * Your own topics (SYL-08): things your coaching notes or a book cover that the
 * official syllabus does not list. They sit under a chapter, marked "Your topic",
 * and never change the official syllabus, Exam intelligence or past-paper counts.
 */
import type { FastifyInstance } from "fastify";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { chapters, customTopics } from "../db/schema";
import { notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";

const idParam = z.object({ id: z.uuid() });

export function customTopicRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/custom-topics", async () => {
    const p = await requireProfile(db);
    const rows = await db
      .select()
      .from(customTopics)
      .where(eq(customTopics.userId, p.id))
      .orderBy(asc(customTopics.createdAt));
    return { topics: rows };
  });

  app.post("/api/custom-topics", async (req) => {
    const p = await requireProfile(db);
    const b = parse(
      z.object({ chapterId: z.string().min(1), name: z.string().trim().min(2).max(120) }).strict(),
      req.body,
    );
    const [ch] = await db
      .select({ id: chapters.id })
      .from(chapters)
      .where(eq(chapters.id, b.chapterId));
    if (!ch) throw notFound("Chapter");
    const [row] = await db
      .insert(customTopics)
      .values({ userId: p.id, chapterId: b.chapterId, name: b.name })
      .returning();
    return row;
  });

  app.patch("/api/custom-topics/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(idParam, req.params);
    const b = parse(
      z
        .object({
          name: z.string().trim().min(2).max(120).optional(),
          notes: z.string().max(5000).optional(),
          done: z.boolean().optional(),
        })
        .strict(),
      req.body,
    );
    const [row] = await db
      .update(customTopics)
      .set(b)
      .where(and(eq(customTopics.id, id), eq(customTopics.userId, p.id)))
      .returning();
    if (!row) throw notFound("Topic");
    return row;
  });

  app.delete("/api/custom-topics/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(idParam, req.params);
    const [row] = await db
      .delete(customTopics)
      .where(and(eq(customTopics.id, id), eq(customTopics.userId, p.id)))
      .returning({ id: customTopics.id });
    if (!row) throw notFound("Topic");
    return { ok: true };
  });
}
