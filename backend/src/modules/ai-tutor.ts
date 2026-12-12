/**
 * AI tutor chat (PRD 8.9). Four modes, exam and topic context from StudyOS's
 * own data, the learner's record on the topic, and an honest split between
 * what came from exam data and what is general knowledge. Optional: with AI
 * off the endpoint says so and the app offers the non-AI paths instead.
 * Every request is logged by size and outcome only (no prompts kept).
 */
import type { FastifyInstance } from "fastify";
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import {
  aiUsage,
  answers,
  attemptQuestions,
  chapters,
  exams,
  mistakes,
  patternVersions,
  questions,
  subjects,
  topics,
  users,
  type UserPreferences,
} from "../db/schema";
import {
  chat,
  checkProvider,
  configuredProviders,
  limitedNow,
  providerList,
  usageNow,
  type ChatMessage,
  type UsageRecord,
} from "../lib/ai";
import { notFound, parse } from "../lib/http";
import { currentProfile } from "../lib/user";

export const TUTOR_MODES = {
  teacher: {
    label: "Concept teacher",
    rules:
      "Teach the concept from the ground up: a plain definition, why it matters, one worked example, then one quick check question for the student.",
  },
  coach: {
    label: "Exam coach",
    rules:
      "Coach for the exam: how this kind of question is usually asked, the fastest reliable method, traps to avoid and how to manage time. Be practical.",
  },
  practice: {
    label: "Practice partner",
    rules:
      "Be a practice partner: ask the student one multiple-choice question at a time on the topic, wait for their answer, then say if it is right and why. Never reveal the answer before they try.",
  },
  revision: {
    label: "Revision mentor",
    rules:
      "Be a revision mentor: summarise the key points as a short list, give the formulas or rules to remember, and ask the student to recall them before showing details.",
  },
} as const;
export type TutorMode = keyof typeof TUTOR_MODES;

/** Write one usage row; used as the `log` option of chat(). */
export const usageLogger =
  (db: Db, task: string) =>
  async (r: UsageRecord): Promise<void> => {
    await db.insert(aiUsage).values({ task, ...r });
  };

export async function preferencesOf(db: Db): Promise<UserPreferences> {
  const p = await currentProfile(db);
  if (!p) return {};
  const [u] = await db.select({ p: users.preferences }).from(users).where(eq(users.id, p.id));
  return u?.p ?? {};
}

/** Cloud providers the learner accepted the note for and did not switch off (PRD 11.3). */
export function allowedProviders(prefs: UserPreferences): string[] {
  return Object.entries(prefs.aiProviders ?? {})
    .filter(([, v]) => v.acceptedAt && !v.off)
    .map(([k]) => k);
}

/** Configured cloud providers whose data note the learner has not accepted yet. */
export function pendingNotices(prefs: UserPreferences) {
  return configuredProviders()
    .filter((p) => !p.local && !prefs.aiProviders?.[p.id]?.acceptedAt)
    .map((p) => ({ id: p.id, label: p.label, dataNote: p.dataNote }));
}

interface Grounding {
  label: string;
  detail: string;
}

/** The exam facts and learner record the tutor may use, each named so the UI can show it. */
async function context(db: Db, topicId?: string | null, questionId?: string | null) {
  const profile = await currentProfile(db);
  const used: Grounding[] = [];
  const lines: string[] = [];
  if (profile?.examId) {
    const [exam] = await db.select().from(exams).where(eq(exams.id, profile.examId));
    const [pattern] = await db
      .select()
      .from(patternVersions)
      .where(eq(patternVersions.examId, profile.examId))
      .orderBy(desc(patternVersions.year))
      .limit(1);
    if (exam) {
      lines.push(`Exam: ${exam.name} (${exam.shortName}).`);
      if (profile.examDate) lines.push(`Student's exam date: ${profile.examDate}.`);
      used.push({ label: exam.shortName, detail: "exam name" });
    }
    if (pattern) {
      if (pattern.status === "not_yet_announced") {
        lines.push(`The ${pattern.year} pattern is not yet announced. Do not guess it.`);
      } else {
        const secs = pattern.sections
          .map(
            (s) =>
              `${s.name}: ${s.questionCount} questions, +${s.marking.marksPerCorrect}/-${s.marking.negativePerWrong}`,
          )
          .join("; ");
        lines.push(
          `Exam pattern ${pattern.year} (${pattern.verificationStatus}): ${pattern.durationMinutes ?? "?"} minutes. ${secs}.`,
        );
      }
      used.push({ label: `${pattern.year} pattern`, detail: pattern.verificationStatus });
    }
  }
  if (topicId) {
    const [t] = await db
      .select({
        name: topics.name,
        summary: topics.summary,
        chapter: chapters.name,
        subject: subjects.name,
      })
      .from(topics)
      .innerJoin(chapters, eq(chapters.id, topics.chapterId))
      .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
      .where(eq(topics.id, topicId));
    if (!t) throw notFound("Topic");
    lines.push(`Syllabus topic: ${t.subject} > ${t.chapter} > ${t.name}.`);
    if (t.summary) lines.push(`StudyOS topic note (app-written, not official): ${t.summary}`);
    used.push({ label: t.name, detail: `${t.subject} syllabus topic` });
    if (profile) {
      const [rec] = await db
        .select({
          n: count(),
          right: sql<number>`count(*) filter (where ${answers.selected} = ${attemptQuestions.answerKey})::int`,
        })
        .from(answers)
        .innerJoin(
          attemptQuestions,
          and(
            eq(attemptQuestions.attemptId, answers.attemptId),
            eq(attemptQuestions.questionId, answers.questionId),
          ),
        )
        .innerJoin(questions, eq(questions.id, answers.questionId))
        .where(
          and(
            eq(answers.userId, profile.id),
            eq(questions.topicId, topicId),
            sql`${answers.selected} is not null`,
          ),
        );
      const [open] = await db
        .select({ n: count() })
        .from(mistakes)
        .where(
          and(
            eq(mistakes.userId, profile.id),
            eq(mistakes.topicId, topicId),
            eq(mistakes.status, "open"),
          ),
        );
      const n = rec?.n ?? 0;
      lines.push(
        n
          ? `Student's record on this topic: ${rec!.right}/${n} answered right; ${open?.n ?? 0} open mistakes.`
          : "Student has not answered questions on this topic yet.",
      );
      used.push({
        label: "Your record",
        detail: n ? `${rec!.right}/${n} right, ${open?.n ?? 0} open mistakes` : "no answers yet",
      });
    }
  }
  if (questionId) {
    const [q] = await db.select().from(questions).where(eq(questions.id, questionId));
    if (!q) throw notFound("Question");
    const opts = q.options.map((o) => `${o.key}. ${o.text}`).join("\n");
    const key =
      q.verificationStatus === "verified"
        ? q.answerKey
        : `${q.answerKey} (not yet checked by a person)`;
    lines.push(`Question the student is asking about:\n${q.stem}\n${opts}\nAnswer key: ${key}`);
    used.push({ label: "This question", detail: `answer key ${q.verificationStatus}` });
  }
  return { lines, used };
}

