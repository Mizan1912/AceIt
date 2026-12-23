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
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  AcqCandidateState,
  AcqContentKind,
  AcqSourceState,
  AcqSourceType,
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
  /** When the source was published, if it says (EXAM-10). */
  publishedOn: date("published_on"),
  /** Who keeps this entry up to date (EXAM-10). */
  maintainer: text("maintainer"),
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
  /** When this syllabus starts and stops applying (PRD V1.2-9). Null when not announced. */
  effectiveFrom: date("effective_from", { mode: "string" }),
  effectiveTo: date("effective_to", { mode: "string" }),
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
    /** The paper this question appeared in (V1.2-4); null when the paper is not established. */
    paperId: text("paper_id"),
    /** File name of the question's figure in storage/figures (QST-05); null when it has none. */
    figure: text("figure"),
    /** Marks printed on the paper or a reliable answer scheme; null when not reliably known. */
    marks: real("marks"),
    /** Hash of the normalised stem and options, for duplicate detection. */
    contentHash: text("content_hash"),
    /** How the latest verification was made; see question_verifications for the full history. */
    verificationMethod: text("verification_method").$type<VerificationMethod>(),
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
  /** The learner's exam day, YYYY-MM-DD; drives the daily plan. */
  examDate: date("exam_date", { mode: "string" }),
  /** Settings the learner chose (reminders, AI language and consent, look). Missing keys mean the default. */
  preferences: jsonb("preferences").$type<UserPreferences>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export interface UserPreferences {
  /** Tutor replies in plain English or Roman Hinglish. */
  aiLanguage?: "en" | "hinglish";
  /** When the learner agreed to send matching PDF passages to the cloud AI (ISO time). */
  aiDocsConsentAt?: string | null;
  /** When the learner read the AI provider notice (ISO time). */
  aiNoticeSeenAt?: string | null;
  /** Per AI provider: when the learner accepted its data note, and whether they switched it off. */
  aiProviders?: Record<string, { acceptedAt?: string | null; off?: boolean }>;
  /** Browser notifications allowed by the learner (they still need the browser's permission). */
  notificationsOn?: boolean;
  reminders?: ReminderPrefs;
  /** Optional prayer times (PRD NOT-05): off until turned on. */
  prayer?: PrayerPrefs;
  /** How much time there is to study, and how the plan orders topics (PLAN-01, PLAN-10). */
  study?: StudyPrefs;
}

export interface StudyPrefs {
  /** Minutes a day Monday to Friday. */
  weekdayMinutes?: number;
  /** Minutes a day on Saturday and Sunday. */
  weekendMinutes?: number;
  /** balanced: weak topics first, subjects by paper share. pyq: most-asked topics first. */
  strategy?: "balanced" | "pyq";
}

export interface PrayerPrefs {
  on?: boolean;
  /** A city from the built-in list, or null when lat/lng came from the browser. */
  city?: string | null;
  lat?: number | null;
  lng?: number | null;
  timeZone?: string;
  /** adhan calculation method name, e.g. Karachi, MuslimWorldLeague. */
  method?: string;
  madhab?: "hanafi" | "shafi";
  /** Minutes before each prayer to remind. */
  remindBefore?: number;
  remind?: boolean;
  /** Minutes after the prayer time kept free of study reminders. */
  window?: number;
}

