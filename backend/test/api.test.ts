import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { buildApp } from "../src/app";
import { createDb } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { seedAll } from "../src/db/seed";
import { topicBalanced } from "../src/modules/attempts";
import { dailyTargetFor, streakOf } from "../src/modules/today";
import { classifyLink } from "../src/modules/radar";
import { outlineFromText, parseOutline } from "../src/modules/newexam";
import { search as searchPdf } from "../src/modules/tutor";
import { firstUrl, handleMessage, setBotForTest, type TgMessage } from "../src/modules/telegram";
import { bandOf, loadTaxonomy, validateOutput } from "../src/modules/classify";
import {
  aiConfig,
  chat,
  configuredProviders,
  parseReset,
  providerList,
  resetQuotas,
} from "../src/lib/ai";
import { planWeeks, stateOf, type PlanTopic } from "../src/modules/planner";
import { createServer } from "node:http";
import { mkdtempSync, existsSync as fileExists } from "node:fs";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import { inQuietHours, remindersFor } from "../src/modules/reminders";
import { sourceOf } from "../src/modules/library";
import { nextReview } from "../src/modules/cards";
import { loadPrerequisites, scoreOf, type Part } from "../src/modules/insights";
import { levelOf } from "../src/modules/xp";

const url =
  process.env.TEST_DATABASE_URL ?? "postgres://studyos:studyos@localhost:5433/studyos_test";
const { db, close } = createDb(url);
let app: FastifyInstance;

/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed JSON in tests */
const call = async (
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: any }> => {
  const res = await app.inject({
    method: method as "GET",
    url: path,
    payload: body as object | undefined,
  });
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
};

beforeAll(async () => {
  await db.execute(sql`drop schema if exists public cascade; create schema public;`);
  await db.execute(sql`drop schema if exists drizzle cascade;`);
  await runMigrations(db);
  await seedAll(db);
  app = await buildApp(db);
});
afterAll(async () => {
  await app.close();
  await close();
});

