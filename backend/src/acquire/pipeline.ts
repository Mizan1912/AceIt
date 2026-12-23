/**
 * The acquisition pipeline (PRD v1.1 U2):
 *   discover -> fetch -> extract/OCR -> classify -> parse -> topic-map ->
 *   de-duplicate/corroborate -> label -> store -> (review) -> question bank
 *
 * Every step is logged to acq_events so failures are visible (U9). Raw
 * snapshots are kept on disk under storage/acquired/<exam>/ for re-parsing.
 */
import { loadFile, saveFile, STORAGE_DIR } from "../lib/files";
import { join } from "node:path";
import { and, asc, desc, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import type { AcqSourceState, ProvenanceClass } from "@studyos/shared";
import type { Db } from "../db/client";
import {
  acqEvents,
  acqQuestions,
  acqRuns,
  acqSources,
  answers,
  attemptQuestions,
  questionProvenance,
  questions,
  questionTopicMappings,
} from "../db/schema";
import { loadTaxonomy } from "../modules/classify";
import {
  contentKindFor,
  offTarget,
  provenanceFor,
  relevance,
  sessionFrom,
  sourceTypeFor,
  yearFrom,
} from "./classify";
import {
  canonicalUrl,
  fingerprint,
  jaccard,
  NEAR_DUPLICATE,
  publicFileBehindGate,
  sha256,
  shingles,
} from "./dedupe";
import { closeOcr, extract, type Extracted } from "./extract";
import { PoliteFetcher, renderWithBrowser, type FetchOutcome } from "./http";
import {
  NEEDS_CHECK,
  applySubjectCodes,
  type ParsedQuestion,
  qualityIssues,
  flagOcrNoise,
  parseQuestions,
  useOcrStems,
  sectionMatcherFor,
} from "./parse-questions";
import {
  expandQueries,
  hostOf,
  isBlocked,
  isOfficial,
  loadProfile,
  publisherFor,
  type AcquisitionProfile,
} from "./profile";
import { ensureUnsortedTopic, examTopics } from "./exam-topics";
import { search, searchProviders } from "./search";
import { TopicMapper, type TopicRef } from "./topics";

export { STORAGE_DIR } from "../lib/files";

/** Below this topic-match score a question waits for review instead of joining the bank. */
export const AUTO_APPROVE_MIN_TOPIC_SCORE = 30;

/**
 * The quality gate a question must pass to enter practice without a person:
 * an answer read cleanly from the source, at least four non-empty options, and
 * none of the warnings that need a source check (lost maths, a missing
 * underline or blank, cut-off text, page junk, OCR noise).
 */
export function passesGate(q: {
  answerKey: string | null;
  options: { text: string }[];
  warnings: string[];
}): boolean {
  return (
    !!q.answerKey &&
    q.options.length >= 4 &&
    q.options.every((o) => o.text.trim().length > 0) &&
    !q.warnings.some((w) => NEEDS_CHECK().includes(w))
  );
}

/** Document kinds that are never question papers. */
const NOT_PAPERS = new Set(["notification", "prospectus", "syllabus"]);

export interface RunOptions {
  examId: string;
  /** Pages to fetch in this run. */
  maxFetches?: number;
  /** Search queries to send in this run (0 disables search). */
  maxQueries?: number;
  /** Put questions that have a source answer and a topic straight into the bank (labelled, unverified). */
  autoApprove?: boolean;
  /** Searches to run first, e.g. for syllabus topics with no questions (PRD V1.2-7 coverage gaps). */
  extraQueries?: string[];
  log?: (msg: string) => void;
  fetcher?: PoliteFetcher;
  /** Use this profile instead of the exam's acquisition.yaml (tests). */
  profile?: AcquisitionProfile;
}

export interface RunStats {
  queries: number;
  discovered: number;
  fetched: number;
  failed: number;
  blocked: number;
  questionsFound: number;
  duplicates: number;
  autoApproved: number;
  [k: string]: number;
}

const SUBJECT_ALIASES: Record<string, string[]> = {
  mathematics: ["Maths", "Math", "Mathematics"],
  "general-aptitude": ["Aptitude", "General Aptitude", "Reasoning", "Logical Reasoning"],
  "general-knowledge": ["GK", "General Knowledge", "General Awareness"],
  english: ["English", "English Language"],
};

/** Subjects to match a question in: its paper section, else its printed code (plus a word-based guess when the code was only inferred from neighbours), else the document's subject. */
function subjectsFor(
  mapper: TopicMapper,
  text: string,
  section: string | null,
  q: { subjects?: string[]; subjectsInferred?: boolean },
  docSubject: string | null,
): string | string[] | null {
  if (section) return section;
  if (!q.subjects?.length) return docSubject;
  if (!q.subjectsInferred) return q.subjects;
  const guess = mapper.guessSubject(text);
  return guess && !q.subjects.includes(guess) ? [...q.subjects, guess] : q.subjects;
}

async function loadTopics(
  db: Db,
  examId: string,
): Promise<{ refs: TopicRef[]; subjects: { id: string; name: string }[] }> {
  const rows = (await examTopics(db, examId)).filter((r) => r.subjectId !== "unsorted");
  const subs = new Map(rows.map((r) => [r.subjectId, r.subjectName]));
  return { refs: rows, subjects: [...subs].map(([id, name]) => ({ id, name })) };
}

export class Pipeline {
  readonly profile: AcquisitionProfile;
  private fetcher: PoliteFetcher;
  private log: (m: string) => void;
  private runId: string | null = null;
  private mapper!: TopicMapper;
  sectionOf!: ReturnType<typeof sectionMatcherFor>;
  private subjectNames: string[] = [];
  private shingleCache: { id: string; subjectId: string | null; sh: Set<string> }[] | null = null;
  stats: RunStats = {
    queries: 0,
    discovered: 0,
    fetched: 0,
    failed: 0,
    blocked: 0,
    questionsFound: 0,
    duplicates: 0,
    autoApproved: 0,
  };

  constructor(
    private db: Db,
    private opts: RunOptions,
  ) {
    this.profile = opts.profile ?? loadProfile(opts.examId);
    this.fetcher =
      opts.fetcher ?? new PoliteFetcher({ perDomainDelayMs: this.profile.limits.perDomainDelayMs });
    this.log = opts.log ?? ((m) => console.log(m));
  }

  get examId() {
    return this.opts.examId;
  }

  async init() {
    const { refs, subjects: subs } = await loadTopics(this.db, this.examId);
    this.mapper = new TopicMapper(refs);
    this.subjectNames = subs.map((s) => s.name);
    this.sectionOf = sectionMatcherFor(subs.map((s) => ({ ...s, aliases: SUBJECT_ALIASES[s.id] })));
    this.subjectWords = subs.map((s) => ({
      id: s.id,
      words: [s.name.replace(/\s*\(.*\)$/, ""), ...(SUBJECT_ALIASES[s.id] ?? [])].map((w) =>
        w.toLowerCase(),
      ),
    }));
  }

  private subjectWords: { id: string; words: string[] }[] = [];

  /** The one subject a document's title or address names, if exactly one. */
  subjectFromTitle(text: string): string | null {
    let s = text;
    try {
      s = decodeURIComponent(text);
    } catch {
      /* keep raw */
    }
    s = ` ${s.toLowerCase().replace(/[^a-z]+/g, " ")} `;
    const hits = this.subjectWords.filter((x) => x.words.some((w) => s.includes(` ${w} `)));
    return hits.length === 1 ? hits[0]!.id : null;
  }

  private async event(
    stage: string,
    target: string,
    ok: boolean,
    extra: { sourceId?: string; method?: string; httpStatus?: number; message?: string } = {},
  ) {
    await this.db.insert(acqEvents).values({
      examId: this.examId,
      runId: this.runId,
      stage,
      target: target.slice(0, 2000),
      ok,
      sourceId: extra.sourceId ?? null,
      method: extra.method ?? null,
      httpStatus: extra.httpStatus ?? null,
      message: extra.message?.slice(0, 2000) ?? null,
    });
  }

  /** Register a URL as a source if it is new. Returns true when it was added. */
  async addSource(
    rawUrl: string,
    info: {
      title?: string;
      discoveredFrom?: string;
      query?: string;
      relevance: number;
      depth: number;
      monitor?: boolean;
      kind?: string;
    },
  ): Promise<boolean> {
    let url: string;
    try {
      url = canonicalUrl(rawUrl);
    } catch {
      return false;
    }
    if (!/^https?:/.test(url) || isBlocked(this.profile, url)) return false;
    const title = info.title ?? null;
    const sourceType = sourceTypeFor(this.profile, url);
    const res = await this.db
      .insert(acqSources)
      .values({
        examId: this.examId,
        canonicalUrl: url,
        discoveredFrom: info.discoveredFrom ?? null,
        discoveryQuery: info.query ?? null,
        domain: hostOf(url),
        publisher: publisherFor(this.profile, url),
        sourceType,
        contentKind: contentKindFor(title ?? "", url),
        title,
        year: yearFrom(`${title ?? ""} ${url}`),
        relevance: info.relevance,
        depth: info.depth,
        monitor: info.monitor ?? false,
      })
      .onConflictDoNothing()
      .returning({ id: acqSources.id });
    if (res.length) {
      this.stats.discovered++;
      return true;
    }
    if (info.monitor) {
      await this.db
        .update(acqSources)
        .set({ monitor: true })
        .where(and(eq(acqSources.examId, this.examId), eq(acqSources.canonicalUrl, url)));
    }
    return false;
  }

  async addSeeds() {
    for (const s of this.profile.seeds) {
      await this.addSource(s.url, { relevance: 100, depth: 0, monitor: s.monitor, kind: s.kind });
    }
    // Known third-party sites: their listed pages, else the site's own search for the exam name
    // (WordPress-style ?s=; other sites answer with their home page, whose links are still filtered).
    for (const k of this.profile.knownThirdParty) {
      const host = k.domain.replace(/^https?:\/\//, "");
      const urls = k.seeds.length
        ? k.seeds
        : [`https://${host}/?s=${encodeURIComponent(this.profile.names[0]!)}`];
      for (const u of urls) await this.addSource(u, { relevance: 80, depth: 0 });
    }
  }

  /** Read a sitemap (following a sitemap index a little way) and return page addresses. */
  private async sitemapUrls(url: string, budget = { files: 12 }): Promise<string[]> {
    if (budget.files-- <= 0) return [];
    const res = await this.fetcher.get(url);
    if (!res.ok) {
      await this.event("sitemap", url, false, { message: res.message, httpStatus: res.status });
      return [];
    }
    const xml = res.body.toString("utf8");
    const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\s\]]+)(?:\]\]>)?\s*<\/loc>/g)].map(
      (m) => m[1]!,
    );
    if (!/<sitemapindex/i.test(xml)) return locs;
    // An index: open the child sitemaps most likely to hold posts and documents first.
    const score = (u: string) =>
      (/post|article|exam|paper|news|page|pdf|download/i.test(u) ? 2 : 0) +
      (/(19|20)\d\d/.test(u) ? 1 : 0);
    const children = locs.sort((a, b) => score(b) - score(a));
    const out: string[] = [];
    for (const c of children) {
      if (budget.files <= 0) break;
      out.push(...(await this.sitemapUrls(c, budget)));
    }
    return out;
  }

  async discoverBySearch(maxQueries: number) {
    if (maxQueries <= 0) return;
    const providers = searchProviders();
    // Rotate through queries across runs so every run covers new ground.
    const all = expandQueries(this.profile, this.subjectNames);
    const done = await this.db
      .selectDistinct({ q: acqEvents.target })
      .from(acqEvents)
      .where(
        and(
          eq(acqEvents.examId, this.examId),
          eq(acqEvents.stage, "search"),
          eq(acqEvents.ok, true),
        ),
      );
    const doneSet = new Set(done.map((d) => d.q));
    const todo = [
      ...(this.opts.extraQueries ?? []),
      ...all.filter((q) => !doneSet.has(q)),
      ...all.filter((q) => doneSet.has(q)),
    ].slice(0, maxQueries);
    for (const q of todo) {
      const r = await search(providers, q);
      this.stats.queries++;
      if (!r.provider) {
        await this.event("search", q, false, {
          message: r.errors.join("; ") || "No search provider configured",
        });
        this.log(`  search failed: ${q} (${r.errors.join("; ")})`);
        continue;
      }
      let added = 0;
      for (const h of r.hits) {
        const rel = relevance(this.profile, `${h.title} ${h.snippet}`, h.url);
        if (rel < 40) continue;
        if (await this.addSource(h.url, { title: h.title, query: q, relevance: rel, depth: 1 }))
          added++;
      }
      await this.event("search", q, true, {
        method: r.provider,
        message: `${r.hits.length} results, ${added} new sources`,
      });
      this.log(`  search "${q}": ${r.hits.length} results, ${added} new`);
    }
  }

  /**
   * Read sitemaps of official domains and known third-party sites for relevant
   * pages. A site's sitemap lists every page it has, so this finds papers that
   * no link or search result leads to. Third-party pages must name the exam.
   */
  async discoverFromSitemaps() {
    const sites = [
      ...this.profile.officialDomains.map((d) => ({ d, official: true })),
      ...this.profile.knownThirdParty.map((k) => ({
        d: k.domain.replace(/^https?:\/\//, ""),
        official: false,
      })),
    ];
    const seen = new Set<string>();
    for (const { d, official } of sites) {
      const host = d.replace(/^www\./, "");
      if (seen.has(host)) continue;
      seen.add(host);
      const url = `https://${d}/sitemap.xml`;
      // Sitemaps change slowly: read each at most once a week.
      const [recent] = await this.db
        .select({ at: acqEvents.at })
        .from(acqEvents)
        .where(
          and(
            eq(acqEvents.examId, this.examId),
            eq(acqEvents.stage, "sitemap"),
            eq(acqEvents.target, url),
            eq(acqEvents.ok, true),
            sql`${acqEvents.at} > now() - interval '7 days'`,
          ),
        )
        .limit(1);
      if (recent) continue;
      const locs = await this.sitemapUrls(url);
      if (!locs.length) continue;
      let added = 0;
      for (const loc of locs.slice(0, 20000)) {
        const rel = relevance(this.profile, "", loc);
        if (
          rel >= (official ? 35 : 55) &&
          (await this.addSource(loc, { relevance: rel, depth: 1, discoveredFrom: url }))
        )
          added++;
      }
      await this.event("sitemap", url, true, {
        message: `${locs.length} URLs, ${added} new sources`,
      });
      this.log(`  sitemap ${d}: ${locs.length} pages, ${added} new`);
    }
  }

  private async saveSnapshot(body: Buffer, ext: string) {
    const hash = sha256(body);
    const path = join(STORAGE_DIR, "acquired", this.examId, `${hash.slice(0, 40)}.${ext}`);
    await saveFile(this.db, path, body);
    return { hash, path };
  }

  private async setSource(id: string, set: Partial<typeof acqSources.$inferInsert>) {
    await this.db.update(acqSources).set(set).where(eq(acqSources.id, id));
  }

  private lock: Promise<unknown> = Promise.resolve();
  /** Run fn after every earlier locked step: fetching is parallel, storing is one at a time. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.lock.then(fn, fn);
    this.lock = next.catch(() => undefined);
    return next;
  }

  /** Fetch, extract and parse one source. */
  async processSource(src: typeof acqSources.$inferSelect) {
    const now = new Date();
    const res: FetchOutcome = await this.fetcher.get(src.canonicalUrl);
    if (res.ok) {
      const ok = res;
      return this.exclusive(() => this.storeFetched(src, ok, now));
    }
    return this.exclusive(() =>
      this.storeFailure(src, res as Extract<FetchOutcome, { ok: false }>, now),
    );
  }

  private async storeFailure(
    src: typeof acqSources.$inferSelect,
    res: Extract<FetchOutcome, { ok: false }>,
    now: Date,
  ) {
    this.stats[res.reason === "blocked" || res.reason === "robots" ? "blocked" : "failed"]++;
    const state: AcqSourceState =
      res.reason === "blocked" || res.reason === "robots" ? "blocked" : "fetch_failed";
    await this.setSource(src.id, {
      state,
      httpStatus: res.status ?? null,
      lastCheckedAt: now,
      retryCount: src.retryCount + 1,
      lastError: `${res.reason}: ${res.message}`,
    });
    await this.event("fetch", src.canonicalUrl, false, {
      sourceId: src.id,
      method: res.method,
      httpStatus: res.status,
      message: res.message,
    });
    this.log(`  x ${src.canonicalUrl} (${res.reason}: ${res.message})`);
  }

  private async storeFetched(
    src: typeof acqSources.$inferSelect,
    fetched: Extract<FetchOutcome, { ok: true }>,
    now: Date,
  ) {
    let res: FetchOutcome = fetched;
    let ex: Extracted = await extract(res.body, res.contentType, res.finalUrl);
    // JavaScript-built page: little text but lots of script. Try a real browser.
    if (
      ex.method === "html" &&
      (ex.pages[0]?.length ?? 0) < 400 &&
      /<script/i.test(res.body.toString("utf8"))
    ) {
      const rendered = await renderWithBrowser(src.canonicalUrl);
      if (rendered?.ok) {
        const ex2 = await extract(rendered.body, rendered.contentType, rendered.finalUrl);
        if ((ex2.pages[0]?.length ?? 0) > (ex.pages[0]?.length ?? 0)) {
          ex = ex2;
          res = rendered;
        }
      }
    }
    this.stats.fetched++;
    const isPdfDoc = ex.method.startsWith("pdf");
    const snap = await this.saveSnapshot(res.body, isPdfDoc ? "pdf" : "html");
    const text = ex.pages.join("\n");
    const title = src.title || ex.title || null;

    // Same bytes as another source (mirror or copy): record and stop.
    const [twin] = await this.db
      .select({ id: acqSources.id, url: acqSources.canonicalUrl })
      .from(acqSources)
      .where(
        and(
          eq(acqSources.examId, this.examId),
          eq(acqSources.contentHash, snap.hash),
          ne(acqSources.id, src.id),
        ),
      )
      .limit(1);

    // Title and URL say what a document is; the body is only a fallback (a paper often contains its own answer key).
    const byTitle = contentKindFor(title ?? "", res.finalUrl);
    const kind = byTitle !== "other" ? byTitle : contentKindFor(text.slice(0, 1500), res.finalUrl);
    const pageRelevance = relevance(
      this.profile,
      `${title ?? ""} ${text.slice(0, 5000)}`,
      res.finalUrl,
    );
    await this.setSource(src.id, {
      fetchedAt: now,
      lastCheckedAt: now,
      httpStatus: res.status,
      contentHash: snap.hash,
      snapshotPath: snap.path,
      mimeType: res.contentType.split(";")[0] ?? null,
      extractionMethod: res.method === "browser" ? `browser+${ex.method}` : ex.method,
      pageCount: ex.pages.length,
      textChars: text.length,
      title,
      contentKind: kind,
      year: src.year ?? yearFrom(`${title ?? ""} ${res.finalUrl}`) ?? yearFrom(text.slice(0, 600)),
      session: sessionFrom(`${title ?? ""} ${text.slice(0, 600)}`),
      relevance: Math.max(src.relevance, pageRelevance),
      lastError: ex.warnings.length ? ex.warnings.join(" ") : null,
      state: twin ? "duplicate" : "extracted",
    });
    await this.event("fetch", src.canonicalUrl, true, {
      sourceId: src.id,
      method: `${res.method}/${ex.method}`,
      httpStatus: res.status,
      message: `${ex.pages.length} page(s), ${text.length} chars${twin ? `; same file as ${twin.url}` : ""}`,
    });
    this.log(`  ok ${src.canonicalUrl} [${ex.method}, ${text.length} chars]`);
    if (twin) return;

    // Follow links from HTML pages (U2: links found on already-relevant pages).
    if (!isPdfDoc && src.depth < this.profile.limits.maxDepth) {
      const official = isOfficial(this.profile, res.finalUrl);
      for (const l of ex.links) {
        // A "sign in to download" wrapper around a file that is public on its owner's site:
        // go to the file itself (nothing is bypassed; it needs no login there).
        const direct = publicFileBehindGate(l.url);
        if (direct) {
          await this.addSource(direct, {
            title: l.text || undefined,
            discoveredFrom: src.canonicalUrl,
            relevance: 90,
            depth: src.depth + 1,
          });
          continue;
        }
        if (isBlocked(this.profile, l.url)) continue;
        const rel = relevance(this.profile, l.text, l.url);
        const linkOfficial = isOfficial(this.profile, l.url);
        // On official pages follow every document and notice link; elsewhere only relevant ones.
        const keep =
          (official && linkOfficial && rel > 0 && (/\.pdf($|\?)/i.test(l.url) || rel >= 20)) ||
          (official && !linkOfficial && rel >= 55) ||
          (!official && rel >= 55);
        if (!keep) continue;
        await this.addSource(l.url, {
          title: l.text || undefined,
          discoveredFrom: src.canonicalUrl,
          relevance: rel,
          depth: src.depth + 1,
        });
      }
    }

    // Parse questions out of anything that looks like a paper.
    const found = await this.parseSource(src.id, ex.pages, {
      sourceType: src.sourceType,
      title: title ?? "",
      url: res.finalUrl,
      year: src.year ?? yearFrom(`${title ?? ""} ${res.finalUrl}`),
      session: sessionFrom(`${title ?? ""} ${text.slice(0, 600)}`),
      ocrAlt: ex.ocrAlt,
      ocrRead: ex.method !== "pdf_text" && ex.method.startsWith("pdf"),
      kind,
    });
    await this.setSource(src.id, {
      questionsFound: found,
      state:
        found > 0 ? "parsed" : pageRelevance < 20 && src.depth > 0 ? "irrelevant" : "extracted",
    });
  }

  /**
   * Whether a document should be searched for questions: not a notice,
   * prospectus or syllabus (their numbered lists look like questions), and not
   * for another exam or course run by the same body (profile excludeKeywords).
   */
  worthParsing(title: string, url: string, kind?: string | null) {
    if (offTarget(this.profile, title, url)) return false;
    return !kind || !NOT_PAPERS.has(kind);
  }

  /** Parse questions from extracted pages and store them as candidates. Returns how many were found. */
  async parseSource(
    sourceId: string,
    pages: string[],
    meta: {
      sourceType: string;
      title: string;
      url: string;
      year: number | null;
      session: string | null;
      /** What the document is; notices, prospectuses and syllabi are not papers. */
      kind?: string | null;
      /** OCR text of pages with unreadable maths (from extract). */
      ocrAlt?: (string | null)[];
      /** True when the text came from OCR of page images. */
      ocrRead?: boolean;
      /** True when the uploader declared this file to be an actual past paper. */
      declared?: boolean;
    },
  ): Promise<number> {
    if (!this.worthParsing(meta.title, meta.url, meta.kind)) return 0;
    const parsed = parseQuestions(pages, this.sectionOf);
    if (!parsed.questions.length) return 0;
    useOcrStems(parsed.questions, meta.ocrAlt);
    if (meta.ocrRead) flagOcrNoise(parsed.questions);
    const cls: ProvenanceClass = meta.declared
      ? "user_declared_pyq"
      : provenanceFor(meta.sourceType as never, meta.title, meta.url, pages.join("\n"));
    await this.loadShingles();
    // A single-subject paper ("SampleQP_UG_English.pdf") often has no section headings.
    const docSubject = this.subjectFromTitle(`${meta.title} ${meta.url}`);
    let n = 0;
    for (const q of parsed.questions) {
      const fp = fingerprint(q.stem, q.options);
      const text = `${q.stem} ${q.options.map((o) => o.text).join(" ")}`;
      const map = this.mapper.map(text, subjectsFor(this.mapper, text, q.section, q, docSubject));
      const sh = shingles(`${q.stem} ${q.options.map((o) => o.text).join(" ")}`);
      // Already stored from this very source (a re-parse): correct it in place.
      const [same] = await this.db
        .select()
        .from(acqQuestions)
        .where(
          and(
            eq(acqQuestions.sourceId, sourceId),
            // Numbers restart in each section ("Physics 1", "Chemistry 1").
            q.number
              ? and(
                  eq(acqQuestions.questionNumber, q.number),
                  q.section
                    ? eq(acqQuestions.sectionHeading, q.section)
                    : isNull(acqQuestions.sectionHeading),
                )
              : eq(acqQuestions.fingerprint, fp),
          ),
        )
        .limit(1);
      if (same) {
        if (
          same.fingerprint !== fp ||
          same.parseWarnings.join("|") !== q.warnings.join("|") ||
          same.provenanceClass !== cls ||
          // The key read from the document changed (a key typed in review is left alone).
          (same.answerEvidence === "answer key in the same document"
            ? (same.answerKey ?? null) !== (q.answerKey ?? null)
            : !!q.answerKey && same.answerKey !== q.answerKey)
        )
          await this.correctStored(same, q, fp, map, cls);
        continue;
      }
      const dupOf = await this.findDuplicate(fp, sh, map.subjectId);
      const [row] = await this.db
        .insert(acqQuestions)
        .values({
          examId: this.examId,
          sourceId,
          page: q.page,
          questionNumber: q.number,
          sectionHeading: q.section,
          printedSubject: q.printedSubject ?? null,
          answerOrigin: q.answerKey ? ("printed" as const) : null,
          stem: q.stem,
          options: q.options,
          answerKey: q.answerKey,
          answerEvidence: q.answerEvidence,
          explanation: q.explanation,
          subjectId: map.subjectId,
          topicId: map.topicId,
          topicScore: map.score,
          provenanceClass: cls,
          year: meta.year,
          session: meta.session,
          fingerprint: fp,
          duplicateOf: dupOf?.id ?? null,
          state: dupOf ? "duplicate" : "pending_review",
          parseWarnings: q.warnings,
        })
        .returning({ id: acqQuestions.id });
      n++;
      this.stats.questionsFound++;
      if (dupOf) {
        this.stats.duplicates++;
        await this.corroborate(dupOf.id, sourceId, meta.url, q.stem, q.answerKey);
      } else {
        this.shingleCache!.push({ id: row!.id, subjectId: map.subjectId, sh });
        // No syllabus topic matched at all (e.g. off-syllabus): a person decides.
        if (this.opts.autoApprove && passesGate(q) && map.topicId) {
          // A clean question joins practice; an unsure topic goes to "Not sorted yet" for AI and review to place.
          const sure = map.topicId && map.score >= AUTO_APPROVE_MIN_TOPIC_SCORE;
          await approveCandidate(this.db, row!.id, {
            verified: false,
            topicId: sure
              ? undefined
              : await ensureUnsortedTopic(this.db, this.examId, map.subjectId),
          });
          this.stats.autoApproved++;
        }
      }
    }
    await this.event("parse", meta.url, true, {
      sourceId,
      message: `${parsed.questions.length} questions (${parsed.questions.filter((q) => q.answerKey).length} with answers), label ${cls}`,
    });
    return n;
  }

  private async loadShingles() {
    if (this.shingleCache) return;
    const rows = await this.db
      .select({
        id: acqQuestions.id,
        subjectId: acqQuestions.subjectId,
        stem: acqQuestions.stem,
        options: acqQuestions.options,
      })
      .from(acqQuestions)
      .where(and(eq(acqQuestions.examId, this.examId), ne(acqQuestions.state, "duplicate")));
    this.shingleCache = rows.map((r) => ({
      id: r.id,
      subjectId: r.subjectId,
      sh: shingles(`${r.stem} ${r.options.map((o) => o.text).join(" ")}`),
    }));
  }

  private async findDuplicate(fp: string, sh: Set<string>, subjectId: string | null) {
    const [exact] = await this.db
      .select({ id: acqQuestions.id })
      .from(acqQuestions)
      .where(
        and(
          eq(acqQuestions.examId, this.examId),
          eq(acqQuestions.fingerprint, fp),
          ne(acqQuestions.state, "duplicate"),
        ),
      )
      .limit(1);
    if (exact) return exact;
    for (const c of this.shingleCache ?? []) {
      if (subjectId && c.subjectId && c.subjectId !== subjectId) continue;
      if (jaccard(sh, c.sh) >= NEAR_DUPLICATE) return { id: c.id };
    }
    return null;
  }

  /** Record that another source carries the same question; upgrade or dispute as needed (U3). */
  private async corroborate(
    id: string,
    sourceId: string,
    url: string,
    stem: string,
    answer: string | null,
  ) {
    const [orig] = await this.db
      .select({
        q: acqQuestions,
        domain: acqSources.domain,
      })
      .from(acqQuestions)
      .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
      .where(eq(acqQuestions.id, id));
    if (!orig) return;
    const domains = new Set([
      orig.domain,
      ...orig.q.variants.map((v) => hostOf(v.url)),
      hostOf(url),
    ]);
    const variants = [...orig.q.variants, { sourceId, url, stem, answerKey: answer }];
    const answers = new Set(
      [orig.q.answerKey, ...variants.map((v) => v.answerKey)].filter(Boolean),
    );
    let cls: ProvenanceClass = orig.q.provenanceClass;
    if (cls === "third_party_pyq" && domains.size >= 2) cls = "third_party_pyq_corroborated";
    const disputed = answers.size > 1;
    await this.db
      .update(acqQuestions)
      .set({
        variants,
        corroborations: domains.size,
        provenanceClass: cls,
        answerKey: orig.q.answerKey ?? answer,
        state: disputed && orig.q.state !== "approved" ? "disputed" : orig.q.state,
      })
      .where(eq(acqQuestions.id, id));
    if (orig.q.questionId) {
      await this.db
        .update(questions)
        .set({
          provenanceClass: cls,
          ...(disputed ? { verificationStatus: "disputed" as const } : {}),
        })
        .where(eq(questions.id, orig.q.questionId));
    }
  }

  /**
   * A re-parse read a stored question differently (better parser or OCR): fix
   * its text. A reviewer's decision (rejected, or verified in the bank) is never
   * changed. An auto-added, unverified question that now needs a check goes back
   * to review, and leaves the bank if nobody has practised it yet.
   */
  private async correctStored(
    row: typeof acqQuestions.$inferSelect,
    q: ReturnType<typeof parseQuestions>["questions"][number],
    fp: string,
    map: { subjectId: string | null; topicId: string | null; score: number },
    cls: ProvenanceClass,
  ) {
    if (row.state === "rejected") return;
    // A key read from the document's own answer key that now reads differently
    // (or not at all) was a misread: never keep it.
    const keyChanged =
      !!row.answerKey &&
      row.answerEvidence === "answer key in the same document" &&
      row.answerKey !== q.answerKey;
    const needsCheck =
      q.warnings.some((w) => NEEDS_CHECK().includes(w)) || (keyChanged && !q.answerKey);
    let state = row.state;
    let questionId = row.questionId;
    if (row.questionId) {
      const [bank] = await this.db
        .select({ v: questions.verificationStatus })
        .from(questions)
        .where(eq(questions.id, row.questionId));
      if (bank?.v === "verified") return; // a person checked it
      const [inAttempt] = await this.db
        .select({ id: attemptQuestions.questionId })
        .from(attemptQuestions)
        .where(eq(attemptQuestions.questionId, row.questionId))
        .limit(1);
      const [answered] = await this.db
        .select({ id: answers.questionId })
        .from(answers)
        .where(eq(answers.questionId, row.questionId))
        .limit(1);
      const practised = !!(inAttempt || answered);
      if (needsCheck && !practised) {
        await this.db
          .delete(questionProvenance)
          .where(eq(questionProvenance.questionId, row.questionId));
        await this.db.delete(questions).where(eq(questions.id, row.questionId));
        questionId = null;
        state = "pending_review";
      } else if (needsCheck) {
        // Already practised: keep its history, but take it out of practice until a person checks it.
        await this.db
          .update(questions)
          .set({ active: false })
          .where(eq(questions.id, row.questionId));
        state = "pending_review";
      } else if (!practised) {
        await this.db
          .update(questions)
          .set({
            stem: q.stem,
            options: q.options,
            provenanceClass: cls,
            ...(q.answerKey ? { answerKey: q.answerKey } : {}),
          })
          .where(eq(questions.id, row.questionId));
      }
    }
    await this.db
      .update(acqQuestions)
      .set({
        stem: q.stem,
        options: q.options,
        // A key someone typed in review stays; a misread document key does not.
        answerKey: row.answerKey && !q.answerKey && !keyChanged ? row.answerKey : q.answerKey,
        answerEvidence:
          keyChanged && !q.answerKey ? null : (q.answerEvidence ?? row.answerEvidence),
        explanation: q.explanation ?? row.explanation,
        page: q.page,
        fingerprint: fp,
        parseWarnings: q.warnings,
        printedSubject: q.printedSubject ?? null,
        provenanceClass: cls,
        questionId,
        state,
        ...(state === "approved"
          ? {}
          : {
              subjectId: map.subjectId,
              topicId: row.topicId ?? map.topicId,
              topicScore: map.score,
            }),
      })
      .where(eq(acqQuestions.id, row.id));
    this.stats.corrected = (this.stats.corrected ?? 0) + 1;
  }

  /**
   * Take questions out of the review queue when their document turns out not
   * to be a paper for this exam (a notice, the prospectus, another course's
   * paper). They are marked rejected, never deleted, so a reviewer can still see them.
   */
  async pruneNonPapers() {
    const rows = await this.db
      .select({
        id: acqQuestions.id,
        title: acqSources.title,
        url: acqSources.canonicalUrl,
        kind: acqSources.contentKind,
      })
      .from(acqQuestions)
      .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
      .where(
        and(
          eq(acqQuestions.examId, this.examId),
          inArray(acqQuestions.state, ["pending_review", "disputed", "duplicate"]),
        ),
      );
    const drop = rows
      .filter((r) => !this.worthParsing(r.title ?? "", r.url, r.kind))
      .map((r) => r.id);
    if (!drop.length) return 0;
    await this.db
      .update(acqQuestions)
      .set({
        state: "rejected",
        parseWarnings: sql`array_append(${acqQuestions.parseWarnings}, 'Taken out automatically: the document is not a question paper for this exam.')`,
      })
      .where(inArray(acqQuestions.id, drop));
    this.log(`  took ${drop.length} question(s) from non-papers out of the review queue`);
    return drop.length;
  }

  /**
   * Match waiting questions to topics again, with the current syllabus and
   * matcher (after a syllabus change, or when an exam is switched). Reviewer
   * choices are not touched: only questions still waiting for review are redone.
   */
  async remapPending() {
    const rows = await this.db
      .select({
        id: acqQuestions.id,
        stem: acqQuestions.stem,
        options: acqQuestions.options,
        section: acqQuestions.sectionHeading,
        title: acqSources.title,
        url: acqSources.canonicalUrl,
      })
      .from(acqQuestions)
      .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
      .where(
        and(
          eq(acqQuestions.examId, this.examId),
          inArray(acqQuestions.state, ["pending_review", "disputed"]),
        ),
      );
    let changed = 0;
    for (const r of rows) {
      const subject =
        // sectionHeading holds the subject id the parser read from the paper's headings.
        (r.section && this.subjectWords.some((s) => s.id === r.section) ? r.section : null) ??
        this.subjectFromTitle(`${r.title ?? ""} ${r.url}`);
      const map = this.mapper.map(`${r.stem} ${r.options.map((o) => o.text).join(" ")}`, subject);
      await this.db
        .update(acqQuestions)
        .set({ subjectId: map.subjectId, topicId: map.topicId, topicScore: map.score })
        .where(eq(acqQuestions.id, r.id));
      changed++;
    }
    return changed;
  }

  /**
   * Re-place every collected question in a topic with the current rules: the
   * paper's printed subject codes and section headings first, then words and
   * question-shape rules. Codes are taken out of the text. A topic a person chose
   * (in review, or by accepting a mapping) is never changed. Returns what moved.
   */
  async remapAll() {
    const rows = await this.db
      .select({
        id: acqQuestions.id,
        sourceId: acqQuestions.sourceId,
        number: acqQuestions.questionNumber,
        stem: acqQuestions.stem,
        options: acqQuestions.options,
        section: acqQuestions.sectionHeading,
        printed: acqQuestions.printedSubject,
        topicId: acqQuestions.topicId,
        state: acqQuestions.state,
        reviewedAt: acqQuestions.reviewedAt,
        questionId: acqQuestions.questionId,
        title: acqSources.title,
        url: acqSources.canonicalUrl,
      })
      .from(acqQuestions)
      .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
      .where(and(eq(acqQuestions.examId, this.examId), ne(acqQuestions.state, "rejected")));
    const personal = new Set(
      (
        await this.db
          .select({ q: questionTopicMappings.questionId })
          .from(questionTopicMappings)
          .where(
            and(
              eq(questionTopicMappings.status, "accepted"),
              inArray(questionTopicMappings.method, ["reviewer", "ai"]),
            ),
          )
      ).map((r) => r.q),
    );
    const bySource = new Map<string, typeof rows>();
    for (const r of rows) bySource.set(r.sourceId, [...(bySource.get(r.sourceId) ?? []), r]);
    const num = (s: string | null) => Number((s ?? "").replace(/\D/g, "")) || 0;
    const tax = await loadTaxonomy(this.db, this.examId);
    const node = new Map(tax.nodes.map((n) => [n.topicId, n]));
    let moved = 0;
    let cleaned = 0;
    const examples: string[] = [];
    for (const list of bySource.values()) {
      list.sort(
        (a, b) => (a.section ?? "").localeCompare(b.section ?? "") || num(a.number) - num(b.number),
      );
      const parsed = list.map((r) => ({
        number: r.number ?? "",
        page: null,
        section: r.section,
        stem: r.stem,
        options: r.options.map((o) => ({ ...o })),
        answerKey: null,
        answerEvidence: null,
        explanation: null,
        warnings: [],
      })) as ParsedQuestion[];
      applySubjectCodes(
        parsed,
        list.map((r) => r.printed),
      );
      const docSubject = this.subjectFromTitle(`${list[0]!.title ?? ""} ${list[0]!.url}`);
      for (let i = 0; i < list.length; i++) {
        const r = list[i]!;
        const p = parsed[i]!;
        const section =
          r.section && this.subjectWords.some((s) => s.id === r.section) ? r.section : null;
        const text = `${p.stem} ${p.options.map((o) => o.text).join(" ")}`;
        const map = this.mapper.map(text, subjectsFor(this.mapper, text, section, p, docSubject));
        const keep = !!r.reviewedAt || (r.questionId !== null && personal.has(r.questionId));
        const printedChanged = (p.printedSubject ?? null) !== r.printed;
        const textChanged =
          printedChanged ||
          p.stem !== r.stem ||
          p.options.some((o, k) => o.text !== r.options[k]?.text);
        let topicId = keep ? r.topicId : map.topicId;
        if (!keep && !topicId && r.state === "approved")
          topicId = await ensureUnsortedTopic(this.db, this.examId, map.subjectId);
        const topicChanged = !keep && topicId !== r.topicId;
        if (!textChanged && !topicChanged) continue;
        await this.db
          .update(acqQuestions)
          .set({
            stem: p.stem,
            options: p.options,
            printedSubject: p.printedSubject ?? null,
            ...(topicChanged ? { topicId, subjectId: map.subjectId, topicScore: map.score } : {}),
          })
          .where(eq(acqQuestions.id, r.id));
        if (r.questionId) {
          await this.db
            .update(questions)
            .set({
              stem: p.stem,
              options: p.options,
              ...(topicChanged && topicId ? { topicId } : {}),
            })
            .where(eq(questions.id, r.questionId));
          const n = topicId ? node.get(topicId) : undefined;
          if (topicChanged && n) {
            await this.db
              .update(questionTopicMappings)
              .set({ status: "superseded" })
              .where(
                and(
                  eq(questionTopicMappings.questionId, r.questionId),
                  eq(questionTopicMappings.status, "accepted"),
                ),
              );
            await this.db.insert(questionTopicMappings).values({
              questionId: r.questionId,
              syllabusVersionId: tax.syllabusVersionId,
              subjectId: n.subjectId,
              chapterId: n.chapterId,
              primaryTopicId: topicId!,
              method: "keyword",
              status: "accepted",
              confidence: map.score / 100,
              reviewer: "content review",
              reason: "Re-placed using the paper's subject codes/sections and question-shape rules",
              decidedAt: new Date(),
            });
          }
        }
        if (textChanged) cleaned++;
        if (topicChanged) {
          moved++;
          if (examples.length < 12)
            examples.push(
              `${(r.title ?? "").slice(0, 20)} Q${r.number}: ${r.topicId ?? "none"} → ${topicId ?? "none"}`,
            );
        }
      }
    }
    return { checked: rows.length, moved, cleaned, examples };
  }

  /** Fetch and process discovered sources, most relevant first. */
  async crawl(maxFetches: number) {
    let done = 0;
    const tried = new Set<string>(); // a failed page is retried on the next run, not again in this one
    while (done < maxFetches) {
      const batch = await this.db
        .select()
        .from(acqSources)
        .where(
          and(
            eq(acqSources.examId, this.examId),
            sql`(${acqSources.state} = 'discovered' or (${acqSources.state} = 'fetch_failed' and ${acqSources.retryCount} < 3))`,
            tried.size ? notInArray(acqSources.id, [...tried]) : undefined,
          ),
        )
        .orderBy(desc(acqSources.relevance), asc(acqSources.depth), asc(acqSources.firstSeenAt))
        .limit(Math.min(8, maxFetches - done));
      if (!batch.length) break;
      for (const b of batch) tried.add(b.id);
      // Different domains in parallel; the fetcher serialises each domain.
      await Promise.all(
        batch.map((s) =>
          this.processSource(s).catch(async (e) => {
            this.stats.failed++;
            await this.setSource(s.id, {
              state: "fetch_failed",
              lastError: (e as Error).message,
              retryCount: s.retryCount + 1,
            });
            await this.event("process", s.canonicalUrl, false, {
              sourceId: s.id,
              message: (e as Error).stack ?? String(e),
            });
          }),
        ),
      );
      done += batch.length;
    }
  }

  async startRun(kind: string) {
    const [r] = await this.db
      .insert(acqRuns)
      .values({ examId: this.examId, kind })
      .returning({ id: acqRuns.id });
    this.runId = r!.id;
    return r!.id;
  }

  async finishRun(status: "finished" | "failed", message?: string) {
    if (!this.runId) return;
    await this.db
      .update(acqRuns)
      .set({ status, finishedAt: new Date(), stats: this.stats, message: message ?? null })
      .where(eq(acqRuns.id, this.runId));
  }
}

