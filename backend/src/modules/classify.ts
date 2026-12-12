/**
 * Syllabus classification (PRD v1.2 addendum, V1.2-3).
 *
 * The AI only PROPOSES a mapping. Its output is parsed against a fixed schema
 * and every ID is checked against the active syllabus version (topic exists in
 * that version, chapter and subject are its real parents). Nothing it says is
 * trusted as-is:
 *   - invalid output  -> no mapping, a review task with the errors
 *   - low confidence   -> stays unclassified until a person decides
 *   - medium           -> proposed, waits in the review queue
 *   - high             -> proposed and queued too, unless the bands have been
 *                         calibrated (STUDYOS_CLASSIFY_CALIBRATED=1)
 * A reviewer accepts, corrects or rejects. Every mapping keeps who decided,
 * when, the model and run, and the mapping it replaced, so analytics can be
 * recomputed and audited. The accepted primary topic is mirrored to
 * questions.topic_id, which the rest of the app reads.
 *
 * Only exam questions (public content) are sent to the AI, never learner data.
 */
import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { allowedProviders, preferencesOf } from "./ai-tutor";
import {
  acqQuestions,
  acqSources,
  aiUsage,
  chapters,
  classificationRuns,
  questionSourceOccurrences,
  questionTopicMappings,
  questions,
  subjects,
  syllabusEntries,
  taxonomyReviewQueue,
  topics,
} from "../db/schema";
import { fingerprint } from "../acquire/dedupe";
import { chat, type UsageRecord } from "../lib/ai";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { pickSyllabus } from "./exams";

export const PROMPT_VERSION = "classify-v1.2.2";
export const SCHEMA_VERSION = "1";

export interface TaxonomyNode {
  topicId: string;
  topic: string;
  summary: string;
  chapterId: string;
  chapter: string;
  subjectId: string;
  subject: string;
}
export interface Taxonomy {
  examId: string;
  syllabusVersionId: string;
  nodes: TaxonomyNode[];
}

/** The active taxonomy for an exam: subject -> chapter -> topic pinned to one syllabus version. */
export async function loadTaxonomy(db: Db, examId: string): Promise<Taxonomy> {
  const v = await pickSyllabus(db, examId);
  if (!v) throw new HttpError(404, "no_syllabus", "This exam has no syllabus yet.");
  const nodes = await db
    .select({
      topicId: topics.id,
      topic: topics.name,
      summary: topics.summary,
      chapterId: chapters.id,
      chapter: chapters.name,
      subjectId: subjects.id,
      subject: subjects.name,
    })
    .from(syllabusEntries)
    .innerJoin(topics, eq(topics.id, syllabusEntries.topicId))
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
    .where(eq(syllabusEntries.syllabusVersionId, v.id))
    .orderBy(
      syllabusEntries.subjectOrder,
      syllabusEntries.chapterOrder,
      syllabusEntries.topicOrder,
    );
  return {
    examId,
    syllabusVersionId: v.id,
    nodes: nodes.map((n) => ({ ...n, summary: n.summary ?? "" })),
  };
}

/** Confidence bands are settings, not universal truths (V1.2-3). */
export function bands(env = process.env) {
  const num = (k: string, d: number) => {
    const v = Number(env[k]);
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : d;
  };
  return {
    high: num("STUDYOS_CLASSIFY_HIGH", 0.85),
    medium: num("STUDYOS_CLASSIFY_MEDIUM", 0.6),
    calibrated: env.STUDYOS_CLASSIFY_CALIBRATED === "1",
  };
}
export const bandOf = (c: number, b = bands()): "high" | "medium" | "low" =>
  c >= b.high ? "high" : c >= b.medium ? "medium" : "low";

const outputSchema = z.object({
  exam_id: z.string(),
  syllabus_version_id: z.string(),
  subject_id: z.string(),
  chapter_id: z.string(),
  primary_topic_id: z.string(),
  secondary_topic_ids: z.array(z.string()).max(5).default([]),
  difficulty: z.enum(["easy", "medium", "hard"]).nullable().optional(),
  confidence: z.number().min(0).max(1),
  rationale: z.string().max(600),
  evidence: z.array(z.string().max(120)).max(8).default([]),
});
export type ClassifierOutput = z.infer<typeof outputSchema>;