describe("StudyOS API", () => {
  it("serves the exam with sources, versions and provenance, with zero setup", async () => {
    const { json } = await call("GET", "/api/exams/imu-cet");
    expect(json.shortName).toBe("IMU-CET");
    expect(json.sources.length).toBeGreaterThan(0);
    expect(json.patterns.map((p: { year: number }) => p.year)).toEqual([2027, 2026]);
    const p2027 = json.patterns.find((p: { year: number }) => p.year === 2027);
    expect(p2027.status).toBe("not_yet_announced");
    expect(p2027.sections).toEqual([]);
    expect(json.eligibility.every((f: { sourceIds: string[] }) => f.sourceIds.length > 0)).toBe(
      true,
    );
  });

  it("requires a profile before user data is used", async () => {
    const { status, json } = await call("GET", "/api/dashboard");
    expect(status).toBe(409);
    expect(json.error).toBe("profile_required");
  });

  it("creates a profile and shows the syllabus with topic status", async () => {
    const put = await call("PUT", "/api/profile", {
      displayName: "Test Learner",
      examId: "imu-cet",
      targetYear: 2026,
    });
    expect(put.json.profile.displayName).toBe("Test Learner");
    const { json } = await call("GET", "/api/exams/imu-cet/syllabus");
    expect(json.year).toBe(2026);
    const physics = json.subjects.find((s: { id: string }) => s.id === "physics");
    expect(physics.chapters[0].topics[0].status).toBe("not_started");
    expect(physics.chapters[0].topics[0].questionCount).toBeGreaterThan(0);
  });

  it("runs a practice set: feedback after each answer, answers hidden until then", async () => {
    const start = await call("POST", "/api/attempts/practice", { topicId: "eng-tenses", count: 5 });
    expect(start.status).toBe(201);
    const a = start.json;
    expect(a.kind).toBe("practice");
    expect(a.questions.every((q: { answerKey?: string }) => q.answerKey === undefined)).toBe(true);

    const q = a.questions[0];
    const wrongKey = q.options[0].key;
    const r1 = await call("PUT", `/api/attempts/${a.id}/answers/${q.id}`, { selected: wrongKey });
    expect(r1.json.feedback).toBeDefined();
    const locked = await call("PUT", `/api/attempts/${a.id}/answers/${q.id}`, {
      selected: q.options[1].key,
    });
    expect(locked.status).toBe(409);

    const detail = await call("GET", `/api/attempts/${a.id}`);
    const shown = detail.json.questions.find((x: { id: string }) => x.id === q.id);
    expect(shown.answerKey).toBeDefined();
    const hidden = detail.json.questions.find((x: { id: string }) => x.id !== q.id);
    expect(hidden.answerKey).toBeUndefined();

    const topic = await call("GET", "/api/topics/eng-tenses");
    expect(topic.json.status).toBe("practising");
  });

  let mockId = "";
  let mockQuestions: { id: string; options: { key: string }[]; sectionId: string }[] = [];

  it("refuses a mock for a pattern that is not announced", async () => {
    const { status, json } = await call("POST", "/api/attempts/mock", {
      patternVersionId: "imu-cet-2027-ug",
    });
    expect(status).toBe(400);
    expect(json.error).toBe("pattern_not_announced");
  });

  it("starts a scaled mock honestly, with a pro-rata timer and the 2026 marking rule", async () => {
    const { status, json } = await call("POST", "/api/attempts/mock", {
      patternVersionId: "imu-cet-2026-ug",
      maxPerSection: 3,
    });
    expect(status).toBe(201);
    expect(json.isFullLength).toBe(false);
    expect(json.title).toMatch(/Scaled mock/);
    expect(json.durationMinutes).toBeLessThan(180);
    expect(json.remainingMs).toBeGreaterThan(0);
    expect(
      json.scoringRule.every((r: { negativePerWrong: number }) => r.negativePerWrong === 0.25),
    ).toBe(true);
    mockId = json.id;
    mockQuestions = json.questions;
  });

  it("autosaves answers, scores on submit with a section breakdown, and builds the mistake notebook", async () => {
    const [q0, q1, q2] = mockQuestions as [
      (typeof mockQuestions)[0],
      (typeof mockQuestions)[0],
      (typeof mockQuestions)[0],
    ];
    // Answer three questions with option A (some right, some wrong), leave the rest blank.
    for (const q of [q0, q1, q2])
      await call("PUT", `/api/attempts/${mockId}/answers/${q.id}`, {
        selected: "A",
        timeSpentMs: 4000,
      });
    await call("PUT", `/api/attempts/${mockId}/answers/${q0.id}`, { markedForReview: true });

    const mid = await call("GET", `/api/attempts/${mockId}`);
    expect(
      mid.json.answers.find((a: { questionId: string }) => a.questionId === q0.id),
    ).toMatchObject({
      selected: "A",
      markedForReview: true,
    });
    expect(mid.json.questions.every((q: { answerKey?: string }) => q.answerKey === undefined)).toBe(
      true,
    );

    const done = await call("POST", `/api/attempts/${mockId}/submit`);
    const r = done.json.result;
    expect(done.json.status).toBe("submitted");
    expect(r.correct + r.wrong + r.unanswered).toBe(done.json.questions.length);
    expect(r.score).toBeCloseTo(r.correct - 0.25 * r.wrong, 5);
    expect(r.patternVersionId).toBe("imu-cet-2026-ug");
    expect(r.sections.length).toBeGreaterThan(1);
    expect(
      done.json.questions.every((q: { answerKey?: string }) => q.answerKey !== undefined),
    ).toBe(true);

    // Submitting twice is harmless and does not change the score.
    const again = await call("POST", `/api/attempts/${mockId}/submit`);
    expect(again.json.result.score).toBe(r.score);

    const m = await call("GET", "/api/mistakes");
    expect(m.json.mistakes.length).toBeGreaterThanOrEqual(r.wrong);
  });

  it("revises a mistake on days 1, 3 and 7: wrong restarts, three right answers resolve it", async () => {
    const list = await call("GET", "/api/mistakes");
    const mk = list.json.mistakes[0];
    expect(mk).toBeDefined();
    expect(mk.due).toBe(false);
    expect(mk.reviewStep).toBe(0);
    const patch = await call("PATCH", `/api/mistakes/${mk.id}`, {
      cause: "calculation_error",
      note: "slipped on a sign",
    });
    expect(patch.json.mistake.cause).toBe("calculation_error");

    const wrongKey = mk.question.options.find(
      (o: { key: string }) => o.key !== mk.question.answerKey,
    ).key;
    const right = { selected: mk.question.answerKey };
    const bad = await call("POST", `/api/mistakes/${mk.id}/retry`, { selected: wrongKey });
    expect(bad.json.correct).toBe(false);
    expect(bad.json.mistake.status).toBe("recurring");

    // Right before it is due: no change to the schedule.
    const early = await call("POST", `/api/mistakes/${mk.id}/retry`, right);
    expect(early.json.correct).toBe(true);
    expect(early.json.counted).toBe(false);
    expect(early.json.mistake.status).toBe("recurring");

    const makeDue = () =>
      db.execute(
        sql`update student_mistakes set due_at = now() - interval '1 minute' where id = ${mk.id}`,
      );
    await makeDue();
    expect(
      (await call("GET", "/api/mistakes?status=due")).json.mistakes.map(
        (m: { id: string }) => m.id,
      ),
    ).toContain(mk.id);
    const day1 = await call("POST", `/api/mistakes/${mk.id}/retry`, right);
    expect(day1.json.mistake.reviewStep).toBe(1);
    const gap = (Date.parse(day1.json.mistake.dueAt) - Date.now()) / 86_400_000;
    expect(Math.round(gap)).toBe(3);
    await makeDue();
    const day3 = await call("POST", `/api/mistakes/${mk.id}/retry`, right);
    expect(day3.json.mistake.reviewStep).toBe(2);
    await makeDue();
    const day7 = await call("POST", `/api/mistakes/${mk.id}/retry`, right);
    expect(day7.json.mistake.status).toBe("resolved");
  });

  it("rejects an expired timed attempt by auto-submitting it", async () => {
    const start = await call("POST", "/api/attempts/mock", {
      patternVersionId: "imu-cet-2026-ug",
      maxPerSection: 1,
    });
    await db.execute(
      sql`update test_attempts set deadline_at = now() - interval '1 minute' where id = ${start.json.id}`,
    );
    const q = start.json.questions[0];
    const late = await call("PUT", `/api/attempts/${start.json.id}/answers/${q.id}`, {
      selected: "A",
    });
    expect(late.status).toBe(409);
    expect(late.json.error).toBe("time_up");
    const detail = await call("GET", `/api/attempts/${start.json.id}`);
    expect(detail.json.status).toBe("submitted");
  });

  it("summarises progress on the dashboard", async () => {
    const { json } = await call("GET", "/api/dashboard");
    expect(json.totals.mocksTaken).toBeGreaterThanOrEqual(2);
    expect(json.totals.questionsAttempted).toBeGreaterThan(0);
    expect(json.topicStatusCounts.practising).toBeGreaterThanOrEqual(1);
    expect(json.lastMock).not.toBeNull();
    expect(json.recentAttempts.length).toBeGreaterThan(0);
  });

  it("keeps old attempts reviewable after a question leaves the content (seed is idempotent)", async () => {
    await seedAll(db);
    const { json } = await call("GET", `/api/attempts/${mockId}`);
    expect(json.questions.length).toBeGreaterThan(0);
  });

  it("plans today: countdown, streak, new topics and one practice set up to the target", async () => {
    const save = await call("PUT", "/api/profile", {
      displayName: "Test Learner",
      examId: "imu-cet",
      targetYear: 2027,
      examDate: "2027-05-30",
    });
    expect(save.json.profile.examDate).toBe("2027-05-30");
    const { status, json } = await call("GET", "/api/today");
    expect(status).toBe(200);
    expect(json.examDateEstimated).toBe(false);
    expect(json.daysLeft).toBeGreaterThan(0);
    // Earlier tests answered questions today.
    expect(json.practisedToday).toBe(true);
    expect(json.streak).toBe(1);
    expect(json.items.some((i: { kind: string }) => i.kind === "new")).toBe(true);
    expect(json.practiceSet.topicIds.length).toBeGreaterThan(0);
    expect(json.practiceSet.count).toBeLessThanOrEqual(json.dailyTarget);
    // A save without the date keeps it.
    const again = await call("PUT", "/api/profile", {
      displayName: "Test Learner",
      examId: "imu-cet",
      targetYear: 2027,
    });
    expect(again.json.profile.examDate).toBe("2027-05-30");
  });

  it("reports progress per subject and chapter, by week, with mock scores", async () => {
    const { status, json } = await call("GET", "/api/progress");
    expect(status).toBe(200);
    const physics = json.subjects.find((s: { id: string }) => s.id === "physics");
    expect(physics.chapters.length).toBeGreaterThan(0);
    expect(physics.bank).toBeGreaterThan(0);
    const answered = json.subjects.reduce(
      (n: number, s: { attempted: number }) => n + s.attempted,
      0,
    );
    expect(answered).toBeGreaterThan(0);
    expect(json.weeks).toHaveLength(8);
    expect(Array.isArray(json.weakTopics)).toBe(true);
    expect(json.weeks[7].attempted).toBe(answered);
    expect(json.mocks.length).toBeGreaterThanOrEqual(1);
    expect(json.mocks[0].maxScore).toBeGreaterThan(0);
  });

  it("downloads an offline pack with answers and saves offline answers as a practice set", async () => {
    const pack = await call("GET", "/api/offline/pack?count=20");
    expect(pack.status).toBe(200);
    expect(pack.json.questions).toHaveLength(20);
    expect(pack.json.questions[0].answerKey).toMatch(/^[A-F]$/);
    const qs = pack.json.questions.slice(0, 3);
    const start = await call("POST", "/api/attempts/practice", {
      questionIds: qs.map((q: { id: string }) => q.id),
      title: "Offline practice",
    });
    expect(start.status).toBe(201);
    expect(start.json.questions.map((q: { id: string }) => q.id)).toEqual(
      qs.map((q: { id: string }) => q.id),
    );
    for (const q of qs)
      await call("PUT", `/api/attempts/${start.json.id}/answers/${q.id}`, {
        selected: q.answerKey,
      });
    const done = await call("POST", `/api/attempts/${start.json.id}/submit`);
    expect(done.json.result.correct).toBe(3);
  });

  it("shows Exam Radar changes with links sorted by kind, and marks them read", async () => {
    const src = await db.execute(
      sql`insert into acq_sources (exam_id, canonical_url, domain, source_type, title)
          values ('imu-cet', 'https://www.imu.edu.in/notices', 'www.imu.edu.in', 'official', 'IMU notices')
          returning id`,
    );
    const sourceId = ((src as unknown as { rows?: { id: string }[] }).rows ??
      (src as unknown as { id: string }[]))[0]!.id;
    await db.execute(
      sql`insert into acq_changes (exam_id, source_id, new_hash, new_snapshot, summary, added_links, removed_links)
          values ('imu-cet', ${sourceId}, 'h2', 's', '2 new links.',
            ${JSON.stringify([
              { text: "Sample question paper 2026", url: "https://www.imu.edu.in/sample.pdf" },
              { text: "IMU-CET 2027 exam date announced", url: "https://www.imu.edu.in/dates" },
            ])}::jsonb, '[]'::jsonb)`,
    );
    const { json } = await call("GET", "/api/radar");
    expect(json.unread).toBe(1);
    expect(json.changes[0].links.map((l: { kind: string }) => l.kind)).toEqual(["date", "paper"]);
    await call("POST", "/api/radar/seen", { ids: [json.changes[0].id] });
    expect((await call("GET", "/api/radar")).json.unread).toBe(0);
  });

  it("starts one practice set over several topics", async () => {
    const { json: today } = await call("GET", "/api/today");
    const start = await call("POST", "/api/attempts/practice", {
      topicIds: today.practiceSet.topicIds,
      count: today.practiceSet.count,
      title: "Today's practice",
    });
    expect(start.status).toBe(201);
    expect(start.json.title).toBe("Today's practice");
    expect(start.json.questions.length).toBe(today.practiceSet.count);
    expect(start.json.questions[0].topicName).toBeTruthy();
  });
});

