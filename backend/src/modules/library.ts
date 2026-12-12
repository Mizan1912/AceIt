/**
 * Library of saved links (PRD 8.15 TEL-01, TEL-09, LIB-04): paste a URL with a
 * title, notes, tags and syllabus topics. A Telegram post link is accepted and
 * marked as Telegram; StudyOS never opens or reads Telegram itself.
 */
import type { FastifyInstance } from "fastify";
import { and, arrayContains, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { savedLinks, topics } from "../db/schema";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";

/** "Telegram" for t.me links, else the site name without www. */
export function sourceOf(url: string): string {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  if (host === "t.me" || host === "telegram.me" || host.endsWith(".t.me")) return "Telegram";
  if (host === "youtu.be" || host.endsWith("youtube.com")) return "YouTube";
  return host;
}

const url = z
  .string()
  .trim()
  .url()
  .max(2000)
  .refine((u) => /^https?:\/\//i.test(u), "Use a web link (http or https).");
const fields = z.object({
  url,
  title: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(4000).nullish(),
  topicIds: z.array(z.string().min(1)).max(20).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

async function checkTopics(db: Db, ids: string[] | undefined) {
  if (!ids?.length) return;
  const found = await db.select({ id: topics.id }).from(topics).where(inArray(topics.id, ids));
  if (found.length !== new Set(ids).size)
    throw new HttpError(400, "unknown_topic", "One of the topics is not in the syllabus.");
}

const dto = (r: typeof savedLinks.$inferSelect) => ({
  id: r.id,
  url: r.url,
  title: r.title,
  source: r.source,
  notes: r.notes,
  topicIds: r.topicIds,
  tags: r.tags,
  createdAt: r.createdAt.toISOString(),
});

export function libraryRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/links", async (req) => {
    const p = await requireProfile(db);
    const { topicId } = parse(z.object({ topicId: z.string().min(1).optional() }), req.query);
    const rows = await db
      .select()
      .from(savedLinks)
      .where(
        and(
          eq(savedLinks.userId, p.id),
          topicId ? arrayContains(savedLinks.topicIds, [topicId]) : undefined,
        ),
      )
      .orderBy(desc(savedLinks.createdAt));
    return { links: rows.map(dto) };
  });

  app.post("/api/links", async (req) => {
    const p = await requireProfile(db);
    const b = parse(fields, req.body);
    await checkTopics(db, b.topicIds);
    const source = sourceOf(b.url);
    const [dup] = await db
      .select({ id: savedLinks.id })
      .from(savedLinks)
      .where(and(eq(savedLinks.userId, p.id), eq(savedLinks.url, b.url)));
    if (dup) throw new HttpError(409, "already_saved", "This link is already in your library.");
    const [row] = await db
      .insert(savedLinks)
      .values({
        userId: p.id,
        url: b.url,
        title: b.title || (source === "Telegram" ? "Telegram post" : b.url),
        source,
        notes: b.notes ?? null,
        topicIds: [...new Set(b.topicIds ?? [])],
        tags: [...new Set((b.tags ?? []).map((t) => t.toLowerCase()))],
      })
      .returning();
    return { link: dto(row!) };
  });

  app.patch("/api/links/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const b = parse(fields.partial().omit({ url: true }), req.body);
    await checkTopics(db, b.topicIds);
    const [row] = await db
      .update(savedLinks)
      .set({
        ...(b.title ? { title: b.title } : {}),
        ...(b.notes !== undefined ? { notes: b.notes } : {}),
        ...(b.topicIds ? { topicIds: [...new Set(b.topicIds)] } : {}),
        ...(b.tags ? { tags: [...new Set(b.tags.map((t) => t.toLowerCase()))] } : {}),
      })
      .where(and(eq(savedLinks.id, id), eq(savedLinks.userId, p.id)))
      .returning();
    if (!row) throw notFound("Link");
    return { link: dto(row) };
  });

  app.delete("/api/links/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    await db.delete(savedLinks).where(and(eq(savedLinks.id, id), eq(savedLinks.userId, p.id)));
    return { ok: true };
  });
}
