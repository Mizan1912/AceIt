import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  TOPIC_STATUSES,
  type ExamDetailDto,
  type SyllabusDto,
  type TopicDetailDto,
  type TopicStatus,
} from "@studyos/shared";
import type { Db } from "../db/client";
import {
  answers,
  attemptQuestions,
  attempts,
  chapters,
  eligibilityFacts,
  exams,
  mistakes,
  patternVersions,
  questions,
  sources,
  subjects,
  syllabusEntries,
  syllabusVersions,
  topicProgress,
  topics,
} from "../db/schema";
import { USABLE_STATUSES } from "../lib/dto";
import { notFound, parse } from "../lib/http";
import { currentProfile, requireProfile } from "../lib/user";
import { listMistakes } from "./mistakes";

const provenanceOf = (r: {
  sourceIds: string[];
  verificationStatus: ExamDetailDto["verificationStatus"];
  lastCheckedAt: string;
  notes: string | null;
}) => ({
  sourceIds: r.sourceIds,
  verificationStatus: r.verificationStatus,
  lastCheckedAt: r.lastCheckedAt,
  notes: r.notes,
});

/** Usable questions in the bank, counted per subject. */
export async function availableBySubject(db: Db, examId: string): Promise<Record<string, number>> {
  const rows = await db
    .select({ subjectId: chapters.subjectId, n: sql<number>`count(*)::int` })
    .from(questions)
    .innerJoin(topics, eq(topics.id, questions.topicId))
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .where(
      and(
        eq(questions.examId, examId),
        eq(questions.active, true),
        inArray(questions.verificationStatus, [...USABLE_STATUSES]),
      ),
    )
    .groupBy(chapters.subjectId);
  return Object.fromEntries(rows.map((r) => [r.subjectId, r.n]));
}

/** Pick the syllabus for the requested year, else the learner's target year, else the latest. */
export async function pickSyllabus(db: Db, examId: string, year?: number) {
  const versions = await db
    .select()
    .from(syllabusVersions)
    .where(eq(syllabusVersions.examId, examId))
    .orderBy(desc(syllabusVersions.year));
  if (year !== undefined) return versions.find((v) => v.year === year);
  const profile = await currentProfile(db);
  return versions.find((v) => v.year === profile?.targetYear) ?? versions[0];
}

