/**
 * Where StudyOS keeps files (fetched papers, uploads, figures, your pictures).
 *
 * - On a PC (default): plain files under storage/.
 * - On a free cloud host whose disk is wiped on restart: STUDYOS_FILES=db keeps
 *   them in the stored_files table instead, so they live with the database.
 *
 * Rows elsewhere still hold a path (e.g. acq_sources.snapshot_path). The key in
 * the database is the part of that path under storage/, so a path written on
 * the laptop ("D:\AceIt\storage\acquired\x.pdf") finds the same file in the cloud.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { storedFiles } from "../db/schema";

export const STORAGE_DIR =
  process.env.STUDYOS_STORAGE_DIR ?? fileURLToPath(new URL("../../../storage", import.meta.url));

export const filesInDb = (env = process.env) => env.STUDYOS_FILES === "db";

const ROOTS = /(?:^|\/)((?:acquired|uploads|radar|figures|backgrounds|characters|library)\/.+)$/;

/** The storage key for a path: "acquired/imu-cet/ab12.pdf". */
export function fileKey(path: string): string {
  const slashed = path.split("\\").join("/");
  const m = ROOTS.exec(slashed);
  if (m) return m[1]!;
  return relative(STORAGE_DIR, path).split(sep).join("/");
}

export async function saveFile(db: Db, path: string, body: Buffer): Promise<void> {
  if (filesInDb()) {
    const key = fileKey(path);
    await db
      .insert(storedFiles)
      .values({ key, body, size: body.length })
      .onConflictDoUpdate({
        target: storedFiles.key,
        set: { body, size: body.length, updatedAt: new Date() },
      });
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}

/** The file's bytes, or null when it is gone. Falls back to disk in database mode. */
export async function loadFile(db: Db, path: string): Promise<Buffer | null> {
  if (filesInDb()) {
    const [row] = await db
      .select({ body: storedFiles.body })
      .from(storedFiles)
      .where(eq(storedFiles.key, fileKey(path)));
    if (row) return Buffer.from(row.body);
  }
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
}

export async function removeFile(db: Db, path: string): Promise<void> {
  if (filesInDb()) await db.delete(storedFiles).where(eq(storedFiles.key, fileKey(path)));
  rmSync(path, { force: true });
}