const message = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(4000),
});

export function aiTutorRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/ai/modes", async () => ({
    modes: Object.entries(TUTOR_MODES).map(([id, m]) => ({ id, label: m.label })),
  }));

  app.post("/api/ai/tutor", async (req) => {
    const b = parse(
      z.object({
        mode: z.enum(Object.keys(TUTOR_MODES) as [TutorMode, ...TutorMode[]]),
        topicId: z.string().min(1).nullish(),
        questionId: z.string().min(1).nullish(),
        language: z.enum(["en", "hinglish"]).optional(),
        messages: z.array(message).min(1).max(30),
      }),
      req.body,
    );
    const prefs = await preferencesOf(db);
    const language = b.language ?? prefs.aiLanguage ?? "en";
    const ctx = await context(db, b.topicId, b.questionId);
    const system =
      "You are a patient tutor for an Indian competitive-exam student. " +
      TUTOR_MODES[b.mode].rules +
      (language === "hinglish"
        ? " Reply in simple Roman Hinglish (Hindi in English letters mixed with English terms)."
        : " Reply in simple, plain English.") +
      " Keep answers under 250 words unless asked for more. Show steps for calculations." +
      "\n\nEXAM DATA from StudyOS (the only exam facts you may state):\n" +
      (ctx.lines.length ? ctx.lines.join("\n") : "(none selected)") +
      "\n\nRules: When you state a fact taken from EXAM DATA, end that sentence with [exam data]. " +
      "Everything else is general subject knowledge. Never invent exam dates, patterns, eligibility or cut-offs; " +
      "if asked and it is not in EXAM DATA, say StudyOS does not have it and point to the official website. " +
      "If you think an answer key is wrong, say so plainly.";
    const msgs: ChatMessage[] = [{ role: "system", content: system }, ...b.messages.slice(-12)];
    const r = await chat(msgs, {
      maxTokens: 900,
      tier: "large",
      allowed: allowedProviders(prefs),
      log: usageLogger(db, `tutor:${b.mode}`),
    });
    return {
      ...r,
      label: "AI" as const,
      language,
      grounding: ctx.used,
      note: "Sentences marked [exam data] come from StudyOS; the rest is the AI's general knowledge.",
    };
  });

  /** Every provider in routing order: set up or not, accepted, switched off, resting (PRD 11.2). */
  app.get("/api/ai/providers", async () => {
    const prefs = await preferencesOf(db);
    return {
      providers: providerList().map((p) => ({
        id: p.id,
        label: p.label,
        configured: p.configured,
        local: p.local,
        keyEnv: p.keyEnv,
        signup: p.signup,
        models: p.models,
        limits: p.limits,
        dataNote: p.dataNote,
        accepted: p.local || !!prefs.aiProviders?.[p.id]?.acceptedAt,
        off: !!prefs.aiProviders?.[p.id]?.off,
        limited: p.configured ? limitedNow(p) : null,
        used: usageNow(p.id),
      })),
    };
  });

  /** One tiny request per configured provider; status only, no learner data sent. */
  app.post("/api/ai/providers/check", async () => ({
    results: await Promise.all(configuredProviders().map((p) => checkProvider(p))),
  }));

  /** Today's AI use, so the learner can see limits coming (PRD 11.2, AI-13). */
  app.get("/api/ai/usage", async () => {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    const rows = await db
      .select({ status: aiUsage.status, n: count() })
      .from(aiUsage)
      .where(gte(aiUsage.at, since))
      .groupBy(aiUsage.status);
    const [last] = await db.select().from(aiUsage).orderBy(desc(aiUsage.at)).limit(1);
    const cfg = configuredProviders()[0];
    return {
      enabled: !!cfg,
      provider: cfg?.label ?? null,
      model: cfg?.models.large ?? null,
      today: {
        requests: rows.reduce((n, r) => n + r.n, 0),
        ok: rows.find((r) => r.status === "ok")?.n ?? 0,
        limitHits: rows.find((r) => r.status === "ai_limit")?.n ?? 0,
        failed: rows.filter((r) => r.status !== "ok").reduce((n, r) => n + r.n, 0),
      },
      last: last ? { at: last.at.toISOString(), status: last.status, task: last.task } : null,
    };
  });
}
