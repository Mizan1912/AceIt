/**
 * Past papers and their answers.
 *
 * - Papers: every past paper you declared (or that is verified), with its year,
 *   session, file, how many questions were read, how many have an answer and how
 *   many are in practice; plus a year/session coverage grid.
 * - Answer key: paste it or upload it (PDF, photo, text such as "1-B 2-C ..."),
 *   see a preview matched by question number, then apply it.
 * - Answer the missing ones: one question at a time, tap A/B/C/D.
 * - AI suggestion: shown as "AI suggested, unverified" and never stored as the
 *   answer; you decide.
 *
 * Every answer records where it came from (printed in the paper, official key,
 * uploaded key, set by you) and when. A question that gains an answer and reads
 * cleanly goes into practice by itself.
 */
import type { FastifyInstance } from "fastify";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { extname, join } from "node:path";
import { loadFile, removeFile, saveFile } from "../lib/files";
import { z } from "zod";
import type { Db } from "../db/client";
import { acqQuestions, acqSources, examPapers, questions, type AnswerOrigin } from "../db/schema";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { chat } from "../lib/ai";
import { allowedProviders, preferencesOf, usageLogger } from "./ai-tutor";
import { extract, ocrImage } from "../acquire/extract";
import { NEEDS_CHECK, readAnswerKey } from "../acquire/parse-questions";
import { approveCandidate, passesGate, Pipeline, STORAGE_DIR } from "../acquire/pipeline";

const ORIGIN_TEXT: Record<AnswerOrigin, string> = {
  printed: "printed in the paper",
  official_key: "official answer key",
  uploaded_key: "answer key you uploaded",
  manual: "set by you",
  ai_agreed: "worked out by two AI services that agreed (not from the paper)",
  bank_match: "same question already answered in your bank",
  claude: "worked out by Claude (AI), not printed in the paper",
};

const num = (s: string | null) => Number((s ?? "").replace(/\D/g, "")) || 0;

/** Candidates (and their bank copy) of one paper, in paper order. */
async function paperQuestions(db: Db, paperId: string) {
  const rows = await db
    .select({
      id: acqQuestions.id,
      number: acqQuestions.questionNumber,
      section: acqQuestions.sectionHeading,
      stem: acqQuestions.stem,
      options: acqQuestions.options,
      answerKey: acqQuestions.answerKey,
      origin: acqQuestions.answerOrigin,
      evidence: acqQuestions.answerEvidence,
      setAt: acqQuestions.answerSetAt,
      state: acqQuestions.state,
      warnings: acqQuestions.parseWarnings,
      figure: acqQuestions.figure,
      questionId: acqQuestions.questionId,
      topicId: acqQuestions.topicId,
      sourceId: acqQuestions.sourceId,
    })
    .from(acqQuestions)
    .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
    .where(
      and(
        sql`${acqSources.attestation}->>'paperId' = ${paperId}`,
        inArray(acqQuestions.state, ["approved", "pending_review", "needs_answer", "disputed"]),
      ),
    );
  const active = new Set(
    rows.some((r) => r.questionId)
      ? (
          await db
            .select({ id: questions.id })
            .from(questions)
            .where(
              and(
                inArray(
                  questions.id,
                  rows.filter((r) => r.questionId).map((r) => r.questionId!),
                ),
                eq(questions.active, true),
              ),
            )
        ).map((r) => r.id)
      : [],
  );
  return rows
    .map((r) => ({
      ...r,
      inPractice: !!r.questionId && active.has(r.questionId),
      originText: r.answerKey
        ? r.origin
          ? ORIGIN_TEXT[r.origin]
          : r.evidence === "answer key in the same document"
            ? ORIGIN_TEXT.printed
            : (r.evidence ?? "source")
        : null,
      textNeedsCheck: r.warnings.some((w) => NEEDS_CHECK().includes(w)),
    }))
    .sort(
      (a, b) => (a.section ?? "").localeCompare(b.section ?? "") || num(a.number) - num(b.number),
    );
}

/**
 * How the past papers changed year to year (EXAM-06): questions per subject in
 * each paper, and the change from the previous paper. Only papers you declared
 * or that were verified count; questions not yet matched to a topic show as
 * "Not matched yet" so the totals stay honest.
 */
