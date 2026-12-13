/**
 * Your own backgrounds (Setup → My backgrounds): a picture or a short looping
 * video behind every screen, or behind one kind of screen. Files are kept only
 * in storage/backgrounds on the machine running StudyOS, served to this app
 * alone and never sent anywhere else.
 */
import type { FastifyInstance } from "fastify";
import { and, desc, eq } from "drizzle-orm";
import { filesInDb, loadFile, removeFile, saveFile } from "../lib/files";
import { join } from "node:path";
import { z } from "zod";
import type { Db } from "../db/client";
import { customBackgrounds } from "../db/schema";
import { STORAGE_DIR } from "../acquire/pipeline";
import { HttpError, notFound, parse } from "../lib/http";
import { requireProfile } from "../lib/user";
import { imageExt } from "./answers";

export const BACKGROUND_DIR = join(STORAGE_DIR, "backgrounds");
const MAX = 40 * 1024 * 1024;
const SCENES = ["all", "garden", "deck", "arena", "lair", "stars", "archive", "harbor"] as const;
const idParam = z.object({ id: z.uuid() });

/** webm or mp4 from the first bytes, else null. */
export function videoExt(b: Buffer): "webm" | "mp4" | null {
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)
    return "webm";
  if (b.length > 12 && b.toString("latin1", 4, 8) === "ftyp") return "mp4";
  return null;
}
const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  webm: "video/webm",
  mp4: "video/mp4",
};
const dto = (r: typeof customBackgrounds.$inferSelect) => ({
  ...r,
  url: `/api/backgrounds/${r.id}/file`,
});

export function backgroundRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/backgrounds", async () => {
    const p = await requireProfile(db);
    const rows = await db
      .select()
      .from(customBackgrounds)
      .where(eq(customBackgrounds.userId, p.id))
      .orderBy(desc(customBackgrounds.createdAt));
    return { backgrounds: rows.map(dto) };
  });

  app.post("/api/backgrounds", { bodyLimit: MAX }, async (req) => {
    const p = await requireProfile(db);
    const q = parse(
      z.object({
        name: z.string().trim().min(1).max(40),
        scene: z.enum(SCENES).default("all"),
      }),
      req.query,
    );
    const body = req.body as Buffer;
    const img = imageExt(body);
    const vid = img ? null : videoExt(body);
    if (!img && !vid)
      throw new HttpError(
        400,
        "not_media",
        "Choose a PNG, JPEG or WebP picture, or a WebM or MP4 video.",
      );
    if (img && body.length > 12 * 1024 * 1024)
      throw new HttpError(400, "too_big", "Pictures can be up to 12 MB.");
    // On a cloud host files live in the 1 GB database, so videos stay small there.
    if (filesInDb() && body.length > 25 * 1024 * 1024)
      throw new HttpError(400, "too_big", "On the online server, videos can be up to 25 MB.");
    const [row] = await db
      .insert(customBackgrounds)
      .values({
        userId: p.id,
        name: q.name,
        scene: q.scene,
        kind: img ? "image" : "video",
        file: "pending",
      })
      .returning();
    const file = `${row!.id}.${img ?? vid}`;
    await saveFile(db, join(BACKGROUND_DIR, file), body);
    const [done] = await db
      .update(customBackgrounds)
      .set({ file })
      .where(eq(customBackgrounds.id, row!.id))
      .returning();
    return dto(done!);
  });

  app.patch("/api/backgrounds/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(idParam, req.params);
    const b = parse(
      z
        .object({
          name: z.string().trim().min(1).max(40).optional(),
          scene: z.enum(SCENES).optional(),
          focusY: z.number().min(0).max(100).optional(),
          dim: z.number().min(0).max(0.8).optional(),
        })
        .strict(),
      req.body,
    );
    const [row] = await db
      .update(customBackgrounds)
      .set(b)
      .where(and(eq(customBackgrounds.id, id), eq(customBackgrounds.userId, p.id)))
      .returning();
    if (!row) throw notFound("Background");
    return dto(row);
  });

  app.delete("/api/backgrounds/:id", async (req) => {
    const p = await requireProfile(db);
    const { id } = parse(idParam, req.params);
    const [row] = await db
      .delete(customBackgrounds)
      .where(and(eq(customBackgrounds.id, id), eq(customBackgrounds.userId, p.id)))
      .returning();
    if (!row) throw notFound("Background");
    await removeFile(db, join(BACKGROUND_DIR, row.file));
    return { ok: true };
  });

  /** Serves the file, with byte ranges so videos can loop and seek on phones. */
  app.get("/api/backgrounds/:id/file", async (req, reply) => {
    const p = await requireProfile(db);
    const { id } = parse(idParam, req.params);
    const [row] = await db
      .select()
      .from(customBackgrounds)
      .where(and(eq(customBackgrounds.id, id), eq(customBackgrounds.userId, p.id)));
    if (!row) throw notFound("Background");
    const data = await loadFile(db, join(BACKGROUND_DIR, row.file));
    if (!data) throw notFound("Background file");
    const size = data.length;
    const type = MIME[row.file.split(".").pop()!] ?? "application/octet-stream";
    reply
      .header("content-type", type)
      .header("accept-ranges", "bytes")
      .header("cache-control", "private, max-age=86400");
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
    if (m && (m[1] || m[2])) {
      let start = m[1] ? Number(m[1]) : size - Number(m[2]);
      let end = m[1] && m[2] ? Number(m[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end) return reply.code(416).header("content-range", `bytes */${size}`).send();
      return reply
        .code(206)
        .header("content-range", `bytes ${start}-${end}/${size}`)
        .header("content-length", end - start + 1)
        .send(data.subarray(start, end + 1));
    }
    return reply.header("content-length", size).send(data);
  });
}