describe("adding an exam", () => {
  it("creates an exam from an outline, with its own topics and topic matching", async () => {
    const dir = mkdtempSync(joinPath(tmpdir(), "studyos-exams-"));
    process.env.STUDYOS_CONTENT_DIR = dir;
    try {
      const outline = [
        "Physics",
        "- Mechanics: Laws of motion; Work and energy",
        "- Optics",
        "Nautical Basics",
        "- Ship types",
      ].join("\n");
      const created = await call("POST", "/api/exams/create", {
        id: "test-cet",
        shortName: "TEST-CET",
        name: "Test Common Entrance Test",
        authority: { name: "Test Board", url: "https://test.example.org" },
        officialDomains: ["test.example.org"],
        year: 2027,
        outline,
        pattern: {
          durationMinutes: 90,
          sections: [
            { subject: "Physics", questionCount: 30, marksPerCorrect: 4, negativePerWrong: 1 },
            {
              subject: "Nautical Basics",
              questionCount: 10,
              marksPerCorrect: 4,
              negativePerWrong: 1,
            },
          ],
        },
      });
      expect(created.status).toBe(200);
      expect(created.json).toMatchObject({
        subjects: 2,
        chapters: 3,
        topics: 4,
        patternAnnounced: true,
      });
      for (const file of [
        "exam.yaml",
        "sources.yaml",
        "acquisition.yaml",
        "syllabus/2027.yaml",
        "patterns/2027.yaml",
      ])
        expect(fileExists(joinPath(dir, "test-cet", file))).toBe(true);

      const again = await call("POST", "/api/exams/create", {
        ...created.json,
        id: "test-cet",
        shortName: "T",
        name: "Test again",
        authority: { name: "T", url: "https://t.example.org" },
        year: 2027,
        outline,
      });
      expect(again.status).toBe(409);

      const exam = (await call("GET", "/api/exams/test-cet")).json;
      expect(
        exam.patterns[0].sections.map((s: { questionCount: number }) => s.questionCount),
      ).toEqual([30, 10]);

      const me = (await call("GET", "/api/profile")).json.profile;
      await call("PUT", "/api/profile", {
        displayName: me.displayName,
        examId: "test-cet",
        targetYear: 2027,
      });
      const topics = (await call("GET", "/api/content/topics")).json.topics as { id: string }[];
      expect(topics.map((t) => t.id).sort()).toEqual(
        [
          "test-cet-mechanics-laws-of-motion",
          "test-cet-mechanics-work-and-energy",
          "test-cet-optics-optics",
          "test-cet-ship-types-ship-types",
        ].sort(),
      );
      await call("PUT", "/api/profile", {
        displayName: me.displayName,
        examId: "imu-cet",
        targetYear: me.targetYear,
      });
    } finally {
      delete process.env.STUDYOS_CONTENT_DIR;
    }
  });

  it("reads unit headings as chapters and the text under them as topics", () => {
    const text = [
      "MATHEMATICS UNIT 1: SETS, RELATIONS AND FUNCTIONS",
      "Sets and their representation; Union, intersection and complement of sets and",
      "their algebraic properties; Power set.",
      "UNIT 2:",
      "COMPLEX NUMBERS",
      "Argand diagram; modulus and argument",
      "PHYSICS",
      "UNIT 1: UNITS AND MEASUREMENTS",
      "Units of measurements, System of Units",
    ].join("\n");
    expect(outlineFromText(text)).toBe(
      [
        "Mathematics",
        "- Sets, Relations And Functions: Sets and their representation; Union, intersection and complement of sets and their algebraic properties; Power set",
        "- Complex Numbers: Argand diagram; modulus and argument",
        "Physics",
        "- Units And Measurements: Units of measurements, System of Units",
      ].join("\n"),
    );
  });

  it("turns syllabus text into an outline to edit", () => {
    const text =
      "SYLLABUS\n1. Physics:\n(a) Units and measurement\n(b) Kinematics.\nPage 3\nChemistry\n• Atomic structure\niv. Vectors\n";
    const outline = outlineFromText(text);
    expect(outline).toBe(
      "Physics\n- Units and measurement\n- Kinematics\nChemistry\n- Atomic structure\n- Vectors",
    );
    expect(parseOutline(outline).map((s) => [s.name, s.chapters.length])).toEqual([
      ["Physics", 2],
      ["Chemistry", 2],
    ]);
  });
});

