/**
 * Single-user login, required whenever StudyOS is reachable from the internet
 * (STUDYOS_AUTH=required, set by the production setup).
 *
 * - First run: the password is chosen in the app, and only with the one-time
 *   STUDYOS_SETUP_TOKEN from the server's secrets, so nobody who finds the
 *   address first can claim it.
 * - Passwords: at least 12 characters, stored as a scrypt hash with a salt.
 * - Sessions: random 32-byte token in an httpOnly, SameSite=Strict cookie
 *   (Secure over HTTPS); only its SHA-256 is stored; 30 days.
 * - Login attempts are rate-limited per address and overall.
 * - CSRF: every state-changing request must carry the X-StudyOS header, which
 *   another site cannot add without a CORS preflight that the server refuses.
 * - The Android app runs from its own origin (https://localhost), where the
 *   server's cookie is a third-party cookie. It asks for the session token in
 *   the login answer (X-StudyOS-App: 1), keeps it on the phone and sends it as
 *   "Authorization: Bearer". Pictures and videos (plain <img>/<video> GETs) may
 *   carry it as ?access_token=, which the server's log hides.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { eq, lt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { authSecret, authSessions } from "../db/schema";
import { HttpError, parse } from "../lib/http";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const COOKIE = "studyos_sid";
const SESSION_DAYS = 30;
const OPEN = new Set([
  "/api/health",
  "/api/ping",
  "/api/auth/status",
  "/api/auth/login",
  "/api/auth/setup",
]);

export const authRequired = (env = process.env) => env.STUDYOS_AUTH === "required";

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, salt, key] = stored.split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), want.length);
  return timingSafeEqual(got, want);
}
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const tokenOf = (req: FastifyRequest) => {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim() || null;
  if (req.method === "GET") {
    const q = (req.query as Record<string, unknown> | undefined)?.access_token;
    if (typeof q === "string" && q) return q;
  }
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return decodeURIComponent(v.join("="));
  }
  return null;
};

/** A small sliding-window limiter: per address and for everyone together. */
export function makeLimiter(perIp: number, overall: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  let all: number[] = [];
  return (ip: string, now = Date.now()) => {
    const mine = (hits.get(ip) ?? []).filter((t) => t > now - windowMs);
    all = all.filter((t) => t > now - windowMs);
    if (mine.length >= perIp || all.length >= overall) {
      hits.set(ip, mine);
      return false;
    }
    mine.push(now);
    all.push(now);
    hits.set(ip, mine);
    return true;
  };
}

const password = z.string().min(12, "Use at least 12 characters.").max(200);

export function authRoutes(app: FastifyInstance, db: Db, required = authRequired()) {
  const limit = makeLimiter(5, 30, 15 * 60_000);

  const secure = (req: FastifyRequest) =>
    req.protocol === "https" || req.headers["x-forwarded-proto"] === "https";
  const startSession = async (req: FastifyRequest, reply: FastifyReply) => {
    const token = randomBytes(32).toString("base64url");
    await db.delete(authSessions).where(lt(authSessions.expiresAt, new Date()));
    await db.insert(authSessions).values({
      tokenHash: sha(token),
      expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
      userAgent: String(req.headers["user-agent"] ?? "").slice(0, 200),
    });
    reply.header(
      "set-cookie",
      `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86_400}${secure(req) ? "; Secure" : ""}`,
    );
    // Only the Android app asks for the token itself (it cannot use the cookie).
    return req.headers["x-studyos-app"] === "1" ? token : undefined;
  };
  const loggedIn = async (req: FastifyRequest) => {
    const t = tokenOf(req);
    if (!t) return false;
    const [s] = await db
      .select()
      .from(authSessions)
      .where(eq(authSessions.tokenHash, sha(t)));
    return !!s && s.expiresAt > new Date();
  };
  const passwordSet = async () =>
    (await db.select({ id: authSecret.id }).from(authSecret)).length > 0;

  app.addHook("onRequest", async (req) => {
    if (!required) return;
    const path = req.url.split("?")[0]!;
    if (!path.startsWith("/api/")) return;
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-studyos"] !== "1")
      throw new HttpError(403, "csrf", "This request did not come from the StudyOS app.");
    if (OPEN.has(path)) return;
    if (!(await loggedIn(req))) throw new HttpError(401, "login_required", "Please sign in.");
  });

  app.get("/api/auth/status", async (req) => ({
    required,
    passwordSet: await passwordSet(),
    loggedIn: required ? await loggedIn(req) : true,
  }));

  app.post("/api/auth/setup", async (req, reply) => {
    if (!required) throw new HttpError(400, "not_needed", "Sign-in is off on this computer.");
    if (!limit(req.ip)) throw new HttpError(429, "slow_down", "Too many tries. Wait 15 minutes.");
    const b = parse(z.object({ setupToken: z.string().min(1), password }).strict(), req.body);
    const want = process.env.STUDYOS_SETUP_TOKEN ?? "";
    if (await passwordSet())
      throw new HttpError(409, "already_set", "The password is already set.");
    if (
      want.length < 16 ||
      b.setupToken.length !== want.length ||
      !timingSafeEqual(Buffer.from(b.setupToken), Buffer.from(want))
    )
      throw new HttpError(403, "bad_token", "That setup code is not right.");
    await db.insert(authSecret).values({ id: 1, passwordHash: await hashPassword(b.password) });
    return { ok: true, token: await startSession(req, reply) };
  });

  app.post("/api/auth/login", async (req, reply) => {
    if (!required) return { ok: true };
    if (!limit(req.ip)) throw new HttpError(429, "slow_down", "Too many tries. Wait 15 minutes.");
    const b = parse(z.object({ password: z.string().min(1).max(200) }).strict(), req.body);
    const [s] = await db.select().from(authSecret);
    if (!s || !(await checkPassword(b.password, s.passwordHash)))
      throw new HttpError(401, "bad_password", "That password is not right.");
    return { ok: true, token: await startSession(req, reply) };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const t = tokenOf(req);
    if (t) await db.delete(authSessions).where(eq(authSessions.tokenHash, sha(t)));
    reply.header("set-cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
    return { ok: true };
  });

  /** Change the password; signs out every other browser. */
  app.post("/api/auth/password", async (req, reply) => {
    if (!required) throw new HttpError(400, "not_needed", "Sign-in is off on this computer.");
    if (!limit(req.ip)) throw new HttpError(429, "slow_down", "Too many tries. Wait 15 minutes.");
    const b = parse(z.object({ current: z.string().min(1), password }).strict(), req.body);
    const [s] = await db.select().from(authSecret);
    if (!s || !(await checkPassword(b.current, s.passwordHash)))
      throw new HttpError(401, "bad_password", "The current password is not right.");
    await db
      .update(authSecret)
      .set({ passwordHash: await hashPassword(b.password), updatedAt: new Date() })
      .where(eq(authSecret.id, 1));
    await db.delete(authSessions);
    return { ok: true, token: await startSession(req, reply) };
  });
}
