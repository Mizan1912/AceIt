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
  ProvenanceClass,
} from "@studyos/shared";
import {
  apiUrl,
  isApp,
  mediaUrl,
  serverAddress,
  sessionHeaders,
  setAppToken,
  wakeServer,
} from "./server";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const APP_HEADER = { "x-studyos": "1" };
/** X-StudyOS plus, in the Android app, its session token. */
const headers = (extra: Record<string, string> = {}) => ({
  ...APP_HEADER,
  ...sessionHeaders(),
  ...extra,
});

/** Render answers 502/503 while the server wakes up or restarts after an update. */
const WAKING = new Set([502, 503, 504]);

async function req<T>(method: string, path: string, body?: unknown, again = true): Promise<T> {
  let res: Response;
  // A File/Blob goes as raw bytes; everything else as JSON.
  const raw = body instanceof Blob;
  try {
    res = await fetch(apiUrl(path), {
      method,
      // X-StudyOS marks requests from this app (the server refuses state changes without it).
      headers:
        body === undefined
          ? headers()
          : headers({ "content-type": raw ? "application/octet-stream" : "application/json" }),
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
  } catch {
    // Asleep or restarting: wait for it to wake, then try once more.
    if (again && (await wakeServer())) return req<T>(method, path, body, false);
    throw new ApiError(
      0,
      "offline",
      isApp()
        ? "Can't reach your AceIt server, even after waiting a minute. Check your internet, then see Help (the steps to fix it)."
        : "Can't reach the StudyOS server. Check that it is running (pnpm dev).",
    );
  }
  if (again && WAKING.has(res.status) && (await wakeServer()))
    return req<T>(method, path, body, false);
  const text = await res.text();
  let json: { error?: string; message?: string } | null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null; // an error page from the host, not from AceIt
  }
  if (res.status === 401 && json?.error === "login_required")
    window.dispatchEvent(new Event("studyos-login"));
  if (!res.ok)
    throw new ApiError(res.status, json?.error ?? "error", json?.message ?? res.statusText);
  return json as T;
}

/** Query string from defined values only. */
function qs(o: object) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o))
    if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const api = {
  profile: () => req<{ profile: ProfileDto | null }>("GET", "/api/profile"),
  saveProfile: (b: {
    displayName: string;
    examId: string;
    targetYear: number | null;
    examDate?: string | null;
  }) => req<{ profile: ProfileDto }>("PUT", "/api/profile", b),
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
  today: () => req<TodayDto>("GET", "/api/today"),
  progress: () => req<ProgressDto>("GET", "/api/progress"),
  radar: () => req<RadarDto>("GET", "/api/radar"),
  focus: () => req<FocusDto>("GET", "/api/focus"),
  logFocus: (b: {
    minutes: number;
    startedAt: string;
    topicId?: string | null;
    completed?: boolean;
  }) =>
    req<{ id: string; summary?: { minutes: number; answered: number; correct: number } }>(
      "POST",
      "/api/focus",
      b,
    ),
  focusNote: (id: string, note: string) => req<{ ok: true }>("PATCH", `/api/focus/${id}`, { note }),
  skills: () => req<SkillTreeDto>("GET", "/api/game/skills"),
  achievements: () => req<{ achievements: AchievementDto[] }>("GET", "/api/game/achievements"),
  bossTest: (chapterId: string) =>
    req<{ questionIds: string[]; title: string }>(
      "POST",
      `/api/game/boss/${encodeURIComponent(chapterId)}`,
      {},
    ),
  planner: () => req<PlannerDto>("GET", "/api/planner"),
  planMove: (topicId: string, week: string) => req("POST", "/api/planner/move", { topicId, week }),
  planSkip: (topicId: string) => req("POST", "/api/planner/skip", { topicId }),
  planRestore: (topicId: string) => req("POST", "/api/planner/restore", { topicId }),
  restoreBackup: (backup: unknown) =>
    req<{ ok: true; counts: Record<string, number> }>("POST", "/api/backup/restore", backup),
  aiStatus: () =>
    req<{
      enabled: boolean;
      provider?: string;
      model?: string;
      docsConsent: boolean;
      noticeSeen: boolean;
      pendingNotices: { id: string; label: string; dataNote: string }[];
      allowed: string[];
      language: "en" | "hinglish";
    }>("GET", "/api/ai/status"),
  telegram: () =>
    req<{
      state: "waiting_for_token" | "starting" | "not_linked" | "ready" | "error";
      botUsername: string | null;
      error: string | null;
      pairCode: string | null;
      linked: { username: string | null; at: string } | null;
      explainer: string;
      pending: TelegramItem[];
      decided: TelegramItem[];
    }>("GET", "/api/telegram"),
  telegramAccept: (id: string, b: { title?: string; topicIds?: string[]; tags?: string[] }) =>
    req<{ ok: true; result: { kind: "link" | "doc"; id: string } }>(
      "POST",
      `/api/telegram/items/${id}/accept`,
      b,
    ),
  telegramReject: (id: string) => req<{ ok: true }>("POST", `/api/telegram/items/${id}/reject`),
  telegramUnlink: () => req<{ ok: true }>("POST", "/api/telegram/unlink"),
  aiCheck: () =>
    req<{ results: { id: string; ok: boolean; status: string; model: string; ms: number }[] }>(
      "POST",
      "/api/ai/providers/check",
    ),
  sortRuns: () => req<SortOverview>("GET", "/api/intel/sort"),
  sortRun: (id: string) => req<SortRunDetail>("GET", `/api/intel/sort/${id}`),
  startSort: (b: { scope: SortScope; dry: boolean }) =>
    req<{ run: SortRunSummary }>("POST", "/api/intel/sort", b),
  applySort: (id: string) => req<{ ok: true }>("POST", `/api/intel/sort/${id}/apply`),
  stopSort: (id: string) => req<{ ok: true }>("POST", `/api/intel/sort/${id}/stop`),
  resumeSort: (id: string) => req<{ ok: true }>("POST", `/api/intel/sort/${id}/resume`),
  intelClassify: (b: { questionIds?: string[]; sample?: number }) =>
    req<{ results: unknown[] }>("POST", "/api/intel/classify", b),
  intelReviewQueue: () => req<{ items: MappingReviewItem[] }>("GET", "/api/intel/review"),
  intelReviewHistory: () => req<{ items: MappingReviewItem[] }>("GET", "/api/intel/review/history"),
  intelReview: (
    id: string,
    b: { decision: "accept" | "correct" | "reject"; topicId?: string; note?: string },
  ) => req<{ ok: true }>("POST", `/api/intel/review/${id}`, b),
  aiProviders: () => req<{ providers: AiProvider[] }>("GET", "/api/ai/providers"),
  aiTutor: (b: {
    mode: TutorMode;
    topicId?: string | null;
    questionId?: string | null;
    language?: "en" | "hinglish";
    messages: ChatTurn[];
    image?: { mime: "image/png" | "image/jpeg" | "image/webp"; data: string; mode: "ocr" | "ai" };
  }) =>
    req<
      AiText & {
        label: "AI";
        language: string;
        grounding: { label: string; detail: string }[];
        note: string;
      }
    >("POST", "/api/ai/tutor", b),
  aiUsageSummary: () => req<AiUsageSummary>("GET", "/api/ai/usage/summary"),
  aiUsage: () =>
    req<{
      enabled: boolean;
      provider: string | null;
      today: { requests: number; ok: number; limitHits: number; failed: number };
    }>("GET", "/api/ai/usage"),
  links: (topicId?: string) =>
    req<{ links: SavedLink[] }>(
      "GET",
      `/api/links${topicId ? `?topicId=${encodeURIComponent(topicId)}` : ""}`,
    ),
  addLink: (b: {
    url: string;
    title?: string;
    notes?: string | null;
    topicIds?: string[];
    tags?: string[];
  }) => req<{ link: SavedLink }>("POST", "/api/links", b),
  deleteLink: (id: string) => req("DELETE", `/api/links/${id}`),
  topicNotes: (id: string) =>
    req<{ notes: string; confidence: number | null; updatedAt: string | null }>(
      "GET",
      `/api/topics/${id}/notes`,
    ),
  saveTopicNotes: (id: string, b: { notes?: string; confidence?: number | null }) =>
    req("PUT", `/api/topics/${id}/notes`, b),
  cards: (topicId?: string) =>
    req<{ cards: Flashcard[]; due: Flashcard[] }>(
      "GET",
      `/api/cards${topicId ? `?topicId=${encodeURIComponent(topicId)}` : ""}`,
    ),
  cardsSummary: () => req<{ total: number; due: number }>("GET", "/api/cards/summary"),
  cardDraft: (mistakeId: string) =>
    req<{ topicId: string; questionId: string; front: string; back: string }>(
      "GET",
      `/api/cards/draft?mistakeId=${mistakeId}`,
    ),
  addCard: (b: {
    front: string;
    back: string;
    topicId?: string | null;
    questionId?: string | null;
  }) => req<{ card: Flashcard }>("POST", "/api/cards", b),
  reviewCard: (id: string, knew: boolean) =>
    req<{ card: Flashcard }>("POST", `/api/cards/${id}/review`, { knew }),
  deleteCard: (id: string) => req("DELETE", `/api/cards/${id}`),
  xp: () =>
    req<{
      level: number;
      xp: number;
      floor: number;
      next: number;
      breakdown: { kind: string; label: string; count: number; xp: number }[];
      quests: { id: string; title: string; progress: number; goal: number }[];
    }>("GET", "/api/xp"),
  insights: () => req<InsightsDto>("GET", "/api/insights"),
  examSummary: () => req<ExamSummary>("GET", "/api/intel/summary"),
  units: () => req<UnitMapDto>("GET", "/api/intel/units"),
  saveUnits: (
    units: Record<string, { id: string; name: string; also?: string[]; chapters: string[] }[]>,
  ) => req<{ ok: true }>("PUT", "/api/intel/units", { units }),
  resetUnits: () => req<{ ok: true }>("DELETE", "/api/intel/units"),
  pyqPapers: () => req<PyqPapers>("GET", "/api/pyq/papers"),
  customTopics: () => req<{ topics: CustomTopicDto[] }>("GET", "/api/custom-topics"),
  addCustomTopic: (chapterId: string, name: string) =>
    req<CustomTopicDto>("POST", "/api/custom-topics", { chapterId, name }),
  updateCustomTopic: (id: string, b: { name?: string; notes?: string; done?: boolean }) =>
    req<CustomTopicDto>("PATCH", `/api/custom-topics/${id}`, b),
  deleteCustomTopic: (id: string) => req<{ ok: true }>("DELETE", `/api/custom-topics/${id}`),
  currentAffairs: () => req<CurrentAffairsDto>("GET", "/api/current-affairs"),
  refreshCurrentAffairs: () => req<{ started: true }>("POST", "/api/current-affairs/refresh", {}),
  customBackgrounds: async () => {
    const r = await req<{ backgrounds: CustomBackgroundDto[] }>("GET", "/api/backgrounds");
    return { backgrounds: r.backgrounds.map((b) => ({ ...b, url: mediaUrl(b.url) })) };
  },
  addCustomBackground: async (name: string, scene: string, file: Blob) => {
    const res = await fetch(
      `${serverAddress()}/api/backgrounds?${new URLSearchParams({ name, scene })}`,
      {
        method: "POST",
        headers: headers({ "content-type": "application/octet-stream" }),
        body: file,
      },
    );
    const json = await res.json();
    if (!res.ok) throw new Error(json.message ?? "Upload failed");
    return json as CustomBackgroundDto;
  },
  updateCustomBackground: (
    id: string,
    b: { name?: string; scene?: string; focusY?: number; dim?: number },
  ) => req<CustomBackgroundDto>("PATCH", `/api/backgrounds/${id}`, b),
  deleteCustomBackground: (id: string) => req<{ ok: true }>("DELETE", `/api/backgrounds/${id}`),
  customCharacters: async () => {
    const r = await req<{ characters: CustomCharacterDto[] }>("GET", "/api/characters");
    return { characters: r.characters.map((c) => ({ ...c, url: mediaUrl(c.url) })) };
  },
  addCustomCharacter: async (name: string, file: Blob) => {
    const res = await fetch(`${serverAddress()}/api/characters?${new URLSearchParams({ name })}`, {
      method: "POST",
      headers: headers({ "content-type": "application/octet-stream" }),
      body: file,
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message ?? "Upload failed");
    return json as CustomCharacterDto;
  },
  updateCustomCharacter: (
    id: string,
    b: { name?: string; scale?: number; offsetX?: number; offsetY?: number },
  ) => req<CustomCharacterDto>("PATCH", `/api/characters/${id}`, b),
  deleteCustomCharacter: (id: string) => req<{ ok: true }>("DELETE", `/api/characters/${id}`),
  authStatus: () =>
    req<{ required: boolean; passwordSet: boolean; loggedIn: boolean }>("GET", "/api/auth/status"),
  login: async (password: string) => {
    const r = await req<{ ok: true; token?: string }>("POST", "/api/auth/login", { password });
    if (r.token) setAppToken(r.token);
    return r;
  },
  setupPassword: async (setupToken: string, password: string) => {
    const r = await req<{ ok: true; token?: string }>("POST", "/api/auth/setup", {
      setupToken,
      password,
    });
    if (r.token) setAppToken(r.token);
    return r;
  },
  logout: async () => {
    const r = await req<{ ok: true }>("POST", "/api/auth/logout");
    setAppToken(null);
    return r;
  },
  changePassword: async (current: string, password: string) => {
    const r = await req<{ ok: true; token?: string }>("POST", "/api/auth/password", {
      current,
      password,
    });
    if (r.token) setAppToken(r.token);
    return r;
  },
  patternDiff: () => req<PatternDiffDto>("GET", "/api/pyq/pattern-diff"),
  pyqPaper: (id: string) => req<PyqPaperDetail>("GET", `/api/pyq/papers/${encodeURIComponent(id)}`),
  keyPreview: (id: string, text: string) =>
    req<KeyPreview>("POST", `/api/pyq/papers/${encodeURIComponent(id)}/key/preview`, { text }),
  keyFile: (id: string, file: File) =>
    req<KeyPreview & { textRead: string }>(
      "POST",
      `/api/pyq/papers/${encodeURIComponent(id)}/key/file?${new URLSearchParams({ filename: file.name })}`,
      file,
    ),
  keyApply: (
    id: string,
    b: {
      origin: "official_key" | "uploaded_key";
      note?: string;
      entries: { acqId: string; key: string }[];
    },
  ) =>
    req<{ applied: number; inPractice: number }>(
      "POST",
      `/api/pyq/papers/${encodeURIComponent(id)}/key/apply`,
      b,
    ),
  setPyqAnswer: (acqId: string, key: string, textOk: boolean) =>
    req<{ inPractice: boolean }>("POST", `/api/pyq/questions/${acqId}/answer`, { key, textOk }),
  aiSuggest: (acqId: string) =>
    req<{ key: string | null; why: string; label: string; provider: string; model: string }>(
      "POST",
      `/api/pyq/questions/${acqId}/ai-suggest`,
      {},
    ),
  chapterPyqs: (id: string) =>
    req<ChapterPyqs>("GET", `/api/intel/chapters/${encodeURIComponent(id)}/pyqs`),
  dismissTopic: (topicId: string, undo = false) =>
    req<{ ok: true }>("POST", `/api/insights/${topicId}/dismiss`, { undo }),
  uploads: () => req<{ uploads: UploadedPaper[] }>("GET", "/api/papers/uploads"),
  declarePaper: (id: string, b: { year: number; session?: string | null; note?: string | null }) =>
    req<{ paperId: string }>("POST", `/api/papers/uploads/${id}/declare`, b),
  undeclarePaper: (id: string) =>
    req<{ ok: true }>("POST", `/api/papers/uploads/${id}/undeclare`, {}),
  verifyPaper: (
    paperId: string,
    b: { method: VerifyMethod; note?: string; evidenceUrl?: string },
  ) =>
    req<{ verified: number; paperVerified: boolean }>("POST", `/api/papers/${paperId}/verify`, b),
  verifyQuestion: (id: string, b: { method: VerifyMethod; note?: string; evidenceUrl?: string }) =>
    req<{ fromClass: string; toClass: string }>("POST", `/api/intel/questions/${id}/verify`, b),
  intel: (f: IntelFilters) => req<IntelAnalytics>("GET", `/api/intel/analytics${qs(f)}`),
  intelTopic: (id: string, f: IntelFilters) =>
    req<{
      topic: IntelTopic;
      calculatedAt: string;
      questions: {
        id: string;
        stem: string;
        provenanceClass: string;
        verificationStatus: string;
        year: number | null;
        marks: number | null;
        countedInFrequency: boolean;
        sources: {
          url: string | null;
          domain: string | null;
          page: number | null;
          questionNumber: string | null;
          corroboration: string;
        }[];
      }[];
    }>("GET", `/api/intel/topics/${id}${qs(f)}`),
  intelGaps: () =>
    req<{
      gaps: {
        topicId: string;
        topic: string;
        chapter: string;
        subject: string;
        volume: number;
        verifiedPyq: number;
        state: string;
        queries: string[];
      }[];
      calculatedAt: string;
    }>("GET", "/api/intel/gaps"),
  intelDiscover: (queries: string[]) =>
    req<{ ok: true }>("POST", "/api/intel/gaps/discover", { queries }),
  intelQuestions: (f: Record<string, string | undefined>) =>
    req<{
      total: number;
      questions: {
        id: string;
        stem: string;
        topic: string | null;
        chapter: string | null;
        subject: string | null;
        provenanceClass: string;
        verificationStatus: string;
        difficulty: string | null;
        year: number | null;
        attempted: boolean;
        domains: string[];
      }[];
    }>("GET", `/api/intel/questions${qs(f)}`),
  reminders: () =>
    req<{
      settings: ReminderSettings;
      notificationsOn: boolean;
      quiet: boolean;
      reminders: {
        id: string;
        category: string;
        title: string;
        body: string;
        link: string;
        source: string;
        confidence?: "high" | "medium" | "low";
      }[];
    }>("GET", "/api/reminders"),
  aiQuestions: () =>
    req<{
      questions: {
        id: string;
        stem: string;
        options: { key: string; text: string }[];
        answerKey: string;
        explanation: string | null;
        status: string;
        active: boolean;
        topic: string | null;
      }[];
      waiting: number;
      checked: number;
      removed: number;
    }>("GET", "/api/ai-questions"),
  reviewAiQuestion: (id: string, action: "right" | "answer" | "remove", key?: string) =>
    req<{ status: string }>("POST", `/api/ai-questions/${encodeURIComponent(id)}`, { action, key }),
  milestones: () =>
    req<{ upcoming: Milestone[]; proposed: Milestone[]; history: Milestone[] }>(
      "GET",
      "/api/milestones",
    ),
  addMilestone: (b: {
    kind: Milestone["kind"];
    title: string;
    eventDate: string;
    sourceUrl: string | null;
    official: boolean;
  }) => req<{ id: string }>("POST", "/api/milestones", b),
  confirmMilestone: (id: string) => req("POST", `/api/milestones/${id}/confirm`, {}),
  correctMilestone: (id: string, eventDate: string) =>
    req("POST", `/api/milestones/${id}/correct`, { eventDate }),
  withdrawMilestone: (id: string) => req("POST", `/api/milestones/${id}/withdraw`, {}),
  prayer: () => req<PrayerDto>("GET", "/api/prayer"),
  prayerPreview: (p: Partial<PrayerSettings>) => req<PrayerToday>("POST", "/api/prayer/preview", p),
  setPreferences: (
    p: Partial<Omit<Preferences, "reminders" | "prayer">> & {
      reminders?: Partial<ReminderSettings>;
      prayer?: Partial<PrayerSettings>;
      study?: Partial<StudySettings>;
    },
  ) => req<{ preferences: Preferences }>("PATCH", "/api/preferences", p),
  aiExplain: (questionId: string, chosen: string | null) =>
    req<AiText>("POST", "/api/ai/explain", { questionId, chosen }),
  docs: () => req<{ docs: StudyDocDto[]; storedIn?: string }>("GET", "/api/docs"),
  tagDoc: (id: string, b: { tags?: string[]; topicIds?: string[] }) =>
    req<{ ok: true }>("PATCH", `/api/docs/${id}`, b),
  uploadDoc: async (file: File, title: string) => {
    const res = await fetch(
      `${serverAddress()}/api/docs?${new URLSearchParams({ title, filename: file.name })}`,
      {
        method: "POST",
        headers: headers({ "content-type": "application/octet-stream" }),
        body: file,
      },
    );
    const json = await res.json();
    if (!res.ok) throw new Error(json.message ?? "Upload failed");
    return json as {
      id: string | null;
      title: string;
      pageCount: number;
      warnings: string[];
      /** Saved; the cloud worker reads it in a few minutes. */
      queued?: boolean;
    };
  },
  uploadFigure: async (acqId: string, file: Blob) => {
    const res = await fetch(`${serverAddress()}/api/pyq/questions/${acqId}/figure`, {
      method: "POST",
      headers: headers({ "content-type": "application/octet-stream" }),
      body: file,
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message ?? "Upload failed");
    return json as { figure: string; figureUrl: string };
  },
  removeFigure: (acqId: string) =>
    req<{ ok: true }>("DELETE", `/api/pyq/questions/${acqId}/figure`),
  deleteDoc: (id: string) => req<{ ok: true }>("DELETE", `/api/docs/${id}`),
  askDoc: (id: string, question: string) =>
    req<{
      passages: { page: number; text: string; score: number }[];
      answer: AiText | null;
      aiError?: string;
      needsConsent?: boolean;
    }>("POST", `/api/docs/${id}/ask`, { question }),
  discoverExam: (name: string, site?: string) =>
    req<DiscoverDto>("POST", "/api/exams/discover", { name, ...(site ? { site } : {}) }),
  outlineFrom: (url: string) =>
    req<{ outline: string; found: number; warnings: string[] }>("POST", "/api/exams/outline", {
      url,
    }),
  createExam: (b: CreateExamBody) =>
    req<{
      id: string;
      subjects: number;
      chapters: number;
      topics: number;
      patternAnnounced: boolean;
    }>("POST", "/api/exams/create", b),
  radarSeen: (ids: string[]) => req<{ ok: true }>("POST", "/api/radar/seen", { ids }),
  radarCheck: () => req<{ started: string }>("POST", "/api/content/run", { kind: "radar" }),
  quickQuestion: () =>
    req<{ question: { id: string; stem: string; options: { key: string; text: string }[] } | null }>(
      "GET",
      "/api/quick-question",
    ),
  startPracticeQuestions: (questionIds: string[], title: string) =>
    req<AttemptDetailDto>("POST", "/api/attempts/practice", { questionIds, title }),
  startPracticeSet: (topicIds: string[], count: number, title: string) =>
    req<AttemptDetailDto>("POST", "/api/attempts/practice", { topicIds, count, title }),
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
  mistakes: (status: MistakeStatus | "active" | "all" | "due" = "active") =>
    req<{ mistakes: MistakeDto[] }>("GET", `/api/mistakes?status=${status}`),
  patchMistake: (
    id: string,
    b: { cause?: MistakeCause | null; note?: string | null; status?: MistakeStatus },
  ) => req<{ mistake: MistakeDto }>("PATCH", `/api/mistakes/${id}`, b),
  retryMistake: (id: string, selected: string) =>
    req<{
      correct: boolean;
      counted: boolean;
      answerKey: string;
      explanation: string | null;
      mistake: MistakeDto;
    }>("POST", `/api/mistakes/${id}/retry`, { selected }),
  bank: {
    list: (f: BankFilters, offset = 0) =>
      req<BankList>(
        "GET",
        `/api/bank/questions?${new URLSearchParams(
          Object.fromEntries(
            Object.entries({ ...f, offset: String(offset) }).filter(([, v]) => v),
          ) as Record<string, string>,
        )}`,
      ),
    update: (id: string, b: { answerKey?: string; topicId?: string; verified?: boolean }) =>
      req<{ ok: true; verificationStatus: string }>("PATCH", `/api/bank/questions/${id}`, b),
    remove: (id: string) => req<{ ok: true }>("DELETE", `/api/bank/questions/${id}`),
  },
  content: {
    overview: () => req<ContentOverview>("GET", "/api/content/overview"),
    run: (kind: "acquire" | "radar", opts: { fetches?: number; queries?: number } = {}) =>
      req<{ started: string }>("POST", "/api/content/run", { kind, ...opts }),
    sources: (state?: string, search?: string) =>
      req<{ sources: AcqSource[] }>(
        "GET",
        `/api/content/sources?${new URLSearchParams({ ...(state ? { state } : {}), ...(search ? { search } : {}) })}`,
      ),
    candidates: (state: string, offset = 0) =>
      req<{ total: number; candidates: Candidate[] }>(
        "GET",
        `/api/content/candidates?state=${state}&offset=${offset}`,
      ),
    topics: () => req<{ topics: TopicOption[] }>("GET", "/api/content/topics"),
    approve: (
      id: string,
      b: {
        answerKey?: string;
        topicId?: string;
        stem?: string;
        options?: { key: string; text: string }[];
      },
    ) =>
      req<{ questionId: string | null; needsAnswer: boolean }>(
        "POST",
        `/api/content/candidates/${id}/approve`,
        b,
      ),
    importFile: (file: File, paper?: { year: number; session: string | null }) =>
      req<ImportResult>(
        "POST",
        `/api/content/import/file?${new URLSearchParams({
          filename: file.name,
          ...(paper
            ? { year: String(paper.year), ...(paper.session ? { session: paper.session } : {}) }
            : {}),
        })}`,
        file,
      ),
    importLink: (url: string, title?: string) =>
      req<ImportResult>("POST", "/api/content/import/link", { url, title: title || undefined }),
    approveReady: () => req<{ added: number }>("POST", "/api/content/candidates/approve-ready", {}),
    triage: () =>
      req<{ runs: TriageRun[]; accuracy: TriageAccuracy; sureAt: number }>(
        "GET",
        "/api/content/triage",
      ),
    runTriage: (dry: boolean) =>
      req<TriageCounts & { runId: string; dry: boolean }>("POST", "/api/content/triage", { dry }),
    answers: () =>
      req<{
        byAi: number;
        fromBank: number;
        byClaude: number;
        unsure: number;
        lastRunId: string | null;
      }>("GET", "/api/content/answers"),
    fillAnswers: () => req<{ started: boolean }>("POST", "/api/content/answers/fill", {}),
    undoAnswers: (runId: string) =>
      req<{ undone: number }>("POST", `/api/content/answers/${runId}/undo`, {}),
    undoTriage: (runId: string) =>
      req<{ undone: number }>("POST", `/api/content/triage/${runId}/undo`, {}),
    reject: (id: string) => req("POST", `/api/content/candidates/${id}/reject`, {}),
    changes: () => req<{ changes: RadarChange[] }>("GET", "/api/content/changes"),
    seen: (id: string) => req("POST", `/api/content/changes/${id}/seen`, {}),
    events: (failed: boolean) =>
      req<{ events: AcqEvent[] }>("GET", `/api/content/events?failed=${failed}`),
  },
};

// ---- Content engine types (mirror backend/src/modules/acquisition.ts) ----
export interface ContentOverview {
  examId: string;
  profileError: string | null;
  running: { kind: string; startedAt: string; log: string[] } | null;
  searchProviders: string[];
  sourceStates: Record<string, number>;
  newChanges: number;
  runs: {
    id: string;
    kind: string;
    status: string;
    startedAt: string;
    finishedAt: string | null;
    stats: Record<string, number> | null;
    message: string | null;
  }[];
  coverage: {
    topicCount: number;
    topicsWithNone: number;
    topicsWithFew: number;
    topics: {
      topicId: string;
      topicName: string;
      subjectName: string;
      real: number;
      ai: number;
      pyq: number;
      pending: number;
    }[];
    byClass: Partial<Record<ProvenanceClass, number>>;
    years: { year: number | null; n: number }[];
    candidates: {
      total: number;
      duplicates: number;
      noAnswer: number;
      noTopic: number;
      disputed: number;
      pending: number;
      needsAnswer: number;
    };
    duplicateRate: number;
    sourcesWithQuestions: Record<string, number>;
  };
}

export interface AcqSource {
  id: string;
  canonicalUrl: string;
  domain: string;
  publisher: string | null;
  sourceType: string;
  contentKind: string | null;
  title: string | null;
  year: number | null;
  state: string;
  relevance: number;
  extractionMethod: string | null;
  pageCount: number | null;
  questionsFound: number | null;
  lastCheckedAt: string | null;
  fetchedAt: string | null;
  monitor: boolean;
  lastError: string | null;
  discoveredFrom: string | null;
  discoveryQuery: string | null;
}

export interface Candidate {
  id: string;
  stem: string;
  options: { key: string; text: string }[];
  answerKey: string | null;
  answerEvidence: string | null;
  explanation: string | null;
  subjectId: string | null;
  topicId: string | null;
  topicName: string | null;
  topicScore: number | null;
  provenanceClass: ProvenanceClass;
  year: number | null;
  page: number | null;
  questionNumber: string | null;
  corroborations: number;
  variants: { url: string; answerKey: string | null }[];
  parseWarnings: string[];
  state: string;
  sourceUrl: string;
  sourceTitle: string | null;
  publisher: string | null;
  sourceType: string;
  /** Most likely topics, best first. */
  suggestions: {
    topicId: string;
    score: number;
    name: string;
    chapter: string;
    subject: string;
  }[];
}

export interface ImportResult {
  /** Saved; the cloud worker reads it in a few minutes (small cloud server). */
  queued?: boolean;
  title: string;
  sourceId?: string;
  declared?: { paperId: string };
  found: number;
  added: number;
  duplicates: number;
  toReview: number;
  note: string | null;
}

export interface TopicOption {
  id: string;
  name: string;
  chapter: string;
  subject: string;
  subjectId: string;
}

export interface RadarChange {
  id: string;
  detectedAt: string;
  summary: string;
  addedLinks: { text: string; url: string }[];
  removedLinks: { text: string; url: string }[];
  status: "new" | "seen";
  url: string;
  title: string | null;
}

export interface AcqEvent {
  id: string;
  stage: string;
  target: string;
  method: string | null;
  httpStatus: number | null;
  ok: boolean;
  message: string | null;
  at: string;
}

// ---- Question bank (mirror backend/src/modules/bank.ts) ----
export interface BankFilters {
  subject?: string;
  chapter?: string;
  topic?: string;
  label?: string;
  origin?: string;
  verified?: string;
  source?: string;
  search?: string;
}

export interface BankQuestion {
  id: string;
  stem: string;
  figureUrl?: string | null;
  options: { key: string; text: string }[];
  answerKey: string;
  explanation: string | null;
  provenanceClass: ProvenanceClass;
  verificationStatus: string;
  year: number | null;
  topicId: string;
  topicName: string;
  chapterName: string;
  subjectName: string;
  origin: "official" | "third_party" | "yours" | "studyos";
  sourceTitle: string;
  sourceUrl: string | null;
  publisher: string;
  page: number | null;
  questionNumber: string | null;
}

export interface BankFacet {
  id: string;
  name: string;
  n: number;
}

export interface BankList {
  total: number;
  questions: BankQuestion[];
  facets: Record<
    "subjects" | "chapters" | "topics" | "labels" | "origins" | "verified" | "sources",
    BankFacet[]
  >;
}

// ---- Today (mirror backend/src/modules/today.ts) ----
export interface TodayItem {
  kind: "revise" | "cards" | "weak" | "new" | "mock";
  title: string;
  detail: string;
  link: { to: string; params?: Record<string, string> };
  questions: number;
}

export interface TodayDto {
  examDate: string | null;
  examDateEstimated: boolean;
  daysLeft: number | null;
  streak: number;
  practisedToday: boolean;
  answeredToday: number;
  dailyTarget: number;
  coverage: { started: number; total: number };
  items: TodayItem[];
  revision: { due: number; open: number; nextDueAt: string | null };
  practiceSet: { topicIds: string[]; count: number } | null;
}

// ---- Progress (mirror backend/src/modules/progress.ts) ----
export interface ProgressChapter {
  id: string;
  name: string;
  topics: number;
  topicsStarted: number;
  topicsMastered: number;
  bank: number;
  seen: number;
  attempted: number;
  correct: number;
}

export interface ProgressDto {
  subjects: (ProgressChapter & { chapters: ProgressChapter[] })[];
  weeks: { weekStart: string; attempted: number; correct: number }[];
  subjectWeeks: { subjectId: string; weekStart: string; attempted: number; correct: number }[];
  weakTopics: { id: string; name: string; subject: string; attempted: number; correct: number }[];
  mocks: {
    id: string;
    title: string;
    submittedAt: string;
    score: number;
    maxScore: number;
    accuracy: number | null;
  }[];
}

// ---- Exam Radar (mirror backend/src/modules/radar.ts) ----
export type RadarKind = "date" | "notice" | "paper" | "syllabus" | "other";
export interface RadarDto {
  watchingPages: number;
  lastCheckedAt: string | null;
  checking: boolean;
  unread: number;
  changes: {
    id: string;
    detectedAt: string;
    page: { title: string; url: string };
    summary: string;
    unread: boolean;
    links: { text: string; url: string; kind: RadarKind }[];
    removed: number;
  }[];
}

// ---- Add an exam (mirror backend/src/modules/newexam.ts) ----
export interface DiscoverDto {
  suggested: {
    id: string;
    shortName: string;
    name: string;
    authority: { name: string; url: string };
    officialDomains: string[];
  };
  documents: { text: string; url: string; kind: string }[];
  notes: string[];
}
export interface CreateExamBody {
  id: string;
  shortName: string;
  name: string;
  authority: { name: string; url: string };
  officialDomains: string[];
  year: number;
  outline: string;
  outlineSource?: { title: string; url: string };
  pattern?: {
    durationMinutes: number;
    sections: {
      subject: string;
      questionCount: number;
      marksPerCorrect: number;
      negativePerWrong: number;
    }[];
  };
}

// ---- Study help (mirror backend/src/modules/tutor.ts) ----
export type TutorMode = "teacher" | "coach" | "practice" | "revision";
export interface TopicMapping {
  id: string;
  primaryTopicId: string;
  secondaryTopicIds: string[];
  confidence: number | null;
  band: "high" | "medium" | "low" | null;
  rationale: string | null;
  method: "seed" | "keyword" | "ai" | "reviewer";
  status: "proposed" | "accepted" | "rejected" | "superseded";
  reviewer: string | null;
  reason: string | null;
  createdAt: string;
}
export interface MappingReviewItem {
  id: string;
  questionId: string;
  reason: string;
  status: "open" | "resolved";
  decision: string | null;
  reviewer: string | null;
  note: string | null;
  question: {
    id: string;
    stem: string;
    options: { key: string; text: string }[];
    provenanceClass: string;
    topicId: string;
  } | null;
  proposed: TopicMapping | null;
  history: TopicMapping[];
  run: {
    provider: string;
    model: string;
    promptVersion: string;
    valid: boolean;
    errors: string[];
    rawOutput: string | null;
  } | null;
}
export interface AiProvider {
  id: string;
  label: string;
  configured: boolean;
  local: boolean;
  keyEnv: string | null;
  signup: string;
  models: { large: string; small: string };
  limits: { rpm: number | null; rpd: number | null };
  dataNote: string;
  accepted: boolean;
  off: boolean;
  limited: { until: string; reason: string } | null;
  used: { thisMinute: number; today: number };
}
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
export interface Preferences {
  aiLanguage: "en" | "hinglish";
  aiDocsConsentAt: string | null;
  aiNoticeSeenAt: string | null;
  aiProviders: Record<string, { acceptedAt?: string | null; off?: boolean }>;
  notificationsOn: boolean;
  reminders: ReminderSettings;
  prayer?: Partial<PrayerSettings>;
}
export interface Milestone {
  id: string;
  kind:
    | "application_open"
    | "application_close"
    | "admit_card"
    | "exam"
    | "result"
    | "counselling"
    | "other";
  kindLabel: string;
  title: string;
  eventDate: string;
  publishedOn: string | null;
  detectedAt: string;
  status: "proposed" | "confirmed" | "corrected" | "withdrawn";
  confidence: "high" | "medium" | "low";
  sourceUrl: string | null;
  sourceLabel: string;
  note: string | null;
  past: boolean;
}
export interface PrayerSettings {
  on: boolean;
  city: string | null;
  lat: number | null;
  lng: number | null;
  timeZone: string;
  method: string;
  madhab: "hanafi" | "shafi";
  remindBefore: number;
  remind: boolean;
  window: number;
}
export interface PrayerTime {
  name: "fajr" | "sunrise" | "dhuhr" | "asr" | "maghrib" | "isha";
  label: string;
  at: string;
  time: string;
  tomorrow?: boolean;
}
export type PrayerToday =
  | { on: boolean; ready: false; settings: PrayerSettings }
  | {
      on: true;
      ready: true;
      date: string;
      times: PrayerTime[];
      next: PrayerTime | null;
      inWindow: { name: string; label: string; time: string; endsAt: string } | null;
      settings: PrayerSettings;
      method: { name: string; asr: string; timeZone: string; place: string; source: string };
    };
export type PrayerDto = PrayerToday & {
  cities: string[];
  methods: { id: string; label: string }[];
};
export interface Flashcard {
  id: string;
  topicId: string | null;
  front: string;
  back: string;
  origin: "mine" | "mistake";
  box: number;
  dueAt: string;
  reviews: number;
  lapses: number;
}
export interface Share {
  numerator: number;
  denominator: number;
  value: number | null;
}
export interface UploadedPaper {
  id: string;
  title: string | null;
  addedAt: string | null;
  questionsFound: number;
  inBank: number;
  waitingReview: number;
  declared: {
    year: number;
    session: string | null;
    paperId: string;
    declaredAt: string;
    note: string | null;
    paperVerified: boolean;
  } | null;
}
export type VerifyMethod = "official_key" | "second_source" | "manual_check";
export interface IntelFilters {
  view?: "verified" | "declared" | "comparison";
  yearFrom?: number;
  yearTo?: number;
  subjectId?: string;
}
export interface IntelTopic {
  topicId: string;
  topic: string;
  chapterId: string;
  chapter: string;
  subjectId: string;
  subject: string;
  count: number;
  share: Share;
  recurrence: { papers: number; covered: number; value: number | null };
  marks: { sum: number; total: number; value: number | null } | null;
  years: {
    year: number;
    status: "covered" | "missing";
    count: number | null;
    denominator: number | null;
  }[];
  volume: { total: number; byClass: Record<string, number> };
  secondaryTagged: number;
  questionIds: string[];
}
export interface IntelAnalytics {
  calcVersion: string;
  calculatedAt: string;
  filters: {
    view: string;
    classes: string[];
    yearFrom: number | null;
    yearTo: number | null;
    subjectId: string | null;
  };
  coverage: {
    coveredPapers: { id: string; year: number; session: string | null; declared: boolean }[];
    papersWithoutQuestions: { id: string; year: number; session: string | null }[];
    pendingCounted: number;
    missingYears: number[];
    denominator: number;
    qualifyingWithoutPaper: number;
    marksReliable: boolean;
    marksTotal: number | null;
    syllabusTopics: number;
    topicsWithQualifying: number;
    coverageRatio: number | null;
    volumeBuckets: { zero: number; few: number; adequate: number };
    sources: { domain: string; occurrences: number; share: number }[];
    provenance: Record<string, number>;
    acquiredQuestions: number;
  };
  confidence: {
    coveredPapers: number;
    coveredYears: number;
    eligibleQuestions: number;
    verifiedShare: number | null;
    declaredShare: number | null;
    declaredPapers: number;
    reviewedMappingShare: number | null;
    duplicateRate: number | null;
    sourceDiversity: number;
    topSourceShare: number | null;
    label: "insufficient" | "limited" | "adequate";
  };
  years: {
    year: number;
    status: "covered" | "missing";
    papers: number;
    questions: number | null;
  }[];
  chapters: {
    chapterId: string;
    chapter: string;
    subject: string;
    count: number;
    share: Share;
    recurrence: { papers: number; covered: number; value: number | null };
    marks: { sum: number; total: number; value: number | null } | null;
    volume: number;
  }[];
  topics: IntelTopic[];
}
export interface PriorityScore {
  score: number | null;
  partial: boolean;
  parts: { part: string; value: number; label: string }[];
  missing: { part: string; why: string }[];
}
export interface PriorityTopic {
  topicId: string;
  topic: string;
  chapter: string;
  subject: string;
  state: "new" | "started" | "done";
  group: "study_first" | "revise_next" | "practice_more" | "currently_strong";
  exam: PriorityScore;
  personal: PriorityScore;
  prerequisites: { topicId: string; topic: string; started: boolean }[];
  blockedBy: string[];
  why: string[];
  evidence: { verifiedPyq: number; share: Share; volume: number };
}
export type Strength = "strong" | "okay" | "weak" | "not_practised";
export interface SummaryChapter {
  chapterId: string;
  chapter: string;
  subject: string;
  pastQuestions: number;
  papers: number;
  practiceQuestions: number;
  pyqIds: string[];
  topicIds: string[];
  attempted: number;
  accuracy: number | null;
  strength: Strength;
}
export interface ExamSummary {
  basis: {
    declared: boolean;
    papers: { year: number; session: string | null; declared: boolean }[];
    questions: number;
  };
  chapters: SummaryChapter[];
  /** Subjects in priority order, each with its chapter groups and chapters. */
  subjects: SummarySubject[];
  studyFirst: SummaryChapter[];
  note: string;
}
export interface SummaryUnit {
  unitId: string;
  name: string;
  also: string[];
  pastQuestions: number;
  papers: number;
  attempted: number;
  accuracy: number | null;
  strength: Strength;
  chapters: SummaryChapter[];
}
export interface SummarySubject {
  subjectId: string;
  subject: string;
  inPaper: number | null;
  share: number | null;
  pastQuestions: number;
  attempted: number;
  accuracy: number | null;
  strength: Strength;
  priority: number;
  units: SummaryUnit[];
}
export interface UnitGroup {
  id: string;
  name: string;
  also?: string[];
  chapters: { id: string; name: string }[];
}
export interface UnitMapDto {
  custom: boolean;
  subjects: { subjectId: string; units: UnitGroup[] }[];
}
export interface ChapterPyqs {
  chapter: string;
  subject: string;
  count: number;
  inPractice: number;
  questions: {
    id: string;
    stem: string;
    options: { key: string; text: string }[];
    inPractice: boolean;
    number: string | null;
    year: number | null;
    session: string | null;
    declared: boolean;
  }[];
}
interface AiCounts {
  today: number;
  month: number;
  tokensToday: number;
  tokensMonth: number;
  limitHitsToday: number;
  limitHitsMonth: number;
  failedToday: number;
  failedMonth: number;
}
export interface AiUsageSummary {
  total: AiCounts;
  providers: (AiCounts & {
    id: string;
    label: string;
    configured: boolean;
    allowed: boolean;
    dailyLimit: number | null;
    leftToday: number | null;
    resting: { until: string; reason: string } | null;
  })[];
  tasks: { task: string; label: string; today: number; month: number }[];
  last: { at: string; status: string; task: string; provider: string } | null;
  note: string;
}
export interface PyqPaper {
  id: string;
  year: number;
  session: string | null;
  declared: boolean;
  verified: boolean;
  file: string | null;
  sourceId: string | null;
  questions: number;
  printedTotal: number | null;
  withAnswer: number;
  missingAnswer: number;
  inPractice: number;
  textNeedsCheck: number;
  keyStatus: "complete" | "partial" | "none";
  declaredAt: string | null;
}
export interface PyqPapers {
  papers: PyqPaper[];
  coverage: { year: number; papers: { id: string; session: string | null; questions: number }[] }[];
}
export interface PyqQuestion {
  id: string;
  number: string | null;
  section: string | null;
  stem: string;
  options: { key: string; text: string }[];
  answerKey: string | null;
  originText: string | null;
  setAt: string | null;
  state: string;
  warnings: string[];
  inPractice: boolean;
  textNeedsCheck: boolean;
  figure?: string | null;
}
export interface PyqPaperDetail {
  paper: PyqPaper;
  questions: PyqQuestion[];
}
export interface KeyPreview {
  entriesRead: number;
  matched: number;
  unmatched: number;
  rows: {
    acqId: string;
    number: string | null;
    section: string | null;
    stem: string;
    current: string | null;
    proposed: string;
    valid: boolean;
    conflict: boolean;
  }[];
}
export interface InsightsDto {
  algorithmVersion: string;
  weights: Record<string, number>;
  calculatedAt: string;
  analytics: { calculatedAt: string; confidence: IntelAnalytics["confidence"] };
  note: string;
  groups: Record<PriorityTopic["group"], PriorityTopic[]>;
  dismissed: { topicId: string; topic: string }[];
}
export interface TelegramItem {
  id: string;
  kind: "link" | "text" | "pdf";
  text: string | null;
  url: string | null;
  origin: string | null;
  fileName: string | null;
  status: "pending" | "accepted" | "rejected";
  receivedAt: string;
}
export interface SavedLink {
  id: string;
  url: string | null;
  title: string;
  source: string;
  notes: string | null;
  topicIds: string[];
  tags: string[];
  createdAt: string;
}
export interface ReminderSettings {
  study: boolean;
  studyTime: string;
  revision: boolean;
  exam: boolean;
  quietStart: string;
  quietEnd: string;
}

export interface AiText {
  text: string;
  model: string;
  provider: string;
  label: "AI";
}
export interface StudyDocDto {
  id: string;
  title: string;
  pageCount: number;
  chunks?: number;
  filename?: string | null;
  type?: string;
  sizeBytes?: number | null;
  tags?: string[];
  topicIds?: string[];
  createdAt: string;
}

// ---- Focus, planner (mirror backend/src/modules/focus.ts, planner.ts) ----
export interface SkillTreeDto {
  subjects: {
    id: string;
    name: string;
    mastery: number;
    chapters: {
      id: string;
      name: string;
      mastery: number;
      boss: { unlocked: boolean; beaten: boolean; best: number | null; tries: number };
      topics: {
        id: string;
        name: string;
        level: 0 | 1 | 2 | 3;
        attempted: number;
        accuracy: number | null;
        needs: string[];
      }[];
    }[];
  }[];
  totals: { topics: number; mastered: number; practising: number; started: number };
}
export interface AchievementDto {
  id: string;
  title: string;
  detail: string;
  earned: boolean;
  progress: number;
  goal: number;
  unlocks?: string;
}
export interface CustomBackgroundDto {
  id: string;
  name: string;
  kind: "image" | "video";
  scene: string;
  focusY: number;
  dim: number;
  url: string;
  createdAt: string;
}

export interface CustomCharacterDto {
  id: string;
  name: string;
  url: string;
  scale: number;
  offsetX: number;
  offsetY: number;
}
export interface CurrentAffairsDto {
  items: {
    id: string;
    day: string;
    category: string;
    story: string | null;
    text: string;
    tags: string[];
    sourceUrl: string;
    sourceLabel: string;
    licence: string | null;
  }[];
  lastFetchedAt: string | null;
  refreshing: boolean;
  source: { label: string; licence: string; url: string };
}
export interface CustomTopicDto {
  id: string;
  chapterId: string;
  name: string;
  notes: string;
  done: boolean;
  createdAt: string;
}
export interface PatternDiffDto {
  subjects: string[];
  papers: {
    id: string;
    year: number;
    session: string | null;
    total: number;
    bySubject: Record<string, number>;
  }[];
  changes: {
    from: string;
    to: string;
    total: number;
    subjects: { subject: string; before: number; after: number }[];
  }[];
}
export interface FocusDto {
  weeks?: { week: string; minutes: number; blocks: number; completed: number }[];
  todayMinutes: number;
  totalMinutes: number;
  days: { date: string; minutes: number }[];
  recent: { id: string; minutes: number; startedAt: string; topicName: string | null }[];
}
export type PlanTopicState = "done" | "weak" | "started" | "new";
export interface StudySettings {
  weekdayMinutes: number;
  weekendMinutes: number;
  strategy: "balanced" | "pyq";
}
export interface PlannerDto {
  study?: StudySettings;
  studySet?: boolean;
  budget?: {
    days: number;
    availableHours: number;
    neededHours: number;
    fits: boolean;
    perDayNeeded: number;
    message: string;
  };
  todaySplit?: { minutes: number; parts: { subject: string; minutes: number; topics: string[] }[] };
  examDate: string | null;
  examDateEstimated: boolean;
  done: number;
  total: number;
  perWeek: number;
  weeks: {
    start: string;
    kind: "learn" | "revise";
    current: boolean;
    topics: PlanTopicDto[];
  }[];
  skipped: PlanTopicDto[];
  history: { id: string; at: string; kind: string; week: string | null; detail: string }[];
}
export interface PlanTopicDto {
  id: string;
  name: string;
  subject: string;
  state: PlanTopicState;
  attempted: number;
  accuracy: number | null;
  reason?: string;
  pinned?: boolean;
}

export interface SortScope {
  subjectIds?: string[];
  chapterIds?: string[];
  intoChapterIds?: string[];
}
export interface SortRunSummary {
  id: string;
  scope: SortScope & { since?: string };
  dry: boolean;
  trigger: string;
  state: "queued" | "running" | "paused" | "done" | "failed" | "applied";
  total: number;
  done: number;
  moved: number;
  toReview: number;
  stayed: number;
  failed: number;
  message: string | null;
  resumeAt: string | null;
  createdAt: string;
  updatedAt: string;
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
export interface SortRunDetail extends SortRunSummary {
  items: SortDecision[];
  left: number;
}
export interface SortOverview {
  runs: SortRunSummary[];
  moveAt: number;
  accuracy: {
    checked: number;
    right: number;
    share: number | null;
    bands: { band: string; checked: number; right: number; share: number | null }[];
  };
}

export interface TriageCounts {
  total: number;
  duplicate: number;
  junk: number;
  damaged: number;
  noAnswer: number;
  sorted: number;
  unsure: number;
}
export interface TriageRun extends TriageCounts {
  runId: string;
  at: string;
  dry: boolean;
  undone: number;
}
export interface TriageAccuracy {
  tested: number;
  overall: number;
  sureShare: number;
  sureTopic: number;
  sureChapter: number;
}