/** One full acquisition run. */
export async function runAcquisition(db: Db, opts: RunOptions) {
  const p = new Pipeline(db, opts);
  await p.init();
  await p.startRun("acquire");
  const log = opts.log ?? console.log;
  try {
    log(`Acquisition run for ${opts.examId}`);
    await p.pruneNonPapers();
    await p.remapPending();
    await p.addSeeds();
    await p.discoverFromSitemaps();
    await p.discoverBySearch(opts.maxQueries ?? 12);
    await p.crawl(opts.maxFetches ?? 60);
    p.stats.pulledForCheck = (await qualitySweep(db, opts.examId)).pulled;
    await p.finishRun("finished");
  } catch (e) {
    await p.finishRun("failed", (e as Error).message);
    throw e;
  } finally {
    await closeOcr();
  }
  return p.stats;
}

/** Re-run the parser over stored snapshots (after improving the parser). */
export async function reparseAll(
  db: Db,
  examId: string,
  log = console.log,
  opts: { autoApprove?: boolean } = {},
) {
  const p = new Pipeline(db, { examId, log, autoApprove: opts.autoApprove });
  await p.init();
  await p.startRun("reparse");
  await p.pruneNonPapers();
  await p.remapPending();
  const rows = await db
    .select()
    .from(acqSources)
    .where(and(eq(acqSources.examId, examId), inArray(acqSources.state, ["extracted", "parsed"])));
  for (const s of rows) {
    if (!s.snapshotPath) continue;
    const body = await loadFile(db, s.snapshotPath);
    if (!body) continue;
    const ex = await extract(body, s.mimeType ?? "", s.canonicalUrl);
    const n = await p.parseSource(s.id, ex.pages, {
      sourceType: s.sourceType,
      title: s.title ?? "",
      url: s.canonicalUrl,
      year: s.year,
      session: s.session,
      ocrAlt: ex.ocrAlt,
      ocrRead: ex.method !== "pdf_text" && ex.method.startsWith("pdf"),
      kind: s.contentKind,
      declared: !!s.attestation,
    });
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(acqQuestions)
      .where(eq(acqQuestions.sourceId, s.id));
    await db
      .update(acqSources)
      .set({
        state: total ? "parsed" : s.state,
        questionsFound: total,
        extractionMethod: ex.method,
        pageCount: ex.pages.length,
        textChars: ex.pages.join("\n").length,
      })
      .where(eq(acqSources.id, s.id));
    if (n) log(`  ${s.canonicalUrl}: ${n} new questions`);
  }
  log(`Corrected ${p.stats.corrected ?? 0} stored question(s).`);
  const sweep = await qualitySweep(db, examId);
  p.stats.pulledForCheck = sweep.pulled;
  log(`Quality check: ${sweep.pulled} question(s) taken out of practice for a source check.`);
  await p.finishRun("finished");
  await closeOcr();
  return p.stats;
}

