/**
 * Heavy jobs on a small cloud server.
 *
 * Reading a scanned paper takes about 700 MB of memory (measured), more than a
 * free 512 MB server has. With STUDYOS_HEAVY=worker the API saves the file,
 * adds a row to cloud_jobs and asks GitHub Actions to start the cloud worker
 * (.github/workflows/cloud-worker.yml), which runs `pnpm worker` on a GitHub
 * computer with plenty of memory, reading and writing the same database.
 *
 * Starting the worker right away needs GITHUB_DISPATCH_TOKEN (a fine-grained
 * token allowed to run Actions on this one repository) and GITHUB_REPO. Without
 * them, jobs wait for the worker's next scheduled run.
 */
import { desc } from "drizzle-orm";
import type { Db } from "../db/client";
import { cloudJobs } from "../db/schema";

export type CloudJobKind = "acquire" | "radar" | "import-file" | "library-doc";

export const heavyOnWorker = (env = process.env) => env.STUDYOS_HEAVY === "worker";

export async function queueJob(
  db: Db,
  kind: CloudJobKind,
  examId: string | null,
  payload: Record<string, unknown> = {},
) {
  const [row] = await db.insert(cloudJobs).values({ kind, examId, payload }).returning();
  const started = await kickWorker();
  return { id: row!.id, started };
}

/** Ask GitHub to start the cloud worker now. Never throws; false when it could not. */
export async function kickWorker(env = process.env, f: typeof fetch = fetch): Promise<boolean> {
  const token = env.GITHUB_DISPATCH_TOKEN;
  const repo = env.GITHUB_REPO;
  if (!token || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return false;
  try {
    const res = await f(
      `https://api.github.com/repos/${repo}/actions/workflows/cloud-worker.yml/dispatches`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "studyos-server",
        },
        body: JSON.stringify({ ref: env.GITHUB_REF_NAME || "main" }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    return res.status === 204;
  } catch {
    return false;
  }
}

export async function recentJobs(db: Db, limit = 10) {
  return db.select().from(cloudJobs).orderBy(desc(cloudJobs.createdAt)).limit(limit);
}
