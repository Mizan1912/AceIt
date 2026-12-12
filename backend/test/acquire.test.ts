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
import { closeOcr, extract, extractHtml, isRepeated, repeatedLines } from "../src/acquire/extract";
import { PoliteFetcher } from "../src/acquire/http";
import {
  BLANK_WARNING,
  JUNK_WARNING,
  MATHS_WARNING,
  SHORT_WARNING,
  UNDERLINE_WARNING,
  parseQuestions,
  qualityIssues,
  sectionMatcherFor,
  stripPageJunk,
} from "../src/acquire/parse-questions";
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

  it("drops misread numbers in a key printed in columns instead of guessing", () => {
    // Shape of a real scanned key: 4 columns of 5 rows (1, 6, 11, 16 on one line).
    // OCR read "16" as "6" on row 1 and "11" as "1" on row 1 of column 3.
    const qs = Array.from(
      { length: 20 },
      (_, i) => `${i + 1}. Question ${i + 1}? (a) w (b) x (c) y (d) z`,
    );
    const key = [
      "ANSWER KEY",
      "1. (a) 6. (b) 1. (c) 6. (d)",
      "2. (b) 7. (c) 12. (d) 17. (a)",
      "3. (c) 8. (d) 13. (a) 18. (b)",
      "4. (d) 9. (a) 14. (b) 19. (c)",
      "5. (a) 10. (b) 15. (c) 20. (d)",
    ].join("\n");
    const r = parseQuestions([qs.join("\n"), key]);
    const k = Object.fromEntries(r.questions.map((q) => [q.number, q.answerKey]));
    expect(k["1"]).toBeNull(); // read as A and as C: unclear, so no answer
    expect(k["6"]).toBeNull(); // read as B and as D
    expect(k["11"]).toBeNull();
    expect(k["16"]).toBeNull();
    expect(k["12"]).toBe("D");
    expect(k["20"]).toBe("D");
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

describe("parseQuestions: layouts from real papers", () => {
  it("reads a printed mock-test page (Q. No:, bare letters, CORRECT ANSWER, OCR noise)", () => {
    const page = `Q. No: 1 Complete the sentences
EB1001
Studies show that heart rates and breathing slowed during meditation.
A Spontaneously
B Simultaneously
Cc Concurrently
D Momentarily
CORRECT AN:WIR B
Q. No: 2 Spot the stranger
A
Varanasi
B 2623
C€ 2624
o 2523
CORRECT ANSWER C`;
    const { questions } = parseQuestions([page]);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({
      answerKey: "B",
      stem: "Complete the sentences Studies show that heart rates and breathing slowed during meditation.",
    });
    expect(questions[0]!.options.map((o) => o.text)).toEqual([
      "Spontaneously",
      "Simultaneously",
      "Concurrently",
      "Momentarily",
    ]);
    expect(questions[1]!.options.map((o) => o.text)).toEqual(["Varanasi", "2623", "2624", "2523"]);
    expect(questions[1]!.answerKey).toBe("C");
  });

  it("ends an option at shared directions and gives them to the questions they cover", () => {
    const text = `14) RORRIM : MIRROR :: TNESERP : ?
A) TNERESP B) STNERPE
C) PRESENT D) CRESENT
Question nos. 15 to 16
Directions: A series is given, with one term missing.
Note: This is just a sample paper.
15) 16, 30, __, 79, 114
A) 49 B) 51
C) 45 D) 63
16) Z, X, V, T, R, __, N
A) O B) S
C) Q D) P
17) Raheja walked 3 km north. Where is he?
A) south B) north
C) east D) west`;
    const q = parseQuestions([text]).questions;
    expect(q.find((x) => x.number === "14")!.options[3]!.text).toBe("CRESENT");
    expect(q.find((x) => x.number === "15")!.stem).toMatch(/^Directions: A series/);
    expect(q.find((x) => x.number === "16")!.stem).toMatch(/^Directions: A series/);
    expect(q.find((x) => x.number === "17")!.stem).not.toMatch(/Directions/);
  });

  it("reads one option per line with lowercase letters and an answer-key table", () => {
    const text = `1. If A and B are two sets, then A  (A  B) equals
a. B
b. Empty set
c. None
d. A
2. The value of 2 + 2 is
a. 3
b. 4
c. 5
d. 6
ANSWER KEYS:
1 D 2 B`;
    const q = parseQuestions([text]).questions;
    expect(q.map((x) => x.answerKey)).toEqual(["D", "B"]);
    expect(q[0]!.options.map((o) => o.text)).toEqual(["B", "Empty set", "None", "A"]);
    // Symbol-font maths that has no text mapping is flagged for a person.
    expect(q[0]!.warnings).toContain(MATHS_WARNING);
    expect(q[1]!.warnings).not.toContain(MATHS_WARNING);
  });
});

describe("watermarks", () => {
  it("finds header/footer lines at page edges only", () => {
    const pages = [1, 2, 3, 4].map(
      (i) => `Q${i} text\nd. None of these\nmore ${i}\nWHATSAPP ON 7318297426 TO JOIN CLASSES`,
    );
    const rep = repeatedLines(pages);
    expect(isRepeated("WHATSAPP ON 7318297426 TO JOIN CLA", rep)).toBe(true);
    expect(
      isRepeated(
        "d. None of these",
        repeatedLines([
          "a\nb\nc\nd. None of these\ne\nf\ng",
          "a1\nb1\nc1\nd. None of these\ne1\nf1\ng1",
          "a2\nb2\nc2\nd. None of these\ne2\nf2\ng2",
        ]),
      ),
    ).toBe(false);
  });
});

describe("group directions and page junk (real layouts)", () => {
  // The IMU 2024 English model paper: a Roman-numbered heading gives the directions for every question after it.
  const english = [
    `I: Complete the sentences
1. The pilot was ____ injured, he died within half an hour.
A. seriously
B. fatally
C. fatefully
D. vitally
IV. In the following sentences given below, a word is underlined.
For each of the underlined word, 4 words are listed below each
sentence. Choose the word which is closest to the opposite in
meaning of the underlined word.
2. He was in a dejected mood.
A. jubilant
B. rejected
C. irritable
D. romantic
3. His book has a useful introduction.
A. end
B. conclusion
C. termination
D. deduction`,
    `V. In each of the following questions, a sentence has been given in
Active (or Passive) Voice. Out of the four alternatives suggested
select the one which best expresses the same sentence in Passive
(or Active) voice
4. His pocket has been picked.
A. They have his pocket picked.
B. Picking has been done to his pocket.
C. Picked has been his pocket.
D. Someone has picked his pocket.
VI. Please complete the sentences with suitable alternatives.
5. You ____ obey your parents.
A. should
B. ought to
C. must
D. None of the above`,
  ];

  it("attaches each heading's directions to every question it covers, and only those", () => {
    const qs = parseQuestions(english).questions;
    expect(qs.map((q) => q.number)).toEqual(["1", "2", "3", "4", "5"]);
    expect(qs[0]!.stem).toBe(
      "Complete the sentences\nThe pilot was ____ injured, he died within half an hour.",
    );
    for (const q of qs.slice(1, 3)) {
      expect(q.stem).toMatch(
        /^In the following sentences .* opposite in meaning of the underlined word\.\n/,
      );
      // The copy does not show which word was underlined: never practise it blind.
      expect(q.warnings).toContain(UNDERLINE_WARNING);
    }
    expect(qs[2]!.stem.endsWith("\nHis book has a useful introduction.")).toBe(true);
    expect(qs[3]!.stem).toMatch(
      /^In each of the following questions, .* in Passive \(or Active\) voice\nHis pocket/,
    );
    expect(qs[3]!.options.map((o) => o.key)).toEqual(["A", "B", "C", "D"]);
    expect(qs[4]!.stem).toBe(
      "Complete the sentences with suitable alternatives.\nYou ____ obey your parents.",
    );
    expect(qs[4]!.warnings).not.toContain(BLANK_WARNING);
  });

  it("a new subject section or numbering restart ends the directions", () => {
    const qs = parseQuestions([
      `III. Choose the word nearest in meaning to the given word.
1. Vivid
A. bright
B. dull
C. slow
D. late
2. Brisk
A. quick
B. tired
C. heavy
D. sad
1. What is 2 + 3 equal to in base ten?
A. 4
B. 5
C. 6
D. 7`,
    ]).questions;
    expect(qs[1]!.stem.startsWith("Choose the word nearest")).toBe(true);
    expect(qs[2]!.stem).toBe("What is 2 + 3 equal to in base ten?");
  });

  it("strips coaching-site contact lines and short repeated headers", () => {
    expect(
      stripPageJunk("2 IMU-CET Call: 08195975171, 09888394808 | Website: www.tmcshipping.in"),
    ).toBe("2");
    expect(stripPageJunk("Call: 08195975171 | Website: www.example.in")).toBe("");
    expect(stripPageJunk("Page 3 of 9")).toBe("");
    expect(stripPageJunk("The ship sailed 12 nautical miles.")).toBe(
      "The ship sailed 12 nautical miles.",
    );
    const page = (n: number) => `IMU-CET
${n}. Which gas is most abundant in air today?
a. Oxygen
b. Nitrogen
c. Argon
d. Carbon dioxide
IMU-CET`;
    const qs = parseQuestions([page(1), page(2), page(3)]).questions;
    expect(qs).toHaveLength(3);
    for (const q of qs) expect(q.options[3]!.text).toBe("Carbon dioxide");
  });

  it("flags questions that are not safe to practise as they are", () => {
    const opts = ["1", "3", "0", "2"].map((t, i) => ({ key: "ABCD"[i]!, text: t }));
    expect(qualityIssues("Find the value of o cos", opts)).toContain(MATHS_WARNING);
    expect(qualityIssues("If a + ib = 𝑐+𝑖 𝑐−𝑖 then a 2 + b 2 equals", opts)).toContain(
      MATHS_WARNING,
    );
    expect(qualityIssues("Spot", opts)).toContain(SHORT_WARNING);
    expect(
      qualityIssues("What is 2 + 2?", [
        ...opts.slice(0, 3),
        { key: "D", text: "4 Call: 09888394808" },
      ]),
    ).toContain(JUNK_WARNING);
    expect(
      qualityIssues("Complete the sentences\nThe crew was with advanced safety equipment.", opts),
    ).toContain(BLANK_WARNING);
    expect(
      qualityIssues(
        "In the sentence, a word is underlined.\nHis book has a __useful__ cover.",
        opts,
      ),
    ).toEqual([]);
    expect(qualityIssues("Which planet is closest to the Sun?", opts)).toEqual([]);
  });
});

describe("subject codes on mock-test papers", () => {
  it("reads the printed codes, strips them, and fills uncoded questions from their neighbours", async () => {
    const { applySubjectCodes, stripSubjectCodes } = await import("../src/acquire/parse-questions");
    expect(stripSubjectCodes("What is the full form of 'CBI' ? GAle17")).toEqual({
      text: "What is the full form of 'CBI'?",
      subject: "general-aptitude",
    });
    expect(stripSubjectCodes("The IUPAC name for CH3-CH(OH)-CH2-CHO is:").subject).toBeNull();
    const mk = (n: number, stem: string) => ({
      number: String(n),
      page: null,
      section: null,
      stem,
      options: [{ key: "A", text: "x" }],
      answerKey: null,
      answerEvidence: null,
      explanation: null,
      warnings: [],
    });
    const codes = [
      "EB1o05",
      "",
      "EB1008",
      "",
      "GAle17",
      "",
      "GALE31",
      "MA1008",
      "",
      "MA1012",
      "PY1018",
      "",
      "PY1022",
      "CM1011",
    ];
    const qs = codes.map((c, i) =>
      mk(i + 1, `Question ${i + 1} text ${c}`.trim()),
    ) as import("../src/acquire/parse-questions").ParsedQuestion[];
    applySubjectCodes(qs);
    expect(qs[1]!.subjects).toEqual(["english"]);
    expect(qs[3]!.subjects).toEqual(["english", "general-aptitude"]);
    expect(qs[8]!.subjects).toEqual(["mathematics"]);
    expect(qs[11]!.subjects).toEqual(["physics"]);
    expect(qs[0]!.stem).toBe("Question 1 text");
  });

  it("puts statement/assumption and GK shapes in the right topic, and lets General Aptitude hold GK", async () => {
    const { TopicMapper } = await import("../src/acquire/topics");
    const ref = (id: string, subjectId: string, name: string) => ({
      id,
      subjectId,
      name,
      chapterName: name,
      summary: name,
    });
    const m = new TopicMapper([
      ref("apt-statements", "general-aptitude", "Statements, assumptions and conclusions"),
      ref("apt-series", "general-aptitude", "Series completion"),
      ref("gk-history-polity", "general-knowledge", "Indian history and polity basics"),
      ref("math-continuity", "mathematics", "Continuity and differentiability"),
    ] as never);
    expect(
      m.map(
        "Statement: The concession in rail fares ... Assumption I: ... Only assumption I is implicit",
        "general-aptitude",
      ).topicId,
    ).toBe("apt-statements");
    expect(m.map("What is the full form of CBI?", "general-aptitude")).toMatchObject({
      topicId: "gk-history-polity",
      subjectId: "general-knowledge",
    });
    expect(m.map("What is the full form of CBI?", "mathematics").topicId).not.toBe(
      "gk-history-polity",
    );
  });
});