export interface QuestionInput {
  id: string;
  stem: string;
  options: { key: string; text: string }[];
  answerKey: string | null;
  explanation: string | null;
  year: number | null;
  /** Subject from the paper section, when known; narrows the candidate list. */
  subjectHint?: string | null;
}

export function buildPrompt(q: QuestionInput, tax: Taxonomy) {
  const nodes = q.subjectHint ? tax.nodes.filter((n) => n.subjectId === q.subjectHint) : tax.nodes;
  const list = (nodes.length ? nodes : tax.nodes)
    .map(
      (n) =>
        `${n.subjectId} > ${n.chapterId} > ${n.topicId} | ${n.subject} > ${n.chapter} > ${n.topic}${n.summary ? ` | ${n.summary.slice(0, 140)}` : ""}`,
    )
    .join("\n");
  const system =
    "You classify exam questions into a fixed syllabus. Choose IDs ONLY from the CANDIDATE NODES list. " +
    "Reply with one JSON object and nothing else, with keys: exam_id, syllabus_version_id, subject_id, chapter_id, " +
    "primary_topic_id, secondary_topic_ids (array, may be empty, other topics the question also tests), " +
    "difficulty (easy|medium|hard), confidence (0 to 1: how sure you are of the primary topic), " +
    "rationale (one short sentence), evidence (a JSON array of up to 8 short keywords or phrases from the question). " +
    "If no node fits, still pick the closest and give a low confidence. Never invent IDs.";
  const user =
    `exam_id: ${tax.examId}\nsyllabus_version_id: ${tax.syllabusVersionId}\n\nCANDIDATE NODES (subject_id > chapter_id > topic_id | names | definition):\n${list}\n\n` +
    `QUESTION${q.year ? ` (paper year ${q.year})` : ""}:\n${q.stem}\n` +
    (q.options.length
      ? `Options:\n${q.options.map((o) => `${o.key}. ${o.text}`).join("\n")}\n`
      : "") +
    (q.answerKey ? `Answer key: ${q.answerKey}\n` : "") +
    (q.explanation ? `Explanation: ${q.explanation.slice(0, 500)}\n` : "");
  return { system, user };
}

/** Pull the JSON object out of a reply and check it against the schema and the taxonomy. */
export function validateOutput(
  raw: string,
  tax: Taxonomy,
): { ok: true; out: ClassifierOutput } | { ok: false; errors: string[] } {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, errors: ["no JSON object in the reply"] };
  let json: unknown;
  try {
    json = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return { ok: false, errors: ["reply is not valid JSON"] };
  }
  const p = outputSchema.safeParse(json);
  if (!p.success)
    return {
      ok: false,
      errors: p.error.issues.map((i) => `${i.path.join(".") || "output"}: ${i.message}`),
    };
  const o = p.data;
  const errors: string[] = [];
  if (o.exam_id !== tax.examId) errors.push(`exam_id ${o.exam_id} is not ${tax.examId}`);
  if (o.syllabus_version_id !== tax.syllabusVersionId)
    errors.push(
      `syllabus_version_id ${o.syllabus_version_id} is not the active ${tax.syllabusVersionId}`,
    );
  const node = tax.nodes.find((n) => n.topicId === o.primary_topic_id);
  if (!node) errors.push(`primary_topic_id ${o.primary_topic_id} is not in this syllabus`);
  else {
    if (node.chapterId !== o.chapter_id)
      errors.push(`chapter_id ${o.chapter_id} is not the parent of ${o.primary_topic_id}`);
    if (node.subjectId !== o.subject_id)
      errors.push(`subject_id ${o.subject_id} is not the subject of ${o.primary_topic_id}`);
  }
  for (const s of o.secondary_topic_ids) {
    if (s === o.primary_topic_id) errors.push(`secondary topic ${s} repeats the primary topic`);
    else if (!tax.nodes.some((n) => n.topicId === s))
      errors.push(`secondary topic ${s} is not in this syllabus`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, out: o };
}

const logUsage = (db: Db) => async (r: UsageRecord) => {
  await db.insert(aiUsage).values({ task: "classify", ...r });
};

