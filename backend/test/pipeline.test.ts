/**
 * End-to-end test of the acquisition pipeline against a small local website:
 * a listing page links to a question paper PDF and a notice. Checks
 * discovery, fetch, extraction, parsing, labelling, auto-approval into the
 * question bank, de-duplication across sites, and Exam Radar change detection.
 */
import { readFileSync, mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { seedAll } from "../src/db/seed";
import { acqChanges, acqQuestions, acqSources, questions } from "../src/db/schema";

process.env.STUDYOS_STORAGE_DIR = mkdtempSync(join(tmpdir(), "studyos-acq-"));
const { runAcquisition, approveCandidate } = await import("../src/acquire/pipeline");
const { runRadar } = await import("../src/acquire/radar");
const { PoliteFetcher } = await import("../src/acquire/http");
const { profileSchema } = await import("../src/acquire/profile");

const url =
  process.env.TEST_DATABASE_URL ?? "postgres://studyos:studyos@localhost:5433/studyos_test";
const { db, close } = createDb(url);
const pdf = readFileSync(new URL("./fixtures/sample-paper-text.pdf", import.meta.url));

let listing = `<html><title>Admissions</title><body>
  <h1>IMU CET 2026</h1>
  <a href="/files/IMU_CET_ModelQP_UG.pdf">IMU CET Model Question Paper - UG</a>
  <a href="/files/notice1.pdf">IMU CET Notification - Admit card</a>
  <a href="https://facebook.com/imu">Facebook</a>
</body></html>`;
const thirdParty = `<html><title>IMU CET 2023 previous year question paper</title><body><article>
  <h1>IMU CET 2023 previous year question paper (memory based)</h1>
  <p>Physics</p>
  <p>1. The SI unit of electric charge is</p>
  <p>(a) volt (b) coulomb (c) ampere (d) ohm</p>
  <p>Answer: (b)</p>
  <p>2. Which of these is a scalar quantity used for the rate of doing work in physics?</p>
  <p>(a) power (b) force (c) momentum (d) velocity</p>
</article></body></html>`;

let server: Server;
let base = "";
beforeAll(async () => {
  await db.execute(sql`drop schema if exists public cascade; create schema public;`);
  await db.execute(sql`drop schema if exists drizzle cascade;`);
  await runMigrations(db);
  await seedAll(db);
  server = createServer((req, res) => {
    if (req.url === "/admissions")
      return res.writeHead(200, { "content-type": "text/html" }).end(listing);
    if (req.url === "/blog/imu-cet-2023-paper")
      return res.writeHead(200, { "content-type": "text/html" }).end(thirdParty);
    if (req.url?.endsWith(".pdf"))
      return res.writeHead(200, { "content-type": "application/pdf" }).end(pdf);
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address() as { port: number };
  base = `http://127.0.0.1:${addr.port}`;
});
afterAll(async () => {
  server.close();
  await close();
});

const profile = () =>
  profileSchema.parse({
    examId: "imu-cet",
    names: ["IMU CET"],
    officialDomains: ["127.0.0.1"],
    seeds: [{ url: `${base}/admissions`, kind: "listing", monitor: true }],
    relevanceKeywords: {
      strong: ["imu cet"],
      medium: ["question paper", "model question paper"],
      weak: [],
    },
    blockedDomains: ["facebook.com"],
    limits: { maxSources: 50, maxDepth: 2, perDomainDelayMs: 500 },
  });
const fetcher = () => new PoliteFetcher({ perDomainDelayMs: 1, retries: 0 });

describe("acquisition pipeline", () => {
  it("discovers, fetches, parses and labels an official model paper", async () => {
    const stats = await runAcquisition(db, {
      examId: "imu-cet",
      profile: profile(),
      fetcher: fetcher(),
      maxQueries: 0,
      maxFetches: 10,
      autoApprove: true,
      log: () => {},
    });
    expect(stats.fetched).toBe(3);
    const srcs = await db.select().from(acqSources);
    expect(srcs.some((s) => s.canonicalUrl.includes("facebook"))).toBe(false);
    const paper = srcs.find((s) => s.canonicalUrl.endsWith("IMU_CET_ModelQP_UG.pdf"))!;
    expect(paper).toMatchObject({
      sourceType: "official",
      contentKind: "question_paper",
      state: "parsed",
      questionsFound: 3,
    });
    // The notice has the same bytes in this test, so it is caught as a duplicate file.
    expect(srcs.find((s) => s.canonicalUrl.endsWith("notice1.pdf"))!.state).toBe("duplicate");

    const cands = await db.select().from(acqQuestions).where(eq(acqQuestions.sourceId, paper.id));
    expect(cands.map((c) => c.provenanceClass)).toEqual([
      "official_sample",
      "official_sample",
      "official_sample",
    ]);
    expect(cands.every((c) => c.answerKey)).toBe(true);
    const byStem = (t: string) => cands.find((c) => c.stem.includes(t))!;
    expect(byStem("SI unit")).toMatchObject({ topicId: "phy-coulombs-law", state: "approved" });
    expect(byStem("convex lens")).toMatchObject({
      topicId: "phy-reflection-refraction",
      state: "approved",
    });
    // pH is not in the IMU-CET syllabus topics, so it waits for a person rather than being forced into one.
    expect(byStem("pH")).toMatchObject({ topicId: null, state: "pending_review" });
    const bank = await db
      .select()
      .from(questions)
      .where(sql`${questions.id} like 'acq-%'`);
    expect(bank).toHaveLength(2);
    expect(
      bank.every(
        (q) => q.verificationStatus === "unverified" && q.provenanceClass === "official_sample",
      ),
    ).toBe(true);
  });

  it("catches the same question on another site and keeps unanswered ones for review", async () => {
    const p = profile();
    p.seeds.push({
      url: `${base.replace("127.0.0.1", "localhost")}/blog/imu-cet-2023-paper`,
      kind: "listing",
      monitor: false,
    });
    await runAcquisition(db, {
      examId: "imu-cet",
      profile: p,
      fetcher: fetcher(),
      maxQueries: 0,
      maxFetches: 10,
      autoApprove: true,
      log: () => {},
    });
    const blog = (await db.select().from(acqSources)).find((s) =>
      s.canonicalUrl.includes("/blog/"),
    )!;
    expect(blog.sourceType).toBe("third_party");
    const cands = await db.select().from(acqQuestions).where(eq(acqQuestions.sourceId, blog.id));
    expect(cands).toHaveLength(2);
    expect(cands.every((c) => c.provenanceClass === "memory_based")).toBe(true);
    const dup = cands.find((c) => c.stem.includes("SI unit"))!;
    expect(dup.state).toBe("duplicate");
    const [orig] = await db
      .select()
      .from(acqQuestions)
      .where(eq(acqQuestions.id, dup.duplicateOf!));
    expect(orig!.corroborations).toBe(2);
    const noAnswer = cands.find((c) => c.stem.includes("scalar"))!;
    expect(noAnswer).toMatchObject({ state: "pending_review", answerKey: null });
    // Kept without an answer or a topic: it leaves the queue as "needs_answer",
    // under the subject's "Not sorted yet" topic, and is not in the bank yet.
    await db.update(acqQuestions).set({ topicId: null }).where(eq(acqQuestions.id, noAnswer.id));
    expect(await approveCandidate(db, noAnswer.id, { verified: true })).toBeNull();
    const [kept] = await db.select().from(acqQuestions).where(eq(acqQuestions.id, noAnswer.id));
    expect(kept!.state).toBe("needs_answer");
    expect(kept!.topicId).toMatch(/^unsorted-imu-cet-/);
    // A person can supply the answer later and it joins the bank.
    const qid = await approveCandidate(db, noAnswer.id, { answerKey: "A", verified: true });
    expect(qid).not.toBeNull();
    const [q] = await db.select().from(questions).where(eq(questions.id, qid!));
    expect(q).toMatchObject({
      verificationStatus: "verified",
      provenanceClass: "memory_based",
      answerKey: "A",
    });
  });

  it("Exam Radar records a baseline, then reports a new notice", async () => {
    const r1 = await runRadar(db, "imu-cet", () => {}, { profile: profile(), fetcher: fetcher() });
    expect(r1.changes).toBe(0);
    listing = listing.replace(
      "</body>",
      `<a href="/files/IMU_CET_2027_Notification.pdf">IMU CET 2027 Notification</a></body>`,
    );
    const r2 = await runRadar(db, "imu-cet", () => {}, { profile: profile(), fetcher: fetcher() });
    expect(r2.changes).toBe(1);
    const [c] = await db.select().from(acqChanges).where(eq(acqChanges.status, "new"));
    expect(c!.addedLinks.map((l) => l.text)).toEqual(["IMU CET 2027 Notification"]);
    // A third check with no change reports nothing new, and history is kept.
    const r3 = await runRadar(db, "imu-cet", () => {}, { profile: profile(), fetcher: fetcher() });
    expect(r3.changes).toBe(0);
    expect((await db.select().from(acqChanges)).length).toBe(2);
    const queued = (await db.select().from(acqSources)).find((s) =>
      s.canonicalUrl.endsWith("IMU_CET_2027_Notification.pdf"),
    );
    expect(queued?.state).toBe("discovered");
  });
});

describe("adding your own material", () => {
  it("reads an uploaded PDF, labels it as added by you, and is safe to add twice", async () => {
    const { importFile } = await import("../src/acquire/import");
    const r = await importFile(db, "imu-cet", { body: pdf, filename: "my paper.pdf" });
    expect(r.title).toBe("my paper");
    expect(r.found).toBe(3);
    // The same questions were already collected from the official site above.
    expect(r.duplicates).toBe(3);
    const [src] = await db.select().from(acqSources).where(eq(acqSources.domain, "local-file"));
    expect(src).toMatchObject({ sourceType: "user_submitted", publisher: "You", state: "parsed" });
    const again = await importFile(db, "imu-cet", { body: pdf, filename: "my paper.pdf" });
    expect(again.found).toBe(3);
    await expect(
      importFile(db, "imu-cet", { body: Buffer.from("x"), filename: "photo.jpg" }),
    ).rejects.toThrow(/Only/);
  });
});

describe("declaring your own past paper", () => {
  it("labels its questions as declared by you, keeps them out of verified stats, and records verification", async () => {
    const { declarePaper, undeclarePaper, verifyQuestion } = await import("../src/modules/papers");
    const { analyticsFor } = await import("../src/modules/analytics");
    const { examPapers, questionVerifications } = await import("../src/db/schema");
    const [src] = await db
      .insert(acqSources)
      .values({
        examId: "imu-cet",
        canonicalUrl: "file://decl/IMU-CET-2025.pdf",
        domain: "local-file",
        publisher: "You",
        sourceType: "user_submitted",
        title: "IMU-CET-2025",
        state: "parsed",
      })
      .returning();
    const [topic] = await db.select({ id: questions.topicId }).from(questions).limit(1);
    const ids = ["decl-q1", "decl-q2"];
    for (const [i, id] of ids.entries()) {
      await db.insert(questions).values({
        id,
        examId: "imu-cet",
        topicId: topic!.id,
        type: "single_choice",
        stem: `Declared paper question number ${i + 1} about ships?`,
        options: ["A", "B", "C", "D"].map((k) => ({ key: k, text: `option ${k}` })),
        answerKey: "A",
        provenanceClass: "third_party_practice",
        verificationStatus: "unverified",
      });
      await db.insert(acqQuestions).values({
        examId: "imu-cet",
        sourceId: src!.id,
        questionNumber: String(i + 1),
        stem: `Declared paper question number ${i + 1} about ships?`,
        options: [],
        provenanceClass: "third_party_practice",
        fingerprint: `decl-${i}`,
        state: "approved",
        questionId: id,
      });
    }
    const before = await analyticsFor(db, "imu-cet", { view: "verified" });

    const { paperId } = await declarePaper(db, "imu-cet", src!.id, { year: 2025, session: null });
    expect(paperId).toBe("imu-cet-2025");
    const qs = await db.select().from(questions).where(eq(questions.paperId, paperId));
    expect(qs.map((q) => q.provenanceClass)).toEqual(["user_declared_pyq", "user_declared_pyq"]);
    const [paper] = await db.select().from(examPapers).where(eq(examPapers.id, paperId));
    expect(paper).toMatchObject({
      declaredByUser: true,
      verificationStatus: "unverified",
      year: 2025,
    });

    // The verified view is unchanged; the declared view counts the paper, labelled.
    const v = await analyticsFor(db, "imu-cet", { view: "verified" });
    expect(v.coverage.denominator).toBe(before.coverage.denominator);
    const d = await analyticsFor(db, "imu-cet", { view: "declared" });
    expect(d.coverage.denominator).toBe(before.coverage.denominator + 2);
    expect(d.confidence.declaredPapers).toBe(1);
    // The simple screen ranks chapters from the declared paper and lists its questions per chapter.
    const { examSummary, chapterPyqs, strengthOf } = await import("../src/modules/exam-summary");
    const s = await examSummary(db, "imu-cet", null);
    expect(s.basis).toMatchObject({ declared: true, questions: before.coverage.denominator + 2 });
    const top = s.chapters.find((c) => c.pastQuestions > 0)!;
    expect(top.strength).toBe("not_practised");
    const list = await chapterPyqs(db, "imu-cet", top.chapterId);
    expect(list.count).toBe(top.pastQuestions);
    expect(list.questions.every((q) => q.year === 2025)).toBe(true);
    expect(strengthOf(10, 8)).toBe("strong");
    expect(strengthOf(10, 4)).toBe("weak");
    expect(strengthOf(3, 3)).toBe("not_practised");

    // Checked against the official answer key: the question becomes an actual PYQ, with an audit row.
    const r = await verifyQuestion(db, "imu-cet", "decl-q1", {
      method: "official_key",
      note: "IMU official key 2025",
    });
    expect(r).toMatchObject({
      fromClass: "user_declared_pyq",
      toClass: "actual_pyq",
      status: "verified",
    });
    const log = await db
      .select()
      .from(questionVerifications)
      .where(eq(questionVerifications.questionId, "decl-q1"));
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      method: "official_key",
      fromStatus: "unverified",
      toStatus: "verified",
    });

    // Taking the declaration back restores the source's own label; the verified question keeps its label.
    await undeclarePaper(db, "imu-cet", src!.id);
    const [q2] = await db.select().from(questions).where(eq(questions.id, "decl-q2"));
    expect(q2).toMatchObject({ provenanceClass: "third_party_practice", paperId: null });
    const [q1] = await db.select().from(questions).where(eq(questions.id, "decl-q1"));
    expect(q1!.provenanceClass).toBe("actual_pyq");
  });
});

describe("answers for a past paper", () => {
  it("reads a pasted key, matches it by number, applies it, and puts clean questions into practice", async () => {
    const { declarePaper } = await import("../src/modules/papers");
    const { previewKey, listPapers } = await import("../src/modules/answers");
    const [src] = await db
      .insert(acqSources)
      .values({
        examId: "imu-cet",
        canonicalUrl: "file://keys/IMU-CET-2023.pdf",
        domain: "local-file",
        publisher: "You",
        sourceType: "user_submitted",
        title: "IMU-CET-2023",
        state: "parsed",
      })
      .returning();
    const [topic] = await db.select({ id: questions.topicId }).from(questions).limit(1);
    const cand: string[] = [];
    for (const n of [1, 2, 3]) {
      const [row] = await db
        .insert(acqQuestions)
        .values({
          examId: "imu-cet",
          sourceId: src!.id,
          questionNumber: String(n),
          stem: `Key test question ${n}: which option names the right ship part?`,
          options: ["A", "B", "C", "D"].map((k) => ({ key: k, text: `part ${k}${n}` })),
          provenanceClass: "third_party_practice",
          fingerprint: `key-${n}`,
          state: "pending_review",
          topicId: topic!.id,
          parseWarnings:
            n === 3
              ? [
                  "Read from a page image (OCR) and some characters look misread; check against the source.",
                ]
              : [],
        })
        .returning();
      cand.push(row!.id);
    }
    const { paperId } = await declarePaper(db, "imu-cet", src!.id, { year: 2023, session: null });
    const pv = await previewKey(db, "imu-cet", paperId, "Answer key\n1-B 2. C\n3 (d)");
    expect(pv.matched).toBe(3);
    expect(pv.rows.map((r) => r.proposed)).toEqual(["B", "C", "D"]);
    const { setAnswer } = await import("../src/modules/answers");
    for (const r of pv.rows)
      await setAnswer(db, r.acqId, r.proposed, "official_key", "IMU 2023 key", false);
    const after = await db.select().from(acqQuestions).where(inArray(acqQuestions.id, cand));
    const by = new Map(after.map((x) => [x.questionNumber, x]));
    expect(by.get("1")).toMatchObject({
      state: "approved",
      answerKey: "B",
      answerOrigin: "official_key",
    });
    expect(by.get("3")).toMatchObject({ state: "pending_review", answerKey: "D" }); // text still needs a check
    // You read Q3 and say it is right: it goes into practice.
    expect((await setAnswer(db, by.get("3")!.id, "D", "manual", null, true)).inPractice).toBe(true);
    const listed = await listPapers(db, "imu-cet");
    const paper = listed.papers.find((p) => p.id === paperId)!;
    expect(paper).toMatchObject({
      year: 2023,
      questions: 3,
      missingAnswer: 0,
      keyStatus: "complete",
      inPractice: 3,
    });
    expect(listed.coverage.find((y) => y.year === 2023)?.papers).toHaveLength(1);
  });
});

describe("checking AI-written questions", () => {
  it("records a correction, keeps the AI label, and can take one out", async () => {
    const { reviewAiQuestion, aiQuestionList } = await import("../src/modules/ai-review");
    const { questionVerifications } = await import("../src/db/schema");
    const [topic] = await db.select({ id: questions.topicId }).from(questions).limit(1);
    for (const id of ["aiq-1", "aiq-2"])
      await db.insert(questions).values({
        id,
        examId: "imu-cet",
        topicId: topic!.id,
        type: "single_choice",
        stem: `AI question ${id}?`,
        options: ["A", "B", "C", "D"].map((k) => ({ key: k, text: `opt ${k}` })),
        answerKey: "A",
        provenanceClass: "ai_generated",
        verificationStatus: "pending_review",
      });
    await reviewAiQuestion(db, "aiq-1", { action: "answer", key: "C" });
    await reviewAiQuestion(db, "aiq-2", { action: "remove" });
    const [a] = await db.select().from(questions).where(eq(questions.id, "aiq-1"));
    expect(a).toMatchObject({
      answerKey: "C",
      verificationStatus: "verified",
      provenanceClass: "ai_generated",
      active: true,
    });
    const [b] = await db.select().from(questions).where(eq(questions.id, "aiq-2"));
    expect(b).toMatchObject({ active: false, verificationStatus: "disputed" });
    const v = await db
      .select()
      .from(questionVerifications)
      .where(eq(questionVerifications.questionId, "aiq-1"));
    expect(v[0]!.note).toMatch(/from A to C/);
    const list = await aiQuestionList(db, "imu-cet");
    expect(list.removed).toBeGreaterThanOrEqual(1);
  });
});
