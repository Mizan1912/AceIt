import { describe, expect, it } from "vitest";
import { levelOf } from "../src/modules/game";

describe("skill levels", () => {
  it("come from real answers only", () => {
    expect(levelOf(0, 0, null)).toBe(0);
    expect(levelOf(0, 0, "learning")).toBe(1);
    expect(levelOf(2, 2, null)).toBe(1);
    expect(levelOf(5, 3, null)).toBe(2);
    expect(levelOf(5, 2, null)).toBe(1);
    expect(levelOf(8, 6, null)).toBe(3);
    expect(levelOf(0, 0, "mastered")).toBe(3);
  });
});