export interface ClassifyResult {
  questionId: string;
  runId: string;
  valid: boolean;
  errors: string[];
  band: "high" | "medium" | "low" | null;
  confidence: number | null;
  mappingId: string | null;
  autoAccepted: boolean;
  provider: string | null;
  model: string | null;
}

/** Ask the AI for a mapping, validate it, store the run, the proposal and a review task. */
export async function classifyQuestion(
  db: Db,
  tax: Taxonomy,
  q: QuestionInput,
): Promise<ClassifyResult> {
  const { system, user } = buildPrompt(q, tax);
  const started = Date.now();
  let raw: string | null = null;
  let provider = "none";
  let model = "none";
  let errors: string[] = [];
  let out: ClassifierOutput | null = null;
  try {
    const r = await chat(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        tier: "large",
        maxTokens: 1200,
        cache: false,
        // Only providers you allowed in Setup (PRD LIB-11), also for this background task.
        allowed: allowedProviders(await preferencesOf(db)),
        log: logUsage(db),
      },
    );
    raw = r.text;
    provider = r.providerId;
    model = r.model;
    const v = validateOutput(raw, tax);
    if (v.ok) out = v.out;
    else errors = v.errors;
  } catch (e) {
    errors = [`AI request failed: ${(e as Error).message}`];
  }
  const b = bands();
  const band = out ? bandOf(out.confidence, b) : null;
  const [run] = await db
    .insert(classificationRuns)
    .values({
      questionId: q.id,
      provider,
      model,
      promptVersion: PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      syllabusVersionId: tax.syllabusVersionId,
      rawOutput: raw,
      valid: !!out,
      errors,
      confidence: out?.confidence ?? null,
      band,
      ms: Date.now() - started,
    })
    .returning({ id: classificationRuns.id });

  let mappingId: string | null = null;
  let autoAccepted = false;
  if (out && band !== "low") {
    autoAccepted = band === "high" && b.calibrated;
    const [m] = await db
      .insert(questionTopicMappings)
      .values({
        questionId: q.id,
        syllabusVersionId: tax.syllabusVersionId,
        subjectId: out.subject_id,
        chapterId: out.chapter_id,
        primaryTopicId: out.primary_topic_id,
        secondaryTopicIds: out.secondary_topic_ids,
        difficulty: out.difficulty ?? null,
        confidence: out.confidence,
        band,
        rationale: out.rationale,
        evidence: out.evidence,
        method: "ai",
        status: "proposed",
        runId: run!.id,
      })
      .returning({ id: questionTopicMappings.id });
    mappingId = m!.id;
    if (autoAccepted)
      await acceptMapping(db, mappingId, "auto (calibrated high band)", "high confidence");
  }
  if (!autoAccepted)
    await db.insert(taxonomyReviewQueue).values({
      questionId: q.id,
      mappingId,
      runId: run!.id,
      reason: !out
        ? `AI output rejected: ${errors.join("; ")}`.slice(0, 500)
        : band === "low"
          ? `Low confidence (${out.confidence.toFixed(2)}): left unclassified until reviewed`
          : band === "medium"
            ? `Medium confidence (${out.confidence.toFixed(2)})`
            : `High confidence (${out.confidence.toFixed(2)}), bands not yet calibrated`,
    });
  return {
    questionId: q.id,
    runId: run!.id,
    valid: !!out,
    errors,
    band,
    confidence: out?.confidence ?? null,
    mappingId,
    autoAccepted,
    provider: out ? provider : provider === "none" ? null : provider,
    model: model === "none" ? null : model,
  };
}

/** Make a mapping the accepted one: supersede the old accepted mapping and mirror the topic. */
export async function acceptMapping(
  db: Db,
  mappingId: string,
  reviewer: string,
  reason: string | null,
) {
  const [m] = await db
    .select()
    .from(questionTopicMappings)
    .where(eq(questionTopicMappings.id, mappingId));
  if (!m) throw notFound("Mapping");
  await db.transaction(async (tx) => {
    const [old] = await tx
      .select({ id: questionTopicMappings.id })
      .from(questionTopicMappings)
      .where(
        and(
          eq(questionTopicMappings.questionId, m.questionId),
          eq(questionTopicMappings.status, "accepted"),
        ),
      );
    if (old)
      await tx
        .update(questionTopicMappings)
        .set({ status: "superseded" })
        .where(eq(questionTopicMappings.id, old.id));
    await tx
      .update(questionTopicMappings)
      .set({
        status: "accepted",
        reviewer,
        reason,
        decidedAt: new Date(),
        replacesId: old?.id ?? null,
      })
      .where(eq(questionTopicMappings.id, mappingId));
    await tx
      .update(questions)
      .set({ topicId: m.primaryTopicId })
      .where(eq(questions.id, m.questionId));
  });
}

