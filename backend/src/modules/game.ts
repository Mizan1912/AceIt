/**
 * Skill tree, boss tests and achievements (PRD GAME-04, GAME-07, GAME-08).
 *
 * - Skill tree: every syllabus topic as a skill with a level from your real
 *   answers (0 not started, 1 started, 2 practising, 3 mastered), grouped by
 *   subject and chapter, with prerequisites shown as "start X first".
 * - Boss test: a 15-question chapter challenge, past-paper questions first.
 *   It unlocks when you have started most of the chapter; 70% or better beats it.
 * - Achievements: earned only from real study (answers, mocks, cleared
 *   mistakes, focus blocks, bosses), never from opening screens (GAME-05).
 *   Some unlock looks for Mira.
 */
import type { FastifyInstance } from "fastify";
import { and, eq, like, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { attempts, questions } from "../db/schema";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { pickSyllabus } from "./exams";
import { basisAnalytics } from "./exam-summary";
import { loadPrerequisites } from "./insights";

export type SkillLevel = 0 | 1 | 2 | 3;

/** A topic's level from your answers. */
export function levelOf(attempted: number, correct: number, status: string | null): SkillLevel {
  if (status === "mastered" || (attempted >= 8 && correct / attempted >= 0.75)) return 3;
  if (attempted >= 3 && correct / attempted >= 0.6) return 2;
  if (attempted > 0 || status === "learning") return 1;
  return 0;
}

type Row = Record<string, unknown>;
async function rows<T = Row>(db: Db, q: ReturnType<typeof sql>): Promise<T[]> {
  const r = (await db.execute(q)) as unknown as { rows?: T[] } | T[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

export const BOSS_PREFIX = "Boss test: ";
const BOSS_SIZE = 15;
const BOSS_PASS = 0.7;

export async function skillTree(db: Db, userId: string, examId: string) {
  const version = await pickSyllabus(db, examId);
  if (!version)
    return { subjects: [], totals: { topics: 0, mastered: 0, practising: 0, started: 0 } };
  const topicRows = await rows<{
    id: string;
    name: string;
    chapter_id: string;
    chapter: string;
    subject_id: string;
    subject: string;
    status: string | null;
    attempted: number;
    correct: number;
  }>(
    db,
    sql`
    select t.id, t.name, c.id as chapter_id, c.name as chapter, s.id as subject_id,
      regexp_replace(s.name, ' [(].*$', '') as subject, tp.status,
      (select count(*)::int from answer_attempts a join questions q on q.id = a.question_id
         where a.user_id = ${userId} and q.topic_id = t.id and a.selected is not null) as attempted,
      (select count(*)::int from answer_attempts a
         join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
         join questions q on q.id = a.question_id
         where a.user_id = ${userId} and q.topic_id = t.id and a.selected = aq.answer_key) as correct
    from syllabus_entries e
    join topics t on t.id = e.topic_id
    join chapters c on c.id = t.chapter_id
    join subjects s on s.id = c.subject_id
    left join topic_progress tp on tp.topic_id = t.id and tp.user_id = ${userId}
    where e.syllabus_version_id = ${version.id}
    order by e.subject_order, e.chapter_order, e.topic_order`,
  );
  const known = new Set(topicRows.map((t) => t.id));
  const { edges } = loadPrerequisites(examId, known);
  const level = new Map(topicRows.map((t) => [t.id, levelOf(t.attempted, t.correct, t.status)]));
  const name = new Map(topicRows.map((t) => [t.id, t.name]));
  const bosses = await bossResults(db, userId);

  const subjects: {
    id: string;
    name: string;
    mastery: number;
    chapters: {
      id: string;
      name: string;
      mastery: number;
      boss: { unlocked: boolean; beaten: boolean; best: number | null; tries: number };
      topics: {
        id: string;
        name: string;
        level: SkillLevel;
        attempted: number;
        accuracy: number | null;
        needs: string[];
      }[];
    }[];
  }[] = [];
  for (const t of topicRows) {
    let s = subjects.find((x) => x.id === t.subject_id);
    if (!s) subjects.push((s = { id: t.subject_id, name: t.subject, mastery: 0, chapters: [] }));
    let c = s.chapters.find((x) => x.id === t.chapter_id);
    if (!c) {
      const b = bosses.get(t.chapter);
      s.chapters.push(
        (c = {
          id: t.chapter_id,
          name: t.chapter,
          mastery: 0,
          boss: {
            unlocked: false,
            beaten: !!b?.beaten,
            best: b?.best ?? null,
            tries: b?.tries ?? 0,
          },
          topics: [],
        }),
      );
    }
    c.topics.push({
      id: t.id,
      name: t.name,
      level: level.get(t.id)!,
      attempted: t.attempted,
      accuracy: t.attempted ? Math.round((t.correct / t.attempted) * 100) : null,
      needs: (edges.get(t.id) ?? []).filter((p) => level.get(p) === 0).map((p) => name.get(p)!),
    });
  }
  const pct = (ls: number[]) =>
    ls.length ? Math.round((ls.reduce((n, l) => n + l, 0) / (ls.length * 3)) * 100) : 0;
  for (const s of subjects) {
    for (const c of s.chapters) {
      c.mastery = pct(c.topics.map((t) => t.level));
      const started = c.topics.filter((t) => t.level > 0).length;
      c.boss.unlocked = started >= Math.ceil(c.topics.length * 0.6);
    }
    s.mastery = pct(s.chapters.flatMap((c) => c.topics.map((t) => t.level)));
  }
  const all = [...level.values()];
  return {
    subjects,
    totals: {
      topics: all.length,
      mastered: all.filter((l) => l === 3).length,
      practising: all.filter((l) => l === 2).length,
      started: all.filter((l) => l === 1).length,
    },
  };
}

/** Best score and whether each chapter's boss was beaten, by chapter name. */
async function bossResults(db: Db, userId: string) {
  const done = await db
    .select({ title: attempts.title, result: attempts.result })
    .from(attempts)
    .where(
      and(
        eq(attempts.userId, userId),
        eq(attempts.status, "submitted"),
        like(attempts.title, `${BOSS_PREFIX}%`),
      ),
    );
  const out = new Map<string, { best: number; beaten: boolean; tries: number }>();
  for (const a of done) {
    const ch = a.title.slice(BOSS_PREFIX.length);
    const r = a.result;
    const pct = r && r.questionCount ? r.correct / r.questionCount : 0;
    const cur = out.get(ch) ?? { best: 0, beaten: false, tries: 0 };
    out.set(ch, {
      best: Math.max(cur.best, Math.round(pct * 100)),
      beaten: cur.beaten || pct >= BOSS_PASS,
      tries: cur.tries + 1,
    });
  }
  return out;
}

/** The questions of a chapter's boss test: past-paper questions first, then the rest. */
export async function bossQuestions(db: Db, examId: string, chapterId: string) {
  const a = await basisAnalytics(db, examId);
  const pyq = a.topics
    .filter((t) => t.chapterId === chapterId)
    .flatMap((t) => t.questionIds)
    .filter((id) => !id.startsWith("cand-"));
  const active = await db
    .select({ id: questions.id, topicId: questions.topicId })
    .from(questions)
    .where(
      and(
        eq(questions.examId, examId),
        eq(questions.active, true),
        sql`${questions.topicId} in (select id from topics where chapter_id = ${chapterId})`,
      ),
    );
  const activeIds = new Set(active.map((q) => q.id));
  const first = [...new Set(pyq)].filter((id) => activeIds.has(id));
  const rest = active.map((q) => q.id).filter((id) => !first.includes(id));
  // Shuffle each group so a retry is not the same test.
  const shuffle = <T>(xs: T[]) =>
    xs
      .map((x) => [Math.random(), x] as const)
      .sort((p, q) => p[0] - q[0])
      .map((p) => p[1]);
  return [...shuffle(first), ...shuffle(rest)].slice(0, BOSS_SIZE);
}

export interface Achievement {
  id: string;
  title: string;
  detail: string;
  earned: boolean;
  progress: number;
  goal: number;
  /** A look for Mira this unlocks. */
  unlocks?: string;
}

export async function achievements(db: Db, userId: string): Promise<Achievement[]> {
  const [s] = await rows<{
    answers: number;
    correct: number;
    days: number;
    mocks: number;
    cleared: number;
    focus: number;
    pyq: number;
  }>(
    db,
    sql`select
      (select count(*)::int from answer_attempts where user_id = ${userId} and selected is not null) as answers,
      (select count(*)::int from answer_attempts a join attempt_questions aq
         on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
         where a.user_id = ${userId} and a.selected = aq.answer_key) as correct,
      (select count(distinct (a.updated_at at time zone 'Asia/Kolkata')::date)::int from answer_attempts a
         where a.user_id = ${userId} and a.selected is not null) as days,
      (select count(*)::int from test_attempts where user_id = ${userId} and status = 'submitted' and is_full_length) as mocks,
      (select count(*)::int from student_mistakes where user_id = ${userId} and resolved_at is not null) as cleared,
      (select count(*)::int from focus_sessions where user_id = ${userId} and minutes >= 25) as focus,
      (select count(*)::int from answer_attempts a join questions q on q.id = a.question_id
         where a.user_id = ${userId} and a.selected is not null
           and q.provenance_class in ('actual_pyq', 'user_declared_pyq')) as pyq`,
  );
  const bosses = [...(await bossResults(db, userId)).values()].filter((b) => b.beaten).length;
  const v = s ?? { answers: 0, correct: 0, days: 0, mocks: 0, cleared: 0, focus: 0, pyq: 0 };
  const a = (
    id: string,
    title: string,
    detail: string,
    progress: number,
    goal: number,
    unlocks?: string,
  ): Achievement => ({
    id,
    title,
    detail,
    progress: Math.min(progress, goal),
    goal,
    earned: progress >= goal,
    ...(unlocks ? { unlocks } : {}),
  });
  return [
    a("first-answer", "First step", "Answer your first question", v.answers, 1),
    a("hundred", "Century", "Answer 100 questions", v.answers, 100, "sakura"),
    a("five-hundred", "Deck hand", "Answer 500 questions", v.answers, 500, "navy"),
    a("right-250", "Sharp shooter", "Get 250 answers right", v.correct, 250),
    a("pyq-100", "Paper chaser", "Answer 100 past-paper questions", v.pyq, 100, "gold"),
    a("days-7", "Steady", "Practise on 7 different days", v.days, 7),
    a("days-30", "Unstoppable", "Practise on 30 different days", v.days, 30, "night"),
    a("mock-1", "Full sail", "Finish a full mock", v.mocks, 1),
    a("mock-5", "Captain", "Finish 5 full mocks", v.mocks, 5, "captain"),
    a("cleared-10", "Fixer", "Clear 10 mistakes", v.cleared, 10),
    a("focus-10", "Deep focus", "Finish 10 focus blocks of 25 minutes", v.focus, 10),
    a("boss-1", "Boss slayer", "Beat a chapter boss test", bosses, 1),
    a("boss-10", "Chapter master", "Beat 10 boss tests", bosses, 10),
  ];
}

export function gameRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/game/skills", async () => {
    const p = await requireProfile(db);
    return skillTree(db, p.id, p.examId);
  });
  app.get("/api/game/achievements", async () => {
    const p = await requireProfile(db);
    return { achievements: await achievements(db, p.id) };
  });
  /** The question ids and title for a chapter's boss test; the app starts it like any practice. */
  app.post("/api/game/boss/:chapterId", async (req) => {
    const p = await requireProfile(db);
    const { chapterId } = parse(z.object({ chapterId: z.string().min(1) }), req.params);
    const tree = await skillTree(db, p.id, p.examId);
    const ch = tree.subjects.flatMap((s) => s.chapters).find((c) => c.id === chapterId);
    if (!ch) throw notFound("Chapter");
    if (!ch.boss.unlocked)
      throw new HttpError(409, "locked", "Start most of this chapter's topics first.");
    const ids = await bossQuestions(db, p.examId, chapterId);
    if (ids.length < 8)
      throw new HttpError(
        409,
        "too_few",
        "This chapter has too few practice questions for a boss test yet.",
      );
    return { questionIds: ids, title: `${BOSS_PREFIX}${ch.name}` };
  });
}
