/**
 * Reminders (PRD 8.13): study and revision nudges and exam-day countdowns,
 * worked out from the learner's own data. The app shows them as browser
 * notifications (only after the learner allows it) and as a line on Today.
 * Each reminder has a stable id per day, so it is shown once (NOT-04), and
 * every category can be turned off, with quiet hours (NOT-03, NOT-09).
 */
import type { FastifyInstance } from "fastify";
import type { Db } from "../db/client";
import type { ReminderPrefs } from "../db/schema";
import { preferencesOf } from "./ai-tutor";
import { prayerDay, prayerReminder, prayerWindowAt } from "./prayer";
import { and, desc, eq, gte } from "drizzle-orm";
import { acqChanges, acqSources } from "../db/schema";
import { milestoneReminders } from "./milestones";
import { currentProfile } from "../lib/user";
import { buildToday, type TodayDto } from "./today";

const TZ = "Asia/Kolkata";

export const DEFAULT_REMINDERS: Required<ReminderPrefs> = {
  study: true,
  studyTime: "19:00",
  revision: true,
  exam: true,
  quietStart: "22:00",
  quietEnd: "07:00",
};

export interface Reminder {
  /** Same id all day: the app shows each one once. */
  id: string;
  category: "study" | "revision" | "exam" | "prayer";
  title: string;
  body: string;
  link: string;
  /** Where the facts come from (NOT-10). */
  source: string;
  /** How sure the date or fact is (NOT-10). */
  confidence?: "high" | "medium" | "low";
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 60 + m!;
};

/** True when `now` (minutes after midnight) falls in the quiet window, which may cross midnight. */
export function inQuietHours(now: number, start: string, end: string): boolean {
  const s = minutes(start);
  const e = minutes(end);
  if (s === e) return false;
  return s < e ? now >= s && now < e : now >= s || now < e;
}

const COUNTDOWN = [100, 60, 30, 14, 7, 3, 1, 0];

/** The reminders due right now. Pure, so it is easy to test. */
export function remindersFor(
  t: Pick<
    TodayDto,
    "examDate" | "examDateEstimated" | "daysLeft" | "answeredToday" | "dailyTarget" | "revision"
  >,
  prefs: ReminderPrefs | undefined,
  now: Date,
): { quiet: boolean; reminders: Reminder[] } {
  const p = { ...DEFAULT_REMINDERS, ...prefs };
  const local = new Date(now.toLocaleString("en-US", { timeZone: TZ }));
  const nowMin = local.getHours() * 60 + local.getMinutes();
  const day = now.toLocaleDateString("en-CA", { timeZone: TZ });
  const quiet = inQuietHours(nowMin, p.quietStart, p.quietEnd);
  const out: Reminder[] = [];
  if (p.revision && t.revision.due > 0)
    out.push({
      id: `revision:${day}`,
      category: "revision",
      title: `${t.revision.due} mistake${t.revision.due === 1 ? "" : "s"} due for revision`,
      body: "A quick re-try now helps them stick.",
      link: "/mistakes",
      source: "Your mistake notebook",
      confidence: "high",
    });
  if (p.study && nowMin >= minutes(p.studyTime) && t.answeredToday < t.dailyTarget)
    out.push({
      id: `study:${day}`,
      category: "study",
      title:
        t.answeredToday === 0
          ? "No practice yet today"
          : `${t.dailyTarget - t.answeredToday} questions left for today`,
      body: `Today's target is ${t.dailyTarget} questions.`,
      link: "/",
      source: "Your daily plan",
      confidence: "high",
    });
  if (p.exam && t.examDate && t.daysLeft !== null && COUNTDOWN.includes(t.daysLeft))
    out.push({
      id: `exam:${t.examDate}:${t.daysLeft}`,
      category: "exam",
      title: t.daysLeft === 0 ? "Exam day. All the best!" : `${t.daysLeft} days to your exam`,
      body: `Exam date ${t.examDate}.`,
      link: "/plan",
      source: t.examDateEstimated
        ? "Estimated date (not announced by the exam authority)"
        : "The exam date you entered",
      confidence: t.examDateEstimated ? "low" : "medium",
    });
  return { quiet, reminders: out };
}

