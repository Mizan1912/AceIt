/**
 * Content engine API: run acquisition and Radar from the app, review
 * extracted questions, and see sources, coverage, changes and failures.
 */
import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import { ACQ_CANDIDATE_STATES, ACQ_SOURCE_STATES } from "@studyos/shared";
import type { Db } from "../db/client";
import {
  acqChanges,
  acqEvents,
  acqQuestions,
  acqRuns,
  acqSources,
  topics,
  triageLog,
} from "../db/schema";
import { HttpError, parse } from "../lib/http";
import { currentProfile } from "../lib/user";
import { coverage } from "../acquire/coverage";
import { examTopics } from "../acquire/exam-topics";
import { importFile, importLink } from "../acquire/import";
import { NEEDS_CHECK } from "../acquire/parse-questions";
import { approveCandidate, rejectCandidate, runAcquisition } from "../acquire/pipeline";
import { TopicMapper } from "../acquire/topics";
import { loadProfile } from "../acquire/profile";
import { runRadar } from "../acquire/radar";
import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import { saveFile, STORAGE_DIR } from "../lib/files";
import { heavyOnWorker, queueJob, recentJobs } from "../lib/heavy";
import { autoSort } from "./sorting";
import { fillAnswers, undoAnswers } from "../acquire/answer-fill";
import { TRIAGE_SURE, runTriage, sorterAccuracy, triageRuns, undoTriage } from "../acquire/triage";

let running: { kind: string; startedAt: Date; log: string[] } | null = null;

async function examIdOf(db: Db) {
  return (await currentProfile(db))?.examId ?? "imu-cet";
}

export function startJob(
  db: Db,
  examId: string,
  kind: "acquire" | "radar",
  opts: { fetches?: number; queries?: number; extraQueries?: string[] } = {},
) {
  if (running) throw new HttpError(409, "busy", `A ${running.kind} run is already going.`);
  const job = { kind, startedAt: new Date(), log: [] as string[] };
  running = job;
  const log = (m: string) => {
    job.log.push(m);
    if (job.log.length > 300) job.log.shift();
  };
  const since = new Date();
  const p =
    kind === "radar"
      ? runRadar(db, examId, log)
      : runAcquisition(db, {
          examId,
          maxFetches: opts.fetches ?? 40,
          maxQueries: opts.queries ?? 10,
          extraQueries: opts.extraQueries,
          autoApprove: true,
          log,
        });
  p.then(() => (kind === "acquire" ? autoSort(db, examId, since, "collection") : null))
    .catch((e) => log(`Run failed: ${(e as Error).message}`))
    .finally(() => {
      running = null;
    });
  return job;
}