/**
 * Move a candidate into the question bank. A person approving it marks it
 * verified; auto-approval keeps it unverified. The provenance label is kept.
 *
 * Neither a topic nor an answer is required to keep a question:
 * - no topic: the matcher's best guess is used, else "Not sorted yet" under its subject;
 * - no answer: the question is kept as "needs_answer" (out of the review queue,
 *   not yet in practice, since it cannot be scored) and joins the bank as soon
 *   as an answer is set. Returns the bank question id, or null when kept without one.
 */
export async function approveCandidate(
  db: Db,
  id: string,
  edits: {
    answerKey?: string;
    topicId?: string;
    stem?: string;
    options?: { key: string; text: string }[];
    verified: boolean;
  },
): Promise<string | null> {
  const [row] = await db
    .select({
      q: acqQuestions,
      url: acqSources.canonicalUrl,
      publisher: acqSources.publisher,
      attestation: acqSources.attestation,
    })
    .from(acqQuestions)
    .innerJoin(acqSources, eq(acqSources.id, acqQuestions.sourceId))
    .where(eq(acqQuestions.id, id));
  if (!row) throw new Error("Candidate not found");
  const q = edits.options ? { ...row.q, options: edits.options } : row.q;
  const answerKey = edits.answerKey || q.answerKey;
  const topicId =
    edits.topicId || q.topicId || (await ensureUnsortedTopic(db, q.examId, q.subjectId));
  if (answerKey && !q.options.some((o) => o.key === answerKey))
    throw new Error(`Answer ${answerKey} is not one of the options.`);
  if (!answerKey) {
    await db
      .update(acqQuestions)
      .set({
        state: "needs_answer",
        topicId,
        options: q.options,
        stem: edits.stem ?? q.stem,
        reviewedAt: edits.verified ? new Date() : null,
      })
      .where(eq(acqQuestions.id, id));
    return null;
  }
  const qid = q.questionId ?? `acq-${q.id.slice(0, 8)}${q.id.slice(9, 13)}`;
  const values = {
    id: qid,
    examId: q.examId,
    topicId,
    type: "single_choice",
    stem: edits.stem ?? q.stem,
    options: q.options,
    answerKey,
    explanation: q.explanation,
    difficulty: null,
    provenanceClass: q.provenanceClass,
    verificationStatus: (edits.verified ? "verified" : "unverified") as "verified" | "unverified",
    year: q.year,
    session: q.session,
    paperId: row.attestation?.paperId ?? null,
    figure: q.figure ?? null,
    active: true,
  };
  await db.transaction(async (tx) => {
    await tx
      .insert(questions)
      .values(values)
      .onConflictDoUpdate({ target: questions.id, set: values });
    const prov = {
      questionId: qid,
      sourceIds: [row.url, ...q.variants.map((v) => v.url)],
      licence: null,
      author: row.publisher,
      notes: `Acquired ${q.createdAt.toISOString().slice(0, 10)} from ${row.url}${q.page ? `, page ${q.page}` : ""}${
        q.questionNumber ? `, Q${q.questionNumber}` : ""
      }. Answer: ${edits.answerKey ? "set by reviewer" : (q.answerEvidence ?? "unknown")}.`,
    };
    await tx
      .insert(questionProvenance)
      .values(prov)
      .onConflictDoUpdate({ target: questionProvenance.questionId, set: prov });
    await tx
      .update(acqQuestions)
      .set({
        state: "approved",
        questionId: qid,
        answerKey,
        options: q.options,
        topicId,
        stem: edits.stem ?? q.stem,
        reviewedAt: edits.verified ? new Date() : null,
      })
      .where(eq(acqQuestions.id, id));
  });
  return qid;
}

