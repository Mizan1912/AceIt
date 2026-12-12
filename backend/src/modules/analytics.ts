/**
 * Exam intelligence analytics (PRD v1.2 addendum, V1.2-4, V1.2-5, V1.2-10).
 *
 * computeAnalytics() is a pure function of canonical records, so it can be
 * proved with a known-answer fixture and rebuilt at any time. The database
 * only supplies the records and stores snapshots of the result.
 *
 * Rules:
 * - Historical frequency counts only eligible questions: by default verified
 *   actual PYQs that belong to a covered (verified) paper in the year range.
 *   Unknown-paper or unknown-year questions never enter year-specific counts.
 * - Every share shows its numerator and denominator.
 * - Paper recurrence = covered papers containing the topic / covered papers.
 * - Marks contribution only when every eligible question in the denominator has
 *   reliable marks; otherwise it is null with a reason.
 * - Chapter metrics aggregate primary topics; a question counts once.
 * - Years with no covered paper are "missing", never zero.
 * - Acquired content volume (all classes, by class) is a separate metric.
 * - Confidence is shown as components, plus a plain label.
 */
import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import {
  acqQuestions,
  acqSources,
  analyticsCoverage,
  answers,
  examPapers,
  questionSourceOccurrences,
  questionTopicMappings,
  questions,
  topicAnalyticsSnapshots,
} from "../db/schema";
import { notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { startJob } from "./acquisition";
import { loadTaxonomy } from "./classify";
export const CALC_VERSION = "intel-v1.2.3";

export const VERIFIED_CLASSES = ["actual_pyq"] as const;
/** Verified past papers plus papers the learner declared themselves (labelled, never blended silently). */
export const DECLARED_CLASSES = ["actual_pyq", "user_declared_pyq"] as const;
export const COMPARISON_CLASSES = [
  "actual_pyq",
  "user_declared_pyq",
  "third_party_pyq_corroborated",
  "memory_based",
] as const;

/** Volume buckets for the coverage heatmap. */
export const FEW_MAX = 4;
/** Below these, frequency comparisons between topics are not meaningful. */
export const MIN_PAPERS = 2;
export const MIN_QUESTIONS = 30;

export interface ANode {
  topicId: string;
  topic: string;
  chapterId: string;
  chapter: string;
  subjectId: string;
  subject: string;
}
export interface APaper {
  id: string;
  year: number;
  session: string | null;
  totalMarks: number | null;
  verificationStatus: string;
  /** Declared by the learner from an upload; counts only in the "declared" and "comparison" views. */
  declared?: boolean;
}
export interface AQuestion {
  id: string;
  topicId: string;
  secondaryTopicIds: string[];
  provenanceClass: string;
  verificationStatus: string;
  paperId: string | null;
  year: number | null;
  marks: number | null;
  /** True for a question from a counted paper still waiting in review (no answer yet, not in practice). */
  pending?: boolean;
  /** Method of the accepted mapping: seed, keyword, ai, reviewer; null if none. */
  mappingMethod: string | null;
}
export interface AOccurrence {
  questionId: string;
  domain: string | null;
}
export interface AFilters {
  /**
   * "verified" (default): verified actual past papers only.
   * "declared": verified plus papers the learner declared from their own uploads.
   * "comparison": also corroborated third-party and memory-based questions. Always labelled.
   */
  view?: "verified" | "declared" | "comparison";
  yearFrom?: number;
  yearTo?: number;
  subjectId?: string;
}

export interface TopicMetrics {
  topicId: string;
  topic: string;
  chapterId: string;
  chapter: string;
  subjectId: string;
  subject: string;
  count: number;
  share: { numerator: number; denominator: number; value: number | null };
  recurrence: { papers: number; covered: number; value: number | null };
  marks: { sum: number; total: number; value: number | null } | null;
  years: YearCell[];
  volume: { total: number; byClass: Record<string, number> };
  secondaryTagged: number;
  questionIds: string[];
}
export interface YearCell {
  year: number;
  status: "covered" | "missing";
  count: number | null;
  denominator: number | null;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function computeAnalytics(
  input: { nodes: ANode[]; papers: APaper[]; questions: AQuestion[]; occurrences: AOccurrence[] },
  filters: AFilters = {},
) {
  const view = filters.view ?? "verified";
  const classes: readonly string[] =
    view === "verified"
      ? VERIFIED_CLASSES
      : view === "declared"
        ? DECLARED_CLASSES
        : COMPARISON_CLASSES;
  const nodes = input.nodes.filter((n) => !filters.subjectId || n.subjectId === filters.subjectId);
  const nodeOf = new Map(nodes.map((n) => [n.topicId, n]));

  const verifiedPapers = input.papers.filter(
    (p) => p.verificationStatus === "verified" || (view !== "verified" && p.declared),
  );
  // The range spans counted papers and any year a past-year question of this view claims, so years
  // we lack show as missing. (A practice page dated "2027" is not an exam year.)
  const years = [
    ...verifiedPapers.map((p) => p.year),
    ...input.questions
      .filter((q) => classes.includes(q.provenanceClass))
      .map((q) => q.year)
      .filter((y): y is number => y !== null),
  ];
  const yearFrom = filters.yearFrom ?? (years.length ? Math.min(...years) : null);
  const yearTo = filters.yearTo ?? (years.length ? Math.max(...years) : null);
  const inRange = (y: number) =>
    (yearFrom === null || y >= yearFrom) && (yearTo === null || y <= yearTo);
  const paperOf = new Map(input.papers.map((p) => [p.id, p]));

  const qualifies = (q: AQuestion) =>
    classes.includes(q.provenanceClass) &&
    (view === "comparison" ||
      q.verificationStatus === "verified" ||
      (view === "declared" && q.provenanceClass === "user_declared_pyq")) &&
    q.verificationStatus !== "disputed" &&
    q.verificationStatus !== "superseded";
  // A paper is covered only when at least one of its questions can be counted; a paper on file
  // with nothing countable yet is listed apart and its year still shows as missing.
  const withEvidence = new Set(
    input.questions.filter((q) => qualifies(q) && q.paperId).map((q) => q.paperId!),
  );
  const inRangePapers = verifiedPapers.filter((p) => inRange(p.year));
  const covered = inRangePapers.filter((p) => withEvidence.has(p.id));
  const papersWithoutQuestions = inRangePapers
    .filter((p) => !withEvidence.has(p.id))
    .map((p) => ({ id: p.id, year: p.year, session: p.session }));
  const coveredIds = new Set(covered.map((p) => p.id));
  /** Eligible for historical frequency: qualifying class AND in a covered paper. */
  const eligible = input.questions.filter(
    (q) => qualifies(q) && q.paperId !== null && coveredIds.has(q.paperId) && nodeOf.has(q.topicId),
  );
  const notInPaper = input.questions.filter(
    (q) => qualifies(q) && nodeOf.has(q.topicId) && (q.paperId === null || !paperOf.has(q.paperId)),
  ).length;
  const denominator = eligible.length;
  const marksReliable =
    denominator > 0 && eligible.every((q) => q.marks !== null && Number.isFinite(q.marks));
  const marksTotal = marksReliable ? eligible.reduce((n, q) => n + q.marks!, 0) : 0;

  const yearList: number[] = [];
  if (yearFrom !== null && yearTo !== null)
    for (let y = yearFrom; y <= yearTo; y++) yearList.push(y);
  const coveredByYear = new Map<number, string[]>();
  for (const p of covered) coveredByYear.set(p.year, [...(coveredByYear.get(p.year) ?? []), p.id]);
  const eligibleByYear = new Map<number, number>();
  for (const q of eligible) {
    const y = paperOf.get(q.paperId!)!.year;
    eligibleByYear.set(y, (eligibleByYear.get(y) ?? 0) + 1);
  }

  // Collected-content volume counts questions in the bank, not ones still waiting in review.
  const active = input.questions.filter((q) => nodeOf.has(q.topicId) && !q.pending);
  const pendingCounted = eligible.filter((q) => q.pending).length;
  const topics: TopicMetrics[] = nodes.map((n) => {
    const mine = eligible.filter((q) => q.topicId === n.topicId);
    const papers = new Set(mine.map((q) => q.paperId!));
    const vol = active.filter((q) => q.topicId === n.topicId);
    const byClass: Record<string, number> = {};
    for (const q of vol) byClass[q.provenanceClass] = (byClass[q.provenanceClass] ?? 0) + 1;
    const marksSum = marksReliable ? mine.reduce((s, q) => s + q.marks!, 0) : 0;
    return {
      ...n,
      count: mine.length,
      share: {
        numerator: mine.length,
        denominator,
        value: denominator ? round(mine.length / denominator) : null,
      },
      recurrence: {
        papers: papers.size,
        covered: covered.length,
        value: covered.length ? round(papers.size / covered.length) : null,
      },
      marks: marksReliable
        ? {
            sum: marksSum,
            total: marksTotal,
            value: marksTotal ? round(marksSum / marksTotal) : null,
          }
        : null,
      years: yearList.map((y) =>
        coveredByYear.has(y)
          ? {
              year: y,
              status: "covered" as const,
              count: mine.filter((q) => paperOf.get(q.paperId!)!.year === y).length,
              denominator: eligibleByYear.get(y) ?? 0,
            }
          : { year: y, status: "missing" as const, count: null, denominator: null },
      ),
      volume: { total: vol.length, byClass },
      secondaryTagged: active.filter((q) => q.secondaryTopicIds.includes(n.topicId)).length,
      questionIds: mine.map((q) => q.id).sort(),
    };
  });

  // Chapters: sum primary-topic counts; each question has one primary topic, so no double counting.
  const chapterMap = new Map<
    string,
    {
      chapterId: string;
      chapter: string;
      subject: string;
      ids: Set<string>;
      papers: Set<string>;
      marks: number;
      volume: number;
    }
  >();
  for (const t of topics) {
    const c = chapterMap.get(t.chapterId) ?? {
      chapterId: t.chapterId,
      chapter: t.chapter,
      subject: t.subject,
      ids: new Set<string>(),
      papers: new Set<string>(),
      marks: 0,
      volume: 0,
    };
    for (const id of t.questionIds) c.ids.add(id);
    for (const q of eligible.filter((x) => x.topicId === t.topicId)) {
      c.papers.add(q.paperId!);
      if (marksReliable) c.marks += q.marks!;
    }
    c.volume += t.volume.total;
    chapterMap.set(t.chapterId, c);
  }
  const chapters = [...chapterMap.values()].map((c) => ({
    chapterId: c.chapterId,
    chapter: c.chapter,
    subject: c.subject,
    count: c.ids.size,
    share: {
      numerator: c.ids.size,
      denominator,
      value: denominator ? round(c.ids.size / denominator) : null,
    },
    recurrence: {
      papers: c.papers.size,
      covered: covered.length,
      value: covered.length ? round(c.papers.size / covered.length) : null,
    },
    marks: marksReliable
      ? { sum: c.marks, total: marksTotal, value: marksTotal ? round(c.marks / marksTotal) : null }
      : null,
    volume: c.volume,
  }));

  // Coverage of the syllabus.
  const withQualifying = topics.filter((t) => t.count > 0).length;
  const volumeBuckets = {
    zero: topics.filter((t) => t.volume.total === 0).length,
    few: topics.filter((t) => t.volume.total > 0 && t.volume.total <= FEW_MAX).length,
    adequate: topics.filter((t) => t.volume.total > FEW_MAX).length,
  };

  // Source concentration over the eligible questions (falls back to all mapped questions).
  const base = new Set((eligible.length ? eligible : active).map((q) => q.id));
  const occ = input.occurrences.filter((o) => base.has(o.questionId));
  const byDomain = new Map<string, number>();
  for (const o of occ)
    byDomain.set(o.domain ?? "unknown", (byDomain.get(o.domain ?? "unknown") ?? 0) + 1);
  const domains = [...byDomain.entries()]
    .map(([domain, n]) => ({
      domain,
      occurrences: n,
      share: occ.length ? round(n / occ.length) : 0,
    }))
    .sort((a, b) => b.occurrences - a.occurrences);

  const provenance: Record<string, number> = {};
  for (const q of active) {
    const key =
      q.provenanceClass === "actual_pyq" && q.verificationStatus !== "verified"
        ? "actual_pyq_unverified"
        : q.provenanceClass;
    provenance[key] = (provenance[key] ?? 0) + 1;
  }

  const coveredYears = new Set(covered.map((p) => p.year)).size;
  const reviewedMappings = eligible.filter(
    (q) => q.mappingMethod === "reviewer" || q.mappingMethod === "seed",
  ).length;
  const confidence = {
    coveredPapers: covered.length,
    coveredYears,
    eligibleQuestions: denominator,
    verifiedShare: denominator
      ? round(eligible.filter((q) => q.verificationStatus === "verified").length / denominator)
      : null,
    /** Share of the counted questions that rest only on the learner's own declaration. */
    declaredShare: denominator
      ? round(
          eligible.filter((q) => q.provenanceClass === "user_declared_pyq").length / denominator,
        )
      : null,
    declaredPapers: covered.filter((p) => p.declared).length,
    reviewedMappingShare: denominator ? round(reviewedMappings / denominator) : null,
    duplicateRate: base.size ? round(Math.max(0, occ.length - base.size) / base.size) : null,
    sourceDiversity: byDomain.size,
    topSourceShare: domains[0]?.share ?? null,
    label:
      denominator === 0
        ? ("insufficient" as const)
        : covered.length < MIN_PAPERS || denominator < MIN_QUESTIONS
          ? ("limited" as const)
          : ("adequate" as const),
  };

  return {
    calcVersion: CALC_VERSION,
    filters: {
      view,
      classes: [...classes],
      yearFrom,
      yearTo,
      subjectId: filters.subjectId ?? null,
    },
    coverage: {
      papersWithoutQuestions,
      pendingCounted,
      coveredPapers: covered.map((p) => ({
        id: p.id,
        year: p.year,
        session: p.session,
        declared: !!p.declared,
      })),
      missingYears: yearList.filter((y) => !coveredByYear.has(y)),
      denominator,
      qualifyingWithoutPaper: notInPaper,
      marksReliable,
      marksTotal: marksReliable ? marksTotal : null,
      syllabusTopics: topics.length,
      topicsWithQualifying: withQualifying,
      coverageRatio: topics.length ? round(withQualifying / topics.length) : null,
      volumeBuckets,
      sources: domains,
      provenance,
      acquiredQuestions: active.length,
    },
    confidence,
    years: yearList.map((y) =>
      coveredByYear.has(y)
        ? {
            year: y,
            status: "covered" as const,
            papers: coveredByYear.get(y)!.length,
            questions: eligibleByYear.get(y) ?? 0,
          }
        : { year: y, status: "missing" as const, papers: 0, questions: null },
    ),
    chapters,
    topics,
  };
}
export type Analytics = ReturnType<typeof computeAnalytics>;

// ---------- Database side: load canonical records, snapshot results, serve the views ----------

export async function loadAnalyticsInput(db: Db, examId: string) {
  const tax = await loadTaxonomy(db, examId);
  const [papers, qs, maps] = await Promise.all([
    db.select().from(examPapers).where(eq(examPapers.examId, examId)),
    db
      .select({
        id: questions.id,
        topicId: questions.topicId,
        provenanceClass: questions.provenanceClass,
        verificationStatus: questions.verificationStatus,
        paperId: questions.paperId,
        year: questions.year,
        marks: questions.marks,
      })
      .from(questions)
      .where(and(eq(questions.examId, examId), eq(questions.active, true))),
    db
      .select({
        questionId: questionTopicMappings.questionId,
        method: questionTopicMappings.method,
        secondary: questionTopicMappings.secondaryTopicIds,
      })
      .from(questionTopicMappings)
      .where(eq(questionTopicMappings.status, "accepted")),
  ]);
  // Questions of a paper you declared that wait in review still show what the paper asked:
  // they count in exam statistics (labelled) even though they are not in practice yet.
  const waiting = await db
    .select({
      id: acqQuestions.id,
      topicId: acqQuestions.topicId,
      year: acqQuestions.year,
      attestation: acqSources.attestation,
    })
    .from(acqQuestions)
    .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
    .where(
      and(
        eq(acqQuestions.examId, examId),
        isNotNull(acqSources.attestation),
        isNotNull(acqQuestions.topicId),
        inArray(acqQuestions.state, ["pending_review", "needs_answer"]),
      ),
    );
  const mapOf = new Map(maps.map((m) => [m.questionId, m]));
  const ids = qs.map((q) => q.id);
  const occ = ids.length
    ? await db
        .select({
          questionId: questionSourceOccurrences.questionId,
          domain: questionSourceOccurrences.domain,
        })
        .from(questionSourceOccurrences)
        .where(inArray(questionSourceOccurrences.questionId, ids))
    : [];
  return {
    tax,
    input: {
      nodes: tax.nodes,
      papers: papers.map((p) => ({
        id: p.id,
        year: p.year,
        session: p.session,
        totalMarks: p.totalMarks,
        verificationStatus: p.verificationStatus,
        declared: p.declaredByUser,
      })),
      questions: [
        ...qs.map((q) => ({
          ...q,
          secondaryTopicIds: mapOf.get(q.id)?.secondary ?? [],
          mappingMethod: mapOf.get(q.id)?.method ?? null,
        })),
        ...waiting.map((w) => ({
          id: `cand-${w.id}`,
          topicId: w.topicId!,
          provenanceClass: "user_declared_pyq",
          verificationStatus: "unverified",
          paperId: w.attestation!.paperId,
          year: w.year,
          marks: null,
          secondaryTopicIds: [],
          mappingMethod: "keyword",
          pending: true,
        })),
      ],
      occurrences: occ,
    },
  };
}

const filterSchema = z.object({
  view: z.enum(["verified", "declared", "comparison"]).optional(),
  yearFrom: z.coerce.number().int().min(1990).max(2100).optional(),
  yearTo: z.coerce.number().int().min(1990).max(2100).optional(),
  subjectId: z.string().min(1).optional(),
});

/** Compute, and store a snapshot when the result changed, so "last calculated" is real and reproducible. */
export async function analyticsFor(db: Db, examId: string, filters: AFilters) {
  const { input } = await loadAnalyticsInput(db, examId);
  const a = computeAnalytics(input, filters);
  const filterKey = JSON.stringify(a.filters);
  const body = JSON.stringify({
    coverage: a.coverage,
    confidence: a.confidence,
    years: a.years,
    chapters: a.chapters,
    topics: a.topics,
  });
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
  const [last] = await db
    .select()
    .from(analyticsCoverage)
    .where(and(eq(analyticsCoverage.examId, examId), eq(analyticsCoverage.filterKey, filterKey)))
    .orderBy(desc(analyticsCoverage.computedAt))
    .limit(1);
  let computedAt = last?.computedAt;
  if (
    !last ||
    (last.data as { hash?: string }).hash !== hash ||
    last.calcVersion !== CALC_VERSION
  ) {
    const now = new Date();
    await db.insert(analyticsCoverage).values({
      examId,
      calcVersion: CALC_VERSION,
      filterKey,
      filters: a.filters,
      data: { hash, coverage: a.coverage, confidence: a.confidence, years: a.years },
      computedAt: now,
    });
    await db
      .delete(topicAnalyticsSnapshots)
      .where(
        and(
          eq(topicAnalyticsSnapshots.examId, examId),
          eq(topicAnalyticsSnapshots.filterKey, filterKey),
        ),
      );
    if (a.topics.length)
      await db.insert(topicAnalyticsSnapshots).values(
        a.topics.map((t) => ({
          examId,
          calcVersion: CALC_VERSION,
          filterKey,
          filters: a.filters,
          topicId: t.topicId,
          metrics: {
            count: t.count,
            share: t.share,
            recurrence: t.recurrence,
            marks: t.marks,
            years: t.years,
            volume: t.volume,
          },
          computedAt: now,
        })),
      );
    computedAt = now;
  }
  return { ...a, calculatedAt: computedAt!.toISOString(), resultHash: hash };
}

const DISCOVERY_TEMPLATES = [
  "{exam} {topic} questions",
  "{exam} previous year paper {subject} {topic}",
];

export function analyticsRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/intel/analytics", async (req) => {
    const p = await requireProfile(db);
    const f = parse(filterSchema, req.query);
    return analyticsFor(db, p.examId, f);
  });

  /** Drill-down: the questions behind a topic's numbers, and every source each was seen at. */
  app.get("/api/intel/topics/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const f = parse(filterSchema, req.query);
    const a = await analyticsFor(db, p.examId, f);
    const t = a.topics.find((x) => x.topicId === id);
    if (!t) throw notFound("Topic");
    const rows = await db
      .select({
        id: questions.id,
        stem: questions.stem,
        provenanceClass: questions.provenanceClass,
        verificationStatus: questions.verificationStatus,
        year: questions.year,
        session: questions.session,
        paperId: questions.paperId,
        marks: questions.marks,
      })
      .from(questions)
      .where(
        and(eq(questions.examId, p.examId), eq(questions.topicId, id), eq(questions.active, true)),
      );
    const occ = rows.length
      ? await db
          .select()
          .from(questionSourceOccurrences)
          .where(
            inArray(
              questionSourceOccurrences.questionId,
              rows.map((r) => r.id),
            ),
          )
      : [];
    const counted = new Set(t.questionIds);
    const waitingIds = t.questionIds.filter((x) => x.startsWith("cand-")).map((x) => x.slice(5));
    const waiting = waitingIds.length
      ? await db
          .select({
            id: acqQuestions.id,
            stem: acqQuestions.stem,
            page: acqQuestions.page,
            questionNumber: acqQuestions.questionNumber,
            year: acqQuestions.year,
            session: acqQuestions.session,
            url: acqSources.canonicalUrl,
            title: acqSources.title,
            paperId: sql<string>`${acqSources.attestation}->>'paperId'`,
          })
          .from(acqQuestions)
          .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
          .where(inArray(acqQuestions.id, waitingIds))
      : [];
    return {
      topic: t,
      filters: a.filters,
      calculatedAt: a.calculatedAt,
      questions: [
        ...waiting.map((w) => ({
          id: `cand-${w.id}`,
          stem: w.stem,
          provenanceClass: "user_declared_pyq",
          verificationStatus: "waiting in review (not in practice yet)",
          year: w.year,
          session: w.session,
          paperId: w.paperId,
          marks: null,
          countedInFrequency: true,
          sources: [
            {
              url: w.url,
              domain: "your upload: " + (w.title ?? "file"),
              page: w.page,
              questionNumber: w.questionNumber,
              corroboration: "original",
            },
          ],
        })),
        ...rows
          .map((r) => ({
            ...r,
            countedInFrequency: counted.has(r.id),
            sources: occ
              .filter((o) => o.questionId === r.id)
              .map((o) => ({
                url: o.sourceUrl,
                domain: o.domain,
                page: o.page,
                questionNumber: o.questionNumber,
                corroboration: o.corroboration,
              })),
          }))
          .sort((x, y) => Number(y.countedInFrequency) - Number(x.countedInFrequency)),
      ],
    };
  });

  /** Syllabus topics with no or few questions, with searches that could fill them (V1.2-7). */
  app.get("/api/intel/gaps", async () => {
    const p = await requireProfile(db);
    const a = await analyticsFor(db, p.examId, {});
    const exam = p.examId === "imu-cet" ? "IMU CET" : p.examId;
    const gaps = a.topics
      .filter((t) => t.volume.total <= FEW_MAX)
      .sort((x, y) => x.volume.total - y.volume.total)
      .map((t) => ({
        topicId: t.topicId,
        topic: t.topic,
        chapter: t.chapter,
        subject: t.subject,
        volume: t.volume.total,
        verifiedPyq: t.count,
        state: t.volume.total === 0 ? "no content" : "low sample",
        queries: DISCOVERY_TEMPLATES.map((q) =>
          q
            .replace("{exam}", exam)
            .replace("{topic}", t.topic)
            .replace("{subject}", t.subject.replace(/ [(].*$/, "")),
        ),
      }));
    return { gaps, calculatedAt: a.calculatedAt, fewMax: FEW_MAX };
  });

  /** Start a discovery run that searches for the chosen gap topics first. */
  app.post("/api/intel/gaps/discover", async (req) => {
    const p = await requireProfile(db);
    const b = parse(
      z.object({ queries: z.array(z.string().trim().min(3).max(200)).min(1).max(20) }).strict(),
      req.body,
    );
    const job = startJob(db, p.examId, "acquire", {
      queries: b.queries.length + 4,
      extraQueries: b.queries,
    });
    return { ok: true, startedAt: job.startedAt.toISOString() };
  });

  /** Question explorer with the PRD's filters (V1.2-7). */
  app.get("/api/intel/questions", async (req) => {
    const p = await requireProfile(db);
    const f = parse(
      z.object({
        year: z.coerce.number().int().optional(),
        subjectId: z.string().optional(),
        chapterId: z.string().optional(),
        topicId: z.string().optional(),
        provenanceClass: z.string().optional(),
        verificationStatus: z.string().optional(),
        difficulty: z.string().optional(),
        domain: z.string().optional(),
        attempted: z.enum(["yes", "no"]).optional(),
        q: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
      req.query,
    );
    const { input, tax } = await loadAnalyticsInput(db, p.examId);
    const nodeOf = new Map(tax.nodes.map((n) => [n.topicId, n]));
    const all = await db
      .select({
        id: questions.id,
        stem: questions.stem,
        topicId: questions.topicId,
        provenanceClass: questions.provenanceClass,
        verificationStatus: questions.verificationStatus,
        difficulty: questions.difficulty,
        year: questions.year,
        paperId: questions.paperId,
        marks: questions.marks,
      })
      .from(questions)
      .where(and(eq(questions.examId, p.examId), eq(questions.active, true)));
    const attempted = new Set(
      (
        await db
          .selectDistinct({ q: answers.questionId })
          .from(answers)
          .where(eq(answers.userId, p.id))
      ).map((r) => r.q),
    );
    const domainsOf = new Map<string, string[]>();
    for (const o of input.occurrences)
      domainsOf.set(o.questionId, [...(domainsOf.get(o.questionId) ?? []), o.domain ?? "unknown"]);
    const needle = f.q?.toLowerCase();
    const rows = all.filter((r) => {
      const n = nodeOf.get(r.topicId);
      return (
        (f.year === undefined || r.year === f.year) &&
        (!f.subjectId || n?.subjectId === f.subjectId) &&
        (!f.chapterId || n?.chapterId === f.chapterId) &&
        (!f.topicId || r.topicId === f.topicId) &&
        (!f.provenanceClass || r.provenanceClass === f.provenanceClass) &&
        (!f.verificationStatus || r.verificationStatus === f.verificationStatus) &&
        (!f.difficulty || r.difficulty === f.difficulty) &&
        (!f.domain || (domainsOf.get(r.id) ?? []).includes(f.domain)) &&
        (!f.attempted || attempted.has(r.id) === (f.attempted === "yes")) &&
        (!needle || r.stem.toLowerCase().includes(needle))
      );
    });
    return {
      total: rows.length,
      questions: rows.slice(0, f.limit).map((r) => ({
        ...r,
        topic: nodeOf.get(r.topicId)?.topic ?? null,
        chapter: nodeOf.get(r.topicId)?.chapter ?? null,
        subject: nodeOf.get(r.topicId)?.subject ?? null,
        attempted: attempted.has(r.id),
        domains: [...new Set(domainsOf.get(r.id) ?? [])],
      })),
    };
  });
}
