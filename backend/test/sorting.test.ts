import { describe, expect, it } from "vitest";
import { decide, MOVE_AT } from "../src/modules/sorting";

const c = {
  id: "q1",
  kind: "bank" as const,
  from: "phy-optics",
  options: ["phy11-shm", "phy11-waves"],
  strongRule: null,
};

describe("sorting decisions", () => {
  it("keeps a question the AI places where it already is", () => {
    expect(decide(c, "phy-optics", 0.99).decision).toBe("stay");
  });
  it("moves only a confident answer", () => {
    expect(decide(c, "phy11-shm", MOVE_AT).decision).toBe("move");
    expect(decide(c, "phy11-shm", MOVE_AT - 0.01).decision).toBe("review");
  });
  it("sends 'none of these' to review", () => {
    expect(decide(c, null, 0.9)).toMatchObject({ decision: "review", to: null });
  });
  it("does not let the AI overrule a hand-written keyword rule", () => {
    const r = decide({ ...c, strongRule: "phy-optics" }, "phy11-shm", 0.99);
    expect(r.decision).toBe("review");
  });
});
