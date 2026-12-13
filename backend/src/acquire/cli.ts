/**
 * pnpm acquire <command> [options]
 *
 *   run      [--exam imu-cet] [--fetches 60] [--queries 12] [--no-auto]
 *            Discover, fetch, extract, parse and store. Repeat to go further:
 *            each run continues where the last one stopped.
 *   radar    [--exam imu-cet]       Check official pages for new notices.
 *   reparse  [--exam imu-cet]       Re-run the parser over saved snapshots.
 *   remap-all [--exam imu-cet]      Re-place every collected question in a topic (subject codes, rules).
 *   class11  [--exam imu-cet] [--limit N] [--dry]  Careful move of questions into the Class 11
 *                                   chapters: keywords find candidates, the AI decides, unsure ones
 *                                   go to the review queue (CSV of every decision in backups/).
 *   classify [--exam imu-cet] [--limit 150]  Ask the AI to place questions in "Not sorted yet";
 *                                   proposals go to Content → Topic mapping for review.
 *   rebuild  [--exam imu-cet]       Retire the collected bank and rebuild it from every stored source
 *                                   (archives candidates, keeps history; back up the database first).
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
import { closeOcr } from "./extract";
import { importFile, importLink } from "./import";
import { Pipeline, reparseAll, runAcquisition } from "./pipeline";
import { draftProfileFor, profilePath } from "./profile";
import { runRadar } from "./radar";
import { search, searchProviders } from "./search";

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
    } else if (cmd === "remap-all") {
      const { Pipeline } = await import("./pipeline");
      const p = new Pipeline(db, { examId: exam });
      await p.init();
      console.log(JSON.stringify(await p.remapAll(), null, 1));
    } else if (cmd === "class11") {
      const { resortClass11 } = await import("./class11");
      const r = await resortClass11(db, exam, {
        limit: flags.limit ? Number(flags.limit) : undefined,
        dry: flags.dry === true,
      });
      console.log(JSON.stringify(r, null, 1));
    } else if (cmd === "classify") {
      const { classifyQuestion, loadTaxonomy } = await import("../modules/classify");
      const { questions } = await import("../db/schema");
      const { and, eq, like } = await import("drizzle-orm");
      const tax = await loadTaxonomy(db, exam);
      const qs = await db
        .select()
        .from(questions)
        .where(
          and(
            eq(questions.examId, exam),
            eq(questions.active, true),
            like(questions.topicId, "unsorted-%"),
          ),
        )
        .limit(Number(flags.limit ?? 150));
      const tally: Record<string, number> = {};
      for (const q of qs) {
        const r = await classifyQuestion(db, tax, {
          id: q.id,
          stem: q.stem,
          options: q.options,
          answerKey: q.answerKey,
          explanation: q.explanation,
          year: q.year,
        });
        const k = r.valid ? (r.band ?? "none") : r.provider === "none" ? "no_provider" : "invalid";
        tally[k] = (tally[k] ?? 0) + 1;
        if (tally.no_provider && tally.no_provider >= 3) break; // every provider is resting: stop, try later
      }
      console.log(JSON.stringify({ asked: qs.length, ...tally }));
    } else if (cmd === "rebuild") {
      const { rebuildBank } = await import("./rebuild");
      console.log(JSON.stringify(await rebuildBank(db, exam), null, 1));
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
  const r = /^https?:/i.test(target)
    ? await importLink(db, exam, target, title)
    : await importFile(db, exam, {
        body: readFileSync(resolve(target)),
        filename: basename(target),
        title,
      });
  console.log("Import finished:", r);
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
  const profile = draftProfileFor(exam, name, official);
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
