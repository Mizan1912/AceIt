/**
 * Study planner: every syllabus topic placed in a week between now and exam
 * day, the last weeks kept for revision and mock tests. Worked out fresh from
 * progress each time, so finishing a topic early moves the rest forward and
 * falling behind spreads what is left over the weeks remaining. Plain rules.
 */
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { requireProfile } from "../lib/user";
import { pickSyllabus } from "./exams";

const TZ = "Asia/Kolkata";

export type PlanTopicState = "done" | "weak" | "started" | "new";
export interface PlanTopic {
  id: string;
  name: string;
  subject: string;
  state: PlanTopicState;
  attempted: number;
  accuracy: number | null;
}
export interface PlanWeek {
  start: string; // Monday, YYYY-MM-DD
  kind: "learn" | "revise";
  current: boolean;
  topics: PlanTopic[];
}

/** Right enough, often enough, to stop scheduling a topic. */
export const stateOf = (
  attempted: number,
  correct: number,
  status: string | null,
): PlanTopicState => {
  if (status === "mastered") return "done";
  if (attempted >= 8 && correct / attempted >= 0.75) return "done";
  if (attempted >= 3 && correct / attempted < 0.6) return "weak";
  return attempted > 0 || status === "learning" ? "started" : "new";
};

const mondayOf = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
};
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Place topics in weeks. Weak topics first, then started, then new; subjects
 * take turns in proportion to their weight (questions in the paper), so every
 * week mixes subjects the way the exam does.
 */
export function planWeeks(
  topics: PlanTopic[],
  weights: Record<string, number>,
  today: string,
  examDate: string,
): PlanWeek[] {
  const first = mondayOf(today);
  const last = mondayOf(examDate);
  const count = Math.max(
    1,
    Math.round((Date.parse(last) - Date.parse(first)) / (7 * 86_400_000)) + 1,
  );
  const revise = count >= 8 ? 2 : count >= 3 ? 1 : 0;
  const learnWeeks = count - revise;

  const rank: Record<PlanTopicState, number> = { weak: 0, started: 1, new: 2, done: 3 };
  const queues = new Map<string, PlanTopic[]>();
  for (const t of topics.filter((t) => t.state !== "done"))
    queues.set(t.subject, [...(queues.get(t.subject) ?? []), t]);
  for (const q of queues.values()) q.sort((a, b) => rank[a.state] - rank[b.state]);

  // Weighted round robin: the subject furthest behind its share goes next.
  const order: PlanTopic[] = [];
  const taken = new Map<string, number>();
  const w = (s: string) => Math.max(weights[s] ?? 1, 0.1);
  for (;;) {
    let best: string | null = null;
    for (const [s, q] of queues)
      if (
        q.length &&
        (best === null || (taken.get(s) ?? 0) / w(s) < (taken.get(best) ?? 0) / w(best))
      )
        best = s;
    if (best === null) break;
    order.push(queues.get(best)!.shift()!);
    taken.set(best, (taken.get(best) ?? 0) + 1);
  }

  const perWeek = Math.ceil(order.length / learnWeeks);
  return Array.from({ length: count }, (_, i) => ({
    start: addDays(first, i * 7),
    kind: i < learnWeeks ? ("learn" as const) : ("revise" as const),
    current: i === 0,
    topics: i < learnWeeks ? order.slice(i * perWeek, (i + 1) * perWeek) : [],
  }));
}

export function plannerRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/planner", async () => {
    const p = await requireProfile(db);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: TZ });
    const examDate = p.examDate ?? (p.targetYear ? `${p.targetYear}-06-01` : null);
    const version = await pickSyllabus(db, p.examId);
    if (!version || !examDate || examDate < today)
      return { examDate, examDateEstimated: !p.examDate, weeks: [], done: 0, total: 0, perWeek: 0 };

    const r = (await db.execute(sql`
      select t.id, t.name, s.id as subject_id, regexp_replace(s.name, ' [(].*$', '') as subject, tp.status,
        (select count(*)::int from answer_attempts a join questions q on q.id = a.question_id
           where a.user_id = ${p.id} and q.topic_id = t.id and a.selected is not null) as attempted,
        (select count(*)::int from answer_attempts a
           join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
           join questions q on q.id = a.question_id
           where a.user_id = ${p.id} and q.topic_id = t.id and a.selected = aq.answer_key) as correct
      from syllabus_entries e
      join topics t on t.id = e.topic_id
      join chapters c on c.id = t.chapter_id
      join subjects s on s.id = c.subject_id
      left join topic_progress tp on tp.topic_id = t.id and tp.user_id = ${p.id}
      where e.syllabus_version_id = ${version.id}
      order by e.subject_order, e.chapter_order, e.topic_order`)) as unknown as
      { rows: Row[] } | Row[];
    type Row = {
      id: string;
      name: string;
      subject_id: string;
      subject: string;
      status: string | null;
      attempted: number;
      correct: number;
    };
    const rows = Array.isArray(r) ? r : r.rows;

    // Subject weight = questions in the latest announced paper pattern.
    const w = (await db.execute(sql`
      select s->>'subjectId' as subject_id, sum((s->>'questionCount')::int)::int as n
      from exam_pattern_versions pv, jsonb_array_elements(pv.sections) s
      where pv.exam_id = ${p.examId} and pv.status = 'announced'
        and pv.year = (select max(year) from exam_pattern_versions
                       where exam_id = ${p.examId} and status = 'announced')
      group by 1`)) as unknown as
      { rows: { subject_id: string; n: number }[] } | { subject_id: string; n: number }[];
    const wRows = Array.isArray(w) ? w : w.rows;
    const weights: Record<string, number> = {};
    for (const x of wRows) {
      const name = rows.find((t) => t.subject_id === x.subject_id)?.subject;
      if (name) weights[name] = x.n;
    }

    const topics: PlanTopic[] = rows.map((t) => ({
      id: t.id,
      name: t.name,
      subject: t.subject,
      state: stateOf(t.attempted, t.correct, t.status),
      attempted: t.attempted,
      accuracy: t.attempted ? Math.round((t.correct / t.attempted) * 100) : null,
    }));
    const weeks = planWeeks(topics, weights, today, examDate);
    return {
      examDate,
      examDateEstimated: !p.examDate,
      weeks,
      done: topics.filter((t) => t.state === "done").length,
      total: topics.length,
      perWeek: weeks[0]?.topics.length ?? 0,
    };
  });
}
