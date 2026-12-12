/** Response shapes of the StudyOS HTTP API, shared by the backend and clients. */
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
} from "./labels";

export interface Provenance {
  sourceIds: string[];
  verificationStatus: VerificationStatus;
  lastCheckedAt: string;
  notes: string | null;
}

export interface SourceDto {
  id: string;
  title: string;
  url: string;
  publisher: string;
  kind: SourceKind;
  accessedAt: string;
  publishedOn?: string | null;
  maintainer?: string | null;
  notes: string | null;
}

export interface ProfileDto {
  id: string;
  displayName: string;
  examId: string | null;
  targetYear: number | null;
  /** YYYY-MM-DD, when the learner has set it. */
  examDate: string | null;
}

export interface ExamSummaryDto {
  id: string;
  shortName: string;
  name: string;
}

export interface PatternSectionDto {
  id: string;
  subjectId: string;
  name: string;
  questionCount: number;
  marking: { marksPerCorrect: number; negativePerWrong: number };
}

export interface PatternVersionDto extends Provenance {
  id: string;
  year: number;
  status: PatternStatus;
  appliesTo: string[];
  mode: string | null;
  language: string | null;
  durationMinutes: number | null;
  sections: PatternSectionDto[];
  /** Questions the bank can supply per section right now. */
  availableBySection: Record<string, number>;
}

export interface EligibilityFactDto extends Provenance {
  id: string;
  year: number;
  programmeIds: string[];
  category: string;
  statement: string;
}

export interface ExamDetailDto extends Provenance {
  id: string;
  shortName: string;
  name: string;
  authorityName: string;
  authorityUrl: string;
  description: string;
  programmes: { id: string; name: string }[];
  sources: SourceDto[];
  patterns: PatternVersionDto[];
  eligibility: EligibilityFactDto[];
  syllabusVersions: (Provenance & { id: string; year: number })[];
}

export interface TopicNodeDto {
  id: string;
  name: string;
  summary: string;
  status: TopicStatus;
  questionCount: number;
  openMistakes: number;
}

export interface SyllabusDto extends Provenance {
  id: string;
  year: number;
  subjects: {
    id: string;
    name: string;
    chapters: { id: string; name: string; topics: TopicNodeDto[] }[];
  }[];
}

export interface QuestionDto {
  id: string;
  topicId: string;
  stem: string;
  options: { key: string; text: string }[];
  provenanceClass: ProvenanceClass;
  verificationStatus: VerificationStatus;
  year: number | null;
  difficulty: string | null;
  /** Address of the question's figure, when it has one (QST-05). */
  figureUrl?: string | null;
}

export interface QuestionWithAnswerDto extends QuestionDto {
  answerKey: string;
  explanation: string | null;
}

export interface TopicDetailDto {
  id: string;
  name: string;
  summary: string;
  status: TopicStatus;
  chapter: { id: string; name: string };
  subject: { id: string; name: string };
  syllabus: Provenance & { id: string; year: number };
  questionCountsByProvenance: Partial<Record<ProvenanceClass, number>>;
  stats: { attempted: number; correct: number };
  mistakes: MistakeDto[];
}

export interface AnswerDto {
  questionId: string;
  selected: string | null;
  markedForReview: boolean;
  timeSpentMs: number;
  confidence: Confidence | null;
}

export interface SectionScoreDto {
  sectionId: string;
  name: string;
  questionCount: number;
  correct: number;
  wrong: number;
  unanswered: number;
  score: number;
  maxScore: number;
  accuracy: number | null;
}

export interface AttemptResultDto {
  engineVersion: string;
  patternVersionId: string;
  questionCount: number;
  correct: number;
  wrong: number;
  unanswered: number;
  score: number;
  maxScore: number;
  accuracy: number | null;
  sections: SectionScoreDto[];
}

export interface AttemptSummaryDto {
  id: string;
  kind: AttemptKind;
  title: string;
  status: "in_progress" | "submitted";
  isFullLength: boolean;
  patternVersionId: string | null;
  topicId: string | null;
  startedAt: string;
  submittedAt: string | null;
  questionCount: number;
  score: number | null;
  maxScore: number | null;
  accuracy: number | null;
}

export interface AttemptDetailDto extends AttemptSummaryDto {
  durationMinutes: number | null;
  deadlineAt: string | null;
  /** Milliseconds left, computed by the server; null for untimed practice. */
  remainingMs: number | null;
  sections: { id: string; name: string; questionIds: string[] }[];
  /** Answer keys are included only once they may be shown: after submission, or per question in practice once answered. */
  questions: (QuestionDto & {
    sectionId: string;
    topicName?: string;
    answerKey?: string;
    explanation?: string | null;
  })[];
  answers: AnswerDto[];
  result: AttemptResultDto | null;
  scoringRule: { sectionId: string; marksPerCorrect: number; negativePerWrong: number }[];
}

export interface AnswerFeedbackDto {
  saved: true;
  /** Present for practice attempts only. */
  feedback?: { correct: boolean; answerKey: string; explanation: string | null };
}

export interface MistakeDto {
  id: string;
  question: QuestionWithAnswerDto;
  topic: { id: string; name: string };
  subject: { id: string; name: string };
  lastSelected: string | null;
  cause: MistakeCause | null;
  status: MistakeStatus;
  timesWrong: number;
  reviewCount: number;
  /** Spaced revision step: 0 = first review due 1 day after the mistake, then 3, then 7 days. */
  reviewStep: number;
  dueAt: string;
  /** True when it is due for revision now. */
  due: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardDto {
  profile: ProfileDto;
  totals: {
    questionsAttempted: number;
    correct: number;
    accuracy: number | null;
    practiceSessions: number;
    mocksTaken: number;
    openMistakes: number;
    resolvedMistakes: number;
  };
  lastMock: AttemptSummaryDto | null;
  inProgress: AttemptSummaryDto[];
  bySubject: {
    subjectId: string;
    name: string;
    attempted: number;
    correct: number;
    accuracy: number | null;
    openMistakes: number;
  }[];
  topicStatusCounts: Record<TopicStatus, number>;
  recentAttempts: AttemptSummaryDto[];
}
