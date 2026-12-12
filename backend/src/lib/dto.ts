import type { AttemptSummaryDto, QuestionDto, QuestionWithAnswerDto } from "@studyos/shared";
import { attempts, questions } from "../db/schema";

type QuestionRow = typeof questions.$inferSelect;
type AttemptRow = typeof attempts.$inferSelect;

export const questionDto = (q: QuestionRow): QuestionDto => ({
  id: q.id,
  topicId: q.topicId,
  stem: q.stem,
  options: q.options,
  provenanceClass: q.provenanceClass,
  verificationStatus: q.verificationStatus,
  year: q.year,
  difficulty: q.difficulty,
  figureUrl: q.figure ? `/api/figures/${q.figure}` : null,
});

export const questionWithAnswerDto = (q: QuestionRow): QuestionWithAnswerDto => ({
  ...questionDto(q),
  answerKey: q.answerKey,
  explanation: q.explanation,
});

export const attemptSummaryDto = (a: AttemptRow, questionCount: number): AttemptSummaryDto => ({
  id: a.id,
  kind: a.kind,
  title: a.title,
  status: a.status,
  isFullLength: a.isFullLength,
  patternVersionId: a.patternVersionId,
  topicId: a.topicId,
  startedAt: a.startedAt.toISOString(),
  submittedAt: a.submittedAt?.toISOString() ?? null,
  questionCount,
  score: a.result?.score ?? null,
  maxScore: a.result?.maxScore ?? null,
  accuracy: a.result?.accuracy ?? null,
});

/** Questions that are safe to serve: still in the content and not disputed or superseded. */
export const USABLE_STATUSES = ["unverified", "pending_review", "verified"] as const;