describe("study help (optional AI)", () => {
  it("finds the passages of a PDF that answer a question", () => {
    const pages = [
      "Ohm's law states that current through a conductor is proportional to the voltage across it.",
      "Newton's second law: force equals mass times acceleration. Units of force are newtons.",
    ];
    const hits = searchPdf(pages, "What does Newton's second law say about force?");
    expect(hits[0]!.page).toBe(2);
    expect(searchPdf(pages, "the of and")).toEqual([]);
  });

  it("lists the PRD providers in order and needs a key for each cloud one", () => {
    expect(aiConfig({})).toBeNull();
    expect(providerList({}).map((p) => p.id)).toEqual(["groq", "openrouter", "gemini"]);
    expect(aiConfig({ STUDYOS_AI_PROVIDER: "ollama" })?.baseUrl).toBe("http://localhost:11434/v1");
    const both = configuredProviders({ GEMINI_API_KEY: "g", GROQ_API_KEY: "q" });
    expect(both.map((p) => p.id)).toEqual(["groq", "gemini"]);
    expect(both[0]!.models).toEqual({ large: "openai/gpt-oss-120b", small: "openai/gpt-oss-20b" });
    expect(parseReset("2m59.5s")).toBe(179_500);
    expect(parseReset("30")).toBe(30_000);
  });

  it("falls back across allowed providers, rests a limited one, uses small models for short tasks, and caches", async () => {
    const hits: Record<string, string[]> = { groq: [], openrouter: [], gemini: [] };
    const make = (name: string, status: () => number) =>
      createServer((req, res) => {
        let body = "";
        req.on("data", (d) => (body += d));
        req.on("end", () => {
          hits[name]!.push(JSON.parse(body).model);
          res.statusCode = status();
          if (res.statusCode === 429) res.setHeader("retry-after", "120");
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ choices: [{ message: { content: `from ${name}` } }] }));
        });
      });
    const servers = [
      make("groq", () => 429),
      make("openrouter", () => 200),
      make("gemini", () => 200),
    ];
    const ports = await Promise.all(
      servers.map(
        (s) =>
          new Promise<number>((r) => s.listen(0, () => r((s.address() as { port: number }).port))),
      ),
    );
    const env = {
      GROQ_API_KEY: "a",
      OPENROUTER_API_KEY: "b",
      GEMINI_API_KEY: "c",
      GROQ_BASE_URL: `http://127.0.0.1:${ports[0]}/v1`,
      OPENROUTER_BASE_URL: `http://127.0.0.1:${ports[1]}/v1`,
      GEMINI_BASE_URL: `http://127.0.0.1:${ports[2]}/v1`,
    };
    resetQuotas();
    try {
      const msg = [{ role: "user" as const, content: "hi" }];
      await expect(chat(msg, { env, allowed: [] })).rejects.toMatchObject({ code: "ai_notice" });
      const r = await chat(msg, { env, allowed: ["groq", "openrouter"], tier: "small" });
      expect(r.text).toBe("from openrouter");
      expect(hits.groq).toEqual(["openai/gpt-oss-20b"]);
      expect(hits.gemini).toEqual([]); // not accepted, never sent to
      // Groq is resting now: the next request skips it without a retry.
      const r2 = await chat([{ role: "user", content: "again" }], {
        env,
        allowed: ["groq", "openrouter"],
      });
      expect(r2.providerId).toBe("openrouter");
      expect(hits.groq).toHaveLength(1);
      // The same request again comes from the cache.
      const r3 = await chat(msg, { env, allowed: ["groq", "openrouter"], tier: "small" });
      expect(r3.cached).toBe(true);
      expect(hits.openrouter).toHaveLength(2);
      // Only Groq allowed and resting: a clear limit message, no request sent.
      await expect(
        chat([{ role: "user", content: "x" }], { env, allowed: ["groq"] }),
      ).rejects.toMatchObject({ code: "ai_limit" });
      expect(hits.groq).toHaveLength(1);
    } finally {
      resetQuotas();
      servers.forEach((s) => s.close());
    }
  });

  it("explains a question through an OpenAI-compatible endpoint, labelled AI", async () => {
    expect((await call("GET", "/api/ai/status")).json.enabled).toBe(false);
    expect((await call("POST", "/api/ai/explain", { questionId: "x" })).status).toBe(404);
    const seen: string[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        seen.push(body);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ model: "fake", choices: [{ message: { content: "Because." } }] }));
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;
    process.env.STUDYOS_AI_PROVIDER = "custom";
    process.env.STUDYOS_AI_BASE_URL = `http://127.0.0.1:${port}/v1`;
    try {
      const q = (await db.execute(
        sql`select id from questions where active limit 1`,
      )) as unknown as { rows: { id: string }[] } | { id: string }[];
      const id = ("rows" in q ? q.rows : q)[0]!.id;
      const r = await call("POST", "/api/ai/explain", { questionId: id, chosen: "A" });
      expect(r.json).toMatchObject({ text: "Because.", label: "AI" });
      expect(JSON.parse(seen[0]!).messages[1].content).toContain("Answer key:");
    } finally {
      delete process.env.STUDYOS_AI_PROVIDER;
      delete process.env.STUDYOS_AI_BASE_URL;
      server.close();
    }
    const off = await call("POST", "/api/ai/explain", { questionId: "x" });
    expect(off.status).toBe(404);
  });
  it("tutors in a chosen mode with exam and topic context, logs usage, and asks before sending PDF text", async () => {
    const off = await call("POST", "/api/ai/tutor", {
      mode: "teacher",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(off.status).toBe(503);
    expect(off.json.error).toBe("ai_off");
    const seen: string[] = [];
    let reply = 200;
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        seen.push(body);
        res.statusCode = reply;
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({ model: "fake", choices: [{ message: { content: "Ohm says V=IR." } }] }),
        );
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;
    process.env.STUDYOS_AI_PROVIDER = "custom";
    process.env.STUDYOS_AI_BASE_URL = `http://127.0.0.1:${port}/v1`;
    try {
      const t = (await db.execute(
        sql`select t.id from topics t join questions q on q.topic_id = t.id limit 1`,
      )) as unknown as { rows: { id: string }[] } | { id: string }[];
      const topicId = ("rows" in t ? t.rows : t)[0]!.id;
      await call("PATCH", "/api/preferences", { aiLanguage: "hinglish" });
      const r = await call("POST", "/api/ai/tutor", {
        mode: "coach",
        topicId,
        messages: [{ role: "user", content: "How is this asked?" }],
      });
      expect(r.status).toBe(200);
      expect(r.json).toMatchObject({ label: "AI", language: "hinglish" });
      expect(r.json.grounding.map((g: { label: string }) => g.label)).toContain("Your record");
      const sys = JSON.parse(seen.at(-1)!).messages[0].content as string;
      expect(sys).toContain("EXAM DATA");
      expect(sys).toContain("Hinglish");
      expect(sys).toContain("Syllabus topic:");
      expect(sys).not.toContain("Test Learner");
      reply = 429;
      const limited = await call("POST", "/api/ai/tutor", {
        mode: "teacher",
        messages: [{ role: "user", content: "again" }],
      });
      expect(limited.json.error).toBe("ai_limit");
      const u = (await call("GET", "/api/ai/usage")).json;
      expect(u.today.ok).toBeGreaterThanOrEqual(1);
      expect(u.today.limitHits).toBe(1);
      const logged = (await db.execute(sql`select * from ai_usage`)) as unknown as
        { rows: Record<string, unknown>[] } | Record<string, unknown>[];
      const row = ("rows" in logged ? logged.rows : logged)[0]!;
      expect(Object.keys(row)).not.toContain("prompt");

      // PDF passages are not sent until the learner agrees.
      reply = 200;
      resetQuotas();
      const pages = ["Ohm's law: V equals I times R for a resistor at constant temperature."];
      await db.execute(
        sql`insert into study_docs (title, pages) values ('Notes', ${JSON.stringify(pages)}::jsonb)`,
      );
      const d = (await call("GET", "/api/docs")).json.docs.find(
        (x: { title: string }) => x.title === "Notes",
      );
      const before = seen.length;
      const noConsent = await call("POST", `/api/docs/${d.id}/ask`, {
        question: "What is Ohm's law?",
      });
      expect(noConsent.json).toMatchObject({ answer: null, needsConsent: true });
      expect(noConsent.json.passages.length).toBe(1);
      expect(seen.length).toBe(before);
      await call("PATCH", "/api/preferences", { aiDocsConsentAt: new Date().toISOString() });
      const yes = await call("POST", `/api/docs/${d.id}/ask`, { question: "What is Ohm's law?" });
      expect(yes.json.answer.label).toBe("AI");
      expect((await call("PATCH", "/api/preferences", { bogus: 1 })).status).toBe(400);
      // Accepting one provider's note keeps the others as they were.
      await call("PATCH", "/api/preferences", {
        aiProviders: { groq: { acceptedAt: new Date().toISOString() } },
      });
      const p2 = await call("PATCH", "/api/preferences", {
        aiProviders: { gemini: { off: true } },
      });
      expect(p2.status).toBe(200);
      expect(Object.keys(p2.json.preferences.aiProviders).sort()).toEqual(["gemini", "groq"]);
    } finally {
      delete process.env.STUDYOS_AI_PROVIDER;
      delete process.env.STUDYOS_AI_BASE_URL;
      server.close();
    }
  });
});

