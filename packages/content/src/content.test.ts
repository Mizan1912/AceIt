import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import {
  ContentError,
  DEFAULT_CONTENT_DIR,
  loadAll,
  loadExam,
  patternSchema,
  questionSchema,
  topicSchema,
} from "./index";

const imuDir = join(DEFAULT_CONTENT_DIR, "imu-cet");

/** Copy the real IMU-CET content to a temp dir and apply a change to one file. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures edit arbitrary YAML
function withEdit(file: string, edit: (doc: any) => void): string {
  const dir = mkdtempSync(join(tmpdir(), "studyos-content-"));
  cpSync(imuDir, dir, { recursive: true });
  const path = join(dir, file);
  const doc = parse(readFileSync(path, "utf8"));
  edit(doc);
  writeFileSync(path, stringify(doc));
  return dir;
}

const problemsOf = (dir: string): string[] => {
  try {
    loadExam(dir);
    return [];
  } catch (e) {
    if (e instanceof ContentError) return e.problems.map((p) => p.message);
    throw e;
  }
};

describe("shipped content", () => {
  it("loads and passes every check", () => {
    const [imu] = loadAll();
    expect(imu!.exam.id).toBe("imu-cet");
    expect(imu!.questions.length).toBeGreaterThan(50);
  });

  it("never labels AI-generated questions as past-year questions", () => {
    const [imu] = loadAll();
    for (const q of imu!.questions) {
      if (q.provenance.author?.includes("AI")) expect(q.provenance.class).toBe("ai_generated");
    }
  });

  it("covers every pattern section with at least one question", () => {
    const [imu] = loadAll();
    const topicToSubject = new Map<string, string>();
    for (const s of imu!.syllabi[0]!.subjects)
      for (const ch of s.chapters) for (const t of ch.topics) topicToSubject.set(t.id, s.id);
    const covered = new Set(imu!.questions.map((q) => topicToSubject.get(q.topicId)));
    const announced = imu!.patterns.find((p) => p.status === "announced")!;
    for (const sec of announced.sections) expect(covered.has(sec.subjectId)).toBe(true);
  });
});

describe("validator rules", () => {
  it("rejects a not-yet-announced pattern that carries sections", () => {
    const r = patternSchema.safeParse({
      id: "x-2030",
      examId: "imu-cet",
      year: 2030,
      status: "not_yet_announced",
      sections: [
        {
          id: "a",
          subjectId: "physics",
          name: "A",
          questionCount: 1,
          marking: { marksPerCorrect: 1, negativePerWrong: 0 },
        },
      ],
      sourceIds: ["imu-website"],
      verificationStatus: "unverified",
      lastCheckedAt: "2026-01-01",
    });
    expect(r.success).toBe(false);
  });

  const baseQ = {
    id: "q-x",
    topicId: "phy-coulombs-law",
    stem: "?",
    options: [
      { key: "A", text: "a" },
      { key: "B", text: "b" },
    ],
    answerKey: "A",
    provenance: { class: "ai_generated", sourceIds: [] },
    verificationStatus: "pending_review",
  };

  it("rejects an answer key that is not an option", () => {
    expect(questionSchema.safeParse({ ...baseQ, answerKey: "C" }).success).toBe(false);
  });

  it("requires source evidence and a year for actual PYQs", () => {
    expect(
      questionSchema.safeParse({ ...baseQ, provenance: { class: "actual_pyq" } }).success,
    ).toBe(false);
    expect(
      questionSchema.safeParse({
        ...baseQ,
        provenance: { class: "actual_pyq", sourceIds: ["imu-website"] },
      }).success,
    ).toBe(false);
    expect(
      questionSchema.safeParse({
        ...baseQ,
        provenance: { class: "actual_pyq", sourceIds: ["imu-website"], year: 2025 },
      }).success,
    ).toBe(true);
  });

  it("reports facts that cite unknown sources", () => {
    const dir = withEdit("patterns/2026.yaml", (d) => (d.sourceIds = ["made-up-source"]));
    expect(problemsOf(dir).join("\n")).toMatch(/unknown source made-up-source/);
  });

  it("reports questions mapped to unknown topics", () => {
    const dir = withEdit("questions/physics.yaml", (d) => (d.questions[0].topicId = "phy-nope"));
    expect(problemsOf(dir).join("\n")).toMatch(/unknown topic phy-nope/);
  });

  it("reports pattern sections that map to no syllabus subject", () => {
    const dir = withEdit("patterns/2026.yaml", (d) => (d.sections[0].subjectId = "biology"));
    expect(problemsOf(dir).join("\n")).toMatch(/unknown subject biology/);
  });

  it("reports duplicate question ids", () => {
    const dir = withEdit("questions/physics.yaml", (d) => (d.questions[1].id = d.questions[0].id));
    expect(problemsOf(dir).join("\n")).toMatch(/duplicate question/);
  });
});

describe("syllabus YAML pitfalls", () => {
  it("rejects stray keys, such as a topic name split at a comma", () => {
    expect(
      topicSchema.safeParse({
        id: "t",
        name: "Mirrors",
        "lenses and refraction": null,
        summary: "s",
      }).success,
    ).toBe(false);
  });
});