export function examRoutes(app: FastifyInstance, db: Db) {
  app.get<{ Params: { id: string } }>("/api/exams/:id", async (req): Promise<ExamDetailDto> => {
    const [exam] = await db.select().from(exams).where(eq(exams.id, req.params.id));
    if (!exam) throw notFound("Exam");
    const [srcs, patterns, facts, syllabi, available] = await Promise.all([
      db.select().from(sources).where(eq(sources.examId, exam.id)).orderBy(asc(sources.id)),
      db
        .select()
        .from(patternVersions)
        .where(eq(patternVersions.examId, exam.id))
        .orderBy(desc(patternVersions.year)),
      db
        .select()
        .from(eligibilityFacts)
        .where(eq(eligibilityFacts.examId, exam.id))
        .orderBy(desc(eligibilityFacts.year), asc(eligibilityFacts.id)),
      db
        .select()
        .from(syllabusVersions)
        .where(eq(syllabusVersions.examId, exam.id))
        .orderBy(desc(syllabusVersions.year)),
      availableBySubject(db, exam.id),
    ]);
    return {
      id: exam.id,
      shortName: exam.shortName,
      name: exam.name,
      authorityName: exam.authorityName,
      authorityUrl: exam.authorityUrl,
      description: exam.description,
      programmes: exam.programmes,
      ...provenanceOf(exam),
      sources: srcs.map(({ examId: _e, ...s }) => s),
      patterns: patterns.map((p) => ({
        id: p.id,
        year: p.year,
        status: p.status,
        appliesTo: p.appliesTo,
        mode: p.mode,
        language: p.language,
        durationMinutes: p.durationMinutes,
        sections: p.sections,
        availableBySection: Object.fromEntries(
          p.sections.map((s) => [s.id, available[s.subjectId] ?? 0]),
        ),
        ...provenanceOf(p),
      })),
      eligibility: facts.map((f) => ({
        id: f.id,
        year: f.year,
        programmeIds: f.programmeIds,
        category: f.category,
        statement: f.statement,
        ...provenanceOf(f),
      })),
      syllabusVersions: syllabi.map((s) => ({ id: s.id, year: s.year, ...provenanceOf(s) })),
    };
  });

  app.get<{ Params: { id: string } }>(
    "/api/exams/:id/syllabus",
    async (req): Promise<SyllabusDto> => {
      const { year } = parse(z.object({ year: z.coerce.number().int().optional() }), req.query);
      const version = await pickSyllabus(db, req.params.id, year);
      if (!version) throw notFound("Syllabus");
      const profile = await currentProfile(db);

      const rows = await db
        .select({
          subjectId: subjects.id,
          subjectName: subjects.name,
          chapterId: chapters.id,
          chapterName: chapters.name,
          topicId: topics.id,
          topicName: topics.name,
          summary: topics.summary,
        })
        .from(syllabusEntries)
        .innerJoin(topics, eq(topics.id, syllabusEntries.topicId))
        .innerJoin(chapters, eq(chapters.id, topics.chapterId))
        .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
        .where(eq(syllabusEntries.syllabusVersionId, version.id))
        .orderBy(
          asc(syllabusEntries.subjectOrder),
          asc(syllabusEntries.chapterOrder),
          asc(syllabusEntries.topicOrder),
        );

      const qCounts = await db
        .select({ topicId: questions.topicId, n: sql<number>`count(*)::int` })
        .from(questions)
        .where(
          and(
            eq(questions.active, true),
            inArray(questions.verificationStatus, [...USABLE_STATUSES]),
          ),
        )
        .groupBy(questions.topicId);
      const qMap = new Map(qCounts.map((r) => [r.topicId, r.n]));

      const statusMap = new Map<string, TopicStatus>();
      const mistakeMap = new Map<string, number>();
      if (profile) {
        for (const r of await db
          .select()
          .from(topicProgress)
          .where(eq(topicProgress.userId, profile.id))) {
          statusMap.set(r.topicId, r.status);
        }
        const m = await db
          .select({ topicId: mistakes.topicId, n: sql<number>`count(*)::int` })
          .from(mistakes)
          .where(
            and(eq(mistakes.userId, profile.id), inArray(mistakes.status, ["open", "recurring"])),
          )
          .groupBy(mistakes.topicId);
        for (const r of m) mistakeMap.set(r.topicId, r.n);
      }

      const out: SyllabusDto = {
        id: version.id,
        year: version.year,
        ...provenanceOf(version),
        subjects: [],
      };
      for (const r of rows) {
        let subj = out.subjects.find((s) => s.id === r.subjectId);
        if (!subj)
          out.subjects.push((subj = { id: r.subjectId, name: r.subjectName, chapters: [] }));
        let ch = subj.chapters.find((c) => c.id === r.chapterId);
        if (!ch) subj.chapters.push((ch = { id: r.chapterId, name: r.chapterName, topics: [] }));
        ch.topics.push({
          id: r.topicId,
          name: r.topicName,
          summary: r.summary,
          status: statusMap.get(r.topicId) ?? "not_started",
          questionCount: qMap.get(r.topicId) ?? 0,
          openMistakes: mistakeMap.get(r.topicId) ?? 0,
        });
      }
      return out;
    },
  );

  app.get<{ Params: { id: string } }>("/api/topics/:id", async (req): Promise<TopicDetailDto> => {
    const profile = await requireProfile(db);
    const [row] = await db
      .select({ topic: topics, chapter: chapters, subject: subjects })
      .from(topics)
      .innerJoin(chapters, eq(chapters.id, topics.chapterId))
      .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
      .where(eq(topics.id, req.params.id));
    if (!row) throw notFound("Topic");

    const [entry] = await db
      .select({ v: syllabusVersions })
      .from(syllabusEntries)
      .innerJoin(syllabusVersions, eq(syllabusVersions.id, syllabusEntries.syllabusVersionId))
      .where(
        and(eq(syllabusEntries.topicId, row.topic.id), eq(syllabusVersions.examId, profile.examId)),
      )
      .orderBy(desc(syllabusVersions.year))
      .limit(1);
    if (!entry) throw notFound("Topic in this exam's syllabus");

    const counts = await db
      .select({ cls: questions.provenanceClass, n: sql<number>`count(*)::int` })
      .from(questions)
      .where(
        and(
          eq(questions.topicId, row.topic.id),
          eq(questions.active, true),
          inArray(questions.verificationStatus, [...USABLE_STATUSES]),
        ),
      )
      .groupBy(questions.provenanceClass);

    const [stats] = await db
      .select({
        attempted: sql<number>`count(*) filter (where ${answers.selected} is not null)::int`,
        correct: sql<number>`count(*) filter (where ${answers.selected} = ${attemptQuestions.answerKey})::int`,
      })
      .from(answers)
      .innerJoin(attempts, eq(attempts.id, answers.attemptId))
      .innerJoin(
        attemptQuestions,
        and(
          eq(attemptQuestions.attemptId, answers.attemptId),
          eq(attemptQuestions.questionId, answers.questionId),
        ),
      )
      .innerJoin(questions, eq(questions.id, answers.questionId))
      .where(
        and(
          eq(answers.userId, profile.id),
          eq(attempts.status, "submitted"),
          eq(questions.topicId, row.topic.id),
        ),
      );

    const [progress] = await db
      .select()
      .from(topicProgress)
      .where(and(eq(topicProgress.userId, profile.id), eq(topicProgress.topicId, row.topic.id)));

    return {
      id: row.topic.id,
      name: row.topic.name,
      summary: row.topic.summary,
      status: progress?.status ?? "not_started",
      chapter: { id: row.chapter.id, name: row.chapter.name },
      subject: { id: row.subject.id, name: row.subject.name },
      syllabus: { id: entry.v.id, year: entry.v.year, ...provenanceOf(entry.v) },
      questionCountsByProvenance: Object.fromEntries(counts.map((c) => [c.cls, c.n])),
      stats: { attempted: stats?.attempted ?? 0, correct: stats?.correct ?? 0 },
      mistakes: await listMistakes(db, profile.id, { topicId: row.topic.id, status: "all" }),
    };
  });

  app.put<{ Params: { id: string } }>("/api/topics/:id/status", async (req) => {
    const profile = await requireProfile(db);
    const { status } = parse(z.object({ status: z.enum(TOPIC_STATUSES) }), req.body);
    const [topic] = await db
      .select({ id: topics.id })
      .from(topics)
      .where(eq(topics.id, req.params.id));
    if (!topic) throw notFound("Topic");
    await setTopicStatus(db, profile.id, topic.id, status);
    return { status };
  });
}

export async function setTopicStatus(db: Db, userId: string, topicId: string, status: TopicStatus) {
  await db
    .insert(topicProgress)
    .values({ userId, topicId, status })
    .onConflictDoUpdate({
      target: [topicProgress.userId, topicProgress.topicId],
      set: { status, updatedAt: new Date() },
    });
}
