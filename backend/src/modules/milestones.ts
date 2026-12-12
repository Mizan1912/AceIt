/**
 * Exam dates (PRD DASH-04, NOT-02, NOT-04, NOT-10, RAD-06, RAD-07, RAD-08):
 * application opening and closing, admit card, exam day, result, counselling.
 *
 * - The radar proposes dates it reads in new links on official pages. A
 *   proposal is never alerted until you confirm it against the page (RAD-06).
 * - The event date and the publication date are kept apart, and so is when
 *   StudyOS found it (RAD-08).
 * - A changed date is a correction: the old entry is kept and marked
 *   "corrected"; a notice taken back is "withdrawn" (RAD-07). Neither reminds.
 * - Reminders come only for confirmed dates still ahead, with their source and
 *   how sure the date is (NOT-04, NOT-10).
 */
import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { acqChanges, acqSources, examMilestones, type MilestoneKind } from "../db/schema";
import { notFound, parse } from "../lib/http";
import { currentProfile } from "../lib/user";

const TZ = "Asia/Kolkata";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) =>
  y >= 2000 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31
    ? `${y}-${pad(m)}-${pad(d)}`
    : null;

/** Dates written in a notice title: "12 June 2026", "June 12, 2026", "12-06-2026", "12.06.26". */
export function datesIn(text: string): string[] {
  const out: string[] = [];
  const s = text.toLowerCase();
  for (const m of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})[,\s-]+(\d{4})\b/g)) {
    const mo = MONTHS.indexOf(m[2]!.slice(0, 3)) + 1;
    const d = mo ? iso(+m[3]!, mo, +m[1]!) : null;
    if (d) out.push(d);
  }
  for (const m of s.matchAll(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g)) {
    const mo = MONTHS.indexOf(m[1]!.slice(0, 3)) + 1;
    const d = mo ? iso(+m[3]!, mo, +m[2]!) : null;
    if (d) out.push(d);
  }
  for (const m of s.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/g)) {
    const y = m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!;
    const d = iso(y, +m[2]!, +m[1]!); // Indian notices write day first
    if (d) out.push(d);
  }
  return [...new Set(out)];
}

/** What a dated notice is about. */
export function milestoneKind(text: string): MilestoneKind | null {
  const s = text.toLowerCase();
  if (/admit card|hall ticket|call letter/.test(s)) return "admit_card";
  if (/result|merit list|rank list|score card/.test(s)) return "result";
  if (/counsel+ing|seat allot|choice fill/.test(s)) return "counselling";
  if (/last date|closing|close[sd]? on|deadline|extended till|extended up ?to/.test(s))
    return "application_close";
  if (/registration|apply online|application.*(open|start|begin)|online application/.test(s))
    return "application_open";
  if (/\b(exam|cet|test)\b.*\b(date|on|schedule)\b|date of (exam|test)/.test(s)) return "exam";
  return null;
}

const KIND_LABEL: Record<MilestoneKind, string> = {
  application_open: "Applications open",
  application_close: "Last date to apply",
  admit_card: "Admit card",
  exam: "Exam day",
  result: "Result",
  counselling: "Counselling",
  other: "Other",
};

/** Turn dated links the radar found into proposals (once per change). */
export async function proposeFromRadar(db: Db, examId: string) {
  const done = new Set(
    (
      await db
        .select({ id: examMilestones.changeId })
        .from(examMilestones)
        .where(and(eq(examMilestones.examId, examId), isNotNull(examMilestones.changeId)))
    ).map((r) => r.id),
  );
  const changes = await db
    .select({ c: acqChanges, url: acqSources.canonicalUrl, title: acqSources.title })
    .from(acqChanges)
    .innerJoin(acqSources, eq(acqSources.id, acqChanges.sourceId))
    .where(eq(acqChanges.examId, examId))
    .orderBy(desc(acqChanges.detectedAt))
    .limit(200);
  let added = 0;
  for (const { c, url, title } of changes) {
    if (done.has(c.id)) continue;
    let here = 0;
    for (const l of c.addedLinks) {
      const kind = milestoneKind(l.text);
      const dates = datesIn(l.text);
      if (!kind || !dates.length) continue;
      // "Notice dated 3 March 2026: last date 2 April 2026": the earlier one is the notice date.
      const published =
        dates.length > 1 && /dated|published|issued/i.test(l.text) ? dates[0]! : null;
      const event = published ? dates[1]! : dates[dates.length - 1]!;
      await db.insert(examMilestones).values({
        examId,
        kind,
        title: l.text.slice(0, 200),
        eventDate: event,
        publishedOn: published,
        detectedAt: c.detectedAt,
        status: "proposed",
        confidence: "low",
        sourceUrl: l.url,
        sourceLabel: `Found by Exam Radar on ${title ?? url}`,
        changeId: c.id,
      });
      added++;
      here++;
    }
    // Mark the change as read for proposals even when it held no dates.
    if (!here)
      await db.insert(examMilestones).values({
        examId,
        kind: "other",
        title: "(no dates in this change)",
        eventDate: "2000-01-01",
        status: "withdrawn",
        sourceLabel: "radar scan marker",
        changeId: c.id,
      });
  }
  return added;
}

