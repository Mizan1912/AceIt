import { describe, expect, it } from "vitest";
import { parsePortal, portalDay, tagsFor } from "../src/modules/current-affairs";

const html = `<div class="current-events-content">
<p><b>Disasters and accidents</b></p>
<ul><li><a>2026 Strait collision</a>
  <ul><li>A cargo ship and a tanker collide off Mumbai port; the Indian Coast Guard rescues 12 crew. [1]</li></ul>
</li></ul>
<p><b>Sports</b></p>
<ul><li>A team wins the final of a long-running football cup in Europe after extra time.</li></ul>
</div>`;

describe("current affairs", () => {
  it("reads leaf items with their category and story", () => {
    const items = parsePortal(html);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      category: "Disasters and accidents",
      story: "2026 Strait collision",
    });
    expect(items[0]!.text).not.toContain("[1]");
    expect(items[1]).toMatchObject({ category: "Sports", story: null });
  });
  it("tags India and maritime news", () => {
    expect(tagsFor("A cargo ship collides off Mumbai port")).toEqual(["India", "Maritime"]);
    expect(tagsFor("A football final in Europe")).toEqual([]);
  });
  it("names the portal page for a day", () => {
    expect(portalDay(new Date("2026-12-12T10:00:00Z"))).toBe("2026_December_12");
  });
});
