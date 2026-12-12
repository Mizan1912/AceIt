/**
 * Topic insights (PRD 8.6 ANA-01..08 and the 10.5 priority heuristic).
 *
 * Past-paper frequency counts only verified actual PYQs (ANA-07); other
 * questions are shown as separate counts by where they came from. Frequency
 * is descriptive, never a forecast (ANA-04), and is left out of the priority
 * score when there is too little of it (10.5). Every score shows its parts.
 */
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { requireProfile } from "../lib/user";
import { pickSyllabus } from "./exams";

/** PRD 10.5 weights. D (difficulty/strategic importance) has no data source yet. */
export const PRIORITY_WEIGHTS = { F: 0.3, W: 0.25, D: 0.2, M: 0.15, R: 0.1 } as const;
type Part = keyof typeof PRIORITY_WEIGHTS;

export type Sufficiency = "none" | "low" | "ok";
/** Fewer than 30 verified past-year questions, or under 2 years, is too little to compare topics. */
export const sufficiencyOf = (n: number, years: number): Sufficiency =>
  n === 0 ? "none" : n < 30 || years < 2 ? "low" : "ok";

export interface PriorityInput {
  /** Verified PYQs on the topic and the most on any topic. */
  pyq: number;
  maxPyq: number;
  sufficiency: Sufficiency;
  /** Paper questions per topic in this topic's subject, and the highest such value. */
  weight: number | null;
  maxWeight: number;
  attempted: number;
  correct: number;
  state: "new" | "started" | "done";
}

/** Score 0-100 from the parts that have data; missing parts are left out and the rest re-weighted. */
export function priorityOf(i: PriorityInput): {
  score: number;
  parts: { part: Part; value: number; label: string }[];
  missing: Part[];
} {
  const parts: { part: Part; value: number; label: string }[] = [];
  const missing: Part[] = ["D"];
  if (i.sufficiency === "ok" && i.maxPyq > 0)
    parts.push({
      part: "F",
      value: i.pyq / i.maxPyq,
      label: `${i.pyq} verified past-paper question${i.pyq === 1 ? "" : "s"}`,
    });
  else missing.push("F");
  if (i.weight !== null && i.maxWeight > 0)
    parts.push({
      part: "W",
      value: i.weight / i.maxWeight,
      label: `subject has ${i.weight.toFixed(1)} paper questions per topic`,
    });
  else missing.push("W");
  if (i.attempted >= 3) {
    const acc = i.correct / i.attempted;
    parts.push({ part: "M", value: 1 - acc, label: `you get ${Math.round(acc * 100)}% right` });
  } else missing.push("M");
  parts.push({
    part: "R",
    value: i.state === "new" ? 1 : i.state === "started" ? 0.6 : 0,
    label: i.state === "new" ? "not started" : i.state === "started" ? "started" : "done",
  });
  const total = parts.reduce((n, p) => n + PRIORITY_WEIGHTS[p.part], 0);
  const score = parts.reduce((n, p) => n + PRIORITY_WEIGHTS[p.part] * p.value, 0) / total;
  return { score: Math.round(score * 100), parts, missing };
}

