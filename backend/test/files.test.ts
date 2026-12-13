import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { storedFiles } from "../src/db/schema";
import { fileKey, loadFile, removeFile, saveFile } from "../src/lib/files";

const url =
  process.env.TEST_DATABASE_URL ?? "postgres://studyos:studyos@localhost:5433/studyos_test";
const { db, close } = createDb(url);

describe("file keys", () => {
  it("finds the same file from a laptop path and a server path", () => {
    expect(fileKey("D:\\AceIt\\storage\\acquired\\imu-cet\\ab12.pdf")).toBe(
      "acquired/imu-cet/ab12.pdf",
    );
    expect(fileKey("/data/storage/acquired/imu-cet/ab12.pdf")).toBe("acquired/imu-cet/ab12.pdf");
    expect(fileKey("/data/storage/figures/q1.png")).toBe("figures/q1.png");
  });
});

describe("files in the database (STUDYOS_FILES=db)", () => {
  const path = "/nowhere/storage/figures/files-test-x1.png";
  beforeAll(async () => {
    await runMigrations(db);
    process.env.STUDYOS_FILES = "db";
  });
  afterAll(async () => {
    delete process.env.STUDYOS_FILES;
    await db.delete(storedFiles).where(eq(storedFiles.key, "figures/files-test-x1.png"));
    await close();
  });

  it("saves, reads back, replaces and removes a file", async () => {
    await saveFile(db, path, Buffer.from("first"));
    expect((await loadFile(db, path))?.toString()).toBe("first");
    await saveFile(db, path, Buffer.from("second"));
    expect((await loadFile(db, path))?.toString()).toBe("second");
    await removeFile(db, path);
    expect(await loadFile(db, path)).toBeNull();
  });
});
