/**
 * Past papers you uploaded, and how a question becomes verified (PRD v1.2
 * V1.2-4, V1.2-5, V1.2-9).
 *
 * - Declaring an upload ("this is the actual IMU-CET 2025 paper") is your own
 *   statement. Its questions get the class user_declared_pyq and a paper
 *   record marked declared_by_user. They count only in the analytics views
 *   that say so; the verified view never includes them.
 * - Verifying a question records how it was checked (matches the official
 *   answer key, matches a second independent source, or checked by you) in
 *   question_verifications, with the class and status before and after.
 */
import type { FastifyInstance } from "fastify";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { ProvenanceClass } from "@studyos/shared";
import { provenanceFor } from "../acquire/classify";
import type { Db } from "../db/client";
import {
  acqQuestions,
  acqSources,
  examPapers,
  exams,
  questionVerifications,
  questions,
  type VerificationMethod,
} from "../db/schema";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";

/** Classes that say "this was asked in a real exam" and can be confirmed against an official key. */
const PYQ_LIKE: ProvenanceClass[] = [
  "user_declared_pyq",
  "third_party_pyq",
  "third_party_pyq_corroborated",
  "memory_based",
  "actual_pyq",
];

export const paperIdFor = (examId: string, year: number, session: string | null) =>
  `${examId}-${year}${
    session
      ? `-${session
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")}`
      : ""
  }`;

const declareSchema = z
  .object({
    year: z.number().int().min(1990).max(2100),
    session: z.string().trim().max(40).nullish(),
    note: z.string().trim().max(500).nullish(),
  })
  .strict();

/** Mark an uploaded file as an actual past paper of the learner's exam. */
export async function declarePaper(
  db: Db,
  examId: string,
  sourceId: string,
  b: z.infer<typeof declareSchema>,
) {
  const [src] = await db
    .select()
    .from(acqSources)
    .where(and(eq(acqSources.id, sourceId), eq(acqSources.examId, examId)));
  if (!src) throw notFound("Upload");
  if (src.sourceType !== "user_submitted")
    throw new HttpError(400, "not_an_upload", "Only files you uploaded can be declared by you.");
  const session = b.session || null;
  const paperId = paperIdFor(examId, b.year, session);
  const [exam] = await db.select({ name: exams.name }).from(exams).where(eq(exams.id, examId));
  const now = new Date();
  // A previous declaration of this file for another year or session is replaced.
  if (src.attestation && src.attestation.paperId !== paperId)
    await undeclarePaper(db, examId, sourceId);
  await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(examPapers).where(eq(examPapers.id, paperId));
    if (!existing)
      await tx.insert(examPapers).values({
        id: paperId,
        examId,
        year: b.year,
        session,
        title: `${exam?.name ?? examId} ${b.year}${session ? ` (${session})` : ""}`,
        sourceUrl: src.canonicalUrl,
        verificationStatus: "unverified",
        declaredByUser: true,
        acqSourceId: src.id,
        declaredAt: now,
        notes: `Declared by you from your upload "${src.title ?? "file"}".${b.note ? ` Note: ${b.note}` : ""}`,
      });
    // A paper already verified from an official source keeps its status; your copy is linked to it.
    await tx
      .update(acqSources)
      .set({
        year: b.year,
        session,
        attestation: {
          kind: "actual_pyq",
          year: b.year,
          session,
          paperId,
          declaredAt: now.toISOString(),
          note: b.note || null,
        },
      })
      .where(eq(acqSources.id, src.id));
    await tx
      .update(acqQuestions)
      .set({ provenanceClass: "user_declared_pyq", year: b.year, session })
      .where(eq(acqQuestions.sourceId, src.id));
    const linked = tx
      .select({ id: acqQuestions.questionId })
      .from(acqQuestions)
      .where(and(eq(acqQuestions.sourceId, src.id), isNotNull(acqQuestions.questionId)));
    await tx
      .update(questions)
      .set({ paperId, year: b.year, session })
      .where(inArray(questions.id, linked));
    // Never lower a stronger label (an official or corroborated question stays as it is).
    await tx
      .update(questions)
      .set({ provenanceClass: "user_declared_pyq" })
      .where(
        and(
          inArray(questions.id, linked),
          sql`${questions.provenanceClass} not in ('actual_pyq', 'third_party_pyq_corroborated')`,
        ),
      );
  });
  return { paperId };
}

/** Take back a declaration: the file's questions return to the label their source gives them. */
export async function undeclarePaper(db: Db, examId: string, sourceId: string) {
  const [src] = await db
    .select()
    .from(acqSources)
    .where(and(eq(acqSources.id, sourceId), eq(acqSources.examId, examId)));
  if (!src) throw notFound("Upload");
  if (!src.attestation) return { ok: true };
  const paperId = src.attestation.paperId;
  const cls = provenanceFor(src.sourceType, src.title ?? "", src.canonicalUrl, "");
  await db.transaction(async (tx) => {
    const linked = tx
      .select({ id: acqQuestions.questionId })
      .from(acqQuestions)
      .where(and(eq(acqQuestions.sourceId, src.id), isNotNull(acqQuestions.questionId)));
    await tx
      .update(questions)
      .set({ provenanceClass: cls })
      .where(
        and(inArray(questions.id, linked), eq(questions.provenanceClass, "user_declared_pyq")),
      );
    await tx
      .update(questions)
      .set({ paperId: null, year: null, session: null })
      .where(and(inArray(questions.id, linked), eq(questions.paperId, paperId)));
    await tx
      .update(acqQuestions)
      .set({ provenanceClass: cls, year: null, session: null })
      .where(eq(acqQuestions.sourceId, src.id));
    await tx
      .update(acqSources)
      .set({ attestation: null, year: null, session: null })
      .where(eq(acqSources.id, src.id));
    const [still] = await tx
      .select({ id: questions.id })
      .from(questions)
      .where(eq(questions.paperId, paperId))
      .limit(1);
    if (!still)
      await tx
        .delete(examPapers)
        .where(and(eq(examPapers.id, paperId), eq(examPapers.declaredByUser, true)));
  });
  return { ok: true };
}

const verifySchema = z
  .object({
    method: z.enum(["official_key", "second_source", "manual_check"]),
    note: z.string().trim().max(500).nullish(),
    evidenceUrl: z.url().max(500).nullish(),
  })
  .strict()
  .refine((b) => b.method === "manual_check" || !!(b.note || b.evidenceUrl), {
    message: "Say where the official key or second source is (a note or a link).",
  });

/** What a verification does to a question's label (shown in the UI before you confirm). */
export function verificationEffect(
  cls: ProvenanceClass,
  method: VerificationMethod,
): ProvenanceClass {
  if (method === "official_key" && PYQ_LIKE.includes(cls)) return "actual_pyq";
  if (method === "second_source" && cls === "third_party_pyq")
    return "third_party_pyq_corroborated";
  return cls;
}

export async function verifyQuestion(
  db: Db,
  examId: string,
  id: string,
  b: { method: VerificationMethod; note?: string | null; evidenceUrl?: string | null },
) {
  const [q] = await db
    .select()
    .from(questions)
    .where(and(eq(questions.id, id), eq(questions.examId, examId)));
  if (!q) throw notFound("Question");
  const toClass = verificationEffect(q.provenanceClass, b.method);
  await db.transaction(async (tx) => {
    await tx.insert(questionVerifications).values({
      questionId: q.id,
      method: b.method,
      note: b.note || null,
      evidenceUrl: b.evidenceUrl || null,
      fromClass: q.provenanceClass,
      toClass,
      fromStatus: q.verificationStatus,
      toStatus: "verified",
    });
    await tx
      .update(questions)
      .set({
        provenanceClass: toClass,
        verificationStatus: "verified",
        verificationMethod: b.method,
      })
      .where(eq(questions.id, q.id));
  });
  return { questionId: q.id, fromClass: q.provenanceClass, toClass, status: "verified" as const };
}

export function paperRoutes(app: FastifyInstance, db: Db) {
  /** Your uploaded files, what you declared them to be, and how many of their questions are in the bank. */
  app.get("/api/papers/uploads", async () => {
    const p = await requireProfile(db);
    const srcs = await db
      .select()
      .from(acqSources)
      .where(and(eq(acqSources.examId, p.examId), eq(acqSources.sourceType, "user_submitted")));
    const counts = srcs.length
      ? await db
          .select({
            sourceId: acqQuestions.sourceId,
            state: acqQuestions.state,
            n: sql<number>`count(*)::int`,
          })
          .from(acqQuestions)
          .where(
            inArray(
              acqQuestions.sourceId,
              srcs.map((s) => s.id),
            ),
          )
          .groupBy(acqQuestions.sourceId, acqQuestions.state)
      : [];
    const papers = await db.select().from(examPapers).where(eq(examPapers.examId, p.examId));
    return {
      uploads: srcs
        .map((s) => {
          const byState = Object.fromEntries(
            counts.filter((c) => c.sourceId === s.id).map((c) => [c.state, c.n]),
          ) as Record<string, number>;
          const paper = s.attestation ? papers.find((x) => x.id === s.attestation!.paperId) : null;
          return {
            id: s.id,
            title: s.title,
            addedAt: s.fetchedAt?.toISOString() ?? null,
            questionsFound: Object.values(byState).reduce((a, b) => a + b, 0),
            inBank: byState.approved ?? 0,
            waitingReview: (byState.pending_review ?? 0) + (byState.needs_answer ?? 0),
            declared: s.attestation
              ? {
                  year: s.attestation.year,
                  session: s.attestation.session,
                  paperId: s.attestation.paperId,
                  declaredAt: s.attestation.declaredAt,
                  note: s.attestation.note,
                  paperVerified: paper?.verificationStatus === "verified",
                }
              : null,
          };
        })
        .sort((a, b) => (a.title ?? "").localeCompare(b.title ?? "")),
    };
  });

  app.post("/api/papers/uploads/:id/declare", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    return declarePaper(db, p.examId, id, parse(declareSchema, req.body));
  });

  app.post("/api/papers/uploads/:id/undeclare", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    return undeclarePaper(db, p.examId, id);
  });

  app.post("/api/intel/questions/:id/verify", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    return verifyQuestion(db, p.examId, id, parse(verifySchema, req.body));
  });

  app.get("/api/intel/questions/:id/verifications", async (req) => {
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    return {
      history: await db
        .select()
        .from(questionVerifications)
        .where(eq(questionVerifications.questionId, id))
        .orderBy(questionVerifications.at),
    };
  });

  /**
   * Verify a whole paper at once. With the official answer key the paper itself
   * becomes verified and its declared questions become actual past-year questions.
   */
  app.post("/api/papers/:paperId/verify", async (req) => {
    const p = await requireProfile(db);
    const { paperId } = parse(z.object({ paperId: z.string().min(1) }), req.params);
    const b = parse(verifySchema, req.body);
    const [paper] = await db
      .select()
      .from(examPapers)
      .where(and(eq(examPapers.id, paperId), eq(examPapers.examId, p.examId)));
    if (!paper) throw notFound("Paper");
    const qs = await db
      .select({ id: questions.id })
      .from(questions)
      .where(and(eq(questions.paperId, paperId), eq(questions.active, true)));
    for (const q of qs) await verifyQuestion(db, p.examId, q.id, b);
    if (b.method === "official_key")
      await db
        .update(examPapers)
        .set({
          verificationStatus: "verified",
          notes:
            `${paper.notes ?? ""} Verified ${new Date().toISOString().slice(0, 10)} against the official key: ${b.note ?? b.evidenceUrl}.`.trim(),
        })
        .where(eq(examPapers.id, paperId));
    return { verified: qs.length, paperVerified: b.method === "official_key" };
  });
}
