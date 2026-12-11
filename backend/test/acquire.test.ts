import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import {
  contentKindFor,
  offTarget,
  provenanceFor,
  relevance,
  yearFrom,
} from "../src/acquire/classify";
import { profileSchema } from "../src/acquire/profile";
import {
  canonicalUrl,
  fingerprint,
  jaccard,
  publicFileBehindGate,
  shingles,
} from "../src/acquire/dedupe";
import { closeOcr, extract, extractHtml } from "../src/acquire/extract";
import { PoliteFetcher } from "../src/acquire/http";
import { parseQuestions, sectionMatcherFor } from "../src/acquire/parse-questions";
import { TopicMapper } from "../src/acquire/topics";

const sections = sectionMatcherFor([
  { id: "physics", name: "Physics" },
  { id: "chemistry", name: "Chemistry" },
  { id: "mathematics", name: "Mathematics", aliases: ["Maths"] },
]);

describe("parseQuestions", () => {
  it("reads one option per line with inline answers", () => {
    const text = `PHYSICS
1. The SI unit of force is
(a) joule
(b) newton
(c) watt
(d) pascal
Ans: (b)
Solution: F = ma, so kg m/s^2 = newton.
2. Which is a vector quantity?
(a) speed
(b) mass
(c) velocity
(d) time
Answer: C`;
    const r = parseQuestions([text], sections);
    expect(r.questions).toHaveLength(2);
    expect(r.questions[0]).toMatchObject({
      number: "1",
      section: "physics",
      stem: "The SI unit of force is",
      answerKey: "B",
    });
    expect(r.questions[0]!.options.map((o) => o.text)).toEqual([
      "joule",
      "newton",
      "watt",
      "pascal",
    ]);
    expect(r.questions[0]!.explanation).toContain("newton");
    expect(r.questions[1]!.answerKey).toBe("C");
  });

  it("reads several options on one line and a stem over two lines", () => {
    const text = `Q.1 A body moving in a circle at constant speed has
an acceleration that is
(A) zero (B) tangential (C) towards the centre (D) away from the centre
Q.2 What is 2 + 2? A. 3 B. 4 C. 5 D. 6`;
    const r = parseQuestions([text]);
    expect(r.questions).toHaveLength(2);
    expect(r.questions[0]!.stem).toBe(
      "A body moving in a circle at constant speed has an acceleration that is",
    );
    expect(r.questions[0]!.options[2]).toEqual({ key: "C", text: "towards the centre" });
    expect(r.questions[1]!.stem).toBe("What is 2 + 2?");
    expect(r.questions[1]!.options.map((o) => o.key)).toEqual(["A", "B", "C", "D"]);
  });

  it("uses an answer key block per section and never invents answers", () => {
    const p1 = `Physics
1. Unit of charge? (a) coulomb (b) volt (c) ohm (d) tesla
2. Unit of resistance? (a) coulomb (b) volt (c) ohm (d) tesla
Chemistry
1. Symbol of sodium? (a) S (b) Na (c) So (d) N
2. pH of pure water at 25 C? (a) 0 (b) 1 (c) 7 (d) 14
3. Which gas is inert? (a) O2 (b) N2 (c) Ar (d) H2`;
    const p2 = `Answer Key
Physics
1. (a) 2. (c)
Chemistry
1-b, 2-c`;
    const r = parseQuestions([p1, p2], sections);
    expect(r.questions).toHaveLength(5);
    expect(r.questions.map((q) => q.answerKey)).toEqual(["A", "C", "B", "C", null]);
    expect(r.questions[4]!.warnings).toContain("No answer found in the source.");
    expect(r.questions[2]!.page).toBe(1);
  });

  it("ignores text that is not questions", () => {
    const r = parseQuestions([
      "Indian Maritime University\n1. Registration opens on 1 May.\n2. Fee is Rs 1000.",
    ]);
    expect(r.questions).toHaveLength(0);
  });

  it("drops an answer that is not one of the options", () => {
    const r = parseQuestions(["1. Which number is even? (a) 1 (b) 2 (c) 3\nAns: (d)"]);
    expect(r.questions[0]!.answerKey).toBeNull();
    expect(r.questions[0]!.warnings.join(" ")).toMatch(/not one of the options/);
  });
});

