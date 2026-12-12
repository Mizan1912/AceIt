/**
 * Study planner: every syllabus topic placed in a week between now and exam
 * day, the last weeks kept for revision and mock tests. Worked out fresh from
 * progress each time, so finishing a topic early moves the rest forward and
 * falling behind spreads what is left over the weeks remaining. Plain rules.
 */
import type { FastifyInstance } from "fastify";
import { and, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { planHistory, planOverrides, topics as topicsTable } from "../db/schema";
import { notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { pickSyllabus } from "./exams";
import { basisAnalytics } from "./exam-summary";

const TZ = "Asia/Kolkata";

export type PlanTopicState = "done" | "weak" | "started" | "new";
export interface PlanTopic {
  id: string;
  name: string;
  subject: string;
  state: PlanTopicState;
  attempted: number;
  accuracy: number | null;
  /** Why it is in this week (PRD PLAN-08). */
  reason?: string;
  /** The learner put it in this week. */
  pinned?: boolean;
  /** Questions on this topic in the past papers counted (verified plus papers you declared). */
  pyq?: number;
}
export interface PlanOverride {
  topicId: string;
  week: string | null;
  skipped: boolean;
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
export const reasonFor = (t: PlanTopic): string => {
  const base = baseReason(t);
  return t.pyq ? `${base}. Asked ${t.pyq} time${t.pyq === 1 ? "" : "s"} in past papers` : base;
};
const baseReason = (t: PlanTopic): string =>
  t.state === "weak"
    ? `Weak: ${t.accuracy}% right in ${t.attempted} answers, so it comes early`
    : t.state === "started"
      ? `Started (${t.attempted} answered), not yet at 8 answers with 75%`
      : t.state === "done"
        ? "Done"
        : "Not started yet; placed so each week mixes subjects like the paper";

export function planWeeks(
  topics: PlanTopic[],
  weights: Record<string, number>,
  today: string,
  examDate: string,
  overrides: PlanOverride[] = [],
): PlanWeek[] {
  const first = mondayOf(today);
  const last = mondayOf(examDate);
  const count = Math.max(
    1,
    Math.round((Date.parse(last) - Date.parse(first)) / (7 * 86_400_000)) + 1,
  );
  const revise = count >= 8 ? 2 : count >= 3 ? 1 : 0;
  const learnWeeks = count - revise;

  const weekStarts = Array.from({ length: count }, (_, i) => addDays(first, i * 7));
  const learnStarts = weekStarts.slice(0, Math.max(1, learnWeeks));
  const skipped = new Set(overrides.filter((o) => o.skipped).map((o) => o.topicId));
  // A topic moved to a past week (or a revision week) goes into the nearest learning week.
  const pinWeek = new Map<string, number>();
  for (const o of overrides)
    if (!o.skipped && o.week) {
      const i = learnStarts.findIndex((s) => s === mondayOf(o.week!));
      pinWeek.set(o.topicId, i >= 0 ? i : o.week < first ? 0 : learnStarts.length - 1);
    }
  const pinned: PlanTopic[][] = learnStarts.map(() => []);
  for (const t of topics)
    if (t.state !== "done" && pinWeek.has(t.id))
      pinned[pinWeek.get(t.id)!]!.push({ ...t, pinned: true, reason: "You moved it to this week" });

  const rank: Record<PlanTopicState, number> = { weak: 0, started: 1, new: 2, done: 3 };
  const queues = new Map<string, PlanTopic[]>();
  for (const t of topics.filter(
    (t) => t.state !== "done" && !skipped.has(t.id) && !pinWeek.has(t.id),
  ))
    queues.set(t.subject, [...(queues.get(t.subject) ?? []), t]);
  // Within a subject: weak first, then started, then new; among equals, what past papers asked most.
  for (const q of queues.values())
    q.sort((a, b) => rank[a.state] - rank[b.state] || (b.pyq ?? 0) - (a.pyq ?? 0));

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
    const t = queues.get(best)!.shift()!;
    order.push({ ...t, reason: reasonFor(t) });
    taken.set(best, (taken.get(best) ?? 0) + 1);
  }

  // Fill each learning week up to an even share, counting what the learner pinned there.
  const total = order.length + pinned.reduce((n, p) => n + p.length, 0);
  const perWeek = Math.ceil(total / learnStarts.length);
  let next = 0;
  return weekStarts.map((start, i) => {
    if (i >= learnStarts.length)
      return { start, kind: "revise" as const, current: i === 0, topics: [] };
    const room = Math.max(0, perWeek - pinned[i]!.length);
    const auto = i === learnStarts.length - 1 ? order.slice(next) : order.slice(next, next + room);
    next += auto.length;
    return { start, kind: "learn" as const, current: i === 0, topics: [...pinned[i]!, ...auto] };
  });
}

export function plannerRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/planner", async () => {
    const p = await requireProfile(db);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: TZ });
    const examDate = p.examDate ?? (p.targetYear ? `${p.targetYear}-06-01` : null);
    const version = await pickSyllabus(db, p.examId);
    if (!version || !examDate || examDate < today)
      return {
        examDate,
        examDateEstimated: !p.examDate,
        weeks: [],
        skipped: [],
        history: [],
        done: 0,
        total: 0,
        perWeek: 0,
      };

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

    const pyq = new Map(
      (await basisAnalytics(db, p.examId)).topics.map((t) => [t.topicId, t.count]),
    );
    const topics: PlanTopic[] = rows.map((t) => ({
      pyq: pyq.get(t.id) ?? 0,
      id: t.id,
      name: t.name,
      subject: t.subject,
      state: stateOf(t.attempted, t.correct, t.status),
      attempted: t.attempted,
      accuracy: t.attempted ? Math.round((t.correct / t.attempted) * 100) : null,
    }));
    const overrides = await db.select().from(planOverrides).where(eq(planOverrides.userId, p.id));
    const weeks = planWeeks(topics, weights, today, examDate, overrides);

    // Keep a record of what the app picked for this week, each time the picks change (PLAN-12).
    const cur = weeks[0];
    if (cur?.kind === "learn") {
      const ids = cur.topics.map((t) => t.id);
      const [last] = await db
        .select({ ids: planHistory.topicIds, at: planHistory.at })
        .from(planHistory)
        .where(
          and(
            eq(planHistory.userId, p.id),
            inArray(planHistory.kind, ["week", "week-base"]),
            eq(planHistory.week, cur.start),
          ),
        )
        .orderBy(desc(planHistory.at))
        .limit(1);
      if (!last || (last.ids ?? []).join("|") !== ids.join("|")) {
        const names = cur.topics.map((t) => t.name);
        // A change that follows the learner's own edit is theirs, already in the history:
        // keep the new picks as the baseline without a second line.
        const [edit] = last
          ? await db
              .select({ id: planHistory.id })
              .from(planHistory)
              .where(
                and(
                  eq(planHistory.userId, p.id),
                  inArray(planHistory.kind, ["moved", "skipped", "restored"]),
                  gt(planHistory.at, last.at),
                ),
              )
              .limit(1)
          : [];
        await db.insert(planHistory).values({
          userId: p.id,
          kind: edit ? "week-base" : "week",
          week: cur.start,
          topicIds: ids,
          detail: last
            ? `This week's topics changed: ${names.join(", ") || "none"}`
            : `This week's topics: ${names.join(", ") || "none"}`,
        });
      }
    }
    const history = await db
      .select()
      .from(planHistory)
      .where(and(eq(planHistory.userId, p.id), ne(planHistory.kind, "week-base")))
      .orderBy(desc(planHistory.at))
      .limit(30);
    const skippedIds = new Set(overrides.filter((o) => o.skipped).map((o) => o.topicId));
    return {
      examDate,
      examDateEstimated: !p.examDate,
      weeks,
      skipped: topics.filter((t) => skippedIds.has(t.id)),
      history: history.map((h) => ({
        id: h.id,
        at: h.at.toISOString(),
        kind: h.kind,
        week: h.week,
        detail: h.detail,
      })),
      done: topics.filter((t) => t.state === "done").length,
      total: topics.length,
      perWeek: weeks[0]?.topics.length ?? 0,
    };
  });

  const topicName = async (id: string) => {
    const [t] = await db
      .select({ name: topicsTable.name })
      .from(topicsTable)
      .where(eq(topicsTable.id, id));
    if (!t) throw notFound("Topic");
    return t.name;
  };
  const upsert = (userId: string, topicId: string, week: string | null, skipped: boolean) =>
    db
      .insert(planOverrides)
      .values({ userId, topicId, week, skipped })
      .onConflictDoUpdate({
        target: [planOverrides.userId, planOverrides.topicId],
        set: { week, skipped, updatedAt: new Date() },
      });

  /** Move a topic to another week (PLAN-05). */
  app.post("/api/planner/move", async (req) => {
    const p = await requireProfile(db);
    const b = parse(
      z.object({ topicId: z.string().min(1), week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
      req.body,
    );
    const name = await topicName(b.topicId);
    await upsert(p.id, b.topicId, b.week, false);
    await db.insert(planHistory).values({
      userId: p.id,
      kind: "moved",
      week: b.week,
      topicId: b.topicId,
      detail: `You moved ${name} to the week of ${b.week}`,
    });
    return { ok: true };
  });

  app.post("/api/planner/skip", async (req) => {
    const p = await requireProfile(db);
    const b = parse(z.object({ topicId: z.string().min(1) }), req.body);
    const name = await topicName(b.topicId);
    await upsert(p.id, b.topicId, null, true);
    await db.insert(planHistory).values({
      userId: p.id,
      kind: "skipped",
      topicId: b.topicId,
      detail: `You took ${name} out of the plan`,
    });
    return { ok: true };
  });

  /** Undo a move or skip: the app places the topic again. */
  app.post("/api/planner/restore", async (req) => {
    const p = await requireProfile(db);
    const b = parse(z.object({ topicId: z.string().min(1) }), req.body);
    const name = await topicName(b.topicId);
    await db
      .delete(planOverrides)
      .where(and(eq(planOverrides.userId, p.id), eq(planOverrides.topicId, b.topicId)));
    await db.insert(planHistory).values({
      userId: p.id,
      kind: "restored",
      topicId: b.topicId,
      detail: `${name} is back in the plan, placed by StudyOS`,
    });
    return { ok: true };
  });
}