export async function patternDiff(db: Db, examId: string) {
  const { papers } = await listPapers(db, examId);
  const subjects = (await db.execute(
    sql`select t.id as topic_id, regexp_replace(s.name, ' [(].*$', '') as subject
         from topics t join chapters c on c.id = t.chapter_id join subjects s on s.id = c.subject_id`,
  )) as unknown as { topic_id: string; subject: string }[];
  const subjectOf = new Map(subjects.map((r) => [r.topic_id, r.subject]));
  const rows: {
    id: string;
    year: number;
    session: string | null;
    total: number;
    bySubject: Record<string, number>;
  }[] = [];
  const ordered = [...papers].sort(
    (a, b) => a.year - b.year || (a.session ?? "").localeCompare(b.session ?? ""),
  );
  for (const p of ordered) {
    const qs = await paperQuestions(db, p.id);
    const bySubject: Record<string, number> = {};
    for (const q of qs) {
      const s = (q.topicId && subjectOf.get(q.topicId)) || "Not matched yet";
      bySubject[s] = (bySubject[s] ?? 0) + 1;
    }
    rows.push({ id: p.id, year: p.year, session: p.session, total: qs.length, bySubject });
  }
  const names = [...new Set(rows.flatMap((r) => Object.keys(r.bySubject)))].sort((a, b) =>
    a === "Not matched yet" ? 1 : b === "Not matched yet" ? -1 : a.localeCompare(b),
  );
  const changes = rows.slice(1).map((r, i) => {
    const prev = rows[i]!;
    return {
      from: prev.id,
      to: r.id,
      total: r.total - prev.total,
      subjects: names
        .map((n) => ({ subject: n, before: prev.bySubject[n] ?? 0, after: r.bySubject[n] ?? 0 }))
        .filter((x) => x.before !== x.after),
    };
  });
  return { subjects: names, papers: rows, changes };
}

export const FIGURE_DIR = join(STORAGE_DIR, "figures");

/** The file type from its first bytes, so a renamed file cannot pass as an image. */
export function imageExt(b: Buffer): "png" | "jpg" | "webp" | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

export async function listPapers(db: Db, examId: string) {
  const papers = await db.select().from(examPapers).where(eq(examPapers.examId, examId));
  const srcs = await db
    .select({ id: acqSources.id, title: acqSources.title, url: acqSources.canonicalUrl })
    .from(acqSources)
    .where(and(eq(acqSources.examId, examId), isNotNull(acqSources.attestation)));
  const out = [];
  for (const p of papers.filter((x) => x.declaredByUser || x.verificationStatus === "verified")) {
    const qs = await paperQuestions(db, p.id);
    const src = srcs.find((s) => s.id === p.acqSourceId);
    const withAnswer = qs.filter((q) => q.answerKey).length;
    out.push({
      id: p.id,
      year: p.year,
      session: p.session,
      declared: p.declaredByUser,
      verified: p.verificationStatus === "verified",
      file: src?.title ?? null,
      sourceId: src?.id ?? null,
      questions: qs.length,
      printedTotal: p.totalQuestions,
      withAnswer,
      missingAnswer: qs.length - withAnswer,
      inPractice: qs.filter((q) => q.inPractice).length,
      textNeedsCheck: qs.filter((q) => q.textNeedsCheck && !q.inPractice).length,
      keyStatus: !qs.length
        ? "none"
        : withAnswer === qs.length
          ? "complete"
          : withAnswer
            ? "partial"
            : "none",
      declaredAt: p.declaredAt,
    });
  }
  out.sort((a, b) => b.year - a.year || (a.session ?? "").localeCompare(b.session ?? ""));
  const now = new Date().getFullYear();
  const first = Math.min(now - 6, ...out.map((p) => p.year));
  const years = [];
  for (let y = now; y >= first; y--) {
    const here = out.filter((p) => p.year === y);
    years.push({
      year: y,
      papers: here.map((p) => ({ id: p.id, session: p.session, questions: p.questions })),
    });
  }
  return { papers: out, coverage: years };
}

export async function setAnswer(
  db: Db,
  acqId: string,
  key: string,
  origin: AnswerOrigin,
  note: string | null,
  textOk: boolean,
) {
  const [q] = await db.select().from(acqQuestions).where(eq(acqQuestions.id, acqId));
  if (!q) throw notFound("Question");
  if (!q.options.some((o) => o.key === key))
    throw new HttpError(400, "bad_answer", `Answer ${key} is not one of this question's options.`);
  // Text warnings stay unless you looked at the question and said it reads right.
  const warnings = textOk ? [] : q.parseWarnings.filter((w) => !/no answer/i.test(w));
  await db
    .update(acqQuestions)
    .set({
      answerKey: key,
      answerOrigin: origin,
      answerSetAt: new Date(),
      answerEvidence: note ? `${ORIGIN_TEXT[origin]}: ${note}` : ORIGIN_TEXT[origin],
      parseWarnings: warnings,
    })
    .where(eq(acqQuestions.id, acqId));
  if (q.questionId) {
    await db.update(questions).set({ answerKey: key }).where(eq(questions.id, q.questionId));
  }
  const usable = q.options.filter((o) => o.text.trim()).length >= 2;
  const clean = passesGate({ answerKey: key, options: q.options, warnings });
  if (q.state !== "approved" && (clean || (textOk && usable))) {
    await approveCandidate(db, acqId, { answerKey: key, verified: false });
    if (q.questionId)
      await db.update(questions).set({ active: true }).where(eq(questions.id, q.questionId));
    return { inPractice: true };
  }
  if (q.state === "approved" && q.questionId && (clean || textOk)) {
    await db.update(questions).set({ active: true }).where(eq(questions.id, q.questionId));
    return { inPractice: true };
  }
  return { inPractice: q.state === "approved" };
}

