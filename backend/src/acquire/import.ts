/**
 * Add material a person already has: a file (PDF, HTML or text) or a link.
 * Used by the Content tab's upload box and by `pnpm acquire import`.
 * Uploaded files are labelled "user submitted"; a link keeps the label its
 * site earns (official or third party), so provenance stays honest.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { acqQuestions, acqSources } from "../db/schema";
import { canonicalUrl, sha256 } from "./dedupe";
import { extract } from "./extract";
import { Pipeline, STORAGE_DIR, qualitySweep } from "./pipeline";

export interface ImportResult {
  title: string;
  /** The stored document (for declaring it as an actual past paper). */
  sourceId?: string;
  /** Questions read from the document. */
  found: number;
  /** Of those, how many went straight into practice (answer and topic known). */
  added: number;
  /** Of those, how many were already known from another source. */
  duplicates: number;
  /** How many wait in the review queue. */
  toReview: number;
  /** Plain-language note when nothing could be read. */
  note: string | null;
}

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".html": "text/html",
  ".htm": "text/html",
  ".txt": "text/plain",
};

export const UPLOAD_EXTENSIONS = Object.keys(MIME);

async function counts(db: Db, sourceId: string) {
  const rows = await db
    .select({ state: acqQuestions.state })
    .from(acqQuestions)
    .where(eq(acqQuestions.sourceId, sourceId));
  const by = (s: string) => rows.filter((r) => r.state === s).length;
  return {
    found: rows.length,
    added: by("approved"),
    duplicates: by("duplicate"),
    toReview: by("pending_review") + by("disputed"),
  };
}

function noteFor(found: number, chars: number, warnings: string[]) {
  if (found)
    return "If this is a real past paper, declare its year under Exam intelligence → Your uploaded papers so its questions count as a past paper (labelled as declared by you).";
  if (!chars)
    return (
      warnings[0] ??
      "No text could be read from this file. If it is a scan, check that it is not password-protected."
    );
  return "Text was read, but no numbered multiple-choice questions were recognised in it.";
}

/** Store and parse a file the person uploaded. */
export async function importFile(
  db: Db,
  examId: string,
  file: { body: Buffer; filename: string; title?: string },
): Promise<ImportResult> {
  const ext = extname(file.filename).toLowerCase();
  const mime = MIME[ext];
  if (!mime) throw new Error(`Only ${UPLOAD_EXTENSIONS.join(", ")} files can be added.`);
  const name = basename(file.filename).replace(/[^\w.\- ()]+/g, "_");
  const title = file.title?.trim() || name.replace(/\.[^.]+$/, "");
  const hash = sha256(file.body);
  const dir = join(STORAGE_DIR, "uploads", examId);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${hash.slice(0, 16)}-${name}`);
  writeFileSync(path, file.body);

  const p = new Pipeline(db, { examId, autoApprove: true });
  await p.init();
  await p.startRun("import");
  try {
    const ex = await extract(file.body, mime, name);
    const text = ex.pages.join("\n");
    const url = `file://${hash.slice(0, 16)}/${name}`;
    const [src] = await db
      .insert(acqSources)
      .values({
        examId,
        canonicalUrl: url,
        domain: "local-file",
        publisher: "You",
        sourceType: "user_submitted",
        accessType: "user-submitted",
        title,
        state: "extracted",
        fetchedAt: new Date(),
        contentHash: hash,
        snapshotPath: path,
        mimeType: mime,
        extractionMethod: ex.method,
        pageCount: ex.pages.length,
        textChars: text.length,
        relevance: 100,
        lastError: ex.warnings.length ? ex.warnings.join(" ") : null,
      })
      .onConflictDoUpdate({
        target: [acqSources.examId, acqSources.canonicalUrl],
        set: { fetchedAt: new Date(), title, snapshotPath: path },
      })
      .returning();
    const n = await p.parseSource(src!.id, ex.pages, {
      sourceType: "user_submitted",
      title,
      url,
      year: null,
      session: null,
      ocrAlt: ex.ocrAlt,
      ocrRead: ex.method !== "pdf_text" && ex.method.startsWith("pdf"),
    });
    await qualitySweep(db, examId);
    const c = await counts(db, src!.id);
    await db
      .update(acqSources)
      .set({ questionsFound: c.found, state: c.found ? "parsed" : "extracted" })
      .where(eq(acqSources.id, src!.id));
    await p.finishRun("finished", `Added file "${title}": ${n} new question(s).`);
    return { title, sourceId: src!.id, ...c, note: noteFor(c.found, text.length, ex.warnings) };
  } catch (e) {
    await p.finishRun("failed", (e as Error).message);
    throw e;
  }
}

/** Fetch and parse a link the person pasted, now rather than on the next run. */
export async function importLink(
  db: Db,
  examId: string,
  rawUrl: string,
  title?: string,
): Promise<ImportResult> {
  let url: string;
  try {
    url = canonicalUrl(rawUrl.trim());
  } catch {
    throw new Error("That does not look like a web address.");
  }
  if (!/^https?:/.test(url)) throw new Error("Only http and https links can be added.");
  const p = new Pipeline(db, { examId, autoApprove: true });
  await p.init();
  await p.startRun("import");
  try {
    await p.addSource(url, { title: title?.trim() || undefined, relevance: 100, depth: 0 });
    const [src] = await db
      .select()
      .from(acqSources)
      .where(and(eq(acqSources.examId, examId), eq(acqSources.canonicalUrl, url)));
    if (!src)
      throw new Error(
        "That site is on this exam's blocked list (for example video, shop or login-only sites).",
      );
    await p.processSource(src);
    const [after] = await db.select().from(acqSources).where(eq(acqSources.id, src.id));
    const c = await counts(db, src.id);
    await p.finishRun("finished", `Added link ${url}: ${c.found} question(s).`);
    let note = noteFor(c.found, after?.textChars ?? 0, []);
    if (after?.state === "fetch_failed" || after?.state === "blocked")
      note = `The page could not be opened: ${after.lastError ?? "unknown error"}. If you can open it in your browser, save it as PDF and upload the file instead.`;
    else if (after?.state === "duplicate")
      note = "This is the same file as one already collected, so nothing new was added.";
    else if (!c.found && (after?.textChars ?? 0) > 0)
      note =
        "The page was read and its links were queued for the next run, but no questions were recognised on the page itself. If the questions are in a PDF or behind a quiz, download the PDF and upload it.";
    return { title: after?.title ?? url, ...c, note };
  } catch (e) {
    await p.finishRun("failed", (e as Error).message);
    throw e;
  }
}