/**
 * Idempotent backfill so every question has an audited starting point:
 * an accepted mapping for its current topic (method "seed" for content-file
 * questions, "keyword" for acquired ones), a content hash, and its source
 * occurrences from the acquisition records.
 */
export async function backfillIntelligence(db: Db, examId: string) {
  const tax = await loadTaxonomy(db, examId);
  const byTopic = new Map(tax.nodes.map((n) => [n.topicId, n]));
  const qs = await db
    .select({
      id: questions.id,
      topicId: questions.topicId,
      stem: questions.stem,
      options: questions.options,
      contentHash: questions.contentHash,
    })
    .from(questions)
    .where(eq(questions.examId, examId));
  const mapped = new Set(
    (
      await db
        .select({ q: questionTopicMappings.questionId })
        .from(questionTopicMappings)
        .where(eq(questionTopicMappings.status, "accepted"))
    ).map((r) => r.q),
  );
  let mappings = 0;
  for (const q of qs) {
    if (!q.contentHash)
      await db
        .update(questions)
        .set({ contentHash: fingerprint(q.stem, q.options) })
        .where(eq(questions.id, q.id));
    const node = byTopic.get(q.topicId);
    if (!mapped.has(q.id) && node) {
      await db.insert(questionTopicMappings).values({
        questionId: q.id,
        syllabusVersionId: tax.syllabusVersionId,
        subjectId: node.subjectId,
        chapterId: node.chapterId,
        primaryTopicId: q.topicId,
        method: q.id.startsWith("acq-") ? "keyword" : "seed",
        status: "accepted",
        reviewer: q.id.startsWith("acq-") ? "content review" : "content files",
        reason: "Mapping that existed before v1.2 audit history",
        decidedAt: new Date(),
      });
      mappings++;
    }
  }
  // Source occurrences: the approved candidate and every duplicate copy found elsewhere.
  const approved = await db
    .select({
      acqId: acqQuestions.id,
      questionId: acqQuestions.questionId,
      page: acqQuestions.page,
      number: acqQuestions.questionNumber,
      stem: acqQuestions.stem,
      answerKey: acqQuestions.answerKey,
      variants: acqQuestions.variants,
      sourceId: acqQuestions.sourceId,
      url: acqSources.canonicalUrl,
      domain: acqSources.domain,
      createdAt: acqQuestions.createdAt,
    })
    .from(acqQuestions)
    .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
    .where(and(isNotNull(acqQuestions.questionId), eq(acqQuestions.examId, examId)));
  let occurrences = 0;
  for (const a of approved) {
    const rows = [
      {
        questionId: a.questionId!,
        acqSourceId: a.sourceId,
        acqQuestionId: a.acqId,
        sourceUrl: a.url,
        domain: a.domain,
        page: a.page,
        questionNumber: a.number,
        wording: a.stem,
        answerKey: a.answerKey,
        corroboration: "original" as const,
        firstSeenAt: a.createdAt,
      },
      ...a.variants.map((v) => ({
        questionId: a.questionId!,
        acqSourceId: null,
        acqQuestionId: null,
        sourceUrl: v.url,
        domain: (() => {
          try {
            return new URL(v.url).hostname.replace(/^www\./, "");
          } catch {
            return null;
          }
        })(),
        page: null,
        questionNumber: null,
        wording: v.stem,
        answerKey: v.answerKey,
        corroboration: (v.answerKey && a.answerKey && v.answerKey !== a.answerKey
          ? "conflicts"
          : "matches") as "matches" | "conflicts",
        firstSeenAt: a.createdAt,
      })),
    ];
    for (const r of rows) {
      const exists = await db
        .select({ id: questionSourceOccurrences.id })
        .from(questionSourceOccurrences)
        .where(
          and(
            eq(questionSourceOccurrences.questionId, r.questionId),
            r.acqQuestionId
              ? eq(questionSourceOccurrences.acqQuestionId, r.acqQuestionId)
              : sql`${questionSourceOccurrences.sourceUrl} = ${r.sourceUrl} and ${questionSourceOccurrences.acqQuestionId} is null`,
          ),
        );
      if (!exists.length) {
        await db.insert(questionSourceOccurrences).values(r);
        occurrences++;
      }
    }
  }
  return { mappings, occurrences, questions: qs.length };
}

