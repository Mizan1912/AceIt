/**
 * Chapter groups ("units") over the official syllabus chapters: Calculus,
 * Electrostatics, Organic chemistry and so on. The default grouping is
 * packages/content/data/<exam>/units.yaml; Mizan can save his own version,
 * kept in unit_maps, which then wins. The syllabus itself never changes, so
 * every count can still be traced to its chapter and topic.
 */
import type { FastifyInstance } from "fastify";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { parse as parseYaml } from "yaml";
import { DEFAULT_CONTENT_DIR } from "@studyos/content";
import type { Db } from "../db/client";
import { chapters, subjects, unitMaps } from "../db/schema";
import { HttpError, parse } from "../lib/http";
import { requireProfile } from "../lib/user";

export type Unit = { id: string; name: string; chapters: string[]; also?: string[] };
export type UnitMap = Record<string, Unit[]>;

const unitSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(60),
  chapters: z.array(z.string().min(1)).max(40),
  also: z.array(z.string().max(60)).max(10).optional(),
});
const mapSchema = z.record(z.string(), z.array(unitSchema).max(30));

/** The default grouping shipped with the exam content, or {} when there is none. */
export function defaultUnits(examId: string): UnitMap {
  const f = join(DEFAULT_CONTENT_DIR, examId, "units.yaml");
  if (!existsSync(f)) return {};
  const doc = parseYaml(readFileSync(f, "utf8")) as { subjects?: unknown };
  const r = mapSchema.safeParse(doc.subjects ?? {});
  return r.success ? r.data : {};
}

/**
 * The grouping in use, made complete: every chapter of the exam sits in
 * exactly one unit (unknown ids are dropped, chapters nobody grouped get a
 * unit of their own, so nothing is ever hidden).
 */
export async function unitsFor(db: Db, examId: string) {
  const [own] = await db.select().from(unitMaps).where(eq(unitMaps.examId, examId));
  const base = own ? own.units : defaultUnits(examId);
  const chs = await db
    .select({ id: chapters.id, name: chapters.name, subjectId: chapters.subjectId })
    .from(chapters)
    .innerJoin(subjects, eq(subjects.id, chapters.subjectId))
    .where(sql`exists (select 1 from topics t where t.chapter_id = ${chapters.id})`);
  const chapterSubject = new Map(chs.map((c) => [c.id, c.subjectId]));
  const used = new Set<string>();
  const out: UnitMap = {};
  for (const [subjectId, units] of Object.entries(base)) {
    out[subjectId] = units
      .map((u) => ({
        ...u,
        chapters: u.chapters.filter((c) => {
          if (chapterSubject.get(c) !== subjectId || used.has(c)) return false;
          used.add(c);
          return true;
        }),
      }))
      .filter((u) => u.chapters.length > 0);
  }
  for (const c of chs) {
    if (used.has(c.id)) continue;
    (out[c.subjectId] ??= []).push({ id: `own-${c.id}`, name: c.name, chapters: [c.id] });
  }
  return { units: out, custom: !!own, chapterNames: new Map(chs.map((c) => [c.id, c.name])) };
}

export function unitRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/intel/units", async () => {
    const p = await requireProfile(db);
    const u = await unitsFor(db, p.examId);
    return {
      custom: u.custom,
      subjects: Object.entries(u.units).map(([subjectId, units]) => ({
        subjectId,
        units: units.map((x) => ({
          ...x,
          chapters: x.chapters.map((id) => ({ id, name: u.chapterNames.get(id) ?? id })),
        })),
      })),
    };
  });
  app.put("/api/intel/units", async (req) => {
    const p = await requireProfile(db);
    const units = parse(z.object({ units: mapSchema }), req.body).units;
    const ids = new Set<string>();
    for (const list of Object.values(units))
      for (const u of list) {
        if (ids.has(u.id))
          throw new HttpError(400, "bad_request", `Two groups share the id ${u.id}.`);
        ids.add(u.id);
      }
    await db
      .insert(unitMaps)
      .values({ examId: p.examId, units })
      .onConflictDoUpdate({ target: unitMaps.examId, set: { units, updatedAt: new Date() } });
    return { ok: true };
  });
  /** Back to the grouping that ships with the app. */
  app.delete("/api/intel/units", async () => {
    const p = await requireProfile(db);
    await db.delete(unitMaps).where(eq(unitMaps.examId, p.examId));
    return { ok: true };
  });
}