describe("focus, planner and backup", () => {
  it("logs focus minutes and counts them for today", async () => {
    const r = await call("POST", "/api/focus", {
      minutes: 25,
      startedAt: new Date().toISOString(),
    });
    expect(r.status).toBe(200);
    expect(
      (await call("POST", "/api/focus", { minutes: 0, startedAt: new Date().toISOString() }))
        .status,
    ).toBe(400);
    const f = (await call("GET", "/api/focus")).json;
    expect(f.todayMinutes).toBe(25);
    expect(f.days).toHaveLength(7);
  });

  it("plans every unfinished topic into a week before exam day", async () => {
    const r = (await call("GET", "/api/planner")).json;
    const planned = r.weeks.flatMap((w: { topics: { id: string }[] }) => w.topics.map((t) => t.id));
    expect(new Set(planned).size).toBe(planned.length);
    expect(planned.length).toBe(r.total - r.done);
    expect(r.weeks[0].current).toBe(true);
  });

  it("backs up all learner data and restores it exactly", async () => {
    const backup = (await call("GET", "/api/backup")).json;
    expect(backup.format).toBe("studyos-backup");
    expect(backup.tables.focus_sessions.length).toBeGreaterThan(0);
    await db.execute(sql`delete from focus_sessions`);
    const restored = await call("POST", "/api/backup/restore", backup);
    expect(restored.status).toBe(200);
    expect((await call("GET", "/api/focus")).json.todayMinutes).toBe(25);
    // Same rows in every table (row order in the file does not matter).
    const sorted = (t: Record<string, unknown[]>) =>
      Object.fromEntries(
        Object.entries(t).map(([k, v]) => [k, v.map((r) => JSON.stringify(r)).sort()]),
      );
    expect(sorted((await call("GET", "/api/backup")).json.tables)).toEqual(sorted(backup.tables));
    const bad = await call("POST", "/api/backup/restore", {
      ...backup,
      tables: { ...backup.tables, answer_attempts: [{ attempt_id: "nope" }] },
    });
    expect(bad.status).toBe(400);
    expect((await call("GET", "/api/focus")).json.todayMinutes).toBe(25);
  });
});

describe("planning helpers", () => {
  it("spreads topics over learning weeks, weak first, keeping the last weeks for revision", () => {
    const t = (id: string, subject: string, state: PlanTopic["state"]): PlanTopic => ({
      id,
      name: id,
      subject,
      state,
      attempted: 0,
      accuracy: null,
    });
    const topics = [
      t("p1", "P", "new"),
      t("p2", "P", "weak"),
      t("p3", "P", "done"),
      t("m1", "M", "new"),
      t("m2", "M", "new"),
      t("m3", "M", "started"),
    ];
    const weeks = planWeeks(topics, { P: 1, M: 2 }, "2027-01-06", "2027-03-03");
    expect(weeks).toHaveLength(9);
    expect(weeks[0]!.start).toBe("2027-01-04");
    expect(weeks.slice(-2).every((w) => w.kind === "revise" && w.topics.length === 0)).toBe(true);
    const order = weeks.flatMap((w) => w.topics.map((x) => x.id));
    expect(order).not.toContain("p3");
    expect(order.indexOf("p2")).toBeLessThan(order.indexOf("p1"));
    expect(order.indexOf("m3")).toBeLessThan(order.indexOf("m1"));
    expect(stateOf(10, 8, null)).toBe("done");
    expect(stateOf(5, 2, null)).toBe("weak");
  });
  it("sorts new official links into dates, notices, papers and syllabus", () => {
    expect(classifyLink("Admit card released", "https://x/admit")).toBe("date");
    expect(classifyLink("Previous year question papers", "https://x/p.pdf")).toBe("paper");
    expect(classifyLink("Prospectus 2027", "https://x/prospectus.pdf")).toBe("syllabus");
    expect(classifyLink("Corrigendum", "https://x/c")).toBe("notice");
    expect(classifyLink("Contact us", "https://x/contact")).toBe("other");
  });

  it("counts a streak back from today, or from yesterday before today's first answer", () => {
    expect(streakOf(["2026-12-10", "2026-12-11", "2026-12-12"], "2026-12-12")).toBe(3);
    expect(streakOf(["2026-12-10", "2026-12-11"], "2026-12-12")).toBe(2);
    expect(streakOf(["2026-12-09", "2026-12-12"], "2026-12-12")).toBe(1);
    expect(streakOf(["2026-12-09"], "2026-12-12")).toBe(0);
    expect(streakOf(["2027-02-28", "2027-03-01"], "2027-03-01")).toBe(2);
  });

  it("asks for more questions a day as the exam nears", () => {
    expect(dailyTargetFor(200)).toBe(30);
    expect(dailyTargetFor(90)).toBe(40);
    expect(dailyTargetFor(10)).toBe(60);
  });

  it("spreads mock picks across topics before taking a second from any topic", () => {
    const pool = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, topicId: "a" })),
      { id: "b0", topicId: "b" },
      { id: "c0", topicId: "c" },
    ];
    const picked = topicBalanced(pool, 3);
    expect(new Set(picked.map((p) => p.topicId))).toEqual(new Set(["a", "b", "c"]));
    expect(topicBalanced(pool, 50)).toHaveLength(12);
    expect(new Set(topicBalanced(pool, 12).map((p) => p.id)).size).toBe(12);
  });
});

describe("reminders", () => {
  const base = {
    examDate: "2027-06-01",
    examDateEstimated: false,
    daysLeft: 30,
    answeredToday: 5,
    dailyTarget: 40,
    revision: { due: 3, open: 5, nextDueAt: null },
  };
  // 20:00 in India.
  const evening = new Date("2027-05-02T14:30:00Z");

  it("knows quiet hours that cross midnight", () => {
    expect(inQuietHours(23 * 60, "22:00", "07:00")).toBe(true);
    expect(inQuietHours(6 * 60, "22:00", "07:00")).toBe(true);
    expect(inQuietHours(12 * 60, "22:00", "07:00")).toBe(false);
    expect(inQuietHours(14 * 60, "13:00", "15:00")).toBe(true);
  });

  it("reminds study, revision and exam countdown, once a day, each one switchable", () => {
    const r = remindersFor(base, undefined, evening);
    expect(r.reminders.map((x) => x.category).sort()).toEqual(["exam", "revision", "study"]);
    expect(r.reminders.find((x) => x.category === "study")!.id).toBe("study:2027-05-02");
    expect(r.quiet).toBe(false);
    // Before the chosen study time there is no study nudge; met targets never nag.
    const morning = new Date("2027-05-02T04:30:00Z");
    expect(
      remindersFor(base, undefined, morning).reminders.some((x) => x.category === "study"),
    ).toBe(false);
    expect(
      remindersFor({ ...base, answeredToday: 40 }, undefined, evening).reminders.some(
        (x) => x.category === "study",
      ),
    ).toBe(false);
    // Countdown only on milestone days; estimated dates say so.
    expect(
      remindersFor({ ...base, daysLeft: 29 }, undefined, evening).reminders.some(
        (x) => x.category === "exam",
      ),
    ).toBe(false);
    expect(
      remindersFor({ ...base, examDateEstimated: true }, undefined, evening).reminders.find(
        (x) => x.category === "exam",
      )!.source,
    ).toMatch(/Estimated/);
    const off = remindersFor(base, { study: false, revision: false, exam: false }, evening);
    expect(off.reminders).toEqual([]);
  });

  it("serves reminders with saved settings, merging partial changes", async () => {
    await call("PATCH", "/api/preferences", { reminders: { studyTime: "06:00" } });
    await call("PATCH", "/api/preferences", { reminders: { exam: false }, notificationsOn: true });
    const r = (await call("GET", "/api/reminders")).json;
    expect(r.settings).toMatchObject({ studyTime: "06:00", exam: false, revision: true });
    expect(r.notificationsOn).toBe(true);
    expect(
      (await call("PATCH", "/api/preferences", { reminders: { studyTime: "25:00" } })).status,
    ).toBe(400);
  });
});

