/**
 * Labels shared by the backend and every client. The PRD requires that every
 * question and exam fact says where it came from and how far it was checked.
 */

export const PROVENANCE_CLASSES = [
  "actual_pyq",
  "official_sample",
  "third_party_practice",
  "ai_generated",
  "user_created",
] as const;
export type ProvenanceClass = (typeof PROVENANCE_CLASSES)[number];

export const PROVENANCE_INFO: Record<
  ProvenanceClass,
  { label: string; description: string; countsAsPyq: boolean }
> = {
  actual_pyq: {
    label: "Actual PYQ",
    description: "Appeared in a real exam session, with source evidence.",
    countsAsPyq: true,
  },
  official_sample: {
    label: "Official sample",
    description:
      "Released by the exam authority as a sample; not necessarily asked in a live exam.",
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
