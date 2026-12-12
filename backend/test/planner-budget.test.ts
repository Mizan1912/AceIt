import { describe, expect, it } from "vitest";
import { daySplit, hoursBudget, planWeeks, type PlanTopic } from "../src/modules/planner";

const t = (id: string, subject: string, state: PlanTopic["state"], pyq = 0): PlanTopic => ({
  id,
  name: id,
  subject,
  state,
  attempted: 0,
  accuracy: null,
  pyq,
});

describe("study time in the plan", () => {
  const topics = [t("a", "Maths", "new"), t("b", "Physics", "weak"), t("c", "English", "done")];

  it("compares hours available with hours needed and warns when it does not fit", () => {
    const ok = hoursBudget(topics, "2026-12-14", "2027-01-11", {
      weekdayMinutes: 60,
      weekendMinutes: 60,
    });
    expect(ok.days).toBe(28);
    expect(ok.availableHours).toBe(28);
    // (3 + 2.5) * 1.2 = 6.6 → plus 4 mocks * 4 h = 22.6 → 23
    expect(ok.neededHours).toBe(23);
    expect(ok.fits).toBe(true);
    const tight = hoursBudget(topics, "2026-12-14", "2027-01-11", {
      weekdayMinutes: 30,
      weekendMinutes: 30,
    });
    expect(tight.fits).toBe(false);
    expect(tight.message).toMatch(/minutes a day/);
  });

  it("splits today's minutes across subjects, with time for due mistakes", () => {
    const parts = daySplit(topics.slice(0, 2), 120, 3);
    expect(parts.at(-1)).toMatchObject({ subject: "Revise mistakes" });
    const total = parts.reduce((n, p) => n + p.minutes, 0);
    expect(Math.abs(total - 120)).toBeLessThanOrEqual(5);
    expect(parts.find((p) => p.subject === "Maths")!.minutes).toBeGreaterThan(
      parts.find((p) => p.subject === "Physics")!.minutes,
    );
  });

  it("the past-papers-first strategy puts the most-asked topic first", () => {
    const ts = [t("weak-rare", "Maths", "weak", 1), t("new-common", "Maths", "new", 9)];
    const bal = planWeeks(ts, { Maths: 1 }, "2026-12-14", "2027-03-01");
    const pyq = planWeeks(ts, { Maths: 1 }, "2026-12-14", "2027-03-01", [], "pyq");
    expect(bal.flatMap((w) => w.topics)[0]!.id).toBe("weak-rare");
    expect(pyq.flatMap((w) => w.topics)[0]!.id).toBe("new-common");
  });
});