describe("dedupe", () => {
  it("fingerprints ignore case, punctuation and option order", () => {
    const a = fingerprint("What is the SI unit of Force?", [{ text: "Newton" }, { text: "Joule" }]);
    const b = fingerprint("what is the si unit of force", [{ text: "joule" }, { text: "newton." }]);
    expect(a).toBe(b);
  });
  it("near duplicates score high, different questions low", () => {
    const a = shingles(
      "A ball is thrown vertically upward with a speed of 20 m/s. The maximum height reached is",
    );
    const b = shingles(
      "A ball is thrown vertically upwards with a speed of 20 m/s. The maximum height reached is:",
    );
    const c = shingles("The pH of a neutral solution at 25 degrees is");
    expect(jaccard(a, b)).toBeGreaterThan(0.6);
    expect(jaccard(a, c)).toBeLessThan(0.1);
  });
  it("canonical URLs drop tracking and fragments", () => {
    expect(canonicalUrl("https://Example.com/a/?utm_source=x&b=2&a=1#top")).toBe(
      "https://example.com/a?a=1&b=2",
    );
  });
});

describe("gated download links", () => {
  it("returns the public file behind a sign-in wrapper, and nothing otherwise", () => {
    expect(
      publicFileBehindGate(
        "https://x.com/user/register?click_location=pdf_file&ex_url=https%3A%2F%2Fowner.in%2Fpdf%2FPhysics+MCQ.pdf",
      ),
    ).toBe("https://owner.in/pdf/Physics%20MCQ.pdf");
    expect(publicFileBehindGate("https://x.com/user/register?next=/home")).toBeNull();
    expect(publicFileBehindGate("https://x.com/page?ex_url=https%3A%2F%2Fo.in%2Fa.pdf")).toBeNull();
  });
});

describe("classify", () => {
  it("labels by source and wording, never official for third parties", () => {
    expect(
      provenanceFor(
        "official",
        "Model Question Papers - UG",
        "https://imu.edu.in/ModelQP_UG.pdf",
        "",
      ),
    ).toBe("official_sample");
    expect(provenanceFor("third_party", "IMU CET 2023 question paper", "https://x.com/a", "")).toBe(
      "third_party_pyq",
    );
    expect(
      provenanceFor("third_party", "IMU CET memory based questions", "https://x.com/b", ""),
    ).toBe("memory_based");
    expect(provenanceFor("third_party", "IMU CET practice set", "https://x.com/c", "")).toBe(
      "third_party_practice",
    );
  });
  it("finds kinds and years", () => {
    expect(
      contentKindFor("Notification - Results - IMU-CET - 2026", "https://imu.edu.in/x.pdf"),
    ).toBe("notification");
    expect(contentKindFor("", "https://imu.edu.in/images/ModelQP_NS_21092023.pdf")).toBe(
      "question_paper",
    );
    expect(yearFrom("Admissions 2026-27")).toBe(2026);
  });
  it("spots documents for other courses, but not 'except' mentions", () => {
    const p = profileSchema.parse({
      examId: "imu-cet",
      names: ["IMU CET"],
      officialDomains: ["imu.edu.in"],
      excludeKeywords: ["mtech", "m.tech", "bba", "pg"],
    });
    expect(offTarget(p, "", "https://imu.edu.in/images/SampleQP_MTech_ME_01062022.pdf")).toBe(true);
    expect(offTarget(p, "M.Tech entrance sample paper", "https://x.in/a")).toBe(true);
    expect(
      offTarget(p, "", "https://imu.edu.in/01%20Sample%20QP%20-%20UG%20(except%20BBA)%20CET.pdf"),
    ).toBe(false);
    expect(offTarget(p, "Physics page 3", "https://imu.edu.in/SampleQP_UG_Physics.pdf")).toBe(
      false,
    );
    expect(relevance(p, "IMU CET MTech paper", "https://imu.edu.in/a.pdf")).toBe(0);
  });
});

