import { isMain } from "../lib/is-main";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb, type Db } from "./client";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../../drizzle", import.meta.url));

export async function runMigrations(db: Db) {
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}

if (isMain(import.meta.url)) {
  const { db, close } = createDb();
  await runMigrations(db);
  await close();
  console.log("Migrations applied.");
}
