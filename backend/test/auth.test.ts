import { describe, expect, it } from "vitest";
import { checkPassword, hashPassword, makeLimiter } from "../src/modules/auth";

describe("sign-in", () => {
  it("hashes passwords with a salt and checks them", async () => {
    const a = await hashPassword("correct horse battery");
    const b = await hashPassword("correct horse battery");
    expect(a).not.toBe(b);
    expect(a).not.toContain("correct");
    expect(await checkPassword("correct horse battery", a)).toBe(true);
    expect(await checkPassword("wrong horse battery", a)).toBe(false);
  });
  it("limits login tries per address and overall", () => {
    const limit = makeLimiter(2, 3, 1000);
    expect(limit("a", 0)).toBe(true);
    expect(limit("a", 1)).toBe(true);
    expect(limit("a", 2)).toBe(false);
    expect(limit("b", 3)).toBe(true);
    expect(limit("c", 4)).toBe(false);
    expect(limit("a", 2000)).toBe(true);
  });
});

import Fastify from "fastify";
import { afterAll, beforeAll } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { authRoutes } from "../src/modules/auth";
import { HttpError } from "../src/lib/http";

const url =
  process.env.TEST_DATABASE_URL ?? "postgres://studyos:studyos@localhost:5433/studyos_test";
const { db, close } = createDb(url);
const app = Fastify();
const TOKEN = "setup-token-for-tests-1234";

beforeAll(async () => {
  await runMigrations(db);
  await db.execute(sql`truncate auth_secret, auth_sessions`);
  process.env.STUDYOS_SETUP_TOKEN = TOKEN;
  app.setErrorHandler((err, _req, reply) =>
    err instanceof HttpError
      ? reply.code(err.statusCode).send({ error: err.code })
      : reply.code(500).send({ error: "internal" }),
  );
  authRoutes(app, db, true);
  app.get("/api/secret", async () => ({ ok: true }));
  app.post("/api/secret", async () => ({ ok: true }));
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await close();
});

describe("sign-in required", () => {
  const H = { "x-studyos": "1", "content-type": "application/json" };
  let cookie = "";
  it("blocks everything until signed in", async () => {
    expect((await app.inject({ url: "/api/secret" })).statusCode).toBe(401);
    const s = await app.inject({ url: "/api/auth/status" });
    expect(s.json()).toMatchObject({ required: true, passwordSet: false, loggedIn: false });
  });
  it("needs the setup code to set the first password", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/api/auth/setup",
      headers: H,
      payload: { setupToken: "nope", password: "a long enough password" },
    });
    expect(bad.statusCode).toBe(403);
    const short = await app.inject({
      method: "POST",
      url: "/api/auth/setup",
      headers: H,
      payload: { setupToken: TOKEN, password: "short" },
    });
    expect(short.statusCode).toBe(400);
    const ok = await app.inject({
      method: "POST",
      url: "/api/auth/setup",
      headers: H,
      payload: { setupToken: TOKEN, password: "a long enough password" },
    });
    expect(ok.statusCode).toBe(200);
    const set = String(ok.headers["set-cookie"]);
    expect(set).toContain("HttpOnly");
    expect(set).toContain("SameSite=Strict");
    cookie = set.split(";")[0]!;
    const again = await app.inject({
      method: "POST",
      url: "/api/auth/setup",
      headers: H,
      payload: { setupToken: TOKEN, password: "another long password" },
    });
    expect(again.statusCode).toBe(409);
  });
  it("lets the signed-in browser in, and refuses posts without the app header", async () => {
    expect((await app.inject({ url: "/api/secret", headers: { cookie } })).statusCode).toBe(200);
    expect(
      (await app.inject({ method: "POST", url: "/api/secret", headers: { cookie } })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/secret",
          headers: { cookie, "x-studyos": "1" },
        })
      ).statusCode,
    ).toBe(200);
  });
  it("signs out", async () => {
    await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { "x-studyos": "1", cookie },
    });
    expect((await app.inject({ url: "/api/secret", headers: { cookie } })).statusCode).toBe(401);
  });
});
