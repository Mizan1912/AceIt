/**
 * Light gamification (PRD 8.16, 15.3): XP for learning, not for time in the
 * app. Worked out fresh from what the learner actually did, so it cannot be
 * farmed: right answers (at most 60 a day count), finished mocks, mistakes
 * cleared, flashcards recalled and full focus blocks. Opening screens or
 * sitting idle earns nothing (GAME-05). Weekly quests follow the same data.
 */
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { requireProfile } from "../lib/user";

const TZ = "Asia/Kolkata";

export const XP_RULES = {
  correct: { xp: 1, dailyCap: 60, label: "right answer (up to 60 a day)" },
  mock: { xp: 25, label: "full mock finished" },
  cleared: { xp: 5, label: "mistake cleared" },
  recalled: { xp: 1, label: "flashcard recalled" },
  focus: { xp: 5, label: "focus block of 25+ minutes" },
} as const;

/** Level n needs 50·(n-1)² XP: 0, 50, 200, 450, 800, ... */
export function levelOf(xp: number) {
  const level = Math.floor(Math.sqrt(xp / 50)) + 1;
  const floor = 50 * (level - 1) ** 2;
  const next = 50 * level ** 2;
  return { level, xp, floor, next };
}

type Row = Record<string, unknown>;
async function one<T = Row>(db: Db, q: ReturnType<typeof sql>): Promise<T> {
  const r = (await db.execute(q)) as unknown as { rows?: T[] } | T[];
  return (Array.isArray(r) ? r : (r.rows ?? []))[0] as T;
}

export function xpRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/xp", async () => {
    const p = await requireProfile(db);
    const s = await one<{
      correct: number;
      mocks: number;
      cleared: number;
      recalled: number;
      focus: number;
      days_this_week: number;
      reviews_this_week: number;
      mocks_this_week: number;
    }>(
      db,
      sql`
      with daily as (
        select (coalesce(a.updated_at, t.started_at) at time zone ${TZ})::date as d, count(*)::int as n
        from answer_attempts a
        join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
        join test_attempts t on t.id = a.attempt_id
        where a.user_id = ${p.id} and t.status = 'submitted' and a.selected = aq.answer_key
        group by 1
      ), week as (select date_trunc('week', now() at time zone ${TZ}) as start)
      select
        (select coalesce(sum(least(n, ${XP_RULES.correct.dailyCap})), 0)::int from daily) as correct,
        (select count(*)::int from test_attempts where user_id = ${p.id} and kind = 'mock' and status = 'submitted') as mocks,
        (select count(*)::int from student_mistakes where user_id = ${p.id} and status = 'resolved') as cleared,
        (select coalesce(sum(greatest(reviews - lapses, 0)), 0)::int from flashcards where user_id = ${p.id}) as recalled,
        (select count(*)::int from focus_sessions where user_id = ${p.id} and minutes >= 25) as focus,
        (select count(*)::int from daily, week where d >= week.start) as days_this_week,
        (select count(*)::int from student_mistakes, week
           where user_id = ${p.id} and status = 'resolved' and (updated_at at time zone ${TZ}) >= week.start) as reviews_this_week,
        (select count(*)::int from test_attempts, week
           where user_id = ${p.id} and kind = 'mock' and status = 'submitted'
             and (submitted_at at time zone ${TZ}) >= week.start) as mocks_this_week`,
    );
    const breakdown = (Object.keys(XP_RULES) as (keyof typeof XP_RULES)[]).map((k) => {
      const count = {
        correct: s.correct,
        mock: s.mocks,
        cleared: s.cleared,
        recalled: s.recalled,
        focus: s.focus,
      }[k];
      return { kind: k, label: XP_RULES[k].label, count, xp: count * XP_RULES[k].xp };
    });
    const xp = breakdown.reduce((n, b) => n + b.xp, 0);
    return {
      ...levelOf(xp),
      breakdown,
      quests: [
        {
          id: "days",
          title: "Practise on 5 days this week",
          progress: Math.min(s.days_this_week, 5),
          goal: 5,
        },
        {
          id: "clear",
          title: "Clear 5 mistakes this week",
          progress: Math.min(s.reviews_this_week, 5),
          goal: 5,
        },
        {
          id: "mock",
          title: "Finish a full mock this week",
          progress: Math.min(s.mocks_this_week, 1),
          goal: 1,
        },
      ],
    };
  });
}