describe("library", () => {
  it("names the source of a link, Telegram included", () => {
    expect(sourceOf("https://t.me/imucetprep/123")).toBe("Telegram");
    expect(sourceOf("https://www.youtube.com/watch?v=x")).toBe("YouTube");
    expect(sourceOf("https://www.imu.edu.in/a")).toBe("imu.edu.in");
  });

  it("saves, filters by topic, edits and deletes links; rejects duplicates and bad input", async () => {
    const t = (await db.execute(sql`select id from topics limit 1`)) as unknown as
      { rows: { id: string }[] } | { id: string }[];
    const topicId = ("rows" in t ? t.rows : t)[0]!.id;
    const add = await call("POST", "/api/links", {
      url: "https://t.me/imucetprep/42",
      notes: "Good formula list",
      topicIds: [topicId],
      tags: ["Formulas", "formulas"],
    });
    expect(add.status).toBe(200);
    expect(add.json.link).toMatchObject({
      source: "Telegram",
      title: "Telegram post",
      tags: ["formulas"],
    });
    expect((await call("POST", "/api/links", { url: "https://t.me/imucetprep/42" })).status).toBe(
      409,
    );
    expect((await call("POST", "/api/links", { url: "javascript:alert(1)" })).status).toBe(400);
    expect(
      (await call("POST", "/api/links", { url: "https://x.org", topicIds: ["nope"] })).status,
    ).toBe(400);
    await call("POST", "/api/links", { url: "https://example.org/notes", title: "Notes" });
    expect((await call("GET", `/api/links?topicId=${topicId}`)).json.links).toHaveLength(1);
    expect((await call("GET", "/api/links")).json.links).toHaveLength(2);
    const id = add.json.link.id;
    const ed = await call("PATCH", `/api/links/${id}`, { title: "Physics formulas" });
    expect(ed.json.link.title).toBe("Physics formulas");
    await call("DELETE", `/api/links/${id}`);
    expect((await call("GET", "/api/links")).json.links).toHaveLength(1);
  });
});

describe("plan edits", () => {
  it("keeps moved topics in their week and leaves skipped ones out", () => {
    const t = (id: string, state: PlanTopic["state"]): PlanTopic => ({
      id,
      name: id,
      subject: "P",
      state,
      attempted: 0,
      accuracy: null,
    });
    const topics = ["a", "b", "c", "d", "e", "f"].map((id) => t(id, "new"));
    const weeks = planWeeks(topics, {}, "2027-01-06", "2027-01-27", [
      { topicId: "f", week: "2027-01-11", skipped: false },
      { topicId: "a", week: null, skipped: true },
    ]);
    const all = weeks.flatMap((w) => w.topics.map((x) => x.id));
    expect(all).not.toContain("a");
    expect(new Set(all).size).toBe(5);
    const w2 = weeks.find((w) => w.start === "2027-01-11")!;
    expect(w2.topics.find((x) => x.id === "f")).toMatchObject({ pinned: true });
    expect(weeks[0]!.topics[0]!.reason).toMatch(/Not started/);
    // A pin to a week already past lands in the current week.
    const past = planWeeks(topics, {}, "2027-01-06", "2027-01-27", [
      { topicId: "f", week: "2026-12-07", skipped: false },
    ]);
    expect(past[0]!.topics.map((x) => x.id)).toContain("f");
  });

  it("moves, skips and restores topics through the API and keeps the history", async () => {
    const before = (await call("GET", "/api/planner")).json;
    const topic = before.weeks[0].topics[0];
    const target = before.weeks.find(
      (w: { kind: string }, i: number) => i > 0 && w.kind === "learn",
    );
    expect(
      (await call("POST", "/api/planner/move", { topicId: topic.id, week: target.start })).status,
    ).toBe(200);
    let p = (await call("GET", "/api/planner")).json;
    const moved = p.weeks.find((w: { start: string }) => w.start === target.start);
    expect(
      moved.topics.some((x: { id: string; pinned?: boolean }) => x.id === topic.id && x.pinned),
    ).toBe(true);
    await call("POST", "/api/planner/skip", { topicId: topic.id });
    p = (await call("GET", "/api/planner")).json;
    expect(p.skipped.map((x: { id: string }) => x.id)).toContain(topic.id);
    await call("POST", "/api/planner/restore", { topicId: topic.id });
    p = (await call("GET", "/api/planner")).json;
    expect(p.skipped).toHaveLength(0);
    expect(p.history.map((h: { kind: string }) => h.kind)).toEqual(
      expect.arrayContaining(["moved", "skipped", "restored", "week"]),
    );
    expect((await call("POST", "/api/planner/skip", { topicId: "nope" })).status).toBe(404);
  });
});

describe("notes and flashcards", () => {
  it("schedules cards on Leitner boxes", () => {
    const now = new Date("2027-01-01T00:00:00Z");
    expect(nextReview(1, true, now)).toEqual({ box: 2, dueAt: new Date("2027-01-04T00:00:00Z") });
    expect(nextReview(5, true, now).box).toBe(5);
    expect(nextReview(4, false, now)).toEqual({ box: 1, dueAt: new Date("2027-01-02T00:00:00Z") });
  });

  it("saves topic notes and confidence, and runs cards through review", async () => {
    const t = (await db.execute(sql`select id from topics limit 1`)) as unknown as
      { rows: { id: string }[] } | { id: string }[];
    const topicId = ("rows" in t ? t.rows : t)[0]!.id;
    await call("PUT", `/api/topics/${topicId}/notes`, { notes: "V = IR", confidence: 2 });
    await call("PUT", `/api/topics/${topicId}/notes`, { confidence: 4 });
    expect((await call("GET", `/api/topics/${topicId}/notes`)).json).toMatchObject({
      notes: "V = IR",
      confidence: 4,
    });
    expect((await call("PUT", `/api/topics/${topicId}/notes`, { confidence: 9 })).status).toBe(400);

    const c = (
      await call("POST", "/api/cards", { front: "Unit of charge?", back: "Coulomb", topicId })
    ).json.card;
    expect(c).toMatchObject({ box: 1, origin: "mine" });
    expect((await call("GET", "/api/cards")).json.due.map((x: { id: string }) => x.id)).toContain(
      c.id,
    );
    const r = (await call("POST", `/api/cards/${c.id}/review`, { knew: true })).json.card;
    expect(r.box).toBe(2);
    expect(
      (await call("GET", "/api/cards")).json.due.map((x: { id: string }) => x.id),
    ).not.toContain(c.id);
    const miss = (await call("POST", `/api/cards/${c.id}/review`, { knew: false })).json.card;
    expect(miss).toMatchObject({ box: 1, lapses: 1, reviews: 2 });
    expect((await call("GET", "/api/cards/summary")).json.total).toBeGreaterThanOrEqual(1);

    const m = (await db.execute(sql`select id from student_mistakes limit 1`)) as unknown as
      { rows: { id: string }[] } | { id: string }[];
    const mid = ("rows" in m ? m.rows : m)[0]?.id;
    if (mid) {
      const before = (await call("GET", "/api/cards")).json.cards.length;
      const d = (await call("GET", `/api/cards/draft?mistakeId=${mid}`)).json;
      expect(d.front.length).toBeGreaterThan(0);
      expect((await call("GET", "/api/cards")).json.cards.length).toBe(before); // drafts are not saved
    }
    await call("DELETE", `/api/cards/${c.id}`);
    expect((await call("GET", `/api/cards?topicId=${topicId}`)).json.cards).toHaveLength(0);
  });
});

