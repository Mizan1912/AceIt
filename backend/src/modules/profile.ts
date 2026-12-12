import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { exams, users } from "../db/schema";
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

  app.get("/api/exams", async () => ({
    exams: await db
      .select({ id: exams.id, shortName: exams.shortName, name: exams.name })
      .from(exams),
  }));
}
