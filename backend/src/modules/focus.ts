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
        completed: z.boolean().optional(),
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
        completed: b.completed ?? true,
      })
      .returning({ id: focusSessions.id });
    // Session summary (FOC-04): what you answered during the block. Time alone proves nothing (FOC-07).
    const [s] = (await db.execute(sql`
      select count(*) filter (where a.selected is not null)::int as answered,
        count(*) filter (where a.selected = aq.answer_key)::int as correct
      from answer_attempts a
      join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
      where a.user_id = ${p.id} and a.updated_at >= ${new Date(b.startedAt).toISOString()}::timestamptz`)) as unknown as {
      answered: number;
      correct: number;
    }[];
    return {
      id: row!.id,
      summary: { minutes: b.minutes, answered: s?.answered ?? 0, correct: s?.correct ?? 0 },
    };
  });

  /** Add what you covered to a finished block (FOC-03). */
  app.patch("/api/focus/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const { note } = parse(z.object({ note: z.string().trim().max(500) }).strict(), req.body);
    const [r] = await db
      .update(focusSessions)
      .set({ note: note || null })
      .where(and(eq(focusSessions.id, id), eq(focusSessions.userId, p.id)))
      .returning({ id: focusSessions.id });
    if (!r) throw notFound("Focus block");
    return { ok: true };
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
        note: focusSessions.note,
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
    // Weekly trend (FOC-05, PROG-04): minutes and blocks per week for the last 8 weeks.
    const weekRows = (await db.execute(sql`
      select to_char(date_trunc('week', started_at at time zone 'Asia/Kolkata'), 'YYYY-MM-DD') as week,
        sum(minutes)::int as minutes, count(*)::int as blocks,
        count(*) filter (where completed)::int as completed
      from focus_sessions where user_id = ${p.id}
        and started_at > now() - interval '56 days'
      group by 1 order by 1`)) as unknown as {
      week: string;
      minutes: number;
      blocks: number;
      completed: number;
    }[];
    const weeks: { week: string; minutes: number; blocks: number; completed: number }[] = [];
    const mon = new Date(`${today}T00:00:00Z`);
    mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7));
    for (let i = 7; i >= 0; i--) {
      const w = new Date(mon.getTime() - i * 7 * 86_400_000).toISOString().slice(0, 10);
      weeks.push(
        weekRows.find((r) => r.week === w) ?? { week: w, minutes: 0, blocks: 0, completed: 0 },
      );
    }
    return {
      weeks,
      todayMinutes: days.find((d) => d.date === today)?.minutes ?? 0,
      days,
      totalMinutes: all?.n ?? 0,
      recent: recent.slice(0, 10).map((r) => ({ ...r, startedAt: r.startedAt.toISOString() })),
    };
  });
}
