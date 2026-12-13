/**
 * Study help: AI explanations of a question, and "Ask my PDF":
 * add a PDF, search it, and (when AI is on) get an answer drawn only from the
 * matching pages, with page numbers. Search works without AI.
 */
import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { questions, studyDocs } from "../db/schema";
import { extract, ocrImage } from "../acquire/extract";
import { STORAGE_DIR } from "../acquire/pipeline";
import { createHash } from "node:crypto";
import { filesInDb, removeFile, saveFile } from "../lib/files";
import { heavyOnWorker, queueJob } from "../lib/heavy";
import { basename, extname, join } from "node:path";

export const LIBRARY_DIR = join(STORAGE_DIR, "library");
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const KIND_OF: Record<string, string> = {
  "application/pdf": "PDF",
  [DOCX]: "Word",
  "text/plain": "Text",
  "image/png": "Photo",
  "image/jpeg": "Photo",
  "image/webp": "Photo",
};
const EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": DOCX,
  ".txt": "text/plain",
  ".md": "text/plain",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};
function mimeOf(filename: string, body: Buffer): string | null {
  if (body.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  return EXT[extname(filename).toLowerCase()] ?? null;
}
/** Text without pages, cut into parts of about 3,000 characters at paragraph ends. */
export function splitLong(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const para of text.split(/\n{2,}/)) {
    if (cur && cur.length + para.length > 3000) {
      out.push(cur.trim());
      cur = "";
    }
    cur += `${para}\n\n`;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.length ? out : [""];
}
import { aiConfig, chat } from "../lib/ai";
import { HttpError, notFound, parse } from "../lib/http";
import { allowedProviders, pendingNotices, preferencesOf, usageLogger } from "./ai-tutor";

const STOP = new Set(
  "the a an and or of to in on for with is are was were be by as at from that this which what how why when who does do did can it its into than then there their about between".split(
    " ",
  ),
);
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !STOP.has(w));

export interface Passage {
  page: number;
  text: string;
  score: number;
}

/** Split pages into passages of about 900 characters, on sentence or line ends. */
export function passages(pages: string[]): { page: number; text: string }[] {
  const out: { page: number; text: string }[] = [];
  pages.forEach((p, i) => {
    const parts = p.replace(/\s+\n/g, "\n").split(/(?<=[.?!])\s+|\n{2,}/);
    let cur = "";
    for (const part of parts) {
      if (cur && cur.length + part.length > 900) {
        out.push({ page: i + 1, text: cur.trim() });
        cur = "";
      }
      cur += `${part} `;
    }
    if (cur.trim().length > 20) out.push({ page: i + 1, text: cur.trim() });
  });
  return out;
}

/** BM25 over passages: the passages that best match the question's words. */
export function search(pages: string[], query: string, k = 5): Passage[] {
  const q = [...new Set(words(query))];
  if (!q.length) return [];
  const docs = passages(pages).map((p) => ({ ...p, w: words(p.text) }));
  const avg = docs.reduce((n, d) => n + d.w.length, 0) / Math.max(1, docs.length);
  const df = new Map(q.map((t) => [t, docs.filter((d) => d.w.includes(t)).length]));
  return docs
    .map((d) => {
      let score = 0;
      for (const t of q) {
        const tf = d.w.filter((w) => w === t).length;
        if (!tf) continue;
        const idf = Math.log(1 + (docs.length - df.get(t)! + 0.5) / (df.get(t)! + 0.5));
        score += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * d.w.length) / avg));
      }
      return { page: d.page, text: d.text, score: Math.round(score * 100) / 100 };
    })
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

const TUTOR_RULES =
  "You are a patient tutor for an Indian competitive-exam student. Explain clearly in plain English, " +
  "step by step, in under 200 words. Use the answer key given; if you think the key is wrong, say so plainly " +
  "instead of pretending. Do not invent facts about the exam itself.";