export function acquisitionRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/content/overview", async () => {
    const examId = await examIdOf(db);
    let profileError: string | null = null;
    try {
      loadProfile(examId);
    } catch (e) {
      profileError = (e as Error).message;
    }
    const states = await db
      .select({ state: acqSources.state, n: sql<number>`count(*)::int` })
      .from(acqSources)
      .where(eq(acqSources.examId, examId))
      .groupBy(acqSources.state);
    const runs = await db
      .select()
      .from(acqRuns)
      .where(eq(acqRuns.examId, examId))
      .orderBy(desc(acqRuns.startedAt))
      .limit(8);
    const [changes] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(acqChanges)
      .where(and(eq(acqChanges.examId, examId), eq(acqChanges.status, "new")));
    return {
      examId,
      profileError,
      running: running && {
        kind: running.kind,
        startedAt: running.startedAt,
        log: running.log.slice(-25),
      },
      searchProviders: [
        process.env.BRAVE_API_KEY && "Brave",
        process.env.GOOGLE_CSE_KEY && process.env.GOOGLE_CSE_CX && "Google",
        process.env.SEARXNG_URL && "SearXNG",
      ].filter(Boolean),
      sourceStates: Object.fromEntries(states.map((s) => [s.state, s.n])),
      newChanges: changes?.n ?? 0,
      runs,
      cloudJobs: heavyOnWorker()
        ? (await recentJobs(db, 8)).map((j) => ({
            kind: j.kind,
            state: j.state,
            message: j.message,
            createdAt: j.createdAt,
            title: typeof j.payload.title === "string" ? j.payload.title : null,
          }))
        : [],
      coverage: await coverage(db, examId),
    };
  });

  // Files arrive as raw bytes (no multipart dependency); name and title travel in the query.
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer", bodyLimit: 50 * 1024 * 1024 },
    (_req, body, done) => done(null, body),
  );

  app.post("/api/content/import/file", { bodyLimit: 50 * 1024 * 1024 }, async (req) => {
    const q = parse(
      z.object({
        filename: z.string().min(1).max(255),
        title: z.string().max(300).optional(),
        /** Declare it as the actual past paper of this year/session right away. */
        year: z.coerce.number().int().min(1990).max(2100).optional(),
        session: z.string().max(60).optional(),
      }),
      req.query,
    );
    const body = req.body;
    if (!Buffer.isBuffer(body) || !body.length)
      throw new HttpError(400, "empty", "The file is empty.");
    try {
      const examId = await examIdOf(db);
      if (heavyOnWorker()) {
        // Small cloud server: keep the file and let the cloud worker read it.
        const name = basename(q.filename).replace(/[^\w.\- ()]+/g, "_");
        const hash = createHash("sha256").update(body).digest("hex");
        const path = join(STORAGE_DIR, "uploads", examId, `${hash.slice(0, 16)}-${name}`);
        await saveFile(db, path, body);
        const job = await queueJob(db, "import-file", examId, {
          path,
          filename: q.filename,
          title: q.title,
          year: q.year,
          session: q.session?.trim() || null,
        });
        return {
          title: q.title?.trim() || name.replace(/\.[^.]+$/, ""),
          found: 0,
          added: 0,
          duplicates: 0,
          toReview: 0,
          queued: true,
          note: job.started
            ? "Saved. The cloud worker is reading it now; its questions appear here in about 5 minutes."
            : "Saved. The cloud worker reads it on its next run (within a few hours).",
        };
      }
      const since = new Date();
      const r = await importFile(db, examId, {
        body,
        filename: q.filename,
        title: q.title,
      });
      if (r.added + r.toReview > 0) void autoSort(db, examId, since, "upload");
      if (q.year && r.sourceId) {
        const { declarePaper } = await import("./papers");
        const d = await declarePaper(db, examId, r.sourceId, {
          year: q.year,
          session: q.session?.trim() || null,
        });
        return { ...r, declared: d };
      }
      return r;
    } catch (e) {
      throw new HttpError(400, "import_failed", (e as Error).message);
    }
  });

  app.post("/api/content/import/link", async (req) => {
    const b = parse(
      z.object({ url: z.string().min(4).max(2000), title: z.string().max(300).optional() }),
      req.body,
    );
    try {
      const examId = await examIdOf(db);
      const since = new Date();
      const r = await importLink(db, examId, b.url, b.title);
      if (r.added + r.toReview > 0) void autoSort(db, examId, since, "upload");
      return r;
    } catch (e) {
      throw new HttpError(400, "import_failed", (e as Error).message);
    }
  });

  app.post("/api/content/run", async (req) => {
    const b = parse(
      z.object({
        kind: z.enum(["acquire", "radar"]),
        fetches: z.number().int().min(1).max(500).optional(),
        queries: z.number().int().min(0).max(100).optional(),
      }),
      req.body,
    );
    if (heavyOnWorker()) {
      const q = await queueJob(db, b.kind, await examIdOf(db), {
        fetches: b.fetches,
        queries: b.queries,
      });
      return { started: b.kind, queued: true, workerStarted: q.started };
    }
    const job = startJob(db, await examIdOf(db), b.kind, b);
    return { started: job.kind };
  });

  app.get("/api/content/sources", async (req) => {
    const q = parse(
      z.object({
        state: z.enum(ACQ_SOURCE_STATES).optional(),
        search: z.string().max(200).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
      }),
      req.query,
    );
    const examId = await examIdOf(db);
    const rows = await db
      .select()
      .from(acqSources)
      .where(
        and(
          eq(acqSources.examId, examId),
          q.state ? eq(acqSources.state, q.state) : undefined,
          q.search
            ? or(
                ilike(acqSources.canonicalUrl, `%${q.search}%`),
                ilike(acqSources.title, `%${q.search}%`),
              )
            : undefined,
        ),
      )
      .orderBy(desc(acqSources.questionsFound), desc(acqSources.relevance))
      .limit(q.limit);
    return { sources: rows.map(({ snapshotPath: _s, ...r }) => r) };
  });

  app.get("/api/content/candidates", async (req) => {
    const q = parse(
      z.object({
        state: z.enum(ACQ_CANDIDATE_STATES).default("pending_review"),
        limit: z.coerce.number().int().min(1).max(200).default(30),
        offset: z.coerce.number().int().min(0).default(0),
      }),
      req.query,
    );
    const examId = await examIdOf(db);
    const rows = await db
      .select({
        c: acqQuestions,
        sourceUrl: acqSources.canonicalUrl,
        sourceTitle: acqSources.title,
        publisher: acqSources.publisher,
        sourceType: acqSources.sourceType,
        topicName: topics.name,
      })
      .from(acqQuestions)
      .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
      .leftJoin(topics, eq(topics.id, acqQuestions.topicId))
      .where(and(eq(acqQuestions.examId, examId), eq(acqQuestions.state, q.state)))
      .orderBy(desc(acqQuestions.corroborations), asc(acqQuestions.createdAt))
      .limit(q.limit)
      .offset(q.offset);
    const [total] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(acqQuestions)
      .where(and(eq(acqQuestions.examId, examId), eq(acqQuestions.state, q.state)));
    // The most likely topics for each question, so the reviewer picks from a few instead of all.
    const refs = await examTopics(db, examId);
    const mapper = new TopicMapper(refs.filter((t) => t.subjectId !== "unsorted"));
    const byId = new Map(refs.map((t) => [t.id, t]));
    return {
      total: total?.n ?? 0,
      candidates: rows.map((r) => ({
        ...r.c,
        sourceUrl: r.sourceUrl,
        sourceTitle: r.sourceTitle,
        publisher: r.publisher,
        sourceType: r.sourceType,
        topicName: r.topicName,
        suggestions: mapper
          .rank(`${r.c.stem} ${r.c.options.map((o) => o.text).join(" ")}`, r.c.subjectId, 5)
          .map((s) => {
            const t = byId.get(s.topicId)!;
            return {
              topicId: s.topicId,
              score: s.score,
              name: t.name,
              chapter: t.chapterName,
              subject: t.subjectName,
            };
          }),
      })),
    };
  });

  app.get("/api/content/topics", async () => {
    const rows = await examTopics(db, await examIdOf(db));
    return {
      topics: rows.map((t) => ({
        id: t.id,
        name: t.name,
        chapter: t.chapterName,
        subject: t.subjectName,
        subjectId: t.subjectId,
      })),
    };
  });

  /**
   * Keep every waiting question that already has an answer from its source,
   * each under its best-matching topic (or "Not sorted yet"). They stay
   * marked unverified (nobody checked each one); the source label stays.
   */
  app.post("/api/content/candidates/approve-ready", async () => {
    const examId = await examIdOf(db);
    const ready = await db
      .select({ id: acqQuestions.id })
      .from(acqQuestions)
      .where(
        and(
          eq(acqQuestions.examId, examId),
          eq(acqQuestions.state, "pending_review"),
          sql`${acqQuestions.answerKey} is not null`,
          sql`not (${acqQuestions.parseWarnings} && array[${sql.join(
            NEEDS_CHECK().map((w) => sql`${w}`),
            sql`, `,
          )}]::text[])`,
        ),
      );
    let added = 0;
    for (const r of ready) if (await approveCandidate(db, r.id, { verified: false })) added++;
    return { added };
  });

  /** The triage script: preview, apply, undo, and how accurate the sorter is. */
  app.get("/api/content/triage", async () => {
    const examId = await examIdOf(db);
    const [runs, accuracy] = await Promise.all([triageRuns(db), sorterAccuracy(db, examId)]);
    return { runs, accuracy, sureAt: TRIAGE_SURE };
  });
  app.post("/api/content/triage", async (req) => {
    const b = parse(z.object({ dry: z.boolean().default(true) }), req.body ?? {});
    return runTriage(db, await examIdOf(db), { dry: b.dry });
  });
  /** Answers for questions whose paper printed none: start a batch, see results, undo. */
  app.post("/api/content/answers/fill", async () => {
    const examId = await examIdOf(db);
    void fillAnswers(db, examId, { limit: 60 }).catch(() => null);
    return { started: true };
  });
  app.get("/api/content/answers", async () => {
    const rows = await db
      .select({
        rule: triageLog.rule,
        n: sql<number>`count(*)::int`,
        last: sql<string>`max(${triageLog.at})`,
      })
      .from(triageLog)
      .where(and(sql`${triageLog.rule} like 'answer_%'`, sql`${triageLog.undoneAt} is null`))
      .groupBy(triageLog.rule);
    const c = (r: string) => rows.find((x) => x.rule === r)?.n ?? 0;
    const [lastRun] = await db
      .select({ runId: triageLog.runId })
      .from(triageLog)
      .where(
        sql`${triageLog.rule} in ('answer_ai','answer_bank','answer_claude') and ${triageLog.undoneAt} is null`,
      )
      .orderBy(desc(triageLog.at))
      .limit(1);
    return {
      byAi: c("answer_ai"),
      fromBank: c("answer_bank"),
      byClaude: c("answer_claude"),
      unsure: c("answer_unsure"),
      lastRunId: lastRun?.runId ?? null,
    };
  });
  app.post("/api/content/answers/:runId/undo", async (req) => {
    const { runId } = parse(z.object({ runId: z.uuid() }), req.params);
    return undoAnswers(db, runId);
  });
  app.post("/api/content/triage/:runId/undo", async (req) => {
    const { runId } = parse(z.object({ runId: z.uuid() }), req.params);
    return undoTriage(db, runId);
  });
  app.get("/api/content/triage/:runId", async (req) => {
    const { runId } = parse(z.object({ runId: z.uuid() }), req.params);
    const q = parse(z.object({ rule: z.string().optional() }), req.query);
    const rows = await db
      .select({ l: triageLog, stem: acqQuestions.stem })
      .from(triageLog)
      .innerJoin(acqQuestions, eq(acqQuestions.id, triageLog.candidateId))
      .where(and(eq(triageLog.runId, runId), q.rule ? eq(triageLog.rule, q.rule) : undefined))
      .limit(200);
    return {
      items: rows.map((r) => ({ ...r.l, stem: r.stem.slice(0, 200) })),
    };
  });

  app.post("/api/content/candidates/:id/approve", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const b = parse(
      z.object({
        answerKey: z.string().max(2).optional(),
        topicId: z.string().optional(),
        stem: z.string().min(3).optional(),
        options: z
          .array(z.object({ key: z.string().min(1).max(2), text: z.string().min(1).max(2000) }))
          .min(2)
          .max(6)
          .optional(),
      }),
      req.body,
    );
    try {
      const questionId = await approveCandidate(db, id, { ...b, verified: true });
      return { questionId, needsAnswer: questionId === null };
    } catch (e) {
      throw new HttpError(400, "cannot_approve", (e as Error).message);
    }
  });

  app.post("/api/content/candidates/:id/reject", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    await rejectCandidate(db, id);
    return { ok: true };
  });

  app.get("/api/content/changes", async () => {
    const examId = await examIdOf(db);
    const rows = await db
      .select({ c: acqChanges, url: acqSources.canonicalUrl, title: acqSources.title })
      .from(acqChanges)
      .innerJoin(acqSources, eq(acqSources.id, acqChanges.sourceId))
      .where(eq(acqChanges.examId, examId))
      .orderBy(desc(acqChanges.detectedAt))
      .limit(100);
    return {
      changes: rows.map((r) => {
        const { previousSnapshot: _p, newSnapshot: _n, ...c } = r.c;
        return { ...c, url: r.url, title: r.title };
      }),
    };
  });

  app.post("/api/content/changes/:id/seen", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    await db.update(acqChanges).set({ status: "seen" }).where(eq(acqChanges.id, id));
    return { ok: true };
  });

  app.get("/api/content/events", async (req) => {
    const q = parse(z.object({ failed: z.coerce.boolean().default(false) }), req.query);
    const examId = await examIdOf(db);
    const rows = await db
      .select()
      .from(acqEvents)
      .where(and(eq(acqEvents.examId, examId), q.failed ? eq(acqEvents.ok, false) : undefined))
      .orderBy(desc(acqEvents.at))
      .limit(200);
    return { events: rows };
  });
}
