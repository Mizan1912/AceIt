/**
 * Focus timer log. The timer itself runs in the browser; a finished block is
 * saved here so Today and the planner can count real study time.
 */
import type { FastifyInstance } from "fastify";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { focusSessions, topics } from "../db/schema";
import { notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";

const TZ = "Asia/Kolkata";

export function focusRoutes(app: FastifyInstance, db: Db) {
  app.post("/api/focus", async (req) => {
    const p = await requireProfile(db);
    const b = parse(
      z.object({
        minutes: z.number().int().min(1).max(180),
        startedAt: z.iso.datetime(),
        topicId: z.string().min(1).nullish(),
      }),
      req.body,
    );
    if (b.topicId) {
      const [t] = await db.select({ id: topics.id }).from(topics).where(eq(topics.id, b.topicId));
      if (!t) throw notFound("Topic");
    }
    const [row] = await db
      .insert(focusSessions)
      .values({
        userId: p.id,
        minutes: b.minutes,
        startedAt: new Date(b.startedAt),
        topicId: b.topicId ?? null,
      })
      .returning({ id: focusSessions.id });
    return { id: row!.id };
  });

  /** Minutes today and over the last 7 days (Indian dates), plus recent blocks. */
  app.get("/api/focus", async () => {
    const p = await requireProfile(db);
    const since = new Date(Date.now() - 8 * 86_400_000);
    const recent = await db
      .select({
        id: focusSessions.id,
        minutes: focusSessions.minutes,
        startedAt: focusSessions.startedAt,
        topicName: topics.name,
      })
      .from(focusSessions)
      .leftJoin(topics, eq(topics.id, focusSessions.topicId))
      .where(and(eq(focusSessions.userId, p.id), gte(focusSessions.startedAt, since)))
      .orderBy(desc(focusSessions.startedAt));
    const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
    const today = day(new Date());
    const days: { date: string; minutes: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const date = day(new Date(Date.now() - i * 86_400_000));
      days.push({
        date,
        minutes: recent.filter((r) => day(r.startedAt) === date).reduce((n, r) => n + r.minutes, 0),
      });
    }
    const [all] = await db
      .select({ n: sql<number>`coalesce(sum(${focusSessions.minutes}), 0)::int` })
      .from(focusSessions)
      .where(eq(focusSessions.userId, p.id));
    return {
      todayMinutes: days.find((d) => d.date === today)?.minutes ?? 0,
      days,
      totalMinutes: all?.n ?? 0,
      recent: recent.slice(0, 10).map((r) => ({ ...r, startedAt: r.startedAt.toISOString() })),
    };
  });
}
