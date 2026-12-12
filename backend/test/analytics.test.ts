/**
 * Known-answer fixture for exam analytics (PRD V1.2-11 #12). Every expected
 * number below was worked out by hand from the records in this file.
 */
import { describe, expect, it } from "vitest";
import { computeAnalytics, type AQuestion } from "../src/modules/analytics";

const nodes = [
  {
    topicId: "T1",
    topic: "Kinematics",
    chapterId: "C1",
    chapter: "Mechanics",
    subjectId: "S1",
    subject: "Physics",
  },
  {
    topicId: "T2",
    topic: "Laws of motion",
    chapterId: "C1",
    chapter: "Mechanics",
    subjectId: "S1",
    subject: "Physics",
  },
  {
    topicId: "T3",
    topic: "Lenses",
    chapterId: "C2",
    chapter: "Optics",
    subjectId: "S1",
    subject: "Physics",
  },
  {
    topicId: "T4",
    topic: "Quadratics",
    chapterId: "C3",
    chapter: "Algebra",
    subjectId: "S2",
    subject: "Maths",
  },
];
const papers = [
  { id: "P2021", year: 2021, session: null, totalMarks: 16, verificationStatus: "verified" },
  { id: "P2022", year: 2022, session: null, totalMarks: null, verificationStatus: "unverified" },
  { id: "P2023", year: 2023, session: null, totalMarks: 16, verificationStatus: "verified" },
];
const q = (
  id: string,
  topicId: string,
  paperId: string | null,
  extra: Partial<AQuestion> = {},
): AQuestion => ({
  id,
  topicId,
  secondaryTopicIds: [],
  provenanceClass: "actual_pyq",
  verificationStatus: "verified",
  paperId,
  year: paperId ? Number(paperId.slice(1)) : null,
  marks: 4,
  mappingMethod: "seed",
  ...extra,
});
const questions: AQuestion[] = [
  q("q1", "T1", "P2021"),
  q("q2", "T1", "P2021"),
  q("q3", "T2", "P2021"),
  q("q4", "T4", "P2021", { secondaryTopicIds: ["T1"] }),
  q("q5", "T1", "P2023", { mappingMethod: "ai" }),
  q("q6", "T3", "P2023"),
  q("q7", "T4", "P2023"),
  q("q8", "T4", "P2023"),
  q("q9", "T1", "P2022"), // paper not verified: not covered
  q("q10", "T3", null), // no paper: never in year-specific counts
  q("q11", "T2", "P2023", {
    provenanceClass: "third_party_pyq_corroborated",
    verificationStatus: "unverified",
    marks: null,
  }),
  q("q12", "T1", null, {
    provenanceClass: "ai_generated",
    verificationStatus: "pending_review",
    marks: null,
  }),
  q("q13", "T2", "P2021", { verificationStatus: "unverified", marks: null }),
];
const occurrences = [
  { questionId: "q1", domain: "a.com" },
  { questionId: "q1", domain: "b.com" }, // the same question copied on a second site
  ...["q2", "q3", "q4", "q5", "q6", "q7", "q8"].map((id) => ({ questionId: id, domain: "a.com" })),
];
const input = { nodes, papers, questions, occurrences };
const topic = (a: ReturnType<typeof computeAnalytics>, id: string) =>
  a.topics.find((t) => t.topicId === id)!;

