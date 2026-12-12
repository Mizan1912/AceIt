import { asc } from "drizzle-orm";
import type { ProfileDto } from "@studyos/shared";
import type { Db } from "../db/client";
import { users } from "../db/schema";
import { HttpError } from "./http";

/**
 * StudyOS runs as a single local profile with no password for now (plan
 * default). Every user-owned row still carries user_id, so swapping this for
 * real authentication later does not change the data model.
 */
export async function currentProfile(db: Db): Promise<ProfileDto | null> {
  const [u] = await db.select().from(users).orderBy(asc(users.createdAt)).limit(1);
  return u
    ? {
        id: u.id,
        displayName: u.displayName,
        examId: u.examId,
        targetYear: u.targetYear,
        examDate: u.examDate ?? null,
      }
    : null;
}

export async function requireProfile(db: Db): Promise<ProfileDto & { examId: string }> {
  const p = await currentProfile(db);
  if (!p) throw new HttpError(409, "profile_required", "Create your profile first.");
  if (!p.examId) throw new HttpError(409, "exam_required", "Choose an exam first.");
  return p as ProfileDto & { examId: string };
}
