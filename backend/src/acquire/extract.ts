/**
 * Extraction (PRD v1.1 U2 extract): HTML to text and links, PDF to text per
 * page, and OCR for scanned pages. All local, no AI.
 */
import * as cheerio from "cheerio";

export interface ExtractedLink {
  text: string;
  url: string;
}

export interface Extracted {
  method: "html" | "pdf_text" | "pdf_ocr" | "pdf_mixed" | "plain";
  title: string;
  /** One entry per page for PDFs; a single entry for HTML. */
  pages: string[];
  links: ExtractedLink[];
  warnings: string[];
}

export const isPdf = (contentType: string, body: Buffer, url = "") =>
  contentType.includes("pdf") ||
  body.subarray(0, 5).toString("latin1") === "%PDF-" ||
  /\.pdf($|\?)/i.test(url);

export function extractHtml(html: string, baseUrl: string): Extracted {
  const $ = cheerio.load(html);
  const links: ExtractedLink[] = [];
  const seen = new Set<string>();
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href")!.trim();
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) return;
    let abs: string;
    try {
      abs = new URL(href, baseUrl).href.replace(/#.*$/, "");
    } catch {
      return;
    }
    if (!/^https?:/i.test(abs) || seen.has(abs)) return;
    seen.add(abs);
    const text = ($(a).text() || $(a).attr("title") || "").replace(/\s+/g, " ").trim();
    links.push({ text, url: abs });
  });
  const title = ($("title").first().text() || $("h1").first().text() || "")
    .replace(/\s+/g, " ")
    .trim();
  $("script, style, noscript, svg, iframe, header nav, footer").remove();
  // Keep line structure: block elements become new lines.
  $("br").replaceWith("\n");
  $("p, div, li, tr, h1, h2, h3, h4, h5, h6, section, article, table").each((_, el) => {
    $(el).append("\n");
  });
  const root = $("article").first().length
    ? $("article").first()
    : $("main").first().length
      ? $("main").first()
      : $("body");
  const text = root
    .text()
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return { method: "html", title, pages: [text], links, warnings: [] };
}

/** Minimum characters per page before we treat a PDF page as scanned and OCR it. */
const SCANNED_PAGE_CHARS = 40;

export interface PdfOptions {
  ocr?: boolean;
  maxPages?: number;
  /** Override for tests. */
  ocrPage?: (pdfPage: unknown, pageNo: number) => Promise<string>;
}

export async function extractPdf(data: Buffer, opts: PdfOptions = {}): Promise<Extracted> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(data),
    useSystemFonts: true,
    verbosity: 0,
  }).promise;
  const warnings: string[] = [];
  const pages: string[] = [];
  const n = Math.min(doc.numPages, opts.maxPages ?? 200);
  if (doc.numPages > n) warnings.push(`Only the first ${n} of ${doc.numPages} pages were read.`);
  let ocrPages = 0;
  let title = "";
  try {
    const meta = await doc.getMetadata();
    title = String((meta.info as Record<string, unknown>)?.Title ?? "").trim();
  } catch {
    /* no metadata */
  }
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    // Rebuild lines from positioned text items.
    const items = content.items as { str: string; transform: number[]; hasEOL?: boolean }[];
    let text = "";
    let lastY: number | null = null;
    for (const it of items) {
      const y = it.transform[5]!;
      if (lastY !== null && Math.abs(y - lastY) > 2) text += "\n";
      else if (text && !text.endsWith(" ") && !text.endsWith("\n") && it.str) text += " ";
      text += it.str;
      if (it.hasEOL) text += "\n";
      lastY = y;
    }
    text = text
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n")
      .trim();
    if (text.replace(/\s/g, "").length < SCANNED_PAGE_CHARS && opts.ocr !== false) {
      const ocr = opts.ocrPage ?? ocrPdfPage;
      try {
        const o = await ocr(page, i);
        if (o.trim()) {
          text = o.trim();
          ocrPages++;
        }
      } catch (e) {
        warnings.push(`OCR failed on page ${i}: ${(e as Error).message}`);
      }
    }
    pages.push(text);
    page.cleanup();
  }
  await doc.cleanup();
  await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
  const method = ocrPages === 0 ? "pdf_text" : ocrPages === pages.length ? "pdf_ocr" : "pdf_mixed";
  if (ocrPages)
    warnings.push(`${ocrPages} page(s) were read with OCR; check them for recognition errors.`);
  return { method, title, pages, links: [], warnings };
}

let ocrWorker: Promise<import("tesseract.js").Worker> | null = null;

async function getOcrWorker() {
  if (!ocrWorker) {
    // Language data ships with the app (@tesseract.js-data/eng), so OCR works offline.
    const { createRequire } = await import("node:module");
    const { dirname, join } = await import("node:path");
    const require = createRequire(import.meta.url);
    let langPath: string | undefined;
    try {
      langPath = join(
        dirname(require.resolve("@tesseract.js-data/eng/package.json")),
        "4.0.0_best_int",
      );
    } catch {
      langPath = undefined; // Falls back to tesseract.js downloading it.
    }
    ocrWorker = import("tesseract.js").then((t) =>
      t.createWorker("eng", 1, langPath ? { langPath, gzip: true, cacheMethod: "none" } : {}),
    );
  }
  return ocrWorker;
}

export async function closeOcr() {
  if (ocrWorker) {
    const w = await ocrWorker;
    await w.terminate();
    ocrWorker = null;
  }
}

/** Render one PDF page to an image and run Tesseract on it. */
async function ocrPdfPage(pdfPage: unknown): Promise<string> {
  const page = pdfPage as {
    getViewport: (o: { scale: number }) => { width: number; height: number };
    render: (o: unknown) => { promise: Promise<void> };
  };
  const { createCanvas } = await import("@napi-rs/canvas");
  const viewport = page.getViewport({ scale: 2 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d");
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  const png = canvas.toBuffer("image/png");
  const worker = await getOcrWorker();
  const { data } = await worker.recognize(png);
  return data.text;
}

export async function extract(
  body: Buffer,
  contentType: string,
  url: string,
  opts: PdfOptions = {},
): Promise<Extracted> {
  if (isPdf(contentType, body, url)) return extractPdf(body, opts);
  if (contentType.includes("html") || /^\s*</.test(body.subarray(0, 200).toString("utf8"))) {
    return extractHtml(body.toString("utf8"), url);
  }
  if (contentType.startsWith("text/")) {
    return { method: "plain", title: "", pages: [body.toString("utf8")], links: [], warnings: [] };
  }
  return {
    method: "plain",
    title: "",
    pages: [],
    links: [],
    warnings: [`Unsupported content type "${contentType}"; kept as a link only.`],
  };
}