describe("topic priority (v1.2)", () => {
  const F = (part: Part, value: number) => ({ part, value, label: part });

  it("renormalises over factors with evidence and never treats missing as zero", () => {
    const s = scoreOf({ W: F("W", 0.5), R: F("R", 1) }, { F: "no papers" }, [
      "F",
      "W",
      "D",
      "M",
      "R",
    ]);
    expect(s.partial).toBe(true);
    expect(s.missing.map((m) => m.part)).toEqual(["F", "D", "M"]);
    expect(s.missing[0]!.why).toBe("no papers");
    expect(s.score).toBe(Math.round(((0.25 * 0.5 + 0.1 * 1) / 0.35) * 100));
    expect(scoreOf({}, {}, ["F", "W"])).toMatchObject({ score: null, partial: true });
    const full = scoreOf(
      { F: F("F", 1), W: F("W", 1), D: F("D", 1), M: F("M", 1), R: F("R", 1) },
      {},
      ["F", "W", "D", "M", "R"],
    );
    expect(full).toMatchObject({ score: 100, partial: false });
  });

  it("loads prerequisites and drops unknown topics", () => {
    const known = new Set([
      "math-derivatives-rules",
      "math-second-derivatives",
      "math-maxima-minima",
    ]);
    const { edges } = loadPrerequisites("imu-cet", known);
    expect(edges.get("math-maxima-minima")).toEqual([
      "math-derivatives-rules",
      "math-second-derivatives",
    ]);
    expect(edges.has("phy-capacitors")).toBe(false);
  });

  it("every prerequisite names a real syllabus topic", async () => {
    const r = (await db.execute(sql`select topic_id from syllabus_entries`)) as unknown as
      { rows: { topic_id: string }[] } | { topic_id: string }[];
    const known = new Set(("rows" in r ? r.rows : r).map((x) => x.topic_id));
    expect(loadPrerequisites("imu-cet", known).unknown).toEqual([]);
  });

  it("groups topics, separates exam and personal priority, explains and can be dismissed", async () => {
    const res = await call("GET", "/api/insights");
    const r = res.json;
    expect(r.algorithmVersion).toMatch(/^priority-/);
    expect(r.note).toMatch(/never predict/);
    expect(Object.keys(r.groups)).toEqual([
      "study_first",
      "revise_next",
      "practice_more",
      "currently_strong",
    ]);
    const all = Object.values(r.groups).flat() as {
      topicId: string;
      exam: { parts: { part: string }[]; missing: { part: string }[] };
      personal: { score: number | null };
      why: string[];
    }[];
    expect(all.length).toBeGreaterThan(0);
    const t = all[0]!;
    // Exam priority uses only exam evidence.
    expect([...t.exam.parts, ...t.exam.missing].map((p) => p.part).sort()).toEqual(["F", "W"]);
    expect(t.why.join(" ")).toMatch(/Past-paper frequency not used|Asked often/);
    await call("POST", `/api/insights/${t.topicId}/dismiss`);
    const after = (await call("GET", "/api/insights")).json;
    expect(after.dismissed.map((d: { topicId: string }) => d.topicId)).toContain(t.topicId);
    await call("POST", `/api/insights/${t.topicId}/dismiss`, { undo: true });
    expect((await call("GET", "/api/insights")).json.dismissed).toHaveLength(0);
  });
});

describe("xp", () => {
  it("levels up on a growing curve", () => {
    expect(levelOf(0)).toMatchObject({ level: 1, floor: 0, next: 50 });
    expect(levelOf(49).level).toBe(1);
    expect(levelOf(50).level).toBe(2);
    expect(levelOf(450)).toMatchObject({ level: 4, floor: 450, next: 800 });
  });

  it("counts XP only from learning done, with weekly quests", async () => {
    const r = (await call("GET", "/api/xp")).json;
    expect(r.xp).toBe(r.breakdown.reduce((n: number, b: { xp: number }) => n + b.xp, 0));
    expect(
      r.breakdown.find((b: { kind: string }) => b.kind === "focus").count,
    ).toBeGreaterThanOrEqual(1);
    expect(r.quests).toHaveLength(3);
    // Opening screens earns nothing.
    await call("GET", "/api/today");
    await call("GET", "/api/progress");
    expect((await call("GET", "/api/xp")).json.xp).toBe(r.xp);
  });
});

describe("telegram bot", () => {
  const msg = (id: number, extra: Partial<TgMessage>): TgMessage => ({
    message_id: id,
    chat: { id: 777, type: "private" },
    from: { id: 777, username: "me" },
    ...extra,
  });

  it("waits for a token, links only with the code, and files forwards for confirmation", async () => {
    const s0 = (await call("GET", "/api/telegram")).json;
    expect(s0.state).toBe("waiting_for_token");
    expect(s0.explainer).toMatch(/does not join, read or search any group/);

    setBotForTest({ state: "not_linked", username: "test_bot", pairCode: "ABC123" });
    const replies: string[] = [];
    const reply = async (t: string) => void replies.push(t);
    await handleMessage(db, msg(1, { text: "/start WRONG1" }), reply);
    expect(replies.at(-1)).toMatch(/send the code/);
    await handleMessage(db, msg(2, { text: "/start ABC123" }), reply);
    expect(replies.at(-1)).toMatch(/^Linked/);
    // Someone else's chat is refused, and group messages are ignored.
    await handleMessage(db, { ...msg(3, { text: "hi" }), chat: { id: 9, type: "private" } }, reply);
    expect(replies.at(-1)).toBe("This bot is private.");
    const before = replies.length;
    await handleMessage(db, { ...msg(4, { text: "hi" }), chat: { id: 777, type: "group" } }, reply);
    expect(replies.length).toBe(before);

    await handleMessage(
      db,
      msg(5, {
        text: "Physics formula sheet",
        forward_origin: {
          type: "channel",
          chat: { username: "imuprep", title: "IMU Prep" },
          message_id: 42,
        },
      }),
      reply,
    );
    await handleMessage(db, msg(6, { text: "Revise Ohm's law tonight" }), reply);
    await handleMessage(db, msg(6, { text: "Revise Ohm's law tonight" }), reply); // resent: no duplicate
    await handleMessage(db, msg(7, { photo: [{}] }), reply);
    expect(replies.at(-1)).toMatch(/not supported/);

    const s = (await call("GET", "/api/telegram")).json;
    expect(s.linked.username).toBe("me");
    expect(s.pending).toHaveLength(2);
    const post = s.pending.find((i: { kind: string }) => i.kind === "link");
    expect(post.url).toBe("https://t.me/imuprep/42");
    expect(post.origin).toBe("IMU Prep");

    const ok = await call("POST", `/api/telegram/items/${post.id}/accept`, { tags: ["formulas"] });
    expect(ok.json.result.kind).toBe("link");
    const links = (await call("GET", "/api/links")).json.links;
    const saved = links.find((l: { url: string | null }) => l.url === "https://t.me/imuprep/42");
    expect(saved).toMatchObject({
      source: "Telegram",
      title: "Physics formula sheet",
      tags: ["formulas"],
    });
    expect(saved.notes).toContain("Forwarded from IMU Prep");

    const note = s.pending.find((i: { kind: string }) => i.kind === "text");
    expect((await call("POST", `/api/telegram/items/${note.id}/reject`)).json.ok).toBe(true);
    expect((await call("POST", `/api/telegram/items/${note.id}/accept`)).status).toBe(409);
    expect((await call("GET", "/api/telegram")).json.pending).toHaveLength(0);

    await call("POST", "/api/telegram/unlink");
    setBotForTest({ state: "waiting_for_token", username: null, pairCode: null });
  });

  it("reads links from message entities", () => {
    expect(
      firstUrl(
        msg(1, { text: "see example.com/x", entities: [{ type: "url", offset: 4, length: 13 }] }),
      ),
    ).toBe("https://example.com/x");
    expect(
      firstUrl(
        msg(1, {
          text: "notes",
          entities: [{ type: "text_link", offset: 0, length: 5, url: "https://a.b/c" }],
        }),
      ),
    ).toBe("https://a.b/c");
  });
});

