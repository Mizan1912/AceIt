import { describe, expect, it } from "vitest";
import { planMock, scoreAttempt, ScoringError, type ScoringConfig } from "./index";

const imuLike: ScoringConfig = {
  patternVersionId: "imu-cet-2026",
  sections: [
    { id: "physics", name: "Physics", marking: { marksPerCorrect: 1, negativePerWrong: 0.25 } },
    { id: "english", name: "English", marking: { marksPerCorrect: 1, negativePerWrong: 0.25 } },
  ],
};

const qs = [
  { questionId: "p1", sectionId: "physics", answerKey: "A" },
  { questionId: "p2", sectionId: "physics", answerKey: "B" },
  { questionId: "p3", sectionId: "physics", answerKey: "C" },
  { questionId: "e1", sectionId: "english", answerKey: "D" },
];

describe("scoreAttempt", () => {
  it("adds marks for correct answers and subtracts the penalty for wrong ones", () => {
    const r = scoreAttempt(imuLike, qs, { p1: "A", p2: "C", p3: null, e1: "D" });
    expect(r.score).toBe(1.75);
    expect(r.maxScore).toBe(4);
    expect(r.correct).toBe(2);
    expect(r.wrong).toBe(1);
    expect(r.unanswered).toBe(1);
    expect(r.accuracy).toBeCloseTo(2 / 3);
  });

  it("breaks the score down by section", () => {
    const r = scoreAttempt(imuLike, qs, { p1: "B", p2: "A", e1: "D" });
    const physics = r.sections.find((s) => s.sectionId === "physics")!;
    const english = r.sections.find((s) => s.sectionId === "english")!;
    expect(physics.score).toBe(-0.5);
    expect(physics.unanswered).toBe(1);
    expect(english.score).toBe(1);
    expect(r.score).toBe(0.5);
  });

  it("does not drift when many penalties are summed", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      questionId: `q${i}`,
      sectionId: "physics",
      answerKey: "A",
    }));
    const wrong = Object.fromEntries(many.map((q) => [q.questionId, "B"]));
    const r = scoreAttempt(imuLike, many, wrong);
    expect(r.score).toBe(-50);
  });

  it("applies no penalty when the pattern has no negative marking", () => {
    const noNeg: ScoringConfig = {
      patternVersionId: "x",
      sections: [{ id: "s", name: "S", marking: { marksPerCorrect: 4, negativePerWrong: 0 } }],
    };
    const r = scoreAttempt(
      noNeg,
      [
        { questionId: "a", sectionId: "s", answerKey: "A" },
        { questionId: "b", sectionId: "s", answerKey: "A" },
      ],
      { a: "A", b: "B" },
    );
    expect(r.score).toBe(4);
    expect(r.maxScore).toBe(8);
  });

  it("treats empty strings and missing responses as unanswered", () => {
    const r = scoreAttempt(imuLike, qs, { p1: "" });
    expect(r.unanswered).toBe(4);
    expect(r.score).toBe(0);
    expect(r.accuracy).toBeNull();
  });

  it("is reproducible: the same inputs give the same result", () => {
    const responses = { p1: "A", p2: "A", e1: "C" };
    expect(scoreAttempt(imuLike, qs, responses)).toEqual(scoreAttempt(imuLike, qs, responses));
  });

  it("records the engine and pattern version on the result", () => {
    const r = scoreAttempt(imuLike, qs, {});
    expect(r.engineVersion).toBe("scoring-v1");
    expect(r.patternVersionId).toBe("imu-cet-2026");
  });

  it("rejects questions in unknown sections, duplicates and bad rules", () => {
    expect(() =>
      scoreAttempt(imuLike, [{ questionId: "x", sectionId: "maths", answerKey: "A" }], {}),
    ).toThrow(ScoringError);
    expect(() => scoreAttempt(imuLike, [qs[0]!, qs[0]!], {})).toThrow(ScoringError);
    expect(() =>
      scoreAttempt(
        {
          patternVersionId: "x",
          sections: [{ id: "s", name: "S", marking: { marksPerCorrect: 1, negativePerWrong: -1 } }],
        },
        [],
        {},
      ),
    ).toThrow(ScoringError);
    expect(() =>
      scoreAttempt(
        {
          patternVersionId: "x",
          sections: [
            { id: "s", name: "S", marking: { marksPerCorrect: 1, negativePerWrong: 0.333 } },
          ],
        },
        [],
        {},
      ),
    ).toThrow(ScoringError);
  });
});

describe("planMock", () => {
  const sections = [
    { id: "physics", name: "Physics", questionCount: 50 },
    { id: "maths", name: "Mathematics", questionCount: 50 },
    { id: "english", name: "English", questionCount: 40 },
    { id: "gk", name: "General Knowledge", questionCount: 20 },
    { id: "aptitude", name: "General Aptitude", questionCount: 20 },
    { id: "chemistry", name: "Chemistry", questionCount: 20 },
  ];

  it("returns the full pattern when the bank is big enough", () => {
    const all = Object.fromEntries(sections.map((s) => [s.id, 500]));
    const plan = planMock(sections, 180, all);
    expect(plan.isFullLength).toBe(true);
    expect(plan.totalQuestions).toBe(200);
    expect(plan.durationMinutes).toBe(180);
  });

  it("scales the time limit to keep the real exam's pace when the bank is short", () => {
    const plan = planMock(sections, 180, {
      physics: 10,
      maths: 10,
      english: 10,
      gk: 5,
      aptitude: 5,
      chemistry: 0,
    });
    expect(plan.isFullLength).toBe(false);
    expect(plan.totalQuestions).toBe(40);
    expect(plan.durationMinutes).toBe(36); // 180 * 40 / 200
    expect(plan.sections.find((s) => s.id === "chemistry")!.plannedCount).toBe(0);
  });

  it("respects a per-section cap", () => {
    const all = Object.fromEntries(sections.map((s) => [s.id, 500]));
    const plan = planMock(sections, 180, all, { maxPerSection: 5 });
    expect(plan.totalQuestions).toBe(30);
    expect(plan.durationMinutes).toBe(27);
  });
});
