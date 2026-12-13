import { describe, expect, it } from "vitest";
import { kickWorker } from "../src/lib/heavy";

describe("starting the cloud worker", () => {
  it("does nothing without a token or repository", async () => {
    expect(await kickWorker({})).toBe(false);
    expect(await kickWorker({ GITHUB_DISPATCH_TOKEN: "t", GITHUB_REPO: "not a repo" })).toBe(false);
  });
  it("asks GitHub to run cloud-worker.yml on main", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const ok = await kickWorker({ GITHUB_DISPATCH_TOKEN: "tok", GITHUB_REPO: "me/AceIt" }, fake);
    expect(ok).toBe(true);
    expect(calls[0]!.url).toBe(
      "https://api.github.com/repos/me/AceIt/actions/workflows/cloud-worker.yml/dispatches",
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ ref: "main" });
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer tok");
  });
  it("never throws when GitHub cannot be reached", async () => {
    const down = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await kickWorker({ GITHUB_DISPATCH_TOKEN: "t", GITHUB_REPO: "a/b" }, down)).toBe(false);
  });
});
