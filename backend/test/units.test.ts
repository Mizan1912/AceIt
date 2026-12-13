import { describe, expect, it } from "vitest";
import { loadAll } from "@studyos/content";
import { defaultUnits } from "../src/modules/units";

describe("chapter groups (units.yaml)", () => {
  const units = defaultUnits("imu-cet");
  const exam = loadAll().find((e) => e.exam.id === "imu-cet")!;
  const syllabus = exam.syllabi.reduce((a, b) => (a.year > b.year ? a : b));

  it("puts every syllabus chapter in exactly one group of its own subject", () => {
    for (const s of syllabus.subjects) {
      const grouped = (units[s.id] ?? []).flatMap((u) => u.chapters);
      expect(new Set(grouped).size).toBe(grouped.length);
      expect([...grouped].sort()).toEqual(s.chapters.map((c) => c.id).sort());
    }
  });

  it("names Calculus with its chapters and keeps differential equations findable", () => {
    const calc = units.mathematics!.find((u) => u.name === "Calculus")!;
    expect(calc.chapters).toContain("math-differential-equations");
    expect(calc.chapters).toContain("math-integrals");
    expect(calc.also).toContain("Differential equations");
  });

  it("uses unique group ids", () => {
    const ids = Object.values(units).flatMap((l) => l.map((u) => u.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
