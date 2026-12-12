/**
 * The simple Exam intelligence screen: chapters ranked by how often they came up
 * in past papers, how strong you are in each from your own practice, and a short
 * "study these first" list (asked a lot, and you are not strong in it yet).
 *
 * Counts come from verified papers plus papers you declared yourself (labelled);
 * when you have declared none, from verified papers only.
 */
import type { FastifyInstance } from "fastify";
import { eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { acqQuestions, acqSources, examPapers, questions } from "../db/schema";
import { notFound, parse } from "../lib/http";
import type { Db } from "../db/client";
import { requireProfile } from "../lib/user";
import { analyticsFor } from "./analytics";

type Strength = "strong" | "okay" | "weak" | "not_practised";

export function strengthOf(attempted: number, correct: number): Strength {
  if (attempted < 5) return "not_practised";
  const acc = correct / attempted;
  return acc >= 0.75 ? "strong" : acc >= 0.5 ? "okay" : "weak";
}

/** Past-paper statistics to plan from: verified papers plus papers you declared, else verified only. */
export async function basisAnalytics(db: Db, examId: string) {
  const declared = await analyticsFor(db, examId, { view: "declared" });
  return declared.confidence.declaredPapers > 0 ? declared : analyticsFor(db, examId, {});
}

/** The past-paper questions of one chapter that the counts are built from, newest paper first. */
export async function chapterPyqs(db: Db, examId: string, chapterId: string) {
  const p = { examId };
  const a = await basisAnalytics(db, p.examId);
  const ch = a.chapters.find((c) => c.chapterId === chapterId);
  if (!ch) throw notFound("Chapter");
  const ids = a.topics.filter((t) => t.chapterId === chapterId).flatMap((t) => t.questionIds);
  const bankIds = ids.filter((x) => !x.startsWith("cand-"));
  const candIds = ids.filter((x) => x.startsWith("cand-")).map((x) => x.slice(5));
  const papers = new Map(
    (await db.select().from(examPapers).where(eq(examPapers.examId, p.examId))).map((x) => [
      x.id,
      x,
    ]),
  );
  const inBank = bankIds.length
    ? await db
        .select({
          id: questions.id,
          stem: questions.stem,
          options: questions.options,
          paperId: questions.paperId,
          year: questions.year,
          session: questions.session,
          number: acqQuestions.questionNumber,
        })
        .from(questions)
        .leftJoin(acqQuestions, eq(acqQuestions.questionId, questions.id))
        .where(inArray(questions.id, bankIds))
    : [];
  const waiting = candIds.length
    ? await db
        .select({
          id: acqQuestions.id,
          stem: acqQuestions.stem,
          options: acqQuestions.options,
          year: acqQuestions.year,
          session: acqQuestions.session,
          number: acqQuestions.questionNumber,
          paperId: sql<string>`${acqSources.attestation}->>'paperId'`,
        })
        .from(acqQuestions)
        .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
        .where(inArray(acqQuestions.id, candIds))
    : [];
  const paperLabel = (id: string | null, year: number | null, session: string | null) => {
    const pp = id ? papers.get(id) : undefined;
    return {
      year: pp?.year ?? year,
      session: pp?.session ?? session,
      declared: pp?.declaredByUser ?? false,
    };
  };
  const list = [
    ...inBank.map((q) => ({
      id: q.id,
      stem: q.stem,
      options: q.options,
      inPractice: true,
      number: q.number,
      ...paperLabel(q.paperId, q.year, q.session),
    })),
    ...waiting.map((q) => ({
      id: `cand-${q.id}`,
      stem: q.stem,
      options: q.options,
      inPractice: false,
      number: q.number,
      ...paperLabel(q.paperId, q.year, q.session),
    })),
  ].sort(
    (x, y) =>
      (y.year ?? 0) - (x.year ?? 0) ||
      (x.session ?? "").localeCompare(y.session ?? "") ||
      (Number((x.number ?? "").replace(/\D/g, "")) || 0) -
        (Number((y.number ?? "").replace(/\D/g, "")) || 0),
  );
  // One question per paper and number: a paper uploaded twice must not show twice.
  const seen = new Set<string>();
  const unique = list.filter((q) => {
    const k = `${q.year}|${q.session}|${q.number}|${q.stem.slice(0, 40)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return {
    chapter: ch.chapter,
    subject: ch.subject.replace(/ [(].*$/, ""),
    count: unique.length,
    inPractice: unique.filter((q) => q.inPractice).length,
    questions: unique,
  };
}

export async function examSummary(db: Db, examId: string, userId: string | null) {
  const p = { examId, id: userId ?? "00000000-0000-0000-0000-000000000000" };
  const a = await basisAnalytics(db, p.examId);
  const r = (await db.execute(sql`
    select t.chapter_id,
      count(*) filter (where a.selected is not null)::int as attempted,
      count(*) filter (where a.selected is not null and a.selected = aq.answer_key)::int as correct
    from answer_attempts a
    join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
    join questions q on q.id = a.question_id
    join topics t on t.id = q.topic_id
    where a.user_id = ${p.id}
    group by 1`)) as unknown as
    | { rows: { chapter_id: string; attempted: number; correct: number }[] }
    | { chapter_id: string; attempted: number; correct: number }[];
  const mine = new Map((Array.isArray(r) ? r : r.rows).map((x) => [x.chapter_id, x]));
  const bank = new Map<string, number>();
  for (const t of a.topics) bank.set(t.chapterId, (bank.get(t.chapterId) ?? 0) + t.volume.total);

  const chapters = a.chapters
    .filter((c) => c.count > 0)
    .map((c) => {
      const m = mine.get(c.chapterId);
      const attempted = m?.attempted ?? 0;
      const correct = m?.correct ?? 0;
      return {
        chapterId: c.chapterId,
        chapter: c.chapter,
        subject: c.subject.replace(/ [(].*$/, ""),
        pastQuestions: c.count,
        papers: c.recurrence.papers,
        practiceQuestions: bank.get(c.chapterId) ?? 0,
        /** Past-paper questions of this chapter that have an answer, ready to practise. */
        pyqIds: a.topics
          .filter((t) => t.chapterId === c.chapterId)
          .flatMap((t) => t.questionIds)
          .filter((x) => !x.startsWith("cand-")),
        topicIds: a.topics
          .filter((t) => t.chapterId === c.chapterId && t.volume.total > 0)
          .map((t) => t.topicId),
        attempted,
        accuracy: attempted ? Math.round((correct / attempted) * 100) : null,
        strength: strengthOf(attempted, correct),
      };
    })
    .sort(
      (x, y) =>
        y.pastQuestions - x.pastQuestions ||
        y.papers - x.papers ||
        x.chapter.localeCompare(y.chapter),
    );
  const studyFirst = chapters
    .filter((c) => c.pastQuestions > 0 && c.strength !== "strong")
    .sort(
      (x, y) =>
        Number(x.strength === "okay") - Number(y.strength === "okay") ||
        y.pastQuestions - x.pastQuestions,
    )
    .slice(0, 5);
  return {
    basis: {
      declared: a.filters.view === "declared",
      papers: a.coverage.coveredPapers
        .map((p) => ({
          year: p.year,
          session: p.session,
          declared: p.declared,
        }))
        .sort((x, y) => x.year - y.year || (x.session ?? "").localeCompare(y.session ?? "")),
      questions: a.coverage.denominator,
    },
    chapters,
    studyFirst,
    note: "Past papers show what was asked before. They never predict an exact question.",
  };
}

export function examSummaryRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/intel/summary", async () => {
    const p = await requireProfile(db);
    return examSummary(db, p.examId, p.id);
  });
  app.get("/api/intel/chapters/:id/pyqs", async (req) => {
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const p = await requireProfile(db);
    return chapterPyqs(db, p.examId, id);
  });
}
