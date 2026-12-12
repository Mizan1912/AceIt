/**
 * Progress: accuracy and syllabus coverage per subject and chapter, how they
 * moved week by week, and mock scores over time. Only tests taken in the app count.
 */
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { requireProfile } from "../lib/user";
import { pickSyllabus } from "./exams";

const TZ = "Asia/Kolkata";

export interface ProgressChapter {
  id: string;
  name: string;
  topics: number;
  topicsStarted: number;
  topicsMastered: number;
  bank: number;
  seen: number;
  attempted: number;
  correct: number;
}

export interface ProgressDto {
  subjects: (Omit<ProgressChapter, "id" | "name"> & {
    id: string;
    name: string;
    chapters: ProgressChapter[];
  })[];
  /** The last 8 weeks, oldest first; weekStart is a Monday (YYYY-MM-DD). */
  weeks: { weekStart: string; attempted: number; correct: number }[];
  /** Weekly accuracy per subject, same weeks as above. */
  subjectWeeks: { subjectId: string; weekStart: string; attempted: number; correct: number }[];
  /** Topics with at least 3 answers and under 60% right, weakest first. */
  weakTopics: {
    id: string;
    name: string;
    subject: string;
    attempted: number;
    correct: number;
  }[];
  mocks: {
    id: string;
    title: string;
    submittedAt: string;
    score: number;
    maxScore: number;
    accuracy: number | null;
  }[];
}