describe("syllabus classification (v1.2)", () => {
  it("rejects output with unknown IDs or wrong parents, and bands confidence", async () => {
    const examId = (await call("GET", "/api/profile")).json.profile.examId;
    const tax = await loadTaxonomy(db, examId);
    const n = tax.nodes[0]!;
    const good = {
      exam_id: examId,
      syllabus_version_id: tax.syllabusVersionId,
      subject_id: n.subjectId,
      chapter_id: n.chapterId,
      primary_topic_id: n.topicId,
      secondary_topic_ids: [],
      difficulty: "easy",
      confidence: 0.7,
      rationale: "r",
      evidence: ["x"],
    };
    expect(validateOutput("Sure! ```json\n" + JSON.stringify(good) + "\n```", tax).ok).toBe(true);
    const other = tax.nodes.find((x) => x.chapterId !== n.chapterId)!;
    const wrongParent = validateOutput(
      JSON.stringify({ ...good, chapter_id: other.chapterId }),
      tax,
    );
    expect(wrongParent.ok).toBe(false);
    expect(
      validateOutput(JSON.stringify({ ...good, primary_topic_id: "made-up" }), tax),
    ).toMatchObject({
      ok: false,
    });
    expect(validateOutput(JSON.stringify({ ...good, confidence: 3 }), tax).ok).toBe(false);
    expect(validateOutput("I think it's optics", tax).ok).toBe(false);
    const b = { high: 0.85, medium: 0.6, calibrated: false };
    expect([bandOf(0.9, b), bandOf(0.7, b), bandOf(0.3, b)]).toEqual(["high", "medium", "low"]);
  });

  it("proposes AI mappings for review, lets a reviewer correct them, and keeps the audit trail", async () => {
    const examId = (await call("GET", "/api/profile")).json.profile.examId;
    const tax = await loadTaxonomy(db, examId);
    expect((await call("POST", "/api/intel/backfill")).json.questions).toBeGreaterThan(0);
    // Running it again adds nothing.
    expect((await call("POST", "/api/intel/backfill")).json.mappings).toBe(0);

    const [q] = (await db.execute(
      sql`select id, topic_id from questions where active limit 1`,
    )) as unknown as {
      id: string;
      topic_id: string;
    }[];
    const row =
      q ??
      (
        (await db.execute(
          sql`select id, topic_id from questions where active limit 1`,
        )) as unknown as { rows: { id: string; topic_id: string }[] }
      ).rows[0]!;
    const proposed = tax.nodes.find((x) => x.topicId !== row.topic_id)!;
    const replies = [
      "not json at all",
      JSON.stringify({
        exam_id: examId,
        syllabus_version_id: tax.syllabusVersionId,
        subject_id: proposed.subjectId,
        chapter_id: proposed.chapterId,
        primary_topic_id: proposed.topicId,
        secondary_topic_ids: [],
        difficulty: "medium",
        confidence: 0.72,
        rationale: "Mentions the key idea.",
        evidence: ["key idea"],
      }),
    ];
    const server = createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { content: replies.shift() ?? "{}" } }] }));
    });
    await new Promise<void>((r) => server.listen(0, r));
    process.env.STUDYOS_AI_PROVIDER = "custom";
    process.env.STUDYOS_AI_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
    resetQuotas();
    try {
      const bad = (await call("POST", "/api/intel/classify", { questionIds: [row.id] })).json
        .results[0];
      expect(bad).toMatchObject({ valid: false, mappingId: null });
      const ok = (await call("POST", "/api/intel/classify", { questionIds: [row.id] })).json
        .results[0];
      expect(ok).toMatchObject({ valid: true, band: "medium", autoAccepted: false });
      // A proposal does not change the question until someone accepts it.
      const before = (await call("GET", "/api/bank/questions")).status;
      expect(before).toBe(200);

      const queue = (await call("GET", "/api/intel/review")).json.items;
      const invalid = queue.find(
        (i: { mappingId: string | null; questionId: string }) =>
          i.questionId === row.id && !i.mappingId,
      );
      expect(invalid.reason).toMatch(/AI output rejected/);
      expect(invalid.run.rawOutput).toBe("not json at all");
      const task = queue.find((i: { mappingId: string | null }) => i.mappingId === ok.mappingId);
      expect(task.proposed.primaryTopicId).toBe(proposed.topicId);

      // The reviewer corrects it back to the original topic.
      const r = await call("POST", `/api/intel/review/${task.id}`, {
        decision: "correct",
        topicId: row.topic_id,
        note: "Question is about the original topic",
      });
      expect(r.json.ok).toBe(true);
      expect(
        (await call("POST", `/api/intel/review/${task.id}`, { decision: "accept" })).status,
      ).toBe(409);
      await call("POST", `/api/intel/review/${invalid.id}`, { decision: "reject" });
      const trail = (await call("GET", `/api/intel/questions/${row.id}/mappings`)).json.mappings;
      const statuses = trail.map(
        (m: { method: string; status: string }) => `${m.method}:${m.status}`,
      );
      expect(statuses).toContain("ai:rejected");
      expect(statuses.filter((s: string) => s.endsWith(":accepted"))).toEqual([
        "reviewer:accepted",
      ]);
      expect(statuses.some((s: string) => s.endsWith(":superseded"))).toBe(true);
      const accepted = trail.find((m: { status: string }) => m.status === "accepted");
      expect(accepted).toMatchObject({ primaryTopicId: row.topic_id, reviewer: "you" });
      expect(accepted.replacesId).toBeTruthy();
    } finally {
      delete process.env.STUDYOS_AI_PROVIDER;
      delete process.env.STUDYOS_AI_BASE_URL;
      resetQuotas();
      server.close();
    }
  });
});
