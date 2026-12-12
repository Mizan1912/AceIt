/**
 * Your own character pictures (Setup → My characters). The files are kept only
 * on this PC in storage/characters, served to this app alone, never uploaded
 * anywhere and never sent to an AI provider.
 */
import type { FastifyInstance } from "fastify";
import { and, asc, eq } from "drizzle-orm";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Db } from "../db/client";
import { customCharacters } from "../db/schema";
import { STORAGE_DIR } from "../acquire/pipeline";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { imageExt } from "./answers";

export const CHARACTER_DIR = join(STORAGE_DIR, "characters");
const MAX = 5 * 1024 * 1024;
const idParam = z.object({ id: z.uuid() });

export function characterRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/characters", async () => {
    const p = await requireProfile(db);
    const rows = await db
      .select()
      .from(customCharacters)
      .where(eq(customCharacters.userId, p.id))
      .orderBy(asc(customCharacters.createdAt));
    return { characters: rows.map((r) => ({ ...r, url: `/api/characters/${r.id}/image` })) };
  });

  app.post("/api/characters", { bodyLimit: MAX }, async (req) => {
    const p = await requireProfile(db);
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(40) }), req.query);
    const body = req.body as Buffer;
    const ext = imageExt(body);
    if (!ext) throw new HttpError(400, "not_image", "Choose a PNG, JPEG or WebP picture.");
    mkdirSync(CHARACTER_DIR, { recursive: true });
    const [row] = await db
      .insert(customCharacters)
      .values({ userId: p.id, name, file: "pending" })
      .returning();
    const file = `${row!.id}.${ext}`;
    writeFileSync(join(CHARACTER_DIR, file), body);
    await db.update(customCharacters).set({ file }).where(eq(customCharacters.id, row!.id));
    return { ...row!, file, url: `/api/characters/${row!.id}/image` };
  });

  app.patch("/api/characters/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(idParam, req.params);
    const b = parse(
      z
        .object({
          name: z.string().trim().min(1).max(40).optional(),
          scale: z.number().min(0.5).max(3).optional(),
          offsetX: z.number().min(-50).max(50).optional(),
          offsetY: z.number().min(-50).max(50).optional(),
        })
        .strict(),
      req.body,
    );
    const [row] = await db
      .update(customCharacters)
      .set(b)
      .where(and(eq(customCharacters.id, id), eq(customCharacters.userId, p.id)))
      .returning();
    if (!row) throw notFound("Character");
    return row;
  });

  app.delete("/api/characters/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(idParam, req.params);
    const [row] = await db
      .delete(customCharacters)
      .where(and(eq(customCharacters.id, id), eq(customCharacters.userId, p.id)))
      .returning();
    if (!row) throw notFound("Character");
    rmSync(join(CHARACTER_DIR, row.file), { force: true });
    return { ok: true };
  });

  app.get("/api/characters/:id/image", async (req, reply) => {
    const p = await requireProfile(db);
    const { id } = parse(idParam, req.params);
    const [row] = await db
      .select()
      .from(customCharacters)
      .where(and(eq(customCharacters.id, id), eq(customCharacters.userId, p.id)));
    if (!row) throw notFound("Character");
    let body: Buffer;
    try {
      body = readFileSync(join(CHARACTER_DIR, row.file));
    } catch {
      throw notFound("Character picture");
    }
    const ext = row.file.split(".").pop()!;
    return reply
      .header("content-type", ext === "jpg" ? "image/jpeg" : `image/${ext}`)
      .header("cache-control", "private, max-age=3600")
      .send(body);
  });
}
