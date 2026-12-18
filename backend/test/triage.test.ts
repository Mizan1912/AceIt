import { describe, expect, it } from "vitest";
import { clueScores, shapeClues } from "../src/acquire/local-classifier";
import { brokenReason, damageReason, junkReason } from "../src/acquire/triage";

const opts = (...t: string[]) => t.map((text, i) => ({ key: "ABCD"[i]!, text }));

describe("triage rules", () => {
  it("rejects only clear non-questions", () => {
    expect(
      junkReason("Instructions to candidates: write your roll number", opts("", "")),
    ).toBeTruthy();
    expect(
      junkReason("Find the missing term: 2, 6, 12, 20, 30, ?", opts("36", "40", "42", "44")),
    ).toBeNull();
    expect(
      junkReason("Pessimist", opts("Someone who always expects the worst", "b", "c", "d")),
    ).toBeNull();
  });
  it("holds real questions with lost parts instead of rejecting them", () => {
    expect(
      brokenReason("The principal value of tan⁻¹(tan 3π/5) is:", opts("", "", "", "−2π/5")),
    ).toMatch(/lost/);
    expect(
      brokenReason(
        "If x² + 4x + k = 0 has real roots then",
        opts("k < 4", "k > 4", "k  4", "k  4"),
      ),
    ).toMatch(/same/);
    expect(
      brokenReason(
        "Pessimist",
        opts("Someone who always expects the worst", "One who hopes", "A doctor", "A singer"),
      ),
    ).toBeNull();
    expect(damageReason(["Only 3 options were found."], opts("a", "b", "c"))).toBeTruthy();
    expect(damageReason([], opts("a", "b", "c", "d"))).toBeNull();
  });
  it("reads topics from clue words and answer shapes", () => {
    const s = clueScores("The emf of the cell is given by the Nernst equation at 298 K");
    const best = [...s].sort((a, b) => b[1].score - a[1].score)[0]![0];
    expect(best).toBe("chem-cells-nernst");
    expect(shapeClues(["at", "on", "to", "for"])[0]![0]).toBe("eng-articles-prepositions");
    expect(shapeClues(["leaves", "has left", "had left", "was leaving"])[0]![0]).toBe("eng-tenses");
    expect(shapeClues(["Geneva", "Paris", "Rome", "London"])).toEqual([]);
  });
});
