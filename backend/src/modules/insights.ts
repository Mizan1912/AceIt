/**
 * Topic priority (PRD 10.5, made explicit by v1.2 addendum V1.2-6).
 *
 *   Priority = 0.30F + 0.25W + 0.20D + 0.15M + 0.10R, every factor 0-1.
 *
 * F  historical frequency: verified-PYQ share and paper recurrence from the
 *    exam analytics, only when that evidence is adequate.
 * W  marks/weightage: verified marks share when reliable; otherwise the
 *    official paper structure (questions per topic in its subject), labelled.
 * D  strategic importance: how many syllabus topics build on this one
 *    (prerequisite centrality). Not a sign of exam probability.
 * M  your weakness: accuracy, repeated mistakes and your own confidence.
 * R  remaining-time relevance: not started / revision due, given the weeks left.
 *
 * A factor without evidence is never treated as zero: it is left out, the
 * weights are renormalised and the score is marked partial. Exam priority
 * (F, W) and personal priority (all five) are shown separately; personal data
 * never changes the exam statistics. Recommendations respect prerequisites,
 * explain themselves and can be dismissed.
 */
import type { FastifyInstance } from "fastify";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { parse as parseYaml } from "yaml";
import { DEFAULT_CONTENT_DIR } from "@studyos/content";
import type { Db } from "../db/client";
import { topicPriorityScores } from "../db/schema";
import { parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { basisAnalytics } from "./exam-summary";

export const ALGORITHM_VERSION = "priority-v1.2.1";
export const PRIORITY_WEIGHTS = { F: 0.3, W: 0.25, D: 0.2, M: 0.15, R: 0.1 } as const;
export type Part = keyof typeof PRIORITY_WEIGHTS;
const EXAM_PARTS: Part[] = ["F", "W"];

export interface Factor {
  part: Part;
  value: number;
  label: string;
}
export interface Scored {
  score: number | null;
  partial: boolean;
  parts: Factor[];
  missing: { part: Part; why: string }[];
}

/** Weighted score over the parts that have evidence; null when none do. */
export function scoreOf(
  factors: Partial<Record<Part, Factor>>,
  missing: Partial<Record<Part, string>>,
  use: Part[],
): Scored {
  const parts = use.map((p) => factors[p]).filter((f): f is Factor => !!f);
  const miss = use
    .filter((p) => !factors[p])
    .map((p) => ({ part: p, why: missing[p] ?? "no data" }));
  const total = parts.reduce((n, f) => n + PRIORITY_WEIGHTS[f.part], 0);
  if (!total) return { score: null, partial: true, parts, missing: miss };
  const s = parts.reduce((n, f) => n + PRIORITY_WEIGHTS[f.part] * f.value, 0) / total;
  return { score: Math.round(s * 100), partial: miss.length > 0, parts, missing: miss };
}

/** Prerequisites from packages/content/data/<exam>/prerequisites.yaml, unknown IDs dropped. */
export function loadPrerequisites(examId: string, known: Set<string>, dir = DEFAULT_CONTENT_DIR) {
  const file = join(dir, examId, "prerequisites.yaml");
  if (!existsSync(file)) return { edges: new Map<string, string[]>(), unknown: [] as string[] };
  const raw = z
    .record(z.string(), z.array(z.string()))
    .parse(parseYaml(readFileSync(file, "utf8")) ?? {});
  const edges = new Map<string, string[]>();
  const unknown: string[] = [];
  for (const [t, pre] of Object.entries(raw)) {
    if (!known.has(t)) {
      unknown.push(t);
      continue;
    }
    const ok = pre.filter((p) => known.has(p) && p !== t);
    unknown.push(...pre.filter((p) => !known.has(p)));
    if (ok.length) edges.set(t, ok);
  }
  return { edges, unknown };
}

export type Group = "study_first" | "revise_next" | "practice_more" | "currently_strong";

type Row = Record<string, unknown>;
async function rows<T = Row>(db: Db, q: ReturnType<typeof sql>): Promise<T[]> {
  const r = (await db.execute(q)) as unknown as { rows?: T[] } | T[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

export async function buildPriorities(db: Db) {
  const p = await requireProfile(db);
  const a = await basisAnalytics(db, p.examId);
  const known = new Set(a.topics.map((t) => t.topicId));
  const { edges } = loadPrerequisites(p.examId, known);
  const dependents = new Map<string, number>();
  for (const pre of edges.values())
    for (const x of pre) dependents.set(x, (dependents.get(x) ?? 0) + 1);
  const subjectsWithGraph = new Set(
    a.topics
      .filter((t) => edges.has(t.topicId) || dependents.has(t.topicId))
      .map((t) => t.subjectId),
  );
  const maxDep = Math.max(1, ...dependents.values());

  const me = await rows<{
    topic_id: string;
    status: string | null;
    attempted: number;
    correct: number;
    open_mistakes: number;
    due_mistakes: number;
    confidence: number | null;
  }>(
    db,
    sql`
    select t.id as topic_id, tp.status,
      (select count(*)::int from answer_attempts a join questions q on q.id = a.question_id
         where a.user_id = ${p.id} and q.topic_id = t.id and a.selected is not null) as attempted,
      (select count(*)::int from answer_attempts a
         join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
         join questions q on q.id = a.question_id
         where a.user_id = ${p.id} and q.topic_id = t.id and a.selected = aq.answer_key) as correct,
      (select count(*)::int from student_mistakes m where m.user_id = ${p.id} and m.topic_id = t.id and m.status <> 'resolved') as open_mistakes,
      (select count(*)::int from student_mistakes m where m.user_id = ${p.id} and m.topic_id = t.id and m.status <> 'resolved' and m.due_at <= now()) as due_mistakes,
      (select n.confidence from topic_notes n where n.user_id = ${p.id} and n.topic_id = t.id) as confidence
    from topics t
    left join topic_progress tp on tp.topic_id = t.id and tp.user_id = ${p.id}
    where t.id in (select topic_id from syllabus_entries)`,
  );
  const mine = new Map(me.map((r) => [r.topic_id, r]));

  // W fallback: official paper structure (latest announced pattern), questions per topic in the subject.
  const weights = await rows<{ subject_id: string; n: number }>(
    db,
    sql`select s->>'subjectId' as subject_id, sum((s->>'questionCount')::int)::int as n
        from exam_pattern_versions pv, jsonb_array_elements(pv.sections) s
        where pv.exam_id = ${p.examId} and pv.status = 'announced'
          and pv.year = (select max(year) from exam_pattern_versions where exam_id = ${p.examId} and status = 'announced')
        group by 1`,
  );
  const perSubject = new Map<string, number>();
  for (const t of a.topics) perSubject.set(t.subjectId, (perSubject.get(t.subjectId) ?? 0) + 1);
  const structure = new Map(
    weights.map((w) => [w.subject_id, w.n / Math.max(1, perSubject.get(w.subject_id) ?? 1)]),
  );
  const maxStructure = Math.max(0, ...structure.values());

  const examDate = p.examDate ? new Date(p.examDate) : null;
  const weeksLeft = examDate
    ? Math.max(0, Math.round((examDate.getTime() - Date.now()) / (7 * 86_400_000)))
    : null;
  const freqOk = a.confidence.label === "adequate";
  const maxShare = Math.max(0, ...a.topics.map((t) => t.share.value ?? 0));
  const maxMarks = Math.max(0, ...a.topics.map((t) => t.marks?.value ?? 0));

  const dismissed = new Set(
    (
      await db
        .select({ t: topicPriorityScores.topicId })
        .from(topicPriorityScores)
        .where(
          and(
            eq(topicPriorityScores.userId, p.id),
            sql`${topicPriorityScores.dismissedAt} is not null`,
          ),
        )
    ).map((r) => r.t),
  );

  const stateOf = (topicId: string) => {
    const m = mine.get(topicId);
    if (!m) return "new" as const;
    if (m.status === "mastered" || (m.attempted >= 8 && m.correct / m.attempted >= 0.75))
      return "done" as const;
    return m.attempted > 0 || m.status === "learning" || m.status === "practising"
      ? ("started" as const)
      : ("new" as const);
  };

  const topics = a.topics.map((t) => {
    const m = mine.get(t.topicId);
    const f: Partial<Record<Part, Factor>> = {};
    const miss: Partial<Record<Part, string>> = {};
    if (freqOk && maxShare > 0)
      f.F = {
        part: "F",
        value: 0.5 * ((t.share.value ?? 0) / maxShare) + 0.5 * (t.recurrence.value ?? 0),
        label: `${t.share.numerator} of ${t.share.denominator} verified past-paper questions, in ${t.recurrence.papers} of ${t.recurrence.covered} covered papers`,
      };
    else
      miss.F =
        a.confidence.eligibleQuestions === 0
          ? "no verified past-year papers yet"
          : `only ${a.confidence.eligibleQuestions} verified questions in ${a.confidence.coveredPapers} paper(s): too few to compare topics`;
    if (freqOk && t.marks && maxMarks > 0)
      f.W = {
        part: "W",
        value: (t.marks.value ?? 0) / maxMarks,
        label: `${t.marks.sum} of ${t.marks.total} verified marks`,
      };
    else if (structure.has(t.subjectId) && maxStructure > 0)
      f.W = {
        part: "W",
        value: structure.get(t.subjectId)! / maxStructure,
        label: `official paper structure: ${t.subject.replace(/ [(].*$/, "")} has ${structure.get(t.subjectId)!.toFixed(1)} questions per topic (not verified marks)`,
      };
    else miss.W = "no marks data or paper structure for this subject";
    if (subjectsWithGraph.has(t.subjectId)) {
      const d = dependents.get(t.topicId) ?? 0;
      f.D = {
        part: "D",
        value: d / maxDep,
        label: d
          ? `${d} other topic${d === 1 ? "" : "s"} build on this`
          : "no other topic builds on this",
      };
    } else miss.D = "no prerequisite map for this subject yet";
    const attempted = m?.attempted ?? 0;
    const acc = attempted ? m!.correct / attempted : null;
    const conf = m?.confidence ?? null;
    if (attempted >= 3) {
      const repeated = Math.min((m?.open_mistakes ?? 0) / 3, 1);
      const unsure = conf !== null ? (5 - conf) / 4 : 1 - acc!;
      f.M = {
        part: "M",
        value: 0.6 * (1 - acc!) + 0.2 * repeated + 0.2 * unsure,
        label: `you get ${Math.round(acc! * 100)}% right${m?.open_mistakes ? `, ${m.open_mistakes} open mistake${m.open_mistakes === 1 ? "" : "s"}` : ""}${conf !== null ? `, you rated yourself ${conf}/5` : ""}`,
      };
    } else if (conf !== null)
      f.M = {
        part: "M",
        value: (5 - conf) / 4,
        label: `you rated yourself ${conf}/5 (fewer than 3 answers yet)`,
      };
    else miss.M = "fewer than 3 answers and no self-rating";
    const state = stateOf(t.topicId);
    const due = m?.due_mistakes ?? 0;
    let r = state === "new" ? 1 : state === "started" ? 0.6 : 0.1;
    let rLabel =
      state === "new"
        ? "not started"
        : state === "started"
          ? "started, not finished"
          : "already strong";
    if (due > 0 && r < 0.8) {
      r = 0.8;
      rLabel = `${due} mistake${due === 1 ? "" : "s"} due for revision`;
    }
    if (weeksLeft !== null) rLabel += `; ${weeksLeft} weeks to the exam`;
    f.R = { part: "R", value: r, label: rLabel };

    // Exam priority needs real past-paper evidence; paper structure alone is not enough to rank topics.
    const exam = f.F
      ? scoreOf(f, miss, EXAM_PARTS)
      : { ...scoreOf(f, miss, EXAM_PARTS), score: null };
    const personal = scoreOf(f, miss, ["F", "W", "D", "M", "R"]);
    const prereqs = edges.get(t.topicId) ?? [];
    const unmet = prereqs.filter((x) => stateOf(x) === "new");
    const group: Group =
      state === "done"
        ? "currently_strong"
        : attempted >= 3 && acc! < 0.6
          ? "practice_more"
          : due > 0 || state === "started"
            ? "revise_next"
            : "study_first";
    const name = (id: string) => a.topics.find((x) => x.topicId === id)?.topic ?? id;
    const why: string[] = [];
    if (f.F) why.push(`Asked often in covered verified papers (${f.F.label}).`);
    else why.push(`Past-paper frequency not used: ${miss.F}.`);
    if (f.W)
      why.push(
        f.W.label.startsWith("official") ? `Weight from the ${f.W.label}.` : `Marks: ${f.W.label}.`,
      );
    if (f.D && (dependents.get(t.topicId) ?? 0) > 0) why.push(`Foundation topic: ${f.D.label}.`);
    if (f.M) why.push(`Your record: ${f.M.label}.`);
    if (due) why.push(`${due} mistake${due === 1 ? " is" : "s are"} due for revision.`);
    if (unmet.length)
      why.push(
        `Do ${unmet.map(name).join(", ")} first: this topic builds on ${unmet.length === 1 ? "it" : "them"}.`,
      );
    else if (prereqs.length)
      why.push(
        `Prerequisite${prereqs.length === 1 ? "" : "s"} already started: ${prereqs.map(name).join(", ")}.`,
      );
    return {
      topicId: t.topicId,
      topic: t.topic,
      chapter: t.chapter,
      subject: t.subject,
      subjectId: t.subjectId,
      state,
      group,
      exam,
      personal,
      prerequisites: prereqs.map((x) => ({
        topicId: x,
        topic: name(x),
        started: stateOf(x) !== "new",
      })),
      blockedBy: unmet,
      why,
      evidence: {
        verifiedPyq: t.count,
        share: t.share,
        recurrence: t.recurrence,
        marks: t.marks,
        volume: t.volume.total,
        questionIds: t.questionIds,
      },
      dismissed: dismissed.has(t.topicId),
    };
  });

  // Persist with the algorithm version and inputs (V1.2-9), keeping dismissals.
  await db.transaction(async (tx) => {
    await tx
      .delete(topicPriorityScores)
      .where(and(eq(topicPriorityScores.userId, p.id), eq(topicPriorityScores.examId, p.examId)));
    await tx.insert(topicPriorityScores).values(
      topics.map((t) => ({
        userId: p.id,
        examId: p.examId,
        topicId: t.topicId,
        algorithmVersion: ALGORITHM_VERSION,
        factors: Object.fromEntries(
          t.personal.parts.map((f) => [f.part, { value: f.value, label: f.label }]),
        ),
        weights: { ...PRIORITY_WEIGHTS },
        missing: t.personal.missing.map((m) => m.part),
        examScore: t.exam.score,
        personalScore: t.personal.score,
        partial: t.personal.partial,
        reasons: t.why,
        dismissedAt: t.dismissed ? new Date() : null,
      })),
    );
  });

  const rank = (g: Group) =>
    topics
      .filter((t) => t.group === g && !t.dismissed)
      .sort(
        (x, y) =>
          Number(x.blockedBy.length > 0) - Number(y.blockedBy.length > 0) ||
          (y.personal.score ?? -1) - (x.personal.score ?? -1),
      );
  return {
    algorithmVersion: ALGORITHM_VERSION,
    weights: PRIORITY_WEIGHTS,
    calculatedAt: new Date().toISOString(),
    analytics: { calculatedAt: a.calculatedAt, confidence: a.confidence, filters: a.filters },
    note: "Past-paper patterns describe what was asked before. They never predict an exact question or guarantee a weightage.",
    groups: {
      study_first: rank("study_first"),
      revise_next: rank("revise_next"),
      practice_more: rank("practice_more"),
      currently_strong: rank("currently_strong"),
    },
    dismissed: topics
      .filter((t) => t.dismissed)
      .map((t) => ({ topicId: t.topicId, topic: t.topic })),
  };
}

export function insightRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/insights", async () => buildPriorities(db));

  app.post("/api/insights/:topicId/dismiss", async (req) => {
    const p = await requireProfile(db);
    const { topicId } = parse(z.object({ topicId: z.string().min(1) }), req.params);
    const { undo } = parse(z.object({ undo: z.boolean().optional() }).strict(), req.body ?? {});
    await db
      .update(topicPriorityScores)
      .set({ dismissedAt: undo ? null : new Date() })
      .where(and(eq(topicPriorityScores.userId, p.id), eq(topicPriorityScores.topicId, topicId)));
    return { ok: true };
  });
}