export function reminderRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/reminders", async () => {
    const [today, prefs] = await Promise.all([buildToday(db), preferencesOf(db)]);
    const now = new Date();
    const r = remindersFor(today, prefs.reminders, now);
    // Study nudges wait until a prayer window is over (they come back on the next check).
    const inPrayer = prayerWindowAt(prefs.prayer, now);
    if (inPrayer) r.reminders = r.reminders.filter((x) => x.category === "exam");
    const pr = prayerReminder(prefs.prayer, now);
    if (pr) r.reminders.unshift(pr);
    const examId = (await currentProfile(db))?.examId;
    if (examId && (prefs.reminders?.exam ?? true))
      r.reminders.push(...(await milestoneReminders(db, examId, now)));
    return {
      settings: { ...DEFAULT_REMINDERS, ...prefs.reminders },
      notificationsOn: !!prefs.notificationsOn,
      ...r,
    };
  });

  /**
   * Android app, background check (every 15–60 min, app closed): what to show
   * as phone notifications. Prayer times for the next 3 days (scheduled on the
   * phone at the exact minute), new Exam Radar changes, and due study reminders.
   * The phone remembers which ids it already showed.
   */
  app.get("/api/phone/alerts", async () => {
    const [today, prefs] = await Promise.all([buildToday(db), preferencesOf(db)]);
    const now = new Date();
    const r = remindersFor(today, prefs.reminders, now);
    if (prayerWindowAt(prefs.prayer, now))
      r.reminders = r.reminders.filter((x) => x.category === "exam");
    const examId = (await currentProfile(db))?.examId;
    if (examId && (prefs.reminders?.exam ?? true))
      r.reminders.push(...(await milestoneReminders(db, examId, now)));
    const prayers =
      prefs.prayer?.on && prefs.prayer.remind !== false
        ? [0, 1, 2].flatMap((d) =>
            (prayerDay(prefs.prayer, now, d)?.times ?? [])
              .filter((t) => t.name !== "sunrise" && new Date(t.at).getTime() > now.getTime())
              .map((t) => ({
                id: `prayer-${t.at}`,
                at: t.at,
                title: `${t.label} ${t.time}`,
                body: `It's time for ${t.label}.`,
              })),
          )
        : [];
    const radar = examId
      ? await db
          .select({
            id: acqChanges.id,
            summary: acqChanges.summary,
            title: acqSources.title,
            url: acqSources.canonicalUrl,
          })
          .from(acqChanges)
          .innerJoin(acqSources, eq(acqSources.id, acqChanges.sourceId))
          .where(
            and(
              eq(acqChanges.examId, examId),
              eq(acqChanges.status, "new"),
              gte(acqChanges.detectedAt, new Date(now.getTime() - 7 * 86_400_000)),
            ),
          )
          .orderBy(desc(acqChanges.detectedAt))
          .limit(5)
      : [];
    return {
      prayers,
      radar: radar
        .filter((c) => !c.summary.startsWith("Started watching"))
        .map((c) => ({
          id: `radar-${c.id}`,
          title: "Exam Radar: something changed",
          body: `${c.title ?? c.url}: ${c.summary}`.slice(0, 200),
          link: "/content",
        })),
      reminders: (r.quiet ? r.reminders.filter((x) => x.category === "exam") : r.reminders).map(
        (x) => ({
          id: `rem-${x.id}-${now.toISOString().slice(0, 10)}`,
          title: x.title,
          body: x.body,
          link: x.link,
        }),
      ),
      notificationsOn: !!prefs.notificationsOn,
    };
  });
}