export function tutorRoutes(app: FastifyInstance, db: Db) {
  app.addContentTypeParser(
    "application/pdf",
    { parseAs: "buffer", bodyLimit: 40 * 1024 * 1024 },
    (_r, body, done) => done(null, body),
  );

  app.get("/api/ai/status", async () => {
    const c = aiConfig();
    const p = await preferencesOf(db);
    const pending = pendingNotices(p);
    const consent = {
      docsConsent: !!p.aiDocsConsentAt,
      noticeSeen: pending.length === 0,
      pendingNotices: pending,
      allowed: allowedProviders(p),
      language: p.aiLanguage ?? "en",
    };
    return c
      ? { enabled: true, provider: c.label, model: c.model, ...consent }
      : { enabled: false, ...consent };
  });

  app.post("/api/ai/explain", async (req) => {
    const b = parse(
      z.object({ questionId: z.string().min(1), chosen: z.string().max(5).nullish() }),
      req.body,
    );
    const [q] = await db.select().from(questions).where(eq(questions.id, b.questionId));
    if (!q) throw notFound("Question");
    const opts = q.options.map((o) => `${o.key}. ${o.text}`).join("\n");
    const r = await chat(
      [
        { role: "system", content: TUTOR_RULES },
        {
          role: "user",
          content:
            `Question:\n${q.stem}\n\nOptions:\n${opts}\n\nAnswer key: ${q.answerKey}\n` +
            (b.chosen ? `The student chose: ${b.chosen}\n` : "") +
            (q.explanation ? `Explanation on file: ${q.explanation}\n` : "") +
            "\nExplain why the key is right" +
            (b.chosen && b.chosen !== q.answerKey ? " and why the student's choice is wrong" : "") +
            ", then give one tip to remember it.",
        },
      ],
      {
        tier: "small",
        allowed: allowedProviders(await preferencesOf(db)),
        log: usageLogger(db, "explain"),
      },
    );
    return { ...r, label: "AI" as const };
  });

  // ---- Ask my PDF ----
  app.get("/api/docs", async () => {
    const rows = await db
      .select({
        id: studyDocs.id,
        title: studyDocs.title,
        pages: studyDocs.pages,
        filename: studyDocs.filename,
        mimeType: studyDocs.mimeType,
        sizeBytes: studyDocs.sizeBytes,
        tags: studyDocs.tags,
        topicIds: studyDocs.topicIds,
        createdAt: studyDocs.createdAt,
      })
      .from(studyDocs)
      .orderBy(desc(studyDocs.createdAt));
    return {
      docs: rows.map((d) => ({
        id: d.id,
        title: d.title,
        pageCount: d.pages.length,
        chunks: passages(d.pages).length,
        filename: d.filename,
        type: d.mimeType ? (KIND_OF[d.mimeType] ?? d.mimeType) : "PDF",
        sizeBytes: d.sizeBytes,
        tags: d.tags,
        topicIds: d.topicIds,
        createdAt: d.createdAt.toISOString(),
      })),
      storedIn: filesInDb() ? undefined : LIBRARY_DIR,
    };
  });

  /**
   * Add a study file (LIB-01): PDF, photo (read with OCR on this computer), Word
   * (.docx) or text. Raw bytes in the body; ?title= and ?filename= in the query.
   * The original file is kept under storage/library, its text separately (LIB-07).
   */
  app.post("/api/docs", { bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    const q = parse(
      z.object({
        title: z.string().trim().min(1).max(200),
        filename: z.string().trim().max(255).optional(),
      }),
      req.query,
    );
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length < 20)
      throw new HttpError(400, "empty", "The file is empty.");
    const filename = q.filename || `${q.title}.pdf`;
    const mime = mimeOf(filename, body);
    if (!mime)
      throw new HttpError(
        400,
        "file_type",
        "Add a PDF, a photo (JPG, PNG, WEBP), a Word file (.docx) or a text file.",
      );
    // On a small cloud server, PDFs and photos are read by the cloud worker
    // (reading a scan needs about 700 MB of memory; the free server has 512 MB).
    if (heavyOnWorker() && (mime === "application/pdf" || mime.startsWith("image/"))) {
      const hash = createHash("sha256").update(body).digest("hex");
      const safe = basename(filename).replace(/[^\w.\- ()]+/g, "_");
      const path = join(LIBRARY_DIR, "incoming", `${hash.slice(0, 16)}-${safe}`);
      await saveFile(db, path, body);
      await queueJob(db, "library-doc", null, { path, title: q.title, filename });
      return { id: null, title: q.title, pageCount: 0, warnings: [], queued: true };
    }
    return addStudyDoc(db, { title: q.title, filename, body });
  });

  /** Tags and syllabus topics on a document (LIB-04). */
  app.patch("/api/docs/:id", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const b = parse(
      z
        .object({
          title: z.string().trim().min(1).max(200).optional(),
          tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
          topicIds: z.array(z.string().min(1).max(80)).max(20).optional(),
        })
        .strict(),
      req.body,
    );
    const [r] = await db
      .update(studyDocs)
      .set(b)
      .where(eq(studyDocs.id, id))
      .returning({ id: studyDocs.id });
    if (!r) throw notFound("Document");
    return { ok: true };
  });

  app.delete("/api/docs/:id", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const [d] = await db
      .delete(studyDocs)
      .where(eq(studyDocs.id, id))
      .returning({ path: studyDocs.storagePath });
    if (d?.path) await removeFile(db, d.path);
    return { ok: true };
  });

  app.post("/api/docs/:id/ask", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const { question } = parse(z.object({ question: z.string().trim().min(2).max(500) }), req.body);
    const [doc] = await db.select().from(studyDocs).where(eq(studyDocs.id, id));
    if (!doc) throw notFound("Document");
    const found = search(doc.pages, question, 5);
    if (!aiConfig() || !found.length) return { passages: found, answer: null };
    // PRD LIB-11: page text goes to a cloud AI only after the learner agreed.
    const prefs = await preferencesOf(db);
    if (!prefs.aiDocsConsentAt) return { passages: found, answer: null, needsConsent: true };
    const context = found.map((p) => `[page ${p.page}]\n${p.text}`).join("\n\n");
    try {
      const r = await chat(
        [
          {
            role: "system",
            content:
              "Answer the student's question using ONLY the passages given. Cite pages like (p. 4). " +
              'If the passages do not contain the answer, say exactly: "The PDF does not say." Keep it under 150 words.',
          },
          {
            role: "user",
            content: `Passages from "${doc.title}":\n\n${context}\n\nQuestion: ${question}`,
          },
        ],
        {
          maxTokens: 400,
          tier: "large",
          allowed: allowedProviders(prefs),
          log: usageLogger(db, "docs"),
        },
      );
      return { passages: found, answer: { ...r, label: "AI" as const } };
    } catch (e) {
      // The passages still answer most questions; say why the AI part is missing.
      return { passages: found, answer: null, aiError: (e as Error).message };
    }
  });
}