describe("extractHtml", () => {
  it("returns text with line breaks and absolute links", () => {
    const ex = extractHtml(
      `<html><head><title>T</title><script>x()</script></head><body><p>Hello</p><ul><li><a href="/a.pdf">Paper</a></li></ul></body></html>`,
      "https://imu.edu.in/imunew/page",
    );
    expect(ex.title).toBe("T");
    expect(ex.pages[0]).toContain("Hello\nPaper");
    expect(ex.links).toEqual([{ text: "Paper", url: "https://imu.edu.in/a.pdf" }]);
  });
});

describe("TopicMapper", () => {
  const m = new TopicMapper([
    {
      id: "lens",
      name: "Lenses and optical instruments",
      summary: "Lens formula, power of a lens, magnification",
      chapterName: "Ray optics",
      subjectId: "physics",
      subjectName: "Physics",
    },
    {
      id: "kin",
      name: "Rate laws and order",
      summary: "Rate constant, order of reaction, half-life",
      chapterName: "Chemical kinetics",
      subjectId: "chemistry",
      subjectName: "Chemistry",
    },
  ]);
  it("maps by keywords within the subject", () => {
    expect(m.map("The power of a convex lens of focal length 20 cm", "physics").topicId).toBe(
      "lens",
    );
    expect(m.map("For a first order reaction the half-life is", null).topicId).toBe("kin");
  });
  it("ranks suggestions best first", () => {
    const r = m.rank("convex lens power", "physics", 5);
    expect(r[0]).toMatchObject({ topicId: "lens", subjectId: "physics" });
    expect(r.every((x) => x.score > 0)).toBe(true);
  });
});

describe("PoliteFetcher", () => {
  const fake = (routes: Record<string, () => Response>) =>
    (async (input: string | URL | Request) => {
      const u = String(input);
      const r = routes[u];
      return r ? r() : new Response("nope", { status: 404 });
    }) as typeof fetch;

  it("obeys robots.txt", async () => {
    const f = new PoliteFetcher({
      perDomainDelayMs: 1,
      fetchImpl: fake({
        "https://s.test/robots.txt": () => new Response("User-agent: *\nDisallow: /private"),
        "https://s.test/ok": () =>
          new Response("<p>hi</p>", { headers: { "content-type": "text/html" } }),
      }),
    });
    expect((await f.get("https://s.test/private/x")).ok).toBe(false);
    expect((await f.get("https://s.test/ok")).ok).toBe(true);
  });

  it("reports CAPTCHA pages as blocked instead of content", async () => {
    const f = new PoliteFetcher({
      perDomainDelayMs: 1,
      fetchImpl: fake({
        "https://c.test/p": () =>
          new Response("<html>Please complete the CAPTCHA</html>", {
            headers: { "content-type": "text/html" },
          }),
      }),
    });
    const r = await f.get("https://c.test/p");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("blocked");
  });
});

describe("PDF extraction", () => {
  const sec = sectionMatcherFor([
    { id: "physics", name: "Physics" },
    { id: "chemistry", name: "Chemistry" },
  ]);
  const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));

  it("reads a text PDF and its answer key", async () => {
    const ex = await extract(read("sample-paper-text.pdf"), "application/pdf", "x.pdf");
    expect(ex.method).toBe("pdf_text");
    const r = parseQuestions(ex.pages, sec);
    expect(r.questions.map((q) => [q.section, q.number, q.answerKey])).toEqual([
      ["physics", "1", "B"],
      ["physics", "2", "A"],
      ["chemistry", "1", "C"],
    ]);
  });

  it("OCRs a scanned PDF", async () => {
    const ex = await extract(read("sample-paper-scanned.pdf"), "application/pdf", "x.pdf");
    expect(ex.method).toBe("pdf_ocr");
    const r = parseQuestions(ex.pages, sec);
    expect(r.questions).toHaveLength(3);
    expect(r.questions[2]!.answerKey).toBe("C");
  }, 120_000);
});
afterAll(() => closeOcr());