export interface ReminderPrefs {
  study?: boolean;
  /** HH:MM after which a missed daily target is reminded. */
  studyTime?: string;
  revision?: boolean;
  exam?: boolean;
  quietStart?: string;
  quietEnd?: string;
}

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
    /** Spaced revision: how many due reviews were answered right in a row (0-3). */
    reviewStep: integer("review_step").notNull().default(0),
    /** When the mistake should come back for revision. */
    dueAt: timestamp("due_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '1 day'`),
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

// ---------- Content acquisition engine (PRD v1.1 U2, U3, U6, U7, U9) ----------
// Everything here is private study data collected from public sources. Raw
// snapshots live on disk under storage/ (git-ignored), never in the repo.

export const acqSources = pgTable(
  "acq_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examId: text("exam_id").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    discoveredFrom: text("discovered_from"),
    discoveryQuery: text("discovery_query"),
    domain: text("domain").notNull(),
    publisher: text("publisher"),
    sourceType: text("source_type").$type<AcqSourceType>().notNull(),
    accessType: text("access_type").notNull().default("public"),
    contentKind: text("content_kind").$type<AcqContentKind>(),
    mimeType: text("mime_type"),
    title: text("title"),
    year: integer("year"),
    session: text("session"),
    relevance: integer("relevance").notNull().default(0),
    depth: integer("depth").notNull().default(0),
    state: text("state").$type<AcqSourceState>().notNull().default("discovered"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
    httpStatus: integer("http_status"),
    contentHash: text("content_hash"),
    snapshotPath: text("snapshot_path"),
    extractionMethod: text("extraction_method"),
    pageCount: integer("page_count"),
    textChars: integer("text_chars"),
    questionsFound: integer("questions_found"),
    rightsNotes: text("rights_notes"),
    /** The uploader's own statement of what this file is, e.g. an actual past paper of a given year. */
    attestation: jsonb("attestation").$type<{
      kind: "actual_pyq";
      year: number;
      session: string | null;
      paperId: string;
      declaredAt: string;
      note: string | null;
    }>(),
    /** Exam Radar watches this page for changes. */
    monitor: boolean("monitor").notNull().default(false),
    retryCount: integer("retry_count").notNull().default(0),
    lastError: text("last_error"),
  },
  (t) => [
    uniqueIndex("acq_sources_exam_url").on(t.examId, t.canonicalUrl),
    index("acq_sources_state").on(t.examId, t.state),
  ],
);

/** Every acquisition step, for operator visibility (U9). */
export const acqEvents = pgTable(
  "acq_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examId: text("exam_id").notNull(),
    runId: uuid("run_id"),
    sourceId: uuid("source_id").references(() => acqSources.id, { onDelete: "cascade" }),
    stage: text("stage").notNull(),
    target: text("target").notNull(),
    method: text("method"),
    httpStatus: integer("http_status"),
    ok: boolean("ok").notNull(),
    message: text("message"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("acq_events_exam_at").on(t.examId, t.at)],
);

export const acqRuns = pgTable("acq_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  examId: text("exam_id").notNull(),
  kind: text("kind").notNull(),
  status: text("status").$type<"running" | "finished" | "failed">().notNull().default("running"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  stats: jsonb("stats").$type<Record<string, number>>(),
  message: text("message"),
});

export interface CandidateVariant {
  sourceId: string;
  url: string;
  stem: string;
  answerKey: string | null;
}

/** Questions extracted from sources, waiting for review before they join the bank. */
export const acqQuestions = pgTable(
  "acq_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examId: text("exam_id").notNull(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => acqSources.id, { onDelete: "cascade" }),
    page: integer("page"),
    /** Figure you attached (a crop or photo of the diagram), in storage/figures. */
    figure: text("figure"),
    questionNumber: text("question_number"),
    sectionHeading: text("section_heading"),
    /** Subject named by the question's own printed code ("PY1018" → physics), when the paper has codes. */
    printedSubject: text("printed_subject"),
    stem: text("stem").notNull(),
    options: jsonb("options").$type<QuestionOption[]>().notNull(),
    answerKey: text("answer_key"),
    answerEvidence: text("answer_evidence"),
    /** Where the answer came from: printed, official_key, uploaded_key, manual. AI suggestions are never stored here. */
    answerOrigin: text("answer_origin").$type<AnswerOrigin>(),
    answerSetAt: timestamp("answer_set_at", { withTimezone: true }),
    explanation: text("explanation"),
    subjectId: text("subject_id"),
    topicId: text("topic_id").references(() => topics.id),
    topicScore: integer("topic_score"),
    provenanceClass: text("provenance_class").$type<ProvenanceClass>().notNull(),
    year: integer("year"),
    session: text("session"),
    fingerprint: text("fingerprint").notNull(),
    duplicateOf: uuid("duplicate_of"),
    corroborations: integer("corroborations").notNull().default(1),
    variants: jsonb("variants").$type<CandidateVariant[]>().notNull().default([]),
    state: text("state").$type<AcqCandidateState>().notNull().default("pending_review"),
    parseWarnings: text("parse_warnings").array().notNull().default([]),
    /** Set when approved: the id of the row in questions. */
    questionId: text("question_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (t) => [
    index("acq_questions_state").on(t.examId, t.state),
    index("acq_questions_fp").on(t.examId, t.fingerprint),
  ],
);

/** Exam Radar: a detected change on a monitored official page (U6). History is never overwritten. */
export const acqChanges = pgTable(
  "acq_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examId: text("exam_id").notNull(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => acqSources.id, { onDelete: "cascade" }),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
    previousHash: text("previous_hash"),
    newHash: text("new_hash").notNull(),
    previousSnapshot: text("previous_snapshot"),
    newSnapshot: text("new_snapshot").notNull(),
    summary: text("summary").notNull(),
    addedLinks: jsonb("added_links").$type<{ text: string; url: string }[]>().notNull(),
    removedLinks: jsonb("removed_links").$type<{ text: string; url: string }[]>().notNull(),
    status: text("status").$type<"new" | "seen">().notNull().default("new"),
  },
  (t) => [index("acq_changes_exam").on(t.examId, t.detectedAt)],
);

