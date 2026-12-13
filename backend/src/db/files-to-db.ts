/**
 * pnpm files:to-db — copy every file under storage/ into the stored_files table,
 * so a cloud server (STUDYOS_FILES=db) has your papers, uploads and pictures.
 * Safe to repeat: files already there are replaced with the same bytes.
 * Point DATABASE_URL at the database to fill (e.g. the cloud one) before running.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createDb } from "./client";
import { storedFiles } from "./schema";
import { fileKey, STORAGE_DIR } from "../lib/files";

const ROOTS = ["acquired", "uploads", "radar", "figures", "backgrounds", "characters", "library"];

function* walk(dir: string): Generator<string> {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const n of names) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const { db, close } = createDb();
let count = 0;
let bytes = 0;
for (const root of ROOTS) {
  for (const path of walk(join(STORAGE_DIR, root))) {
    const body = readFileSync(path);
    await db
      .insert(storedFiles)
      .values({ key: fileKey(path), body, size: body.length })
      .onConflictDoUpdate({
        target: storedFiles.key,
        set: { body, size: body.length, updatedAt: new Date() },
      });
    count++;
    bytes += body.length;
  }
}
console.log(`Copied ${count} files (${(bytes / 1048576).toFixed(1)} MB) into the database.`);
await close();