export async function rejectCandidate(db: Db, id: string) {
  const [row] = await db.select().from(acqQuestions).where(eq(acqQuestions.id, id));
  if (!row) throw new Error("Candidate not found");
  if (row.questionId)
    await db.update(questions).set({ active: false }).where(eq(questions.id, row.questionId));
  await db
    .update(acqQuestions)
    .set({ state: "rejected", reviewedAt: new Date() })
    .where(eq(acqQuestions.id, id));
}

/**
 * Check every question in practice against the quality rules (cut-off text,
 * lost maths, page junk, an underlined word or blank this copy does not show).
 * A failing acquired question leaves practice and goes back to review with the
 * reason; its answer history is kept. Questions a person verified are left as
 * they are: the reviewer already looked at the source.
 */
export async function qualitySweep(db: Db, examId: string) {
  const rows = await db
    .select({
      id: questions.id,
      stem: questions.stem,
      options: questions.options,
      cand: acqQuestions.id,
      warnings: acqQuestions.parseWarnings,
    })
    .from(questions)
    .leftJoin(acqQuestions, eq(acqQuestions.questionId, questions.id))
    .where(
      and(
        eq(questions.examId, examId),
        eq(questions.active, true),
        sql`${questions.verificationStatus} <> 'verified'`,
      ),
    );
  let pulled = 0;
  const curatedFlagged: string[] = [];
  const reasons: Record<string, number> = {};
  for (const r of rows) {
    const issues = qualityIssues(r.stem, r.options as { key: string; text: string }[]);
    if (!issues.length) continue;
    for (const i of issues) reasons[i] = (reasons[i] ?? 0) + 1;
    if (!r.cand) {
      // Curated content (seed files) is fixed at its source, not here.
      curatedFlagged.push(r.id);
      continue;
    }
    await db.transaction(async (tx) => {
      await tx.update(questions).set({ active: false }).where(eq(questions.id, r.id));
      await tx
        .update(acqQuestions)
        .set({
          state: "pending_review",
          parseWarnings: [...new Set([...(r.warnings ?? []), ...issues])],
        })
        .where(eq(acqQuestions.id, r.cand!));
    });
    pulled++;
  }
  return { checked: rows.length, pulled, curatedFlagged, reasons };
}
