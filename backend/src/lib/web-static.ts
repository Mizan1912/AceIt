/**
 * Serves the built web app from the API itself (STUDYOS_WEB_DIR), so one free
 * cloud service runs both. Any page that is not a file gets index.html, and
 * the app routes itself. Files under /assets/ have hashed names: cached a year.
 */
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { FastifyInstance } from "fastify";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

export function serveWebApp(app: FastifyInstance, dir = process.env.STUDYOS_WEB_DIR) {
  if (!dir) return;
  const root = normalize(dir);
  app.setNotFoundHandler(async (req, reply) => {
    const path = decodeURIComponent(req.url.split("?")[0]!);
    if ((req.method !== "GET" && req.method !== "HEAD") || path.startsWith("/api/"))
      return reply.code(404).send({ error: "not_found", message: "Not found." });
    let file = normalize(join(root, path));
    if (file !== root && !file.startsWith(root + sep)) return reply.code(404).send();
    const found = await stat(file).then(
      (s) => s.isFile(),
      () => false,
    );
    if (!found) file = join(root, "index.html");
    const ext = extname(file);
    const cache = path.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : ext === ".html" || path === "/sw.js"
        ? "no-cache"
        : "public, max-age=86400";
    return reply
      .header("content-type", TYPES[ext] ?? "application/octet-stream")
      .header("cache-control", cache)
      .send(await readFile(file));
  });
}