describe("servers that forget their intermediate certificate", () => {
  it("finds it through the certificate's own pointer and still verifies", async () => {
    const { execFileSync } = await import("node:child_process");
    const { mkdtempSync, readFileSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const http = await import("node:http");
    const https = await import("node:https");
    const dir = mkdtempSync(join(tmpdir(), "chain-"));
    const sh = (...a: string[]) => execFileSync("openssl", a, { cwd: dir, stdio: "pipe" });
    // Root -> intermediate -> leaf. The leaf points at the intermediate (AIA) over plain HTTP.
    const aiaServer = http.createServer((_, res) => res.end(readFileSync(join(dir, "inter.der"))));
    await new Promise<void>((r) => aiaServer.listen(0, "127.0.0.1", r));
    const aiaPort = (aiaServer.address() as { port: number }).port;
    sh(
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      "root.key",
      "-out",
      "root.pem",
      "-subj",
      "/CN=Test Root",
      "-days",
      "2",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-addext",
      "keyUsage=keyCertSign",
    );
    sh(
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      "inter.key",
      "-out",
      "inter.csr",
      "-subj",
      "/CN=Test Intermediate",
    );
    writeFileSync(
      join(dir, "inter.ext"),
      "basicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign\n",
    );
    sh(
      "x509",
      "-req",
      "-in",
      "inter.csr",
      "-CA",
      "root.pem",
      "-CAkey",
      "root.key",
      "-CAcreateserial",
      "-out",
      "inter.pem",
      "-days",
      "2",
      "-extfile",
      "inter.ext",
    );
    sh("x509", "-in", "inter.pem", "-outform", "der", "-out", "inter.der");
    sh(
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      "leaf.key",
      "-out",
      "leaf.csr",
      "-subj",
      "/CN=localhost",
    );
    writeFileSync(
      join(dir, "leaf.ext"),
      `subjectAltName=DNS:localhost\nauthorityInfoAccess=caIssuers;URI:http://127.0.0.1:${aiaPort}/inter.der\n`,
    );
    sh(
      "x509",
      "-req",
      "-in",
      "leaf.csr",
      "-CA",
      "inter.pem",
      "-CAkey",
      "inter.key",
      "-CAcreateserial",
      "-out",
      "leaf.pem",
      "-days",
      "2",
      "-extfile",
      "leaf.ext",
    );
    const web = https.createServer(
      { key: readFileSync(join(dir, "leaf.key")), cert: readFileSync(join(dir, "leaf.pem")) }, // leaf only
      (_, res) =>
        res.setHeader("content-type", "text/html").end("<p>hello from a misconfigured server</p>"),
    );
    await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
    const port = (web.address() as { port: number }).port;
    const saved = { p: process.env.HTTPS_PROXY, q: process.env.https_proxy };
    delete process.env.HTTPS_PROXY;
    delete process.env.https_proxy;
    try {
      // Without the fix this is the "unable to verify the first certificate" failure.
      const f = new PoliteFetcher({
        perDomainDelayMs: 1,
        retries: 0,
        respectRobots: false,
        extraRoots: [readFileSync(join(dir, "root.pem"), "utf8")],
      });
      const r = await f.get(`https://localhost:${port}/`);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.body.toString()).toContain("hello");
      // A different root that does not sign this chain must still fail: verification is not off.
      const strict = new PoliteFetcher({ perDomainDelayMs: 1, retries: 0, respectRobots: false });
      expect((await strict.get(`https://localhost:${port}/`)).ok).toBe(false);
    } finally {
      if (saved.p) process.env.HTTPS_PROXY = saved.p;
      if (saved.q) process.env.https_proxy = saved.q;
      web.close();
      aiaServer.close();
    }
  }, 60_000);
});
