/**
 * Exam Radar, the learner's view: what changed on the official pages the radar
 * watches (new notices, dates, papers), sorted so the important ones come first.
 * The watching itself is the "radar" job in the content engine.
 */
import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, ne, notLike, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { acqChanges, acqRuns, acqSources } from "../db/schema";
import { parse } from "../lib/http";
import { currentProfile } from "../lib/user";

export type RadarKind = "date" | "notice" | "paper" | "syllabus" | "other";

const RULES: [RadarKind, RegExp][] = [
  [
    "date",
    /\b(date|schedule|calendar|last day|deadline|admit card|hall ticket|counsel+ing|result)\b/i,
  ],
  ["paper", /\b(question paper|previous|sample|model paper|mock|answer key|pyq|solved)\b/i],
  ["syllabus", /\b(syllabus|prospectus|pattern|brochure|information bulletin)\b/i],
  [
    "notice",
    /\b(notice|notification|circular|announcement|press release|corrigendum|addendum|cet)\b/i,
  ],
];

/** What a new link on an official page is most likely about. */
export function classifyLink(text: string, url: string): RadarKind {
  const s = `${text} ${decodeURIComponent(url).replace(/[-_/.]+/g, " ")}`;
  for (const [kind, re] of RULES) if (re.test(s)) return kind;
  return "other";
}

const ORDER: RadarKind[] = ["date", "notice", "paper", "syllabus", "other"];

export function radarRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/radar", async () => {
    const examId = (await currentProfile(db))?.examId ?? "imu-cet";
    const rows = await db
      .select({ c: acqChanges, url: acqSources.canonicalUrl, title: acqSources.title })
      .from(acqChanges)
      .innerJoin(acqSources, eq(acqSources.id, acqChanges.sourceId))
      .where(and(eq(acqChanges.examId, examId), notLike(acqChanges.summary, "Started watching%")))
      .orderBy(desc(acqChanges.detectedAt))
      .limit(30);
    const [last] = await db
      .select({ at: acqRuns.finishedAt, status: acqRuns.status })
      .from(acqRuns)
      .where(
        and(eq(acqRuns.examId, examId), eq(acqRuns.kind, "radar"), ne(acqRuns.status, "running")),
      )
      .orderBy(desc(acqRuns.startedAt))
      .limit(1);
    const [running] = await db
      .select({ id: acqRuns.id })
      .from(acqRuns)
      .where(
        and(
          eq(acqRuns.examId, examId),
          eq(acqRuns.kind, "radar"),
          eq(acqRuns.status, "running"),
          // A run cut off by a restart stays "running" for ever; only trust recent ones.
          sql`${acqRuns.startedAt} > now() - interval '15 minutes'`,
        ),
      )
      .limit(1);
    const [watching] = await db
      .select({ n: sql<number>`count(distinct ${acqChanges.sourceId})::int` })
      .from(acqChanges)
      .where(eq(acqChanges.examId, examId));

    const changes = rows.map((r) => {
      const links = r.c.addedLinks
        .map((l) => ({ ...l, kind: classifyLink(l.text, l.url) }))
        .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
      return {
        id: r.c.id,
        detectedAt: r.c.detectedAt.toISOString(),
        page: { title: r.title ?? r.url, url: r.url },
        summary: r.c.summary,
        unread: r.c.status === "new",
        links,
        removed: r.c.removedLinks.length,
      };
    });
    return {
      watchingPages: watching?.n ?? 0,
      lastCheckedAt: last?.at?.toISOString() ?? null,
      checking: !!running,
      unread: changes.filter((c) => c.unread).length,
      changes,
    };
  });

  app.post("/api/radar/seen", async (req) => {
    const { ids } = parse(z.object({ ids: z.array(z.uuid()).min(1).max(100) }), req.body);
    await db.update(acqChanges).set({ status: "seen" }).where(inArray(acqChanges.id, ids));
    return { ok: true };
  });
}