describe("exam analytics known-answer fixture", () => {
  const a = computeAnalytics(input);

  it("counts only verified actual PYQs in covered papers, with numerator and denominator", () => {
    expect(a.coverage.denominator).toBe(8);
    expect(a.coverage.coveredPapers.map((p) => p.id)).toEqual(["P2021", "P2023"]);
    expect(a.coverage.qualifyingWithoutPaper).toBe(1);
    expect(topic(a, "T1")).toMatchObject({
      count: 3,
      share: { numerator: 3, denominator: 8, value: 0.375 },
      recurrence: { papers: 2, covered: 2, value: 1 },
      questionIds: ["q1", "q2", "q5"],
    });
    expect(topic(a, "T2").share).toEqual({ numerator: 1, denominator: 8, value: 0.125 });
    expect(topic(a, "T2").recurrence.value).toBe(0.5);
    expect(topic(a, "T3").count).toBe(1);
    expect(topic(a, "T4").count).toBe(3);
    expect(a.topics.reduce((n, t) => n + t.count, 0)).toBe(8);
  });

  it("sums marks only when they are reliable", () => {
    expect(a.coverage.marksReliable).toBe(true);
    expect(a.coverage.marksTotal).toBe(32);
    expect(topic(a, "T1").marks).toEqual({ sum: 12, total: 32, value: 0.375 });
    expect(topic(a, "T4").marks).toEqual({ sum: 12, total: 32, value: 0.375 });
    const gap = computeAnalytics({
      ...input,
      questions: questions.map((x) => (x.id === "q8" ? { ...x, marks: null } : x)),
    });
    expect(gap.coverage.marksReliable).toBe(false);
    expect(topic(gap, "T4").marks).toBeNull();
    expect(topic(gap, "T4").count).toBe(3);
  });

  it("rolls topics up to chapters without double counting", () => {
    const c1 = a.chapters.find((c) => c.chapterId === "C1")!;
    expect(c1).toMatchObject({
      count: 4,
      share: { numerator: 4, denominator: 8, value: 0.5 },
      recurrence: { papers: 2 },
    });
    expect(c1.marks).toEqual({ sum: 16, total: 32, value: 0.5 });
    expect(a.chapters.find((c) => c.chapterId === "C2")!.count).toBe(1);
    expect(a.chapters.find((c) => c.chapterId === "C3")!.count).toBe(3);
    // Secondary tags never inflate counts.
    expect(topic(a, "T1").secondaryTagged).toBe(1);
    expect(a.chapters.reduce((n, c) => n + c.count, 0)).toBe(8);
  });

  it("shows years with no covered paper as missing, not zero", () => {
    expect(a.coverage.missingYears).toEqual([2022]);
    expect(a.years).toEqual([
      { year: 2021, status: "covered", papers: 1, questions: 4 },
      { year: 2022, status: "missing", papers: 0, questions: null },
      { year: 2023, status: "covered", papers: 1, questions: 4 },
    ]);
    expect(topic(a, "T1").years).toEqual([
      { year: 2021, status: "covered", count: 2, denominator: 4 },
      { year: 2022, status: "missing", count: null, denominator: null },
      { year: 2023, status: "covered", count: 1, denominator: 4 },
    ]);
  });

  it("keeps acquired volume separate from historical frequency", () => {
    expect(topic(a, "T1").volume).toEqual({
      total: 5,
      byClass: { actual_pyq: 4, ai_generated: 1 },
    });
    expect(topic(a, "T2").volume).toEqual({
      total: 3,
      byClass: { actual_pyq: 2, third_party_pyq_corroborated: 1 },
    });
    expect(a.coverage.acquiredQuestions).toBe(13);
    expect(a.coverage.provenance).toEqual({
      actual_pyq: 10, // q1-q10
      actual_pyq_unverified: 1,
      third_party_pyq_corroborated: 1,
      ai_generated: 1,
    });
    expect(a.coverage.volumeBuckets).toEqual({ zero: 0, few: 3, adequate: 1 });
    expect(a.coverage.coverageRatio).toBe(1);
  });

  it("reports source concentration and confidence components", () => {
    expect(a.coverage.sources).toEqual([
      { domain: "a.com", occurrences: 8, share: 0.888889 },
      { domain: "b.com", occurrences: 1, share: 0.111111 },
    ]);
    expect(a.confidence).toMatchObject({
      coveredPapers: 2,
      coveredYears: 2,
      eligibleQuestions: 8,
      reviewedMappingShare: 0.875,
      duplicateRate: 0.125,
      sourceDiversity: 2,
      label: "limited",
    });
  });

  it("filters by subject and year, and labels the comparison view", () => {
    const maths = computeAnalytics(input, { subjectId: "S2" });
    expect(maths.coverage.denominator).toBe(3);
    expect(topic(maths, "T4").share.value).toBe(1);
    const y2023 = computeAnalytics(input, { yearFrom: 2023, yearTo: 2023 });
    expect(y2023.coverage.denominator).toBe(4);
    expect(topic(y2023, "T1").count).toBe(1);
    const cmp = computeAnalytics(input, { view: "comparison" });
    expect(cmp.filters.classes).toContain("third_party_pyq_corroborated");
    expect(cmp.coverage.denominator).toBe(10);
    expect(topic(cmp, "T2").share).toEqual({ numerator: 3, denominator: 10, value: 0.3 });
    expect(cmp.coverage.marksReliable).toBe(false);
  });

  it("says insufficient when there is nothing eligible", () => {
    const none = computeAnalytics({ ...input, papers: [] });
    expect(none.coverage.denominator).toBe(0);
    expect(none.confidence.label).toBe("insufficient");
    expect(topic(none, "T1").share.value).toBeNull();
    expect(topic(none, "T1").volume.total).toBe(5);
  });

  it("keeps papers the learner declared out of the verified view and labels them in the declared view", () => {
    const declared = {
      ...input,
      papers: [
        ...input.papers,
        {
          id: "p-dec",
          year: 2026,
          session: null,
          totalMarks: null,
          verificationStatus: "unverified",
          declared: true,
        },
      ],
      questions: [
        ...input.questions,
        ...["d1", "d2", "d3"].map((id, i) => ({
          id,
          topicId: i < 2 ? "T1" : "T3",
          secondaryTopicIds: [],
          provenanceClass: "user_declared_pyq",
          verificationStatus: "unverified",
          paperId: "p-dec",
          year: 2026,
          marks: null,
          mappingMethod: null,
        })),
      ],
    };
    const v = computeAnalytics(declared, { view: "verified" });
    const base = computeAnalytics(input, { view: "verified" });
    expect(v.coverage.denominator).toBe(base.coverage.denominator);
    expect(v.confidence.coveredPapers).toBe(base.confidence.coveredPapers);
    expect(v.years.find((y) => y.year === 2026)?.status ?? "missing").toBe("missing");
    const d = computeAnalytics(declared, { view: "declared" });
    expect(d.coverage.denominator).toBe(base.coverage.denominator + 3);
    expect(d.confidence.declaredPapers).toBe(1);
    expect(d.confidence.declaredShare).toBeCloseTo(3 / (base.coverage.denominator + 3), 5);
    expect(d.years.find((y) => y.year === 2026)).toMatchObject({
      status: "covered",
      papers: 1,
      questions: 3,
    });
    expect(d.coverage.coveredPapers.find((p) => p.id === "p-dec")?.declared).toBe(true);
  });

  it("covers a paper only when it has countable questions, and counts waiting questions but not as collected volume", () => {
    const extra = {
      ...input,
      papers: [
        ...input.papers,
        {
          id: "p-empty",
          year: 2027,
          session: null,
          totalMarks: null,
          verificationStatus: "unverified",
          declared: true,
        },
        {
          id: "p-wait",
          year: 2028,
          session: null,
          totalMarks: null,
          verificationStatus: "unverified",
          declared: true,
        },
      ],
      questions: [
        ...input.questions,
        {
          id: "cand-w1",
          topicId: "T2",
          secondaryTopicIds: [],
          provenanceClass: "user_declared_pyq",
          verificationStatus: "unverified",
          paperId: "p-wait",
          year: 2028,
          marks: null,
          mappingMethod: "keyword",
          pending: true,
        },
      ],
    };
    const base = computeAnalytics(input, { view: "declared" });
    const d = computeAnalytics(extra, { view: "declared" });
    expect(d.coverage.papersWithoutQuestions.map((p) => p.id)).toEqual(["p-empty"]);
    expect(d.years.find((y) => y.year === 2027)?.status).toBe("missing");
    expect(d.years.find((y) => y.year === 2028)).toMatchObject({ status: "covered", questions: 1 });
    expect(d.coverage.denominator).toBe(base.coverage.denominator + 1);
    expect(d.coverage.pendingCounted).toBe(1);
    expect(d.coverage.acquiredQuestions).toBe(base.coverage.acquiredQuestions);
    expect(d.topics.find((x) => x.topicId === "T2")!.volume.total).toBe(
      base.topics.find((x) => x.topicId === "T2")!.volume.total,
    );
  });
});