export function classifyRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/intel/taxonomy", async () => {
    const p = await requireProfile(db);
    const t = await loadTaxonomy(db, p.examId);
    return { ...t, bands: bands(), promptVersion: PROMPT_VERSION, schemaVersion: SCHEMA_VERSION };
  });

  app.post("/api/intel/backfill", async () => {
    const p = await requireProfile(db);
    return backfillIntelligence(db, p.examId);
  });

  /** Classify given questions, or a sample spread across subjects. */
  app.post("/api/intel/classify", async (req) => {
    const p = await requireProfile(db);
    const b = parse(
      z
        .object({
          questionIds: z.array(z.string().min(1)).max(25).optional(),
          sample: z.number().int().min(1).max(25).optional(),
        })
        .strict(),
      req.body ?? {},
    );
    const tax = await loadTaxonomy(db, p.examId);
    let ids = b.questionIds ?? [];
    if (!ids.length) {
      const n = b.sample ?? 6;
      const rows = (await db.execute(sql`
        select id from (
          select q.id, row_number() over (partition by s.id order by md5(q.id)) as rn
          from questions q join topics t on t.id = q.topic_id join chapters c on c.id = t.chapter_id
          join subjects s on s.id = c.subject_id
          where q.exam_id = ${p.examId} and q.active
        ) x order by rn, id limit ${n}`)) as unknown as
        { rows?: { id: string }[] } | { id: string }[];
      ids = (Array.isArray(rows) ? rows : (rows.rows ?? [])).map((r) => r.id);
    }
    const qs = await db.select().from(questions).where(inArray(questions.id, ids));
    const results: ClassifyResult[] = [];
    for (const q of qs)
      results.push(
        await classifyQuestion(db, tax, {
          id: q.id,
          stem: q.stem,
          options: q.options,
          answerKey: q.answerKey,
          explanation: q.explanation,
          year: q.year,
        }),
      );
    return { results };
  });

  /** Open review tasks with the question, its current accepted mapping, the proposal and the AI run. */
  app.get("/api/intel/review", async () => {
    await requireProfile(db);
    const items = await db
      .select()
      .from(taxonomyReviewQueue)
      .where(eq(taxonomyReviewQueue.status, "open"))
      .orderBy(desc(taxonomyReviewQueue.createdAt))
      .limit(50);
    return { items: await Promise.all(items.map((i) => reviewDetail(db, i))) };
  });

  app.get("/api/intel/review/history", async () => {
    await requireProfile(db);
    const items = await db
      .select()
      .from(taxonomyReviewQueue)
      .where(eq(taxonomyReviewQueue.status, "resolved"))
      .orderBy(desc(taxonomyReviewQueue.resolvedAt))
      .limit(30);
    return { items: await Promise.all(items.map((i) => reviewDetail(db, i))) };
  });

  app.post("/api/intel/review/:id", async (req) => {
    await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const b = parse(
      z
        .object({
          decision: z.enum(["accept", "correct", "reject"]),
          topicId: z.string().min(1).optional(),
          secondaryTopicIds: z.array(z.string().min(1)).max(5).optional(),
          note: z.string().trim().max(500).optional(),
          /** Who is reviewing; defaults to the learner ("you"). */
          reviewer: z.string().trim().min(1).max(60).optional(),
        })
        .strict(),
      req.body,
    );
    const [item] = await db
      .select()
      .from(taxonomyReviewQueue)
      .where(eq(taxonomyReviewQueue.id, id));
    if (!item) throw notFound("Review task");
    if (item.status !== "open")
      throw new HttpError(409, "already_resolved", "This review task is already done.");
    const reviewer = b.reviewer ?? "you";
    if (b.decision === "accept") {
      if (!item.mappingId)
        throw new HttpError(
          400,
          "nothing_to_accept",
          "There is no proposed mapping; correct it instead.",
        );
      await acceptMapping(db, item.mappingId, reviewer, b.note ?? "accepted as proposed");
    } else if (b.decision === "correct") {
      if (!b.topicId) throw new HttpError(400, "topic_required", "Choose the correct topic.");
      const [q] = await db
        .select({ examId: questions.examId })
        .from(questions)
        .where(eq(questions.id, item.questionId));
      const tax = await loadTaxonomy(db, q!.examId);
      const node = tax.nodes.find((n) => n.topicId === b.topicId);
      if (!node)
        throw new HttpError(400, "unknown_topic", "That topic is not in the active syllabus.");
      const bad = (b.secondaryTopicIds ?? []).filter(
        (s) => s === b.topicId || !tax.nodes.some((n) => n.topicId === s),
      );
      if (bad.length)
        throw new HttpError(400, "unknown_topic", `Not valid secondary topics: ${bad.join(", ")}`);
      if (item.mappingId)
        await db
          .update(questionTopicMappings)
          .set({
            status: "rejected",
            reviewer,
            decidedAt: new Date(),
            reason: "corrected by reviewer",
          })
          .where(eq(questionTopicMappings.id, item.mappingId));
      const [m] = await db
        .insert(questionTopicMappings)
        .values({
          questionId: item.questionId,
          syllabusVersionId: tax.syllabusVersionId,
          subjectId: node.subjectId,
          chapterId: node.chapterId,
          primaryTopicId: node.topicId,
          secondaryTopicIds: b.secondaryTopicIds ?? [],
          method: "reviewer",
          status: "proposed",
        })
        .returning({ id: questionTopicMappings.id });
      await acceptMapping(db, m!.id, reviewer, b.note ?? "corrected by reviewer");
    } else if (item.mappingId)
      await db
        .update(questionTopicMappings)
        .set({ status: "rejected", reviewer, decidedAt: new Date(), reason: b.note ?? "rejected" })
        .where(eq(questionTopicMappings.id, item.mappingId));
    await db
      .update(taxonomyReviewQueue)
      .set({
        status: "resolved",
        decision:
          b.decision === "accept"
            ? "accepted"
            : b.decision === "correct"
              ? "corrected"
              : "rejected",
        reviewer,
        note: b.note ?? null,
        resolvedAt: new Date(),
      })
      .where(eq(taxonomyReviewQueue.id, id));
    return { ok: true };
  });

  /** Full audit trail of one question's mappings. */
  app.get("/api/intel/questions/:id/mappings", async (req) => {
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const rows = await db
      .select()
      .from(questionTopicMappings)
      .where(eq(questionTopicMappings.questionId, id))
      .orderBy(questionTopicMappings.createdAt);
    return { mappings: rows };
  });
}