const KEY_FILE_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/** Read an answer key from text and match it to the paper's questions by number (and section). */
export async function previewKey(db: Db, examId: string, paperId: string, text: string) {
  const p = new Pipeline(db, { examId });
  await p.init();
  const lines = text
    .split(/\r?\n/)
    .map((t) => ({ text: t.trim(), page: 1 }))
    .filter((l) => l.text);
  const { key } = readAnswerKey(lines, p.sectionOf, true);
  const qs = await paperQuestions(db, paperId);
  const hasSections = [...key.keys()].some((k) => !k.startsWith("#"));
  const rows = [];
  for (const q of qs) {
    const n = num(q.number);
    const proposed =
      key.get(`${q.section ?? ""}#${n}`) ?? (hasSections ? undefined : key.get(`#${n}`)) ?? null;
    if (!proposed) continue;
    const valid = q.options.some((o) => o.key === proposed);
    rows.push({
      acqId: q.id,
      number: q.number,
      section: q.section,
      stem: q.stem.slice(0, 120),
      current: q.answerKey,
      proposed,
      valid,
      conflict: !!q.answerKey && q.answerKey !== proposed,
    });
  }
  return {
    entriesRead: key.size,
    matched: rows.length,
    unmatched: Math.max(0, key.size - rows.length),
    rows,
  };
}

