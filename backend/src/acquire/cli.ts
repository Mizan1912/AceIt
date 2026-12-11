/**
 * pnpm acquire <command> [options]
 *
 *   run      [--exam imu-cet] [--fetches 60] [--queries 12] [--no-auto]
 *            Discover, fetch, extract, parse and store. Repeat to go further:
 *            each run continues where the last one stopped.
 *   radar    [--exam imu-cet]       Check official pages for new notices.
 *   reparse  [--exam imu-cet]       Re-run the parser over saved snapshots.
 *   remap    [--exam imu-cet]       Match waiting questions to topics again (after a syllabus change).
 *   add      <url> [<url>...] [--exam imu-cet]
 *            Register pages you found (search, a friend, a forum) as sources; the next run fetches them and follows their links.
 *   import   <file.pdf|url> [--exam imu-cet] [--title "..."]
 *            Add a paper you have yourself (manual-import path, PRD U8).
 *   status   [--exam imu-cet]       Counts, coverage and recent failures.
 *   profile  --exam <id> --name "<exam name>" [--domain official.site]
 *            Draft an acquisition profile for a new exam.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { and, desc, eq, sql } from "drizzle-orm";
import { stringify } from "yaml";
import { createDb } from "../db/client";
import { acqEvents, acqQuestions, acqSources } from "../db/schema";
import { isMain } from "../lib/is-main";
import { coverage } from "./coverage";
import { closeOcr, extract } from "./extract";
import { Pipeline, reparseAll, runAcquisition } from "./pipeline";
import { profilePath } from "./profile";
import { runRadar } from "./radar";
import { search, searchProviders } from "./search";
import { canonicalUrl, sha256 } from "./dedupe";

function args(argv: string[]) {
  const out: Record<string, string | boolean> = {};
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--no-")) out[a.slice(5)] = false;
    else if (a.startsWith("--")) {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[a.slice(2)] = next;
        i++;
      } else out[a.slice(2)] = true;
    } else pos.push(a);
  }
  return { flags: out, pos };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { flags, pos } = args(rest);
  const exam = String(flags.exam ?? "imu-cet");

  if (cmd === "profile")
    return draftProfile(exam, String(flags.name ?? ""), flags.domain as string | undefined);

  const { db, close } = createDb();
  try {
    if (cmd === "run") {
      const stats = await runAcquisition(db, {
        examId: exam,
        maxFetches: Number(flags.fetches ?? 60),
        maxQueries: Number(flags.queries ?? 12),
        autoApprove: flags.auto !== false,
      });
      console.log("\nRun finished:", stats);
      await printStatus(db, exam);
    } else if (cmd === "radar") {
      const r = await runRadar(db, exam);
      console.log(`Radar checked ${r.checked} page(s); ${r.changes} change(s).`);
    } else if (cmd === "remap") {
      const p = new Pipeline(db, { examId: exam });
      await p.init();
      console.log(`Matched ${await p.remapPending()} waiting question(s) to topics again.`);
    } else if (cmd === "reparse") {
      console.log(await reparseAll(db, exam));
    } else if (cmd === "add") {
      const p = new Pipeline(db, { examId: exam });
      await p.init();
      let n = 0;
      for (const u of pos) if (await p.addSource(u, { relevance: 100, depth: 0 })) n++;
      console.log(`Added ${n} of ${pos.length} URL(s). Run: pnpm acquire run`);
    } else if (cmd === "import") {
      await importOne(db, exam, pos[0], flags.title as string | undefined);
    } else if (cmd === "status") {
      await printStatus(db, exam);
    } else {
      console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]);
    }
  } finally {
    await closeOcr();
    await close();
  }
}

async function importOne(
  db: ReturnType<typeof createDb>["db"],
  exam: string,
  target: string | undefined,
  title?: string,
) {
  if (!target) throw new Error("Give a file path or URL to import.");
  const p = new Pipeline(db, { examId: exam, autoApprove: true });
  await p.init();
  await p.startRun("import");
  if (/^https?:/i.test(target)) {
    await p.addSource(target, { title, relevance: 100, depth: 0 });
    const [src] = await db
      .select()
      .from(acqSources)
      .where(and(eq(acqSources.examId, exam), eq(acqSources.canonicalUrl, canonicalUrl(target))));
    if (!src) throw new Error("That address is not allowed for this exam (blocked domain?).");
    await p.processSource(src);
  } else {
    const file = resolve(target);
    const body = readFileSync(file);
    const ex = await extract(body, file.endsWith(".pdf") ? "application/pdf" : "text/html", file);
    const url = `file://${sha256(body).slice(0, 16)}/${basename(file)}`;
    const [src] = await db
      .insert(acqSources)
      .values({
        examId: exam,
        canonicalUrl: url,
        domain: "local-file",
        publisher: "You",
        sourceType: "user_submitted",
        accessType: "user-submitted",
        title: title ?? basename(file),
        state: "extracted",
        fetchedAt: new Date(),
        snapshotPath: file,
        extractionMethod: ex.method,
        pageCount: ex.pages.length,
        textChars: ex.pages.join("").length,
        relevance: 100,
      })
      .onConflictDoUpdate({
        target: [acqSources.examId, acqSources.canonicalUrl],
        set: { fetchedAt: new Date() },
      })
      .returning();
    const n = await p.parseSource(src!.id, ex.pages, {
      sourceType: "user_submitted",
      title: title ?? basename(file),
      url,
      year: null,
      session: null,
    });
    await db
      .update(acqSources)
      .set({ questionsFound: n, state: n ? "parsed" : "extracted" })
      .where(eq(acqSources.id, src!.id));
  }
  await p.finishRun("finished");
  console.log("Import finished:", p.stats);
}

async function printStatus(db: ReturnType<typeof createDb>["db"], exam: string) {
  const states = await db
    .select({ state: acqSources.state, n: sql<number>`count(*)::int` })
    .from(acqSources)
    .where(eq(acqSources.examId, exam))
    .groupBy(acqSources.state);
  const cands = await db
    .select({
      state: acqQuestions.state,
      cls: acqQuestions.provenanceClass,
      n: sql<number>`count(*)::int`,
    })
    .from(acqQuestions)
    .where(eq(acqQuestions.examId, exam))
    .groupBy(acqQuestions.state, acqQuestions.provenanceClass);
  const cov = await coverage(db, exam);
  const fails = await db
    .select({ target: acqEvents.target, message: acqEvents.message, stage: acqEvents.stage })
    .from(acqEvents)
    .where(and(eq(acqEvents.examId, exam), eq(acqEvents.ok, false)))
    .orderBy(desc(acqEvents.at))
    .limit(8);
  console.log("\nSources by state:", Object.fromEntries(states.map((s) => [s.state, s.n])));
  console.log("Extracted questions:");
  for (const c of cands) console.log(`  ${c.state.padEnd(15)} ${c.cls.padEnd(30)} ${c.n}`);
  console.log(
    `Coverage: ${cov.topicsWithNone} of ${cov.topicCount} topics have no questions, ${cov.topicsWithFew} have 1-2.`,
  );
  console.log(
    "Years with questions:",
    cov.years.map((y) => `${y.year ?? "unknown"}: ${y.n}`).join(", ") || "none",
  );
  if (fails.length) {
    console.log("Recent failures:");
    for (const f of fails) console.log(`  [${f.stage}] ${f.target}\n     ${f.message}`);
  }
}

/** Draft a profile for a new exam: find its official site by search, then write YAML to edit. */
async function draftProfile(exam: string, name: string, domain?: string) {
  if (!name) throw new Error('Give the exam name: --name "JEE Main"');
  const file = profilePath(exam);
  if (existsSync(file)) throw new Error(`${file} already exists; edit it instead.`);
  let official = domain ? [domain] : [];
  if (!official.length) {
    const r = await search(searchProviders(), `${name} official website`);
    const hosts = r.hits
      .map((h) => new URL(h.url).hostname)
      .filter((h) => /\.(gov|nic|ac|edu|org)\.in$|\.gov$|\.edu$/.test(h));
    official = [...new Set(hosts)].slice(0, 3);
    console.log(
      official.length
        ? `Official site guesses: ${official.join(", ")}`
        : "Could not guess the official site; add it by hand.",
    );
  }
  const profile = {
    examId: exam,
    names: [name],
    officialDomains: official,
    seeds: official.map((d) => ({ url: `https://${d}/`, kind: "listing", monitor: true })),
    searchQueries: [
      "{exam} previous year question paper {year}",
      "{exam} question paper {year} pdf",
      "{exam} memory based questions {year}",
      "{exam} answer key {year}",
      "{exam} official notification {year}",
      "{exam} syllabus pdf",
      "{exam} sample paper pdf",
      "{exam} {subject} questions",
    ],
    years: Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i),
    relevanceKeywords: {
      strong: [name.toLowerCase()],
      medium: [
        "question paper",
        "previous year",
        "pyq",
        "answer key",
        "sample paper",
        "syllabus",
        "notification",
        "memory based",
        "solved paper",
      ],
      weak: [],
    },
    excludeKeywords: [],
    knownThirdParty: [],
    blockedDomains: [
      "facebook.com",
      "instagram.com",
      "twitter.com",
      "x.com",
      "t.me",
      "telegram.me",
      "whatsapp.com",
      "wa.me",
      "linkedin.com",
      "accounts.google.com",
      "forms.gle",
      "youtube.com",
      "amazon.in",
      "amazon.com",
      "quora.com",
      "scribd.com",
    ],
    limits: { maxSources: 400, maxDepth: 2, perDomainDelayMs: 2500 },
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    `# Drafted by pnpm acquire profile. Check officialDomains and seeds, then run: pnpm acquire run --exam ${exam}\n` +
      stringify(profile),
  );
  console.log(
    `Wrote ${file}. The exam also needs its exam.yaml and syllabus in the same folder for topic mapping.`,
  );
}

if (isMain(import.meta.url)) {
  main().catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
}