async function reviewDetail(db: Db, i: typeof taxonomyReviewQueue.$inferSelect) {
  const [q] = await db
    .select({
      id: questions.id,
      stem: questions.stem,
      options: questions.options,
      answerKey: questions.answerKey,
      provenanceClass: questions.provenanceClass,
      topicId: questions.topicId,
    })
    .from(questions)
    .where(eq(questions.id, i.questionId));
  const all = await db
    .select()
    .from(questionTopicMappings)
    .where(eq(questionTopicMappings.questionId, i.questionId))
    .orderBy(questionTopicMappings.createdAt);
  const proposed = all.find((m) => m.id === i.mappingId) ?? null;
  const runId = i.runId ?? proposed?.runId ?? null;
  const [run] = runId
    ? await db.select().from(classificationRuns).where(eq(classificationRuns.id, runId))
    : await db
        .select()
        .from(classificationRuns)
        .where(eq(classificationRuns.questionId, i.questionId))
        .orderBy(desc(classificationRuns.createdAt))
        .limit(1);
  return {
    ...i,
    question: q ?? null,
    proposed,
    history: all,
    run: run
      ? {
          id: run.id,
          provider: run.provider,
          model: run.model,
          promptVersion: run.promptVersion,
          valid: run.valid,
          errors: run.errors,
          rawOutput: run.rawOutput,
          at: run.createdAt,
        }
      : null,
  };
}
