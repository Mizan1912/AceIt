import { describe, expect, it } from "vitest";
import { prayerDay, prayerReminder, prayerToday, prayerWindowAt } from "../src/modules/prayer";

describe("prayer times", () => {
  const prefs = { on: true, city: "Mumbai", method: "Karachi", madhab: "hanafi" as const };
  const now = new Date("2026-12-13T06:00:00Z"); // 11:30 in Mumbai

  it("is off until turned on, and needs a place", () => {
    expect(prayerDay(undefined, now)).toBeNull();
    expect(prayerDay({ on: true }, now)).toBeNull();
  });

  it("works out Mumbai times in local time, in order", () => {
    const d = prayerDay(prefs, now)!;
    expect(d.date).toBe("2026-12-13");
    const t = Object.fromEntries(d.times.map((x) => [x.name, x.time]));
    // Published Karachi/Hanafi times for Mumbai in mid-December are about
    // Fajr 05:45, Dhuhr 12:34 (solar noon 12:32), Asr 16:30 (Hanafi), Maghrib 18:03.
    const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
    expect(Math.abs(m(t.fajr!) - m("05:45"))).toBeLessThan(15);
    expect(Math.abs(m(t.dhuhr!) - m("12:34"))).toBeLessThan(5);
    expect(Math.abs(m(t.asr!) - m("16:30"))).toBeLessThan(20);
    expect(Math.abs(m(t.maghrib!) - m("18:05"))).toBeLessThan(10);
    const order = d.times.map((x) => new Date(x.at).getTime());
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("Shafi Asr is earlier than Hanafi", () => {
    const h = prayerDay(prefs, now)!.times.find((x) => x.name === "asr")!;
    const s = prayerDay({ ...prefs, madhab: "shafi" }, now)!.times.find((x) => x.name === "asr")!;
    expect(new Date(s.at).getTime()).toBeLessThan(new Date(h.at).getTime());
  });

  it("reminds before a prayer and marks the window that holds study reminders", () => {
    const dhuhr = new Date(prayerDay(prefs, now)!.times.find((x) => x.name === "dhuhr")!.at);
    const before = new Date(dhuhr.getTime() - 5 * 60_000);
    expect(prayerReminder(prefs, before)?.id).toBe("prayer:2026-12-13:dhuhr");
    expect(prayerReminder({ ...prefs, remind: false }, before)).toBeNull();
    expect(prayerWindowAt(prefs, new Date(dhuhr.getTime() + 10 * 60_000))?.name).toBe("dhuhr");
    expect(prayerWindowAt(prefs, new Date(dhuhr.getTime() + 60 * 60_000))).toBeNull();
    const t = prayerToday(prefs, before);
    expect(t.ready && t.next?.name).toBe("dhuhr");
    expect(t.ready && t.method.source).toMatch(/adhan/);
  });
});
