/**
 * Backup and restore of everything the learner made: profile, progress,
 * attempts and answers, mistakes, focus time and their PDFs' text. Exam
 * content is not included; it comes from the content files and the
 * question finder, so restore expects the same questions to exist.
 */
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { HttpError, parse } from "../lib/http";

/** Parents before children (restore order); delete runs in reverse. */
export const USER_TABLES = [
  "users",
  "topic_progress",
  "test_attempts",
  "attempt_questions",
  "answer_attempts",
  "student_mistakes",
  "focus_sessions",
  "study_docs",
  "saved_links",
  "plan_overrides",
  "plan_history",
  "topic_notes",
  "flashcards",
  "telegram_links",
  "telegram_items",
] as const;

export const BACKUP_FORMAT = "studyos-backup";
export const BACKUP_VERSION = 1;

const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  createdAt: z.string(),
  tables: z.record(z.enum(USER_TABLES), z.array(z.record(z.string(), z.unknown()))),
});

async function rowsOf(db: Db, table: string) {
  const r = (await db.execute(
    sql.raw(`select coalesce(json_agg(t), '[]'::json) as rows from ${table} t`),
  )) as unknown as { rows: { rows: unknown[] }[] } | { rows: unknown[] }[];
  return (Array.isArray(r) ? r : r.rows)[0]!.rows as Record<string, unknown>[];
}

export function backupRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/backup", async (_req, reply) => {
    const tables: Record<string, unknown[]> = {};
    for (const t of USER_TABLES) tables[t] = await rowsOf(db, t);
    const day = new Date().toISOString().slice(0, 10);
    reply.header("content-disposition", `attachment; filename="studyos-backup-${day}.json"`);
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
      tables,
    };
  });

  /** Replaces all learner data with the backup's, in one transaction. */
  app.post("/api/backup/restore", { bodyLimit: 200 * 1024 * 1024 }, async (req) => {
    const b = parse(backupSchema, req.body);
    const counts: Record<string, number> = {};
    try {
      await db.transaction(async (tx) => {
        for (const t of [...USER_TABLES].reverse()) await tx.execute(sql.raw(`delete from ${t}`));
        for (const t of USER_TABLES) {
          const rows = b.tables[t] ?? [];
          counts[t] = rows.length;
          if (!rows.length) continue;
          await tx.execute(
            sql`insert into ${sql.raw(t)} select * from json_populate_recordset(null::${sql.raw(t)}, ${JSON.stringify(rows)}::json)`,
          );
        }
      });
    } catch (e) {
      const msg = (e as { cause?: { message?: string } }).cause?.message ?? (e as Error).message;
      throw new HttpError(
        400,
        "restore_failed",
        `Nothing was changed. The backup could not be loaded: ${msg}`,
      );
    }
    return { ok: true, counts };
  });
}