type Row = Record<string, unknown>;
async function rows<T = Row>(db: Db, q: ReturnType<typeof sql>): Promise<T[]> {
  const r = (await db.execute(q)) as unknown as { rows?: T[] } | T[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

export function insightRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/insights", async () => {
    const p = await requireProfile(db);
    const version = await pickSyllabus(db, p.examId);
    if (!version) return { topics: [], pyq: { total: 0, years: [], sufficiency: "none" } };

    const topicRows = await rows<{
      id: string;
      name: string;
      subject_id: string;
      subject: string;
      status: string | null;
      pyq: number;
      pyq_years: number[] | null;
      third_party: number;
      official_sample: number;
      ai: number;
      user_created: number;
      attempted: number;
      correct: number;
    }>(
      db,
      sql`
      select t.id, t.name, s.id as subject_id, regexp_replace(s.name, ' [(].*$', '') as subject, tp.status,
        count(q.id) filter (where q.provenance_class = 'actual_pyq' and q.verification_status = 'verified')::int as pyq,
        array_remove(array_agg(distinct q.year) filter (where q.provenance_class = 'actual_pyq' and q.verification_status = 'verified'), null) as pyq_years,
        count(q.id) filter (where q.provenance_class = 'third_party_practice')::int as third_party,
        count(q.id) filter (where q.provenance_class = 'official_sample')::int as official_sample,
        count(q.id) filter (where q.provenance_class = 'ai_generated')::int as ai,
        count(q.id) filter (where q.provenance_class = 'user_created')::int as user_created,
        (select count(*)::int from answer_attempts a join questions q2 on q2.id = a.question_id
           where a.user_id = ${p.id} and q2.topic_id = t.id and a.selected is not null) as attempted,
        (select count(*)::int from answer_attempts a
           join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
           join questions q2 on q2.id = a.question_id
           where a.user_id = ${p.id} and q2.topic_id = t.id and a.selected = aq.answer_key) as correct
      from syllabus_entries e
      join topics t on t.id = e.topic_id
      join chapters c on c.id = t.chapter_id
      join subjects s on s.id = c.subject_id
      left join topic_progress tp on tp.topic_id = t.id and tp.user_id = ${p.id}
      left join questions q on q.topic_id = t.id and q.active and q.exam_id = ${p.examId}
      where e.syllabus_version_id = ${version.id}
      group by t.id, t.name, s.id, s.name, tp.status, e.subject_order, e.chapter_order, e.topic_order
      order by e.subject_order, e.chapter_order, e.topic_order`,
    );

    // Paper questions per subject (latest announced pattern) spread over its topics.
    const weights = await rows<{ subject_id: string; n: number }>(
      db,
      sql`select s->>'subjectId' as subject_id, sum((s->>'questionCount')::int)::int as n
          from exam_pattern_versions pv, jsonb_array_elements(pv.sections) s
          where pv.exam_id = ${p.examId} and pv.status = 'announced'
            and pv.year = (select max(year) from exam_pattern_versions
                           where exam_id = ${p.examId} and status = 'announced')
          group by 1`,
    );
    const topicsPerSubject = new Map<string, number>();
    for (const t of topicRows)
      topicsPerSubject.set(t.subject_id, (topicsPerSubject.get(t.subject_id) ?? 0) + 1);
    const perTopic = new Map(
      weights.map((w) => [
        w.subject_id,
        w.n / Math.max(1, topicsPerSubject.get(w.subject_id) ?? 1),
      ]),
    );
    const maxWeight = Math.max(0, ...perTopic.values());

    const total = topicRows.reduce((n, t) => n + t.pyq, 0);
    const years = [...new Set(topicRows.flatMap((t) => t.pyq_years ?? []))].sort();
    const sufficiency = sufficiencyOf(total, years.length);
    const maxPyq = Math.max(0, ...topicRows.map((t) => t.pyq));

    const topics = topicRows.map((t) => {
      const state: PriorityInput["state"] =
        t.status === "mastered" || (t.attempted >= 8 && t.correct / t.attempted >= 0.75)
          ? "done"
          : t.attempted > 0 || t.status === "learning"
            ? "started"
            : "new";
      return {
        id: t.id,
        name: t.name,
        subject: t.subject,
        state,
        attempted: t.attempted,
        accuracy: t.attempted ? Math.round((t.correct / t.attempted) * 100) : null,
        pyq: { verified: t.pyq, years: (t.pyq_years ?? []).sort() },
        bank: {
          thirdParty: t.third_party,
          officialSample: t.official_sample,
          aiGenerated: t.ai,
          userCreated: t.user_created,
        },
        priority: priorityOf({
          pyq: t.pyq,
          maxPyq,
          sufficiency,
          weight: perTopic.get(t.subject_id) ?? null,
          maxWeight,
          attempted: t.attempted,
          correct: t.correct,
          state,
        }),
      };
    });

    return {
      pyq: { total, years, sufficiency },
      weights: PRIORITY_WEIGHTS,
      note: "Past-paper counts describe what was asked before. They do not predict what will be asked.",
      topics,
    };
  });
}