export async function listMilestones(db: Db, examId: string, today: string) {
  const rows = await db
    .select()
    .from(examMilestones)
    .where(eq(examMilestones.examId, examId))
    .orderBy(asc(examMilestones.eventDate));
  const real = rows.filter((r) => r.sourceLabel !== "radar scan marker");
  const view = (r: (typeof rows)[number]) => ({
    id: r.id,
    kind: r.kind,
    kindLabel: KIND_LABEL[r.kind],
    title: r.title,
    eventDate: r.eventDate,
    publishedOn: r.publishedOn,
    detectedAt: r.detectedAt.toISOString(),
    status: r.status,
    confidence: r.confidence,
    sourceUrl: r.sourceUrl,
    sourceLabel: r.sourceLabel,
    note: r.note,
    past: r.eventDate < today,
  });
  return {
    upcoming: real.filter((r) => r.status === "confirmed" && r.eventDate >= today).map(view),
    proposed: real.filter((r) => r.status === "proposed" && r.eventDate >= today).map(view),
    history: real
      .filter((r) => r.status === "corrected" || r.status === "withdrawn" || r.eventDate < today)
      .map(view)
      .reverse(),
  };
}

/** Reminders for confirmed dates: a week, three days, a day before and on the day. */
export async function milestoneReminders(db: Db, examId: string, now = new Date()) {
  const today = now.toLocaleDateString("en-CA", { timeZone: TZ });
  const rows = await db
    .select()
    .from(examMilestones)
    .where(and(eq(examMilestones.examId, examId), eq(examMilestones.status, "confirmed")));
  const out = [];
  for (const r of rows) {
    const days = Math.round((Date.parse(r.eventDate) - Date.parse(today)) / 86_400_000);
    if (![7, 3, 1, 0].includes(days)) continue;
    out.push({
      id: `milestone:${r.id}:${r.eventDate}:${days}`,
      category: "exam" as const,
      title:
        days === 0
          ? `Today: ${KIND_LABEL[r.kind]}`
          : `${KIND_LABEL[r.kind]} in ${days} day${days === 1 ? "" : "s"} (${r.eventDate})`,
      body: r.title,
      link: "/exam",
      source: r.sourceLabel,
      confidence: r.confidence,
    });
  }
  return out;
}

const kinds = z.enum([
  "application_open",
  "application_close",
  "admit_card",
  "exam",
  "result",
  "counselling",
  "other",
]);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export function milestoneRoutes(app: FastifyInstance, db: Db) {
  const examIdOf = async () => (await currentProfile(db))?.examId ?? "imu-cet";
  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

  app.get("/api/milestones", async () => {
    const examId = await examIdOf();
    await proposeFromRadar(db, examId);
    return listMilestones(db, examId, today());
  });

  /** Add a date yourself (from the official site or the bulletin). */
  app.post("/api/milestones", async (req) => {
    const b = parse(
      z
        .object({
          kind: kinds,
          title: z.string().trim().min(2).max(200),
          eventDate: ymd,
          publishedOn: ymd.nullish(),
          sourceUrl: z.url().nullish(),
          official: z.boolean().default(false),
        })
        .strict(),
      req.body,
    );
    const [row] = await db
      .insert(examMilestones)
      .values({
        examId: await examIdOf(),
        kind: b.kind,
        title: b.title,
        eventDate: b.eventDate,
        publishedOn: b.publishedOn ?? null,
        status: "confirmed",
        confidence: b.official ? "high" : "medium",
        sourceUrl: b.sourceUrl ?? null,
        sourceLabel: b.official ? "Official notice, entered by you" : "Entered by you",
      })
      .returning();
    return { id: row!.id };
  });

  /** You checked a radar proposal on the official page (RAD-06). */
  app.post("/api/milestones/:id/confirm", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const b = parse(
      z.object({ kind: kinds.optional(), eventDate: ymd.optional() }).strict(),
      req.body ?? {},
    );
    const [r] = await db
      .update(examMilestones)
      .set({
        status: "confirmed",
        confidence: "high",
        sourceLabel: "Official page, checked by you",
        ...(b.kind ? { kind: b.kind } : {}),
        ...(b.eventDate ? { eventDate: b.eventDate } : {}),
        updatedAt: new Date(),
      })
      .where(eq(examMilestones.id, id))
      .returning();
    if (!r) throw notFound("Date");
    return { ok: true };
  });

  /** The date changed: keep the old one as "corrected" and add the new one (RAD-07). */
  app.post("/api/milestones/:id/correct", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const b = parse(
      z.object({ eventDate: ymd, note: z.string().max(300).optional() }).strict(),
      req.body,
    );
    const [old] = await db.select().from(examMilestones).where(eq(examMilestones.id, id));
    if (!old) throw notFound("Date");
    const [nu] = await db
      .insert(examMilestones)
      .values({
        examId: old.examId,
        kind: old.kind,
        title: old.title,
        eventDate: b.eventDate,
        publishedOn: null,
        status: "confirmed",
        confidence: old.confidence === "low" ? "medium" : old.confidence,
        sourceUrl: old.sourceUrl,
        sourceLabel: `${old.sourceLabel}; corrected by you`,
        note: b.note ?? `Was ${old.eventDate}`,
      })
      .returning();
    await db
      .update(examMilestones)
      .set({ status: "corrected", replacedBy: nu!.id, updatedAt: new Date() })
      .where(eq(examMilestones.id, id));
    return { id: nu!.id };
  });

  /** A notice taken back, or a proposal that was wrong. */
  app.post("/api/milestones/:id/withdraw", async (req) => {
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    await db
      .update(examMilestones)
      .set({ status: "withdrawn", updatedAt: new Date() })
      .where(inArray(examMilestones.id, [id]));
    return { ok: true };
  });
}
