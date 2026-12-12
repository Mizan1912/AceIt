/**
 * The question bank: every question practice can draw on, for the current exam.
 * List with filters and counts, edit the answer or topic, remove a question.
 * Removing keeps the row (active = false) so earlier attempts still make sense.
 */
import type { FastifyInstance } from "fastify";
import { eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { PROVENANCE_CLASSES } from "@studyos/shared";
import type { Db } from "../db/client";
import { acqQuestions, questions } from "../db/schema";
import { HttpError, notFound, parse } from "../lib/http";
import { currentProfile } from "../lib/user";
import { examTopics } from "../acquire/exam-topics";

export const ORIGINS = ["official", "third_party", "yours", "studyos"] as const;

/** One row per active bank question, with topic path and where it came from. */
const base = (examId: string) => sql`
  with b as (
    select q.id, q.stem, q.options, q.answer_key, q.explanation, q.figure, q.provenance_class,
      q.verification_status, q.year, q.topic_id,
      t.name as topic_name, c.name as chapter_name, c.id as chapter_id,
      s.id as subject_id, s.name as subject_name,
      coalesce(asrc.id::text, ps.id, 'studyos') as source_key,
      coalesce(asrc.title, asrc.canonical_url, ps.title, 'StudyOS') as source_title,
      coalesce(asrc.canonical_url, ps.url) as source_url,
      coalesce(asrc.publisher, ps.publisher, 'StudyOS') as publisher,
      aq.page, aq.question_number,
      case
        when asrc.source_type = 'user_submitted' then 'yours'
        when asrc.source_type = 'official' or ps.kind = 'official' then 'official'
        when asrc.id is not null or ps.kind = 'secondary' then 'third_party'
        else 'studyos'
      end as origin
    from questions q
    join topics t on t.id = q.topic_id
    join chapters c on c.id = t.chapter_id
    join subjects s on s.id = c.subject_id
    left join acq_questions aq on aq.question_id = q.id
    left join acq_sources asrc on asrc.id = aq.source_id
    left join question_provenance qp on qp.question_id = q.id and aq.id is null
    left join sources ps on ps.id = qp.source_ids[1]
    where q.exam_id = ${examId} and q.active
  )`;

const listQuery = z.object({
  subject: z.string().max(100).optional(),
  chapter: z.string().max(100).optional(),
  topic: z.string().max(100).optional(),
  label: z.enum(PROVENANCE_CLASSES).optional(),
  origin: z.enum(ORIGINS).optional(),
  verified: z.enum(["yes", "no"]).optional(),
  source: z.string().max(200).optional(),
  search: z.string().max(200).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
type ListQuery = z.infer<typeof listQuery>;

/** WHERE for the filters, leaving out one (so each filter's counts show what picking it would give). */
function where(q: ListQuery, skip?: keyof ListQuery): SQL {
  const parts: SQL[] = [sql`true`];
  if (q.subject && skip !== "subject") parts.push(sql`subject_id = ${q.subject}`);
  if (q.chapter && skip !== "chapter") parts.push(sql`chapter_id = ${q.chapter}`);
  if (q.topic && skip !== "topic") parts.push(sql`topic_id = ${q.topic}`);
  if (q.label && skip !== "label") parts.push(sql`provenance_class = ${q.label}`);
  if (q.origin && skip !== "origin") parts.push(sql`origin = ${q.origin}`);
  if (q.verified && skip !== "verified")
    parts.push(
      q.verified === "yes"
        ? sql`verification_status = 'verified'`
        : sql`verification_status <> 'verified'`,
    );
  if (q.source && skip !== "source") parts.push(sql`source_key = ${q.source}`);
  if (q.search) {
    const like = `%${q.search.replace(/[%_\\]/g, "\\$&")}%`;
    parts.push(
      sql`(stem ilike ${like} or options::text ilike ${like} or topic_name ilike ${like})`,
    );
  }
  return sql.join(parts, sql` and `);
}

type Row = Record<string, unknown>;
const rows = async (db: Db, q: SQL) => {
  const r = (await db.execute(q)) as unknown as { rows?: Row[] } | Row[];
  return Array.isArray(r) ? r : (r.rows ?? []);
};

async function examIdOf(db: Db) {
  const p = await currentProfile(db);
  if (!p?.examId) throw new HttpError(400, "no_exam", "Choose your exam first.");
  return p.examId;
}

export function bankRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/bank/questions", async (req) => {
    const q = parse(listQuery, req.query);
    const examId = await examIdOf(db);
    const b = base(examId);
    const facet = (col: string, label: string, skip: keyof ListQuery) =>
      rows(
        db,
        sql`${b} select ${sql.raw(col)} as id, ${sql.raw(label)} as name, count(*)::int as n
            from b where ${where(q, skip)} group by 1, 2 order by 2`,
      );
    const [list, total, subjects, chapters, topicsF, labels, origins, verified, sourcesF] =
      await Promise.all([
        rows(
          db,
          sql`${b} select * from b where ${where(q)}
              order by subject_name, chapter_name, topic_name, source_title, page nulls last,
                nullif(regexp_replace(coalesce(question_number, ''), '\\D', '', 'g'), '')::int nulls last, id
              limit ${q.limit} offset ${q.offset}`,
        ),
        rows(db, sql`${b} select count(*)::int as n from b where ${where(q)}`),
        facet("subject_id", "subject_name", "subject"),
        q.subject ? facet("chapter_id", "chapter_name", "chapter") : Promise.resolve([]),
        q.chapter ? facet("topic_id", "topic_name", "topic") : Promise.resolve([]),
        facet("provenance_class", "provenance_class", "label"),
        facet("origin", "origin", "origin"),
        facet(
          "case when verification_status = 'verified' then 'yes' else 'no' end",
          "case when verification_status = 'verified' then 'yes' else 'no' end",
          "verified",
        ),
        facet("source_key", "source_title", "source"),
      ]);
    return {
      total: (total[0]?.n as number) ?? 0,
      questions: list.map((r) => ({
        id: r.id as string,
        stem: r.stem as string,
        options: r.options as { key: string; text: string }[],
        answerKey: r.answer_key as string,
        explanation: (r.explanation as string | null) ?? null,
        figureUrl: r.figure ? `/api/figures/${r.figure as string}` : null,
        provenanceClass: r.provenance_class as string,
        verificationStatus: r.verification_status as string,
        year: (r.year as number | null) ?? null,
        topicId: r.topic_id as string,
        topicName: r.topic_name as string,
        chapterName: r.chapter_name as string,
        subjectName: r.subject_name as string,
        origin: r.origin as string,
        sourceTitle: r.source_title as string,
        sourceUrl: (r.source_url as string | null) ?? null,
        publisher: r.publisher as string,
        page: (r.page as number | null) ?? null,
        questionNumber: (r.question_number as string | null) ?? null,
      })),
      facets: {
        subjects,
        chapters,
        topics: topicsF,
        labels,
        origins,
        verified,
        sources: sourcesF,
      },
    };
  });

  app.patch<{ Params: { id: string } }>("/api/bank/questions/:id", async (req) => {
    const b = parse(
      z.object({
        answerKey: z
          .string()
          .regex(/^[A-F]$/)
          .optional(),
        topicId: z.string().min(1).max(200).optional(),
        /** A person looked at it and confirms it is right. */
        verified: z.boolean().optional(),
      }),
      req.body,
    );
    const [q] = await db.select().from(questions).where(eq(questions.id, req.params.id));
    if (!q || !q.active) throw notFound("Question");
    if (!q.id.startsWith("acq-"))
      throw new HttpError(
        400,
        "built_in",
        "This is a built-in StudyOS question; it is reset from the content files on every setup. Change it in packages/content instead.",
      );
    if (b.answerKey && !q.options.some((o) => o.key === b.answerKey))
      throw new HttpError(400, "bad_answer", `${b.answerKey} is not one of the options.`);
    if (b.topicId) {
      // Only topics of this exam's syllabus (or its "Not sorted yet" buckets).
      const mine = await examTopics(db, q.examId);
      if (!mine.some((t) => t.id === b.topicId)) throw notFound("Topic");
    }
    // Choosing the answer yourself counts as checking it.
    const verification =
      b.verified === false
        ? "unverified"
        : b.verified || b.answerKey
          ? "verified"
          : q.verificationStatus;
    await db
      .update(questions)
      .set({
        ...(b.answerKey ? { answerKey: b.answerKey } : {}),
        ...(b.topicId ? { topicId: b.topicId } : {}),
        verificationStatus: verification,
      })
      .where(eq(questions.id, q.id));
    // Keep the content engine's copy in step, so a re-parse does not undo the edit.
    await db
      .update(acqQuestions)
      .set({
        ...(b.answerKey ? { answerKey: b.answerKey, answerEvidence: "set by you" } : {}),
        ...(b.topicId ? { topicId: b.topicId } : {}),
      })
      .where(eq(acqQuestions.questionId, q.id));
    return { ok: true, verificationStatus: verification };
  });

  app.delete<{ Params: { id: string } }>("/api/bank/questions/:id", async (req) => {
    const [q] = await db.select().from(questions).where(eq(questions.id, req.params.id));
    if (!q || !q.active) throw notFound("Question");
    if (!q.id.startsWith("acq-"))
      throw new HttpError(
        400,
        "built_in",
        "This is a built-in StudyOS question; it is reset from the content files on every setup. Change it in packages/content instead.",
      );
    await db.update(questions).set({ active: false }).where(eq(questions.id, q.id));
    await db
      .update(acqQuestions)
      .set({
        state: "rejected",
        parseWarnings: sql`array_append(${acqQuestions.parseWarnings}, 'Removed from the question bank by you.')`,
      })
      .where(eq(acqQuestions.questionId, q.id));
    return { ok: true };
  });
}