export type MilestoneKind =
  | "application_open"
  | "application_close"
  | "admit_card"
  | "exam"
  | "result"
  | "counselling"
  | "other";
/**
 * proposed: found by the radar, not alerted until you confirm (RAD-06).
 * confirmed: you checked it on the official page. corrected: replaced by a newer
 * entry (kept for history, RAD-07). withdrawn: the notice was taken back.
 */
export type MilestoneStatus = "proposed" | "confirmed" | "corrected" | "withdrawn";

/** Exam dates: application, admit card, exam, result (DASH-04, NOT-02, RAD-08). */
export const examMilestones = pgTable(
  "exam_milestones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examId: text("exam_id").notNull(),
    kind: text("kind").$type<MilestoneKind>().notNull(),
    title: text("title").notNull(),
    /** The day the event happens (not when it was announced). */
    eventDate: date("event_date").notNull(),
    /** The day the notice was published, when known. */
    publishedOn: date("published_on"),
    /** When StudyOS found it (radar) or you added it. */
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
    status: text("status").$type<MilestoneStatus>().notNull().default("proposed"),
    confidence: text("confidence").$type<"high" | "medium" | "low">().notNull().default("low"),
    sourceUrl: text("source_url"),
    sourceLabel: text("source_label").notNull(),
    changeId: uuid("change_id"),
    /** The entry that replaced this one (status corrected). */
    replacedBy: uuid("replaced_by"),
    note: text("note"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("exam_milestones_exam").on(t.examId, t.eventDate)],
);

/** PDFs the learner added to ask questions about (notes, books, bulletins). Text only. */
export const studyDocs = pgTable("study_docs", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  /** Text of each page, in order; page numbers are index + 1. */
  pages: jsonb("pages").$type<string[]>().notNull(),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
  /** The file as you added it (LIB-03, LIB-07): kept apart from the text, under storage/library. */
  filename: text("filename"),
  mimeType: text("mime_type"),
  sizeBytes: integer("size_bytes"),
  sha256: text("sha256"),
  storagePath: text("storage_path"),
  /** Your tags and syllabus topics (LIB-04). */
  tags: text("tags").array().notNull().default([]),
  topicIds: text("topic_ids").array().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Finished focus-timer blocks (minutes studied), optionally on a topic. */
export const focusSessions = pgTable(
  "focus_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id").references(() => topics.id),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    minutes: integer("minutes").notNull(),
    /** What you covered, written after the block (FOC-03). */
    note: text("note"),
    /** Ran to the end (false when stopped early). */
    completed: boolean("completed").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("focus_user").on(t.userId, t.startedAt)],
);

/** One AI request: who answered and how it went. No prompts or replies are kept (PRD AI-15). */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    task: text("task").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    /** ok, or the error code (ai_limit, ai_unreachable, ai_error, ai_empty). */
    status: text("status").notNull(),
    promptChars: integer("prompt_chars").notNull(),
    replyChars: integer("reply_chars").notNull().default(0),
    ms: integer("ms").notNull(),
  },
  (t) => [index("ai_usage_at").on(t.at)],
);

