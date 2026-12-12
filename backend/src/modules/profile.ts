import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { prayerBody } from "./prayer";
import type { Db } from "../db/client";
import { exams, users, type UserPreferences } from "../db/schema";
import { HttpError, parse } from "../lib/http";
import { currentProfile } from "../lib/user";

const profileBody = z.object({
  displayName: z.string().trim().min(1).max(80),
  examId: z.string().min(1),
  targetYear: z.number().int().min(2024).max(2100).nullable().optional(),
  examDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

const iso = z.string().datetime().nullable().optional();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const prefsBody = z
  .object({
    aiLanguage: z.enum(["en", "hinglish"]).optional(),
    aiDocsConsentAt: iso,
    aiNoticeSeenAt: iso,
    aiProviders: z
      .partialRecord(
        z.enum(["groq", "openrouter", "gemini"]),
        z.object({ acceptedAt: iso, off: z.boolean().optional() }).strict(),
      )
      .optional(),
    notificationsOn: z.boolean().optional(),
    prayer: prayerBody.optional(),
    study: z
      .object({
        weekdayMinutes: z.number().int().min(0).max(960),
        weekendMinutes: z.number().int().min(0).max(960),
        strategy: z.enum(["balanced", "pyq"]),
      })
      .partial()
      .strict()
      .optional(),
    reminders: z
      .object({
        study: z.boolean(),
        studyTime: hhmm,
        revision: z.boolean(),
        exam: z.boolean(),
        quietStart: hhmm,
        quietEnd: hhmm,
      })
      .partial()
      .strict()
      .optional(),
  })
  .strict();

export function profileRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/profile", async () => ({ profile: await currentProfile(db) }));

  app.put("/api/profile", async (req) => {
    const body = parse(profileBody, req.body);
    const [exam] = await db.select({ id: exams.id }).from(exams).where(eq(exams.id, body.examId));
    if (!exam) throw new HttpError(400, "unknown_exam", `Unknown exam ${body.examId}`);
    const existing = await currentProfile(db);
    const values = {
      displayName: body.displayName,
      examId: body.examId,
      targetYear: body.targetYear ?? null,
      // Leaving the date out of a save keeps the one already set.
      ...(body.examDate !== undefined ? { examDate: body.examDate } : {}),
    };
    if (existing) {
      await db.update(users).set(values).where(eq(users.id, existing.id));
    } else {
      await db.insert(users).values(values);
    }
    return { profile: await currentProfile(db) };
  });

  app.get("/api/preferences", async () => {
    const p = await currentProfile(db);
    if (!p) return { preferences: {} };
    const [u] = await db.select({ p: users.preferences }).from(users).where(eq(users.id, p.id));
    return { preferences: u?.p ?? {} };
  });

  /** Change some settings; keys left out keep their value, null clears one. */
  app.patch("/api/preferences", async (req) => {
    const body = parse(prefsBody, req.body);
    const p = await currentProfile(db);
    if (!p) throw new HttpError(409, "profile_required", "Create your profile first.");
    const [u] = await db.select({ p: users.preferences }).from(users).where(eq(users.id, p.id));
    const cur = u?.p ?? {};
    const next: UserPreferences = {
      ...cur,
      ...body,
      ...(body.reminders ? { reminders: { ...cur.reminders, ...body.reminders } } : {}),
      ...(body.prayer ? { prayer: { ...cur.prayer, ...body.prayer } } : {}),
      ...(body.study ? { study: { ...cur.study, ...body.study } } : {}),
      ...(body.aiProviders
        ? {
            aiProviders: Object.fromEntries(
              [
                ...new Set([
                  ...Object.keys(cur.aiProviders ?? {}),
                  ...Object.keys(body.aiProviders),
                ]),
              ].map((k) => [
                k,
                { ...cur.aiProviders?.[k], ...(body.aiProviders as Record<string, object>)[k] },
              ]),
            ),
          }
        : {}),
    } as UserPreferences;
    await db.update(users).set({ preferences: next }).where(eq(users.id, p.id));
    return { preferences: next };
  });

  app.get("/api/exams", async () => ({
    exams: await db
      .select({ id: exams.id, shortName: exams.shortName, name: exams.name })
      .from(exams),
  }));
}
