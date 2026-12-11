/**
 * Which topics belong to an exam. Subjects, chapters and topics are shared
 * concepts, so a topic belongs to an exam when the exam's syllabus lists it,
 * or when it is that exam's "unsorted" bucket for questions nobody has placed
 * yet. Keeping to these stops topics of an old syllabus (or another exam)
 * from showing up in topic matching and the review screen.
 */
import { and, eq, inArray, like, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { chapters, subjects, syllabusEntries, syllabusVersions, topics } from "../db/schema";
import { UNSORTED_PREFIX, type TopicRef } from "./topics";

export const unsortedTopicId = (examId: string, subjectId: string | null) =>
  `${UNSORTED_PREFIX}${examId}-${subjectId ?? "none"}`;

export async function examTopics(db: Db, examId: string): Promise<TopicRef[]> {
  const versions = db
    .select({ id: syllabusVersions.id })
    .from(syllabusVersions)
    .where(eq(syllabusVersions.examId, examId));
  const inSyllabus = db
    .selectDistinct({ id: syllabusEntries.topicId })
    .from(syllabusEntries)
    .where(inArray(syllabusEntries.syllabusVersionId, versions));
  return db
    .select({
      id: topics.id,
      name: topics.name,
      summary: topics.summary,
      chapterName: chapters.name,
      subjectId: subjects.id,
      subjectName: subjects.name,
    })
    .from(topics)
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
    .where(or(inArray(topics.id, inSyllabus), like(topics.id, `${UNSORTED_PREFIX}${examId}-%`)))
    .orderBy(subjects.name, chapters.name, topics.name);
}

/**
 * The topic a question goes to when the reviewer did not pick one and the
 * matcher found nothing: "Not sorted yet" under its subject (or under a
 * subject of its own when even the subject is unknown). Created on first use.
 */
export async function ensureUnsortedTopic(
  db: Db,
  examId: string,
  subjectId: string | null,
): Promise<string> {
  const id = unsortedTopicId(examId, subjectId);
  const [have] = await db.select({ id: topics.id }).from(topics).where(eq(topics.id, id));
  if (have) return id;
  let subj = subjectId;
  if (subj) {
    const [s] = await db.select({ id: subjects.id }).from(subjects).where(eq(subjects.id, subj));
    if (!s) subj = null;
  }
  if (!subj) {
    subj = "unsorted";
    await db
      .insert(subjects)
      .values({ id: subj, name: "Subject not known yet" })
      .onConflictDoNothing();
  }
  const chapterId = `${UNSORTED_PREFIX}${examId}-${subj}`;
  await db
    .insert(chapters)
    .values({ id: chapterId, subjectId: subj, name: "Not sorted yet" })
    .onConflictDoNothing();
  await db
    .insert(topics)
    .values({
      id,
      chapterId,
      name: "Not sorted yet",
      summary: "Questions kept before anyone placed them in a syllabus topic.",
    })
    .onConflictDoNothing();
  return id;
}

/** Shared by the topic list endpoint: is this topic one of the exam's? */
export async function topicBelongs(db: Db, examId: string, topicId: string) {
  if (topicId.startsWith(`${UNSORTED_PREFIX}${examId}-`)) return true;
  const [row] = await db
    .select({ id: syllabusEntries.topicId })
    .from(syllabusEntries)
    .innerJoin(syllabusVersions, eq(syllabusVersions.id, syllabusEntries.syllabusVersionId))
    .where(and(eq(syllabusEntries.topicId, topicId), eq(syllabusVersions.examId, examId)))
    .limit(1);
  return !!row;
}