/** Links the learner saved (a web page, a video, a Telegram post), with notes and topics (PRD TEL-01). */
export const savedLinks = pgTable(
  "saved_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null for a plain Telegram message saved without a link. */
    url: text("url"),
    title: text("title").notNull(),
    /** Where it is from: the site name, or "Telegram". */
    source: text("source").notNull(),
    notes: text("notes"),
    topicIds: text("topic_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("saved_links_user").on(t.userId, t.createdAt)],
);

/** The learner's own changes to the generated plan (PRD PLAN-05): a topic moved to a week, or skipped. */
export const planOverrides = pgTable(
  "plan_overrides",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    /** Monday of the week the learner put it in; null when skipped. */
    week: date("week", { mode: "string" }),
    skipped: boolean("skipped").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.topicId] })],
);

/** How the plan changed and why (PRD PLAN-12): the learner's edits and the weekly picks the app made. */
export const planHistory = pgTable(
  "plan_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /** moved, skipped, restored (by the learner) or week (the app's picks for a week). */
    kind: text("kind").notNull(),
    week: date("week", { mode: "string" }),
    topicId: text("topic_id"),
    detail: text("detail").notNull(),
    /** For kind "week": the topic ids picked, to notice when they change. */
    topicIds: text("topic_ids").array(),
  },
  (t) => [index("plan_history_user").on(t.userId, t.at)],
);

/** The learner's own notes and how sure they feel about a topic (PRD SYL-06, SYL-08). Never changes exam data. */
export const topicNotes = pgTable(
  "topic_notes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    notes: text("notes").notNull().default(""),
    /** Self-rated, 1 (lost) to 5 (sure); null until rated. */
    confidence: integer("confidence"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.topicId] })],
);

/** Flashcards for active recall (PRD REV-05, REV-07), reviewed on a Leitner schedule. */
export const flashcards = pgTable(
  "flashcards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: text("topic_id").references(() => topics.id),
    front: text("front").notNull(),
    back: text("back").notNull(),
    /** mine, or mistake (made from a mistake, checked by the learner before saving). */
    origin: text("origin").notNull().default("mine"),
    questionId: text("question_id"),
    /** Leitner box 1-5: 1, 3, 7, 14 and 30 days. */
    box: integer("box").notNull().default(1),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull().defaultNow(),
    reviews: integer("reviews").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("flashcards_due").on(t.userId, t.dueAt)],
);

/** The learner's own Telegram chat, linked to their StudyOS bot with a one-time code (PRD TEL-02). */
export const telegramLinks = pgTable("telegram_links", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  chatId: text("chat_id").notNull(),
  username: text("username"),
  linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * What the learner forwarded to their own bot (PRD TEL-03), waiting for them to
 * confirm or reject. Nothing becomes study material until they confirm.
 */
export const telegramItems = pgTable(
  "telegram_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(),
    messageId: integer("message_id").notNull(),
    kind: text("kind").$type<"link" | "text" | "pdf">().notNull(),
    text: text("text"),
    url: text("url"),
    /** Public channel or person it was forwarded from, when Telegram says. */
    origin: text("origin"),
    fileId: text("file_id"),
    fileName: text("file_name"),
    fileSize: integer("file_size"),
    status: text("status")
      .$type<"pending" | "accepted" | "rejected">()
      .notNull()
      .default("pending"),
    /** What it became: a saved link or a PDF in Ask my PDF. */
    resultKind: text("result_kind"),
    resultId: uuid("result_id"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("telegram_items_msg").on(t.chatId, t.messageId),
    index("telegram_items_user").on(t.userId, t.status),
  ],
);

// ---------- Exam intelligence (PRD v1.2 addendum, V1.2-3 to V1.2-10) ----------

/**
 * A past paper whose exam cycle and source identity are known well enough to be
 * a denominator for historical frequency (V1.2-4). Only "verified" papers count.
 */
export const examPapers = pgTable("exam_papers", {
  id: text("id").primaryKey(),
  examId: text("exam_id")
    .notNull()
    .references(() => exams.id),
  year: integer("year").notNull(),
  session: text("session"),
  title: text("title").notNull(),
  /** Questions printed in the paper, when known. */
  totalQuestions: integer("total_questions"),
  /** Total marks of the paper, only when the source states it reliably. */
  totalMarks: real("total_marks"),
  sourceUrl: text("source_url"),
  verificationStatus: text("verification_status").$type<VerificationStatus>().notNull(),
  notes: text("notes"),
  /** True when the learner declared an uploaded file to be this paper (their attestation, not verification). */
  declaredByUser: boolean("declared_by_user").notNull().default(false),
  acqSourceId: uuid("acq_source_id"),
  declaredAt: timestamp("declared_at", { withTimezone: true }),
});

/** claude: worked out by Claude (AI) on request (not from the paper; stays unverified). */
/** ai_agreed: two different AI services worked out the same answer (not from the paper; stays unverified). */
export type AnswerOrigin =
  "printed" | "official_key" | "uploaded_key" | "manual" | "ai_agreed" | "bank_match" | "claude";

export type VerificationMethod = "official_key" | "second_source" | "manual_check";

/** Every verification decision on a question, with how it was made (V1.2-4, V1.2-9). */
export const questionVerifications = pgTable(
  "question_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    method: text("method").$type<VerificationMethod>().notNull(),
    note: text("note"),
    evidenceUrl: text("evidence_url"),
    fromClass: text("from_class").notNull(),
    toClass: text("to_class").notNull(),
    fromStatus: text("from_status").notNull(),
    toStatus: text("to_status").notNull(),
    by: text("by").notNull().default("you"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("qv_question").on(t.questionId)],
);

/** Every place a canonical question was seen; duplicates stay inspectable (V1.2-4, V1.2-9). */
export const questionSourceOccurrences = pgTable(
  "question_source_occurrences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    acqSourceId: uuid("acq_source_id"),
    acqQuestionId: uuid("acq_question_id"),
    sourceUrl: text("source_url"),
    domain: text("domain"),
    page: integer("page"),
    questionNumber: text("question_number"),
    /** The wording and answer exactly as this source printed them. */
    wording: text("wording"),
    answerKey: text("answer_key"),
    corroboration: text("corroboration").$type<"original" | "matches" | "conflicts">().notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("qso_question").on(t.questionId),
    uniqueIndex("qso_acq").on(t.questionId, t.acqQuestionId),
  ],
);