/**
 * Read a study file and add it to your library (LIB-01). Runs in the API on a PC,
 * and in the cloud worker for PDFs and photos when the server is small.
 */
export async function addStudyDoc(db: Db, d: { title: string; filename?: string; body: Buffer }) {
  const filename = d.filename || `${d.title}.pdf`;
  const mime = mimeOf(filename, d.body);
  if (!mime)
    throw new HttpError(
      400,
      "file_type",
      "Add a PDF, a photo (JPG, PNG, WEBP), a Word file (.docx) or a text file.",
    );
  let pages: string[];
  let warnings: string[] = [];
  if (mime.startsWith("image/")) {
    pages = [await ocrImage(d.body)];
    warnings = ["Read from a photo with OCR: some characters may be misread."];
  } else if (mime === DOCX) {
    const mammoth = await import("mammoth");
    const r = await mammoth.extractRawText({ buffer: d.body });
    // Word files have no pages: split into parts of about 3,000 characters for references.
    pages = splitLong(r.value);
  } else if (mime === "text/plain") {
    pages = splitLong(d.body.toString("utf8"));
  } else {
    const ex = await extract(d.body, "application/pdf", filename);
    pages = ex.pages;
    warnings = ex.warnings;
  }
  const text = pages.join("").trim();
  if (text.length < 20) throw new HttpError(400, "no_text", "No readable text found in this file.");
  const hash = createHash("sha256").update(d.body).digest("hex");
  const safe = basename(filename).replace(/[^\w.\- ()]+/g, "_");
  const storagePath = join(LIBRARY_DIR, `${hash.slice(0, 16)}-${safe}`);
  await saveFile(db, storagePath, d.body);
  const [row] = await db
    .insert(studyDocs)
    .values({
      title: d.title,
      pages,
      warnings,
      filename: safe,
      mimeType: mime,
      sizeBytes: d.body.length,
      sha256: hash,
      storagePath,
    })
    .returning({ id: studyDocs.id });
  return { id: row!.id, title: d.title, pageCount: pages.length, warnings };
}
