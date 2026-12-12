/**
 * Load the versioned exam content (YAML) into Postgres. Idempotent: run it
 * after every content change. Questions removed from the YAML are marked
 * inactive rather than deleted, so old attempts can still be reviewed.
 */
import { isMain } from "../lib/is-main";
import { loadAll, type ExamContent } from "@studyos/content";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { createDb, type Db } from "./client";
import * as t from "./schema";

const excluded = (cols: string[]) =>
  Object.fromEntries(
    cols.map((c) => [
      c,
      sql.raw(`excluded."${c.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase())}"`),
    ]),
  );

export async function seedExam(db: Db, c: ExamContent) {
  await db.transaction(async (tx) => {
    const e = c.exam;
    await tx
      .insert(t.exams)
      .values({
        id: e.id,
        shortName: e.shortName,
        name: e.name,
        authorityName: e.authority.name,
        authorityUrl: e.authority.url,
        description: e.description,
        programmes: e.programmes,
        sourceIds: e.sourceIds,
        verificationStatus: e.verificationStatus,
        lastCheckedAt: e.lastCheckedAt,
        notes: e.notes ?? null,
      })
      .onConflictDoUpdate({
        target: t.exams.id,
        set: excluded([
          "shortName",
          "name",
          "authorityName",
          "authorityUrl",
          "description",
          "programmes",
          "sourceIds",
          "verificationStatus",
          "lastCheckedAt",
          "notes",
        ]),
      });

    for (const s of c.sources) {
      await tx
        .insert(t.sources)
        .values({
          ...s,
          examId: e.id,
          notes: s.notes ?? null,
          publishedOn: s.publishedOn ?? null,
          maintainer: s.maintainer ?? "StudyOS content files (checked by hand)",
        })
        .onConflictDoUpdate({
          target: t.sources.id,
          set: excluded([
            "title",
            "url",
            "publisher",
            "kind",
            "accessedAt",
            "notes",
            "publishedOn",
            "maintainer",
          ]),
        });
    }

    for (const p of c.patterns) {
      await tx
        .insert(t.patternVersions)
        .values({
          id: p.id,
          examId: p.examId,
          year: p.year,
          status: p.status,
          appliesTo: p.appliesTo,
          mode: p.mode ?? null,
          language: p.language ?? null,
          durationMinutes: p.durationMinutes ?? null,
          sections: p.sections,
          sourceIds: p.sourceIds,
          verificationStatus: p.verificationStatus,
          lastCheckedAt: p.lastCheckedAt,
          notes: p.notes ?? null,
        })
        .onConflictDoUpdate({
          target: t.patternVersions.id,
          set: excluded([
            "year",
            "status",
            "appliesTo",
            "mode",
            "language",
            "durationMinutes",
            "sections",
            "sourceIds",
            "verificationStatus",
            "lastCheckedAt",
            "notes",
          ]),
        });
    }

    for (const file of c.eligibility) {
      await tx
        .delete(t.eligibilityFacts)
        .where(and(eq(t.eligibilityFacts.examId, e.id), eq(t.eligibilityFacts.year, file.year)));
      for (const f of file.facts) {
        await tx.insert(t.eligibilityFacts).values({
          id: `${e.id}-${file.year}-${f.id}`,
          examId: e.id,
          year: file.year,
          programmeIds: f.programmeIds,
          category: f.category,
          statement: f.statement,
          sourceIds: f.sourceIds,
          verificationStatus: f.verificationStatus,
          lastCheckedAt: f.lastCheckedAt,
          notes: f.notes ?? null,
        });
      }
    }

    for (const s of c.syllabi) {
      await tx
        .insert(t.syllabusVersions)
        .values({
          id: s.id,
          examId: s.examId,
          year: s.year,
          appliesTo: s.appliesTo,
          sourceIds: s.sourceIds,
          verificationStatus: s.verificationStatus,
          lastCheckedAt: s.lastCheckedAt,
          notes: s.notes ?? null,
        })
        .onConflictDoUpdate({
          target: t.syllabusVersions.id,
          set: excluded([
            "year",
            "appliesTo",
            "sourceIds",
            "verificationStatus",
            "lastCheckedAt",
            "notes",
          ]),
        });
      await tx.delete(t.syllabusEntries).where(eq(t.syllabusEntries.syllabusVersionId, s.id));
      for (const [si, subj] of s.subjects.entries()) {
        await tx
          .insert(t.subjects)
          .values({ id: subj.id, name: subj.name })
          .onConflictDoUpdate({ target: t.subjects.id, set: excluded(["name"]) });
        for (const [ci, ch] of subj.chapters.entries()) {
          await tx
            .insert(t.chapters)
            .values({ id: ch.id, subjectId: subj.id, name: ch.name })
            .onConflictDoUpdate({ target: t.chapters.id, set: excluded(["subjectId", "name"]) });
          for (const [ti, topic] of ch.topics.entries()) {
            await tx
              .insert(t.topics)
              .values({ id: topic.id, chapterId: ch.id, name: topic.name, summary: topic.summary })
              .onConflictDoUpdate({
                target: t.topics.id,
                set: excluded(["chapterId", "name", "summary"]),
              });
            await tx.insert(t.syllabusEntries).values({
              syllabusVersionId: s.id,
              topicId: topic.id,
              subjectOrder: si,
              chapterOrder: ci,
              topicOrder: ti,
            });
          }
        }
      }
    }

    for (const q of c.questions) {
      await tx
        .insert(t.questions)
        .values({
          id: q.id,
          examId: e.id,
          topicId: q.topicId,
          type: q.type,
          stem: q.stem,
          options: q.options,
          answerKey: q.answerKey,
          explanation: q.explanation ?? null,
          difficulty: q.difficulty ?? null,
          provenanceClass: q.provenance.class,
          verificationStatus: q.verificationStatus,
          year: q.provenance.year ?? null,
          session: q.provenance.session ?? null,
          active: true,
        })
        .onConflictDoUpdate({
          target: t.questions.id,
          set: excluded([
            "topicId",
            "type",
            "stem",
            "options",
            "answerKey",
            "explanation",
            "difficulty",
            "provenanceClass",
            "verificationStatus",
            "year",
            "session",
            "active",
          ]),
          // A question you checked or corrected keeps your decision (AI-12).
          setWhere: sql`not exists (select 1 from question_verifications v where v.question_id = ${t.questions.id})`,
        });
      await tx
        .insert(t.questionProvenance)
        .values({
          questionId: q.id,
          sourceIds: q.provenance.sourceIds,
          licence: q.provenance.licence ?? null,
          author: q.provenance.author ?? null,
          notes: q.provenance.notes ?? null,
        })
        .onConflictDoUpdate({
          target: t.questionProvenance.questionId,
          set: excluded(["sourceIds", "licence", "author", "notes"]),
        });
    }
    // A mapping a reviewer accepted wins over the topic in the content files (PRD V1.2-3).
    await tx.execute(sql`
      update questions q set topic_id = m.primary_topic_id
      from question_topic_mappings m
      where m.question_id = q.id and m.status = 'accepted' and m.method in ('ai', 'reviewer')
        and q.exam_id = ${e.id}`);
    const ids = c.questions.map((q) => q.id);
    await tx
      .update(t.questions)
      .set({ active: false })
      .where(
        and(
          eq(t.questions.examId, e.id),
          // Questions approved from the acquisition engine live only in the database.
          sql`${t.questions.id} not like 'acq-%'`,
          ids.length ? notInArray(t.questions.id, ids) : sql`true`,
        ),
      );
  });
}

export async function seedAll(db: Db) {
  const all = loadAll();
  for (const c of all) await seedExam(db, c);
  return all;
}

if (isMain(import.meta.url)) {
  const { db, close } = createDb();
  const all = await seedAll(db);
  await close();
  for (const c of all) console.log(`Seeded ${c.exam.shortName}: ${c.questions.length} questions.`);
}