export type MappingStatus = "proposed" | "accepted" | "rejected" | "superseded";
export type MappingMethod = "seed" | "keyword" | "ai" | "reviewer";

/** Audited syllabus mapping of a question: one primary topic plus secondary tags (V1.2-3). */
export const questionTopicMappings = pgTable(
  "question_topic_mappings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    syllabusVersionId: text("syllabus_version_id")
      .notNull()
      .references(() => syllabusVersions.id),
    subjectId: text("subject_id").notNull(),
    chapterId: text("chapter_id").notNull(),
    primaryTopicId: text("primary_topic_id")
      .notNull()
      .references(() => topics.id),
    secondaryTopicIds: text("secondary_topic_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    difficulty: text("difficulty"),
    confidence: real("confidence"),
    band: text("band").$type<"high" | "medium" | "low">(),
    rationale: text("rationale"),
    evidence: text("evidence").array(),
    method: text("method").$type<MappingMethod>().notNull(),
    status: text("status").$type<MappingStatus>().notNull(),
    runId: uuid("run_id"),
    /** Who decided: "you" in the app, or the seed/content files. */
    reviewer: text("reviewer"),
    reason: text("reason"),
    /** The mapping this one replaced, for the audit trail. */
    replacesId: uuid("replaces_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    index("qtm_question").on(t.questionId, t.status),
    index("qtm_topic").on(t.primaryTopicId, t.status),
  ],
);

/** One call to the AI classifier: what was asked, what came back, whether it validated (V1.2-9). */
export const classificationRuns = pgTable(
  "classification_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: text("question_id"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    schemaVersion: text("schema_version").notNull(),
    syllabusVersionId: text("syllabus_version_id").notNull(),
    rawOutput: text("raw_output"),
    valid: boolean("valid").notNull(),
    errors: text("errors").array().notNull(),
    confidence: real("confidence"),
    band: text("band"),
    ms: integer("ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("classification_runs_question").on(t.questionId)],
);

/** Questions whose mapping needs a person: medium/low confidence, invalid output, conflicts. */
export const taxonomyReviewQueue = pgTable(
  "taxonomy_review_queue",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    mappingId: uuid("mapping_id"),
    /** The classifier run that raised this task, if any. */
    runId: uuid("run_id"),
    reason: text("reason").notNull(),
    status: text("status").$type<"open" | "resolved">().notNull().default("open"),
    decision: text("decision").$type<"accepted" | "corrected" | "rejected">(),
    reviewer: text("reviewer"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [index("trq_status").on(t.status, t.createdAt)],
);

/** Precomputed topic metrics for one filter set; derived data, rebuilt from canonical records (V1.2-10). */
export const topicAnalyticsSnapshots = pgTable(
  "topic_analytics_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examId: text("exam_id").notNull(),
    calcVersion: text("calc_version").notNull(),
    filterKey: text("filter_key").notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>().notNull(),
    topicId: text("topic_id").notNull(),
    metrics: jsonb("metrics").$type<Record<string, unknown>>().notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tas_key").on(t.examId, t.filterKey)],
);

/** Coverage and confidence of one analytics calculation (V1.2-9). */
export const analyticsCoverage = pgTable(
  "analytics_coverage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examId: text("exam_id").notNull(),
    calcVersion: text("calc_version").notNull(),
    filterKey: text("filter_key").notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>().notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ac_key").on(t.examId, t.filterKey, t.computedAt)],
);

/** A learner's topic priority with its factors, missing-data flags and reasons (V1.2-6, V1.2-9). */
export const topicPriorityScores = pgTable(
  "topic_priority_scores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    examId: text("exam_id").notNull(),
    topicId: text("topic_id").notNull(),
    algorithmVersion: text("algorithm_version").notNull(),
    factors: jsonb("factors").$type<Record<string, unknown>>().notNull(),
    weights: jsonb("weights").$type<Record<string, number>>().notNull(),
    missing: text("missing").array().notNull(),
    examScore: real("exam_score"),
    personalScore: real("personal_score"),
    partial: boolean("partial").notNull(),
    reasons: text("reasons").array().notNull(),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tps_user").on(t.userId, t.examId)],
);

/** Topics you add yourself under a chapter (SYL-08). Kept apart from the official syllabus. */
export const customTopics = pgTable(
  "custom_topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chapterId: text("chapter_id")
      .notNull()
      .references(() => chapters.id),
    name: text("name").notNull(),
    notes: text("notes").notNull().default(""),
    done: boolean("done").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("custom_topics_user").on(t.userId, t.chapterId)],
);

/** Current affairs for GK (RAD-09): one line per news item, from sources that allow apps to read them. */
export const currentAffairs = pgTable(
  "current_affairs",
  {
    id: text("id").primaryKey(),
    day: text("day").notNull(),
    category: text("category").notNull(),
    story: text("story"),
    text: text("text").notNull(),
    tags: text("tags").array().notNull(),
    sourceUrl: text("source_url").notNull(),
    sourceLabel: text("source_label").notNull(),
    licence: text("licence"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("current_affairs_day").on(t.day)],
);

/** Your own character pictures (Setup → My characters). Files stay in storage/characters on this PC. */
export const customCharacters = pgTable("custom_characters", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  file: text("file").notNull(),
  /** Simple crop: zoom (1 = fit) and shift in % of the frame. */
  scale: real("scale").notNull().default(1),
  offsetX: real("offset_x").notNull().default(0),
  offsetY: real("offset_y").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The one login (single user). The password is stored only as a scrypt hash. */
export const authSecret = pgTable("auth_secret", {
  id: integer("id").primaryKey().default(1),
  passwordHash: text("password_hash").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Signed-in browsers. Only a SHA-256 of each session token is stored. */
export const authSessions = pgTable("auth_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  userAgent: text("user_agent"),
});

/**
 * Your own backgrounds (Setup → My backgrounds): pictures or short looping
 * videos shown behind the app. Files stay in storage/backgrounds.
 */
export const customBackgrounds = pgTable("custom_backgrounds", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  file: text("file").notNull(),
  /** "image" or "video". */
  kind: text("kind").notNull(),
  /** Where it shows: "all" or a scene id (garden, deck, arena, lair, stars, archive, harbor). */
  scene: text("scene").notNull().default("all"),
  /** Which part stays in view on narrow screens, 0 (top) to 100 (bottom). */
  focusY: real("focus_y").notNull().default(50),
  /** How much the picture is darkened under the cards, 0 to 0.8. */
  dim: real("dim").notNull().default(0.25),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Your own chapter grouping for Exam intelligence (overrides units.yaml). */
export const unitMaps = pgTable("unit_maps", {
  examId: text("exam_id")
    .primaryKey()
    .references(() => exams.id),
  units: jsonb("units")
    .$type<Record<string, { id: string; name: string; chapters: string[]; also?: string[] }[]>>()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** bytea column: file contents kept in Postgres. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * Files kept in the database (STUDYOS_FILES=db), for hosts whose disk is wiped
 * on every restart. The key is the path under storage/ (e.g. "acquired/imu-cet/ab12.pdf").
 */
export const storedFiles = pgTable("stored_files", {
  key: text("key").primaryKey(),
  body: bytea("body").notNull(),
  size: integer("size").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Heavy work waiting for the cloud worker (GitHub Actions), used when the API
 * runs on a small free server (STUDYOS_HEAVY=worker): reading scanned papers
 * (OCR), collecting papers, checking official pages.
 */
export const cloudJobs = pgTable(
  "cloud_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** acquire | radar | import-file | library-doc */
    kind: text("kind").notNull(),
    examId: text("exam_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    /** queued | running | done | failed */
    state: text("state").notNull().default("queued"),
    /** One plain line for the app: what happened. */
    message: text("message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("cloud_jobs_state_idx").on(t.state, t.createdAt)],
);

/**
 * One "Sort questions" run (in-app sorting of questions into syllabus topics).
 * Keywords pick candidates, the AI decides, only confident answers move and the
 * rest go to the review queue. A run pauses when the free AI limit is used up
 * and continues by itself at resumeAt.
 */
export const sortRuns = pgTable(
  "sort_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examId: text("exam_id").notNull(),
    /** What to check: subject / chapter ids, "only into these chapters", new questions since. */
    scope: jsonb("scope").$type<SortScope>().notNull().default({}),
    /** Preview: decide and show, change nothing (until applied). */
    dry: boolean("dry").notNull().default(false),
    /** Why it started: you | upload | collection | schedule */
    trigger: text("trigger").notNull().default("you"),
    /** queued | running | paused | done | failed | applied */
    state: text("state").notNull().default("queued"),
    total: integer("total").notNull().default(0),
    done: integer("done").notNull().default(0),
    moved: integer("moved").notNull().default(0),
    toReview: integer("to_review").notNull().default(0),
    stayed: integer("stayed").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    /** Candidates still to ask about (ids), then the decisions made. */
    pending: jsonb("pending").$type<SortCandidate[]>().notNull().default([]),
    items: jsonb("items").$type<SortDecision[]>().notNull().default([]),
    message: text("message"),
    resumeAt: timestamp("resume_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sort_runs_state_idx").on(t.state, t.createdAt)],
);
export interface SortScope {
  subjectIds?: string[];
  chapterIds?: string[];
  /** Only offer topics of these chapters as new homes (e.g. newly added Class 11 chapters). */
  intoChapterIds?: string[];
  /** Only questions added after this time (automatic runs after an upload or collection). */
  since?: string;
}
export interface SortCandidate {
  id: string;
  kind: "bank" | "waiting";
  from: string;
  options: string[];
  strongRule: string | null;
}
export interface SortDecision {
  id: string;
  kind: "bank" | "waiting";
  stem: string;
  from: string;
  to: string | null;
  confidence: number;
  decision: "move" | "review" | "stay" | "failed";
  note?: string;
}

/**
 * Every decision the triage script made on a waiting question, so each one
 * can be explained and undone (a whole run at once, or one question).
 */
export const triageLog = pgTable(
  "triage_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull(),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => acqQuestions.id, { onDelete: "cascade" }),
    fromState: text("from_state").notNull(),
    toState: text("to_state").notNull(),
    fromTopicId: text("from_topic_id"),
    toTopicId: text("to_topic_id"),
    /** Short rule name: duplicate, junk, damaged, no_answer, sorted, unsure. */
    rule: text("rule").notNull(),
    reason: text("reason").notNull(),
    confidence: real("confidence"),
    /** Bank question created by this decision (removed again on undo). */
    questionId: text("question_id"),
    dry: boolean("dry").notNull().default(false),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (t) => [index("triage_log_run").on(t.runId), index("triage_log_cand").on(t.candidateId)],
);
