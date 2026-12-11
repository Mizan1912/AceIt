/**
 * Database schema.
 *
 * Shared exam data (exams, patterns, syllabus, questions) is loaded from the
 * versioned YAML content and is read-only to the app. User-owned data
 * (profile, progress, attempts, answers, mistakes) always carries user_id, so
 * the same schema works when StudyOS becomes multi-user.
 */
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  AttemptKind,
  Confidence,
  MistakeCause,
  MistakeStatus,
  PatternStatus,
  ProvenanceClass,
  SourceKind,
  TopicStatus,
  VerificationStatus,
} from "@studyos/shared";
import type { MockPlan, ScoreResult, ScoringConfig } from "@studyos/scoring";

const provenance = () => ({
  sourceIds: text("source_ids").array().notNull(),
  verificationStatus: text("verification_status").$type<VerificationStatus>().notNull(),
  lastCheckedAt: date("last_checked_at").notNull(),
  notes: text("notes"),
});

// ---------- Shared exam data ----------

export const sources = pgTable("sources", {
  id: text("id").primaryKey(),
  examId: text("exam_id").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull(),
  publisher: text("publisher").notNull(),
  kind: text("kind").$type<SourceKind>().notNull(),
  accessedAt: date("accessed_at").notNull(),
  notes: text("notes"),
});

export const exams = pgTable("exams", {
  id: text("id").primaryKey(),
  shortName: text("short_name").notNull(),
  name: text("name").notNull(),
  authorityName: text("authority_name").notNull(),
  authorityUrl: text("authority_url").notNull(),
  description: text("description").notNull(),
  programmes: jsonb("programmes").$type<{ id: string; name: string }[]>().notNull(),
  ...provenance(),
});

export interface PatternSectionRow {
  id: string;
  subjectId: string;
  name: string;
  questionCount: number;
  marking: { marksPerCorrect: number; negativePerWrong: number };
}

export const patternVersions = pgTable("exam_pattern_versions", {
  id: text("id").primaryKey(),
  examId: text("exam_id")
    .notNull()
    .references(() => exams.id),
  year: integer("year").notNull(),
  status: text("status").$type<PatternStatus>().notNull(),
  appliesTo: text("applies_to").array().notNull(),
  mode: text("mode"),
  language: text("language"),
  durationMinutes: integer("duration_minutes"),
  sections: jsonb("sections").$type<PatternSectionRow[]>().notNull(),
  ...provenance(),
});

export const eligibilityFacts = pgTable(
  "eligibility_facts",
  {
    id: text("id").primaryKey(),
    examId: text("exam_id")
      .notNull()
      .references(() => exams.id),
    year: integer("year").notNull(),
    programmeIds: text("programme_ids").array().notNull(),
    category: text("category").notNull(),
    statement: text("statement").notNull(),
    ...provenance(),
  },
  (t) => [index("eligibility_exam_year").on(t.examId, t.year)],
);

export const syllabusVersions = pgTable("syllabus_versions", {
  id: text("id").primaryKey(),
  examId: text("exam_id")
    .notNull()
    .references(() => exams.id),
  year: integer("year").notNull(),
  appliesTo: text("applies_to").array().notNull(),
  ...provenance(),
});

/** Subjects, chapters and topics are stable concepts; syllabus_entries maps them to a year. */
export const subjects = pgTable("subjects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
});

export const chapters = pgTable("chapters", {
  id: text("id").primaryKey(),
  subjectId: text("subject_id")
    .notNull()
    .references(() => subjects.id),
  name: text("name").notNull(),
});

export const topics = pgTable("topics", {
  id: text("id").primaryKey(),
  chapterId: text("chapter_id")
    .notNull()
    .references(() => chapters.id),
  name: text("name").notNull(),
  /** App-authored; the UI labels it as such. */
  summary: text("summary").notNull(),
});

