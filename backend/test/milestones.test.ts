import { describe, expect, it } from "vitest";
import { datesIn, milestoneKind } from "../src/modules/milestones";

describe("exam dates in notice titles", () => {
  it("reads common Indian date formats, day first", () => {
    expect(datesIn("Last date 12 June 2026")).toEqual(["2026-06-12"]);
    expect(datesIn("Admit card on June 5, 2026")).toEqual(["2026-06-05"]);
    expect(datesIn("Result 03/07/2026")).toEqual(["2026-07-03"]);
    expect(datesIn("Notice dated 3rd March 2026: last date 02.04.2026")).toEqual([
      "2026-03-03",
      "2026-04-02",
    ]);
    expect(datesIn("Prospectus 2026-27")).toEqual([]);
  });
  it("tells what a dated notice is about", () => {
    expect(milestoneKind("Last date for online application extended till 20 May 2026")).toBe(
      "application_close",
    );
    expect(milestoneKind("Download admit card")).toBe("admit_card");
    expect(milestoneKind("IMU CET Result declared")).toBe("result");
    expect(milestoneKind("Online registration for CET 2026 opens")).toBe("application_open");
    expect(milestoneKind("Library timings")).toBeNull();
  });
});