type Row = Record<string, unknown>;
async function rows<T = Row>(db: Db, q: ReturnType<typeof sql>): Promise<T[]> {
  const r = (await db.execute(q)) as unknown as { rows?: T[] } | T[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

export function progressRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/progress", async (): Promise<ProgressDto> => {
    const p = await requireProfile(db);
    const version = await pickSyllabus(db, p.examId);
    if (!version) return { subjects: [], weeks: [], subjectWeeks: [], weakTopics: [], mocks: [] };

    // One row per chapter with counts; answers count the latest submitted ones per question.
    const chapterRows = await rows<{
      subject_id: string;
      subject: string;
      id: string;
      name: string;
      topics: number;
      topics_started: number;
      topics_mastered: number;
      bank: number;
      seen: number;
      attempted: number;
      correct: number;
    }>(
      db,
      sql`with ent as (
            select e.topic_id, e.subject_order, e.chapter_order, c.id as chapter_id, c.name as chapter,
              s.id as subject_id, s.name as subject
            from syllabus_entries e
            join topics t on t.id = e.topic_id
            join chapters c on c.id = t.chapter_id
            join subjects s on s.id = c.subject_id
            where e.syllabus_version_id = ${version.id}
          ),
          ans as (
            select q.topic_id, a.question_id, a.selected, aq.answer_key
            from answer_attempts a
            join test_attempts ta on ta.id = a.attempt_id
            join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
            join questions q on q.id = a.question_id
            where a.user_id = ${p.id} and a.selected is not null
          )
          select ent.subject_id, ent.subject, ent.chapter_id as id, ent.chapter as name,
            count(distinct ent.topic_id)::int as topics,
            count(distinct ent.topic_id) filter (where tp.status is not null and tp.status <> 'not_started')::int as topics_started,
            count(distinct ent.topic_id) filter (where tp.status = 'mastered')::int as topics_mastered,
            (select count(*)::int from questions q where q.active and q.topic_id in
               (select topic_id from ent e2 where e2.chapter_id = ent.chapter_id)
               and q.verification_status in ('unverified', 'pending_review', 'verified')) as bank,
            (select count(distinct question_id)::int from ans where ans.topic_id in
               (select topic_id from ent e2 where e2.chapter_id = ent.chapter_id)) as seen,
            (select count(*)::int from ans where ans.topic_id in
               (select topic_id from ent e2 where e2.chapter_id = ent.chapter_id)) as attempted,
            (select count(*)::int from ans where ans.selected = ans.answer_key and ans.topic_id in
               (select topic_id from ent e2 where e2.chapter_id = ent.chapter_id)) as correct
          from ent
          left join topic_progress tp on tp.topic_id = ent.topic_id and tp.user_id = ${p.id}
          group by ent.subject_id, ent.subject, ent.chapter_id, ent.chapter, ent.subject_order, ent.chapter_order
          order by min(ent.subject_order), min(ent.chapter_order)`,
    );

    const subjects: ProgressDto["subjects"] = [];
    for (const r of chapterRows) {
      let s = subjects.find((x) => x.id === r.subject_id);
      if (!s) {
        s = {
          id: r.subject_id,
          name: r.subject.replace(/\s*\(.*\)\s*$/, ""),
          topics: 0,
          topicsStarted: 0,
          topicsMastered: 0,
          bank: 0,
          seen: 0,
          attempted: 0,
          correct: 0,
          chapters: [],
        };
        subjects.push(s);
      }
      const ch: ProgressChapter = {
        id: r.id,
        name: r.name,
        topics: r.topics,
        topicsStarted: r.topics_started,
        topicsMastered: r.topics_mastered,
        bank: r.bank,
        seen: r.seen,
        attempted: r.attempted,
        correct: r.correct,
      };
      s.chapters.push(ch);
      for (const k of [
        "topics",
        "topicsStarted",
        "topicsMastered",
        "bank",
        "seen",
        "attempted",
        "correct",
      ] as const)
        s[k] += ch[k];
    }

    const weekly = await rows<{
      subject_id: string;
      week: string;
      attempted: number;
      correct: number;
    }>(
      db,
      sql`select c.subject_id,
            to_char(date_trunc('week', a.updated_at at time zone ${TZ}), 'YYYY-MM-DD') as week,
            count(*)::int as attempted,
            count(*) filter (where a.selected = aq.answer_key)::int as correct
          from answer_attempts a
          join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
          join questions q on q.id = a.question_id
          join topics t on t.id = q.topic_id
          join chapters c on c.id = t.chapter_id
          where a.user_id = ${p.id} and a.selected is not null
            and a.updated_at > now() - interval '8 weeks'
          group by 1, 2`,
    );
    // Monday-start weeks, the last 8, oldest first.
    const monday = (d: Date) => {
      const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
      return x;
    };
    const today = new Date(new Date().toLocaleDateString("en-CA", { timeZone: TZ }));
    const weekStarts = Array.from({ length: 8 }, (_, i) => {
      const d = monday(today);
      d.setUTCDate(d.getUTCDate() - 7 * (7 - i));
      return d.toISOString().slice(0, 10);
    });
    const weeks = weekStarts.map((w) => {
      const rs = weekly.filter((r) => r.week === w);
      return {
        weekStart: w,
        attempted: rs.reduce((n, r) => n + r.attempted, 0),
        correct: rs.reduce((n, r) => n + r.correct, 0),
      };
    });

    const mocks = await rows<{
      id: string;
      title: string;
      submitted_at: string;
      result: { score: number; maxScore: number; accuracy: number | null } | null;
    }>(
      db,
      sql`select id, title, submitted_at::text, result from test_attempts
          where user_id = ${p.id} and kind = 'mock' and status = 'submitted' and result is not null
          order by submitted_at`,
    );

    const weakTopics = await rows<{
      id: string;
      name: string;
      subject: string;
      attempted: number;
      correct: number;
    }>(
      db,
      sql`select t.id, t.name, regexp_replace(s.name, ' [(].*$', '') as subject,
            count(*)::int as attempted,
            count(*) filter (where a.selected = aq.answer_key)::int as correct
          from answer_attempts a
          join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
          join questions q on q.id = a.question_id
          join topics t on t.id = q.topic_id
          join chapters c on c.id = t.chapter_id
          join subjects s on s.id = c.subject_id
          where a.user_id = ${p.id} and a.selected is not null
          group by t.id, t.name, s.name
          having count(*) >= 3 and count(*) filter (where a.selected = aq.answer_key)::float / count(*) < 0.6
          order by count(*) filter (where a.selected = aq.answer_key)::float / count(*), count(*) desc
          limit 10`,
    );

    return {
      subjects,
      weeks,
      weakTopics,
      subjectWeeks: weekly
        .filter((r) => weekStarts.includes(r.week))
        .map((r) => ({
          subjectId: r.subject_id,
          weekStart: r.week,
          attempted: r.attempted,
          correct: r.correct,
        })),
      mocks: mocks.map((m) => ({
        id: m.id,
        title: m.title,
        submittedAt: m.submitted_at,
        score: m.result!.score,
        maxScore: m.result!.maxScore,
        accuracy: m.result!.accuracy,
      })),
    };
  });
}
