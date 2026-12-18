/**
 * pnpm worker [--scheduled]
 *
 * The cloud worker: does the heavy jobs a small free server cannot (reading
 * scanned papers takes ~700 MB of memory). Runs on GitHub Actions
 * (.github/workflows/cloud-worker.yml) against the same database as the server,
 * and can run on any computer with DATABASE_URL set.
 *
 * - Takes queued rows from cloud_jobs, oldest first, until none are left.
 * - --scheduled also queues the regular jobs first: checking official pages
 *   (Exam Radar) and, when STUDYOS_CRAWL_ON_SCHEDULE=1, collecting papers.
 *
 * GitHub Actions logs of a public repository are public, so this prints only
 * "[worker]" lines with the job kind and counts: never titles, links or text.
 */
import { and, eq, lt, sql } from "drizzle-orm";
import { createDb } from "./db/client";
import { cloudJobs } from "./db/schema";
import { loadFile, removeFile } from "./lib/files";
import { currentProfile } from "./lib/user";
import { runAcquisition } from "./acquire/pipeline";
import { runRadar } from "./acquire/radar";
import { importFile } from "./acquire/import";
import { autoSort, pumpSorts } from "./modules/sorting";

const say = (m: string) => console.log(`[worker] ${m}`);
const quiet = () => {};
const STOP_AFTER_MS = 50 * 60_000;

type Job = typeof cloudJobs.$inferSelect;

async function runOne(db: ReturnType<typeof createDb>["db"], job: Job): Promise<string> {
  const p = job.payload;
  const examId = job.examId ?? (await currentProfile(db))?.examId;
  switch (job.kind) {
    case "acquire": {
      if (!examId) throw new Error("No exam chosen yet.");
      const since = new Date();
      await runAcquisition(db, {
        examId,
        maxFetches: typeof p.fetches === "number" ? p.fetches : 40,
        maxQueries: typeof p.queries === "number" ? p.queries : 10,
        autoApprove: true,
        log: quiet,
      });
      await autoSort(db, examId, since, "collection", { pump: false });
      return "Collection run finished.";
    }
    case "radar": {
      if (!examId) throw new Error("No exam chosen yet.");
      await runRadar(db, examId, quiet);
      return "Official pages checked.";
    }
    case "import-file": {
      if (!examId) throw new Error("No exam chosen yet.");
      const body = await loadFile(db, String(p.path));
      if (!body) throw new Error("The uploaded file is missing.");
      const since = new Date();
      const r = await importFile(db, examId, {
        body,
        filename: String(p.filename),
        title: typeof p.title === "string" ? p.title : undefined,
      });
      if (typeof p.year === "number" && r.sourceId) {
        const { declarePaper } = await import("./modules/papers");
        await declarePaper(db, examId, r.sourceId, {
          year: p.year,
          session: typeof p.session === "string" ? p.session : null,
        });
      }
      if (r.added + r.toReview > 0) await autoSort(db, examId, since, "upload", { pump: false });
      const counts = `${r.found} questions found: ${r.added} added to practice, ${r.toReview} waiting for review.`;
      return r.note ? `${counts} ${r.note}` : counts;
    }
    case "library-doc": {
      const body = await loadFile(db, String(p.path));
      if (!body) throw new Error("The uploaded file is missing.");
      const { addStudyDoc } = await import("./modules/tutor");
      const r = await addStudyDoc(db, {
        title: String(p.title),
        filename: typeof p.filename === "string" ? p.filename : undefined,
        body,
      });
      await removeFile(db, String(p.path));
      return `Added to your library: ${r.pageCount} pages.`;
    }
    default:
      throw new Error(`Unknown job ${job.kind}.`);
  }
}

process.on("uncaughtException", (e) => {
  const err = e as Error & { code?: string };
  say(
    `crashed: ${err.code ?? err.name}: ${err.message.split("\n")[0]!.replace(/postgres(ql)?:\/\/\S+/g, "<database>").slice(0, 160)}`,
  );
  process.exit(1);
});
const { db, close } = createDb();
const began = Date.now();
try {
  // A worker that died mid-job leaves it "running": give it another go after 2 hours.
  await db
    .update(cloudJobs)
    .set({ state: "queued" })
    .where(
      and(
        eq(cloudJobs.state, "running"),
        lt(cloudJobs.startedAt, new Date(Date.now() - 2 * 3_600_000)),
      ),
    );
  if (process.argv.includes("--scheduled")) {
    const examId = (await currentProfile(db))?.examId ?? null;
    const kinds: ("radar" | "acquire")[] = ["radar"];
    if (process.env.STUDYOS_CRAWL_ON_SCHEDULE === "1") kinds.push("acquire");
    for (const kind of kinds) {
      const [waiting] = await db
        .select({ id: cloudJobs.id })
        .from(cloudJobs)
        .where(and(eq(cloudJobs.kind, kind), eq(cloudJobs.state, "queued")));
      if (!waiting) await db.insert(cloudJobs).values({ kind, examId });
    }
  }
  let done = 0;
  let failed = 0;
  while (Date.now() - began < STOP_AFTER_MS) {
    const claimed = (await db.execute(sql`
      update cloud_jobs set state = 'running', started_at = now()
      where id = (select id from cloud_jobs where state = 'queued'
                  order by created_at limit 1 for update skip locked)
      returning id`)) as unknown as { id: string }[] | { rows: { id: string }[] };
    const id = (Array.isArray(claimed) ? claimed : claimed.rows)[0]?.id;
    if (!id) break;
    const [job] = await db.select().from(cloudJobs).where(eq(cloudJobs.id, id));
    try {
      const message = await runOne(db, job!);
      await db
        .update(cloudJobs)
        .set({ state: "done", message, finishedAt: new Date() })
        .where(eq(cloudJobs.id, id));
      done++;
      say(`${job!.kind}: done`);
    } catch (e) {
      await db
        .update(cloudJobs)
        .set({
          state: "failed",
          message: (e as Error).message.slice(0, 300),
          finishedAt: new Date(),
        })
        .where(eq(cloudJobs.id, id));
      failed++;
      say(`${job!.kind}: failed`);
    }
  }
  // Question sorting (light, but it may have waited for the free AI limit).
  const left = STOP_AFTER_MS - (Date.now() - began);
  if (left > 60_000) await pumpSorts(db, Math.floor(left / 60_000), () => say("sorting questions"));
  say(`finished: ${done} done, ${failed} failed, ${Math.round((Date.now() - began) / 1000)} s`);
} catch (e) {
  // Public log: the kind of error only, never the connection string or data.
  const err = e as Error & { code?: string };
  say(
    `stopped with an error: ${err.code ?? err.name}: ${err.message.split("\n")[0]!.replace(/postgres(ql)?:\/\/\S+/g, "<database>").slice(0, 160)}`,
  );
  process.exitCode = 1;
} finally {
  await close().catch(() => {});
}
process.exit(process.exitCode ?? 0);
