/**
 * Labels shared by the backend and every client. The PRD requires that every
 * question and exam fact says where it came from and how far it was checked.
 */

export const PROVENANCE_CLASSES = [
  "actual_pyq",
  "user_declared_pyq",
  "third_party_pyq_corroborated",
  "third_party_pyq",
  "memory_based",
  "official_sample",
  "third_party_practice",
  "ai_generated",
  "user_created",
] as const;
export type ProvenanceClass = (typeof PROVENANCE_CLASSES)[number];

/**
 * The labels of PRD v1.1 U3. Source origin and verification are kept apart:
 * a third-party or memory-based item is never silently promoted to an
 * official PYQ. Only countsAsPyq classes feed historical frequency analytics.
 */
export const PROVENANCE_INFO: Record<
  ProvenanceClass,
  { label: string; description: string; countsAsPyq: boolean }
> = {
  actual_pyq: {
    label: "Official PYQ",
    description: "Appeared in a real exam session; the paper or key comes from the exam authority.",
    countsAsPyq: true,
  },
  user_declared_pyq: {
    label: "Past paper (declared by you)",
    description:
      "From a file you uploaded and declared as a real past paper of this exam. Your own statement, not independently verified; shown apart from verified past papers.",
    countsAsPyq: false,
  },
  third_party_pyq_corroborated: {
    label: "Third-party PYQ (corroborated)",
    description:
      "A past-year question published by non-official sites and confirmed by at least two independent sources.",
    countsAsPyq: true,
  },
  third_party_pyq: {
    label: "Third-party PYQ (unverified)",
    description: "Published as a past-year question by a non-official site; not yet corroborated.",
    countsAsPyq: false,
  },
  memory_based: {
    label: "Memory-based",
    description:
      "Recalled by candidates after the exam. Wording and answers may differ from the real paper.",
    countsAsPyq: false,
  },
  official_sample: {
    label: "Official model paper",
    description:
      "Released by the exam authority as a sample or model paper; not necessarily asked in a live exam.",
    countsAsPyq: false,
  },
  third_party_practice: {
    label: "Third-party practice",
    description: "From a non-official source. Practice use only.",
    countsAsPyq: false,
  },
  ai_generated: {
    label: "AI-generated",
    description: "Written by an AI model. Never counted as a past-year question.",
    countsAsPyq: false,
  },
  user_created: {
    label: "User-created",
    description: "Added by a learner for personal practice.",
    countsAsPyq: false,
  },
};

export const VERIFICATION_STATUSES = [
  "unverified",
  "pending_review",
  "verified",
  "superseded",
  "disputed",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  unverified: "Unverified",
  pending_review: "Pending review",
  verified: "Verified",
  superseded: "Superseded",
  disputed: "Disputed",
};

export const SOURCE_KINDS = ["official", "secondary", "app_authored"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const PATTERN_STATUSES = ["announced", "not_yet_announced"] as const;
export type PatternStatus = (typeof PATTERN_STATUSES)[number];

export const TOPIC_STATUSES = [
  "not_started",
  "learning",
  "practising",
  "revision_due",
  "mastered",
] as const;
export type TopicStatus = (typeof TOPIC_STATUSES)[number];

export const TOPIC_STATUS_LABELS: Record<TopicStatus, string> = {
  not_started: "Not started",
  learning: "Learning",
  practising: "Practising",
  revision_due: "Revision due",
  mastered: "Mastered",
};

export const MISTAKE_CAUSES = [
  "concept_gap",
  "formula_recall",
  "calculation_error",
  "misread_question",
  "time_pressure",
  "guess",
] as const;
export type MistakeCause = (typeof MISTAKE_CAUSES)[number];

export const MISTAKE_CAUSE_LABELS: Record<MistakeCause, string> = {
  concept_gap: "Concept gap",
  formula_recall: "Formula recall",
  calculation_error: "Calculation error",
  misread_question: "Misread question",
  time_pressure: "Time pressure",
  guess: "Guess",
};

export const MISTAKE_STATUSES = ["open", "recurring", "resolved"] as const;
export type MistakeStatus = (typeof MISTAKE_STATUSES)[number];

export const ATTEMPT_KINDS = ["practice", "mock"] as const;
export type AttemptKind = (typeof ATTEMPT_KINDS)[number];

export const CONFIDENCE_LEVELS = ["sure", "unsure", "guess"] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

// ---------- Content acquisition engine (PRD v1.1 U7) ----------

export const ACQ_SOURCE_TYPES = [
  "official",
  "trusted_secondary",
  "third_party",
  "user_submitted",
] as const;
export type AcqSourceType = (typeof ACQ_SOURCE_TYPES)[number];

export const ACQ_SOURCE_TYPE_LABELS: Record<AcqSourceType, string> = {
  official: "Official",
  trusted_secondary: "Trusted secondary",
  third_party: "Third-party",
  user_submitted: "Submitted by you",
};

/** Lifecycle of a discovered source (U7). A failed fetch never means "does not exist". */
export const ACQ_SOURCE_STATES = [
  "discovered",
  "fetch_failed",
  "blocked",
  "fetched",
  "extracted",
  "parsed",
  "duplicate",
  "pending_review",
  "verified",
  "disputed",
  "stale",
  "rejected",
  "irrelevant",
] as const;
export type AcqSourceState = (typeof ACQ_SOURCE_STATES)[number];

export const ACQ_CONTENT_KINDS = [
  "question_paper",
  "answer_key",
  "notification",
  "prospectus",
  "syllabus",
  "study_material",
  "listing",
  "other",
] as const;
export type AcqContentKind = (typeof ACQ_CONTENT_KINDS)[number];

export const ACQ_CANDIDATE_STATES = [
  "pending_review",
  /** Kept by the reviewer, but no answer is known yet; joins the bank once one is set. */
  "needs_answer",
  "approved",
  "rejected",
  "disputed",
  "duplicate",
  /** The copy looks damaged (lost maths, missing options, OCR noise): out of the queue until a cleaner copy or a fix. */
  "on_hold",
] as const;
export type AcqCandidateState = (typeof ACQ_CANDIDATE_STATES)[number];
