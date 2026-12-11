import type {
  AnswerFeedbackDto,
  AttemptDetailDto,
  AttemptSummaryDto,
  DashboardDto,
  ExamDetailDto,
  ExamSummaryDto,
  MistakeDto,
  MistakeCause,
  MistakeStatus,
  ProfileDto,
  SyllabusDto,
  TopicDetailDto,
  TopicStatus,
  Confidence,
} from "@studyos/shared";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      0,
      "offline",
      "Can't reach the StudyOS server. Check that it is running (pnpm dev).",
    );
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok)
    throw new ApiError(res.status, json?.error ?? "error", json?.message ?? res.statusText);
  return json as T;
}

export const api = {
  profile: () => req<{ profile: ProfileDto | null }>("GET", "/api/profile"),
  saveProfile: (b: { displayName: string; examId: string; targetYear: number | null }) =>
    req<{ profile: ProfileDto }>("PUT", "/api/profile", b),
  exams: () => req<{ exams: ExamSummaryDto[] }>("GET", "/api/exams"),
  exam: (id: string) => req<ExamDetailDto>("GET", `/api/exams/${id}`),
  syllabus: (examId: string, year?: number) =>
    req<SyllabusDto>("GET", `/api/exams/${examId}/syllabus${year ? `?year=${year}` : ""}`),
  topic: (id: string) => req<TopicDetailDto>("GET", `/api/topics/${id}`),
  setTopicStatus: (id: string, status: TopicStatus) =>
    req("PUT", `/api/topics/${id}/status`, { status }),
  dashboard: () => req<DashboardDto>("GET", "/api/dashboard"),
  attempts: () => req<{ attempts: AttemptSummaryDto[] }>("GET", "/api/attempts"),
  attempt: (id: string) => req<AttemptDetailDto>("GET", `/api/attempts/${id}`),
  startPractice: (topicId: string, count: number) =>
    req<AttemptDetailDto>("POST", "/api/attempts/practice", { topicId, count }),
  startMock: (patternVersionId: string, maxPerSection?: number) =>
    req<AttemptDetailDto>("POST", "/api/attempts/mock", { patternVersionId, maxPerSection }),
  saveAnswer: (
    attemptId: string,
    questionId: string,
    b: {
      selected?: string | null;
      markedForReview?: boolean;
      timeSpentMs?: number;
      confidence?: Confidence | null;
    },
  ) => req<AnswerFeedbackDto>("PUT", `/api/attempts/${attemptId}/answers/${questionId}`, b),
  submit: (id: string) => req<AttemptDetailDto>("POST", `/api/attempts/${id}/submit`),
  mistakes: (status: MistakeStatus | "active" | "all" = "active") =>
    req<{ mistakes: MistakeDto[] }>("GET", `/api/mistakes?status=${status}`),
  patchMistake: (
    id: string,
    b: { cause?: MistakeCause | null; note?: string | null; status?: MistakeStatus },
  ) => req<{ mistake: MistakeDto }>("PATCH", `/api/mistakes/${id}`, b),
  retryMistake: (id: string, selected: string) =>
    req<{ correct: boolean; answerKey: string; explanation: string | null; mistake: MistakeDto }>(
      "POST",
      `/api/mistakes/${id}/retry`,
      { selected },
    ),
};