export const syllabusEntries = pgTable(
  "syllabus_entries",
  {
    syllabusVersionId: text("syllabus_version_id")
      .notNull()
      .references(() => syllabusVersions.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    subjectOrder: integer("subject_order").notNull(),
    chapterOrder: integer("chapter_order").notNull(),
    topicOrder: integer("topic_order").notNull(),
  },
  (t) => [primaryKey({ columns: [t.syllabusVersionId, t.topicId] })],
);

export interface QuestionOption {
  key: string;
  text: string;
}

export const questions = pgTable(
  "questions",
  {
    id: text("id").primaryKey(),
    examId: text("exam_id")
      .notNull()
      .references(() => exams.id),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    type: text("type").notNull(),
    stem: text("stem").notNull(),
    options: jsonb("options").$type<QuestionOption[]>().notNull(),
    answerKey: text("answer_key").notNull(),
    explanation: text("explanation"),
    difficulty: text("difficulty"),
    provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
    verificationStatus: text("verification_status").$type<VerificationStatus>().notNull(),
    year: integer("year"),
    session: text("session"),
    /** False when the question was removed from the content files; kept for old attempts. */
    active: boolean("active").notNull().default(true),
  },
  (t) => [index("questions_topic").on(t.topicId)],
);

/** Source, licence and authorship are stored apart from question content (PRD QST-13). */
export const questionProvenance = pgTable("question_provenance", {
  questionId: text("question_id")
    .primaryKey()
    .references(() => questions.id, { onDelete: "cascade" }),
  sourceIds: text("source_ids").array().notNull(),
  licence: text("licence"),
  author: text("author"),
  notes: text("notes"),
});

// ---------- User-owned data ----------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  displayName: text("display_name").notNull(),
  examId: text("exam_id").references(() => exams.id),
  targetYear: integer("target_year"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const topicProgress = pgTable(
  "topic_progress",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    status: text("status").$type<TopicStatus>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.topicId] })],
);

export interface AttemptConfig {
  scoring: ScoringConfig;
  plan?: MockPlan;
}

export const attempts = pgTable(
  "test_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AttemptKind>().notNull(),
    examId: text("exam_id")
      .notNull()
      .references(() => exams.id),
    patternVersionId: text("pattern_version_id").references(() => patternVersions.id),
    topicId: text("topic_id").references(() => topics.id),
    title: text("title").notNull(),
    isFullLength: boolean("is_full_length").notNull().default(false),
    durationMinutes: integer("duration_minutes"),
    config: jsonb("config").$type<AttemptConfig>().notNull(),
    status: text("status").$type<"in_progress" | "submitted">().notNull().default("in_progress"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    result: jsonb("result").$type<ScoreResult>(),
  },
  (t) => [index("attempts_user").on(t.userId, t.startedAt)],
);

/** The questions of an attempt, with the answer key as it was when the attempt began. */
export const attemptQuestions = pgTable(
  "attempt_questions",
  {
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id),
    position: integer("position").notNull(),
    sectionId: text("section_id").notNull(),
    answerKey: text("answer_key").notNull(),
  },
  (t) => [primaryKey({ columns: [t.attemptId, t.questionId] })],
);

export const answers = pgTable(
  "answer_attempts",
  {
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    selected: text("selected"),
    markedForReview: boolean("marked_for_review").notNull().default(false),
    timeSpentMs: integer("time_spent_ms").notNull().default(0),
    confidence: text("confidence").$type<Confidence>(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.attemptId, t.questionId] })],
);

export const mistakes = pgTable(
  "student_mistakes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    firstAttemptId: uuid("first_attempt_id").references(() => attempts.id, {
      onDelete: "set null",
    }),
    lastAttemptId: uuid("last_attempt_id").references(() => attempts.id, { onDelete: "set null" }),
    lastSelected: text("last_selected"),
    correctAnswer: text("correct_answer").notNull(),
    cause: text("cause").$type<MistakeCause>(),
    status: text("status").$type<MistakeStatus>().notNull().default("open"),
    timesWrong: integer("times_wrong").notNull().default(1),
    reviewCount: integer("review_count").notNull().default(0),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("mistakes_user_question").on(t.userId, t.questionId),
    index("mistakes_user_status").on(t.userId, t.status),
  ],
);
