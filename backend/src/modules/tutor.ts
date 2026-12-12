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
import { extract } from "../acquire/extract";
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
        createdAt: studyDocs.createdAt,
      })
      .from(studyDocs)
      .orderBy(desc(studyDocs.createdAt));
    return {
      docs: rows.map((d) => ({
        id: d.id,
        title: d.title,
        pageCount: d.pages.length,
        createdAt: d.createdAt.toISOString(),
      })),
    };
  });

  /** Body: the PDF itself (content-type application/pdf); ?title= names it. */
  app.post("/api/docs", { bodyLimit: 40 * 1024 * 1024 }, async (req) => {
    const { title } = parse(z.object({ title: z.string().trim().min(1).max(200) }), req.query);
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length < 100)
      throw new HttpError(400, "no_pdf", "Send a PDF file.");
    const page = await extract(body, "application/pdf", `${title}.pdf`);
    const text = page.pages.join("").trim();
    if (text.length < 50)
      throw new HttpError(
        400,
        "no_text",
        "No readable text found in this PDF (a scan with no text layer?).",
      );
    const [row] = await db
      .insert(studyDocs)
      .values({ title, pages: page.pages, warnings: page.warnings })
      .returning({ id: studyDocs.id });
    return { id: row!.id, title, pageCount: page.pages.length, warnings: page.warnings };
  });

  app.delete("/api/docs/:id", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    await db.delete(studyDocs).where(eq(studyDocs.id, id));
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