export function answerRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/pyq/papers", async () => {
    const p = await requireProfile(db);
    return listPapers(db, p.examId);
  });

  app.get("/api/pyq/pattern-diff", async () => {
    const p = await requireProfile(db);
    return patternDiff(db, p.examId);
  });

  app.get("/api/pyq/papers/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const { papers } = await listPapers(db, p.examId);
    const paper = papers.find((x) => x.id === id);
    if (!paper) throw notFound("Paper");
    return { paper, questions: await paperQuestions(db, id) };
  });

  /** Preview a pasted answer key. */
  app.post("/api/pyq/papers/:id/key/preview", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const b = parse(z.object({ text: z.string().min(2).max(200_000) }).strict(), req.body);
    return previewKey(db, p.examId, id, b.text);
  });

  /** Preview an uploaded answer-key file (PDF, photo or text); bytes in the body, name in the query. */
  app.post("/api/pyq/papers/:id/key/file", { bodyLimit: 30 * 1024 * 1024 }, async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(z.object({ id: z.string().min(1) }), req.params);
    const q = parse(z.object({ filename: z.string().min(1).max(255) }), req.query);
    const body = req.body;
    if (!Buffer.isBuffer(body) || !body.length)
      throw new HttpError(400, "empty", "The file is empty.");
    const mime = KEY_FILE_TYPES[extname(q.filename).toLowerCase()];
    if (!mime)
      throw new HttpError(400, "file_type", "Use a PDF, a photo (PNG, JPG, WEBP) or a text file.");
    const text = mime.startsWith("image/")
      ? await ocrImage(body)
      : (await extract(body, mime, q.filename)).pages.join("\n");
    return { ...(await previewKey(db, p.examId, id, text)), textRead: text.slice(0, 4000) };
  });

  /** Apply answers from a previewed key. */
  app.post("/api/pyq/papers/:id/key/apply", async (req) => {
    await requireProfile(db);
    const b = parse(
      z
        .object({
          origin: z.enum(["official_key", "uploaded_key"]),
          note: z.string().max(300).optional(),
          entries: z
            .array(z.object({ acqId: z.uuid(), key: z.string().min(1).max(2) }))
            .min(1)
            .max(400),
        })
        .strict(),
      req.body,
    );
    let applied = 0;
    let toPractice = 0;
    let verified = 0;
    for (const e of b.entries) {
      try {
        const r = await setAnswer(db, e.acqId, e.key, b.origin, b.note ?? null, false);
        applied++;
        if (r.inPractice) toPractice++;
        // An official key settles the answer: the practice question counts as verified.
        if (b.origin === "official_key") {
          const [row] = await db
            .select({ qid: acqQuestions.questionId })
            .from(acqQuestions)
            .where(eq(acqQuestions.id, e.acqId));
          if (row?.qid) {
            await db
              .update(questions)
              .set({ verificationStatus: "verified" })
              .where(eq(questions.id, row.qid));
            verified++;
          }
        }
      } catch {
        /* an entry that does not fit its question is skipped */
      }
    }
    return { applied, inPractice: toPractice, verified };
  });

  /** Set one answer yourself (quick mode). textOk: you read the question and it is right. */
  /** Attach a figure (a crop or photo of the diagram) to a past-paper question (QST-05). */
  app.post("/api/pyq/questions/:acqId/figure", { bodyLimit: 4 * 1024 * 1024 }, async (req) => {
    await requireProfile(db);
    const { acqId } = parse(z.object({ acqId: z.uuid() }), req.params);
    const body = req.body as Buffer;
    const ext = imageExt(body);
    if (!ext)
      throw new HttpError(400, "not_image", "Send a PNG, JPEG or WebP picture of the figure.");
    const [q] = await db.select().from(acqQuestions).where(eq(acqQuestions.id, acqId));
    if (!q) throw notFound("Question");
    if (q.figure) await removeFile(db, join(FIGURE_DIR, q.figure));
    const name = `${acqId}-${Date.now().toString(36)}.${ext}`;
    await saveFile(db, join(FIGURE_DIR, name), body);
    // The figure was the missing part, so its "depends on a figure" warning goes.
    const warnings = q.parseWarnings.filter((w) => !/figure/i.test(w));
    await db
      .update(acqQuestions)
      .set({ figure: name, parseWarnings: warnings })
      .where(eq(acqQuestions.id, acqId));
    if (q.questionId)
      await db.update(questions).set({ figure: name }).where(eq(questions.id, q.questionId));
    return { figure: name, figureUrl: `/api/figures/${name}` };
  });

  app.delete("/api/pyq/questions/:acqId/figure", async (req) => {
    await requireProfile(db);
    const { acqId } = parse(z.object({ acqId: z.uuid() }), req.params);
    const [q] = await db.select().from(acqQuestions).where(eq(acqQuestions.id, acqId));
    if (!q) throw notFound("Question");
    if (q.figure) await removeFile(db, join(FIGURE_DIR, q.figure));
    await db.update(acqQuestions).set({ figure: null }).where(eq(acqQuestions.id, acqId));
    if (q.questionId)
      await db.update(questions).set({ figure: null }).where(eq(questions.id, q.questionId));
    return { ok: true };
  });

  app.get("/api/figures/:name", async (req, reply) => {
    const { name } = parse(
      z.object({ name: z.string().regex(/^[\w-]+\.(png|jpg|webp)$/) }),
      req.params,
    );
    const body = await loadFile(db, join(FIGURE_DIR, name));
    if (!body) throw notFound("Figure");
    const ext = name.split(".").pop()!;
    return reply
      .header("content-type", ext === "jpg" ? "image/jpeg" : `image/${ext}`)
      .header("cache-control", "private, max-age=86400")
      .send(body);
  });

  app.post("/api/pyq/questions/:acqId/answer", async (req) => {
    await requireProfile(db);
    const { acqId } = parse(z.object({ acqId: z.uuid() }), req.params);
    const b = parse(
      z.object({ key: z.string().min(1).max(2), textOk: z.boolean().default(false) }).strict(),
      req.body,
    );
    return setAnswer(db, acqId, b.key, "manual", null, b.textOk);
  });

  /** Ask the AI which option is right. Shown to you only; never stored as the answer. */
  app.post("/api/pyq/questions/:acqId/ai-suggest", async (req) => {
    await requireProfile(db);
    const { acqId } = parse(z.object({ acqId: z.uuid() }), req.params);
    const [q] = await db.select().from(acqQuestions).where(eq(acqQuestions.id, acqId));
    if (!q) throw notFound("Question");
    const r = await chat(
      [
        {
          role: "system",
          content:
            'You answer one multiple-choice question from an Indian entrance exam. Reply with JSON only: {"key":"A|B|C|D","why":"one or two short sentences"}. If the question text is garbled or you are unsure, use "key":null and say why.',
        },
        {
          role: "user",
          content: `${q.stem}\n${q.options.map((o) => `${o.key}. ${o.text}`).join("\n")}`,
        },
      ],
      {
        tier: "large",
        maxTokens: 300,
        cache: true,
        allowed: allowedProviders(await preferencesOf(db)),
        log: usageLogger(db, "answer_suggestion"),
      },
    );
    const m = r.text.match(/\{[\s\S]*\}/);
    let out: { key: string | null; why: string } = {
      key: null,
      why: "The AI reply could not be read.",
    };
    try {
      const j = JSON.parse(m?.[0] ?? "{}") as { key?: string | null; why?: string };
      const key = j.key && q.options.some((o) => o.key === j.key) ? j.key : null;
      out = { key, why: (j.why ?? "").slice(0, 400) };
    } catch {
      /* keep the fallback */
    }
    return { ...out, label: "AI suggested, unverified", provider: r.provider, model: r.model };
  });
}
